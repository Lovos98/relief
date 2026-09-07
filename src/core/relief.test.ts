import { describe, expect, it } from 'vitest'
import { expectVolume, isClosed, triangleCount } from '../../test/stl-utils'
import { buildRelief, columns, prepare, quantise, Sink } from './relief'
import type { Prepared, Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('quantise', () => {
  it('assigns floor((h - hMin) / step) and counts plateaus', () => {
    const q = quantise(raster(4, 1, (x) => x * 10), 10)
    expect(Array.from(q.plateaus)).toEqual([0, 1, 2, 3])
    expect(q).toMatchObject({ hMin: 0, hMax: 30, plateauCount: 4 })
  })
  it('rejects an empty raster', () => {
    expect(() => quantise(raster(0, 0, () => 0), 10)).toThrow(/empty raster/i)
  })
})

describe('Sink', () => {
  /** A typed array ignores an out-of-range write, so an undercounted quad would vanish silently
   *  instead of failing: the mesh would come back short a face with no error anywhere. */
  it('rejects the quad past the counted total instead of dropping it', () => {
    const s = new Sink(1)
    s.bottom(0, 1, 0, 1)
    expect(s.count).toBe(1)
    expect(() => s.bottom(0, 1, 1, 2)).toThrowError('Sink: quad 2 exceeds the counted 1')
    expect(s.count).toBe(1)   // the rejected quad left nothing half-written
  })
  /** The other half: an overcount cannot overflow, it leaves the tail of every buffer zeroed —
   *  degenerate triangles at the origin. `finish` is the only way to the buffers, so an emitter
   *  that counted wrong cannot reach them however it was written. */
  it('refuses to hand out the buffers when fewer quads were emitted than counted', () => {
    const s = new Sink(2)
    s.bottom(0, 1, 0, 1)
    // 'surface', not 'columns': the label is the emitter's name, and the next generator is the first
    // caller whose message depends on it being interpolated rather than assumed.
    expect(() => s.finish('surface')).toThrowError('surface: counted 2 quads, emitted 1')
  })
  /** 0 === 0 is the one wrong answer the count check validates, so an emitter that counted nothing
   *  would get three empty buffers and export an empty STL. Nothing counts zero quads on purpose. */
  it('refuses a sink that counted nothing', () => {
    expect(() => new Sink(0).finish('surface')).toThrowError('surface: nothing to emit')
  })
})

describe('buildRelief (columns)', () => {
  it('a flat 2×2 raster is one closed box: 32 triangles, base high', () => {
    const g = buildRelief(raster(2, 2, () => 100), P)
    expect(g.plateauCount).toBe(1)
    expect(triangleCount(g)).toBe(2 * (4 + 4 + 8))   // 4 tops, 4 bottoms, 8 boundary wall segments (2 per side)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expectVolume(g, 2 * 2 * (P.baseMM + 0))
  })
  it('a two-level step adds one inner wall and the right volume', () => {
    const g = buildRelief(raster(2, 1, (x) => x * 10), P)   // plateaus 0 and 1
    expect(g.plateauCount).toBe(2)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    const expected = 1 * 1 * P.baseMM + 1 * 1 * (P.baseMM + P.plateMM)
    expectVolume(g, expected)
    expect(g.volumeMM3).toBeCloseTo(expected, 6)
  })
  it('[§7.1] a single cell is a box: 6 quads, 12 triangles, volume cell² · base', () => {
    const g = buildRelief(raster(1, 1, () => 50), P)
    expect(triangleCount(g)).toBe(12)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expect(g.volumeMM3).toBeCloseTo(P.baseMM, 6)
    expect(g.positions.length).toBe(6 * 12)   // exactly filled: the count pass and the fill pass agree
    expect(g.indices.length).toBe(6 * 6)
  })
  it('[§4.2] volumeMM3 equals the signed mesh volume', () => {
    const size = 9
    const r = raster(size, size, (x, y) => 10 * Math.min(x, y, size - 1 - x, size - 1 - y))
    const g = buildRelief(r, P)
    expectVolume(g, g.volumeMM3, 4)
  })
  it('prepare + columns is buildRelief; a cropped Prepared keeps the global hMin', () => {
    const r = raster(4, 1, (x) => x * 10)                 // 0 10 20 30 → plateaus 0..3
    const prep = prepare(r, P)
    expect(prep.plateauCount).toBe(4)
    expect(Array.from(prep.plateaus)).toEqual([0, 1, 2, 3])
    const g = columns(prep, P)
    expect(g.volumeMM3).toBeCloseTo(buildRelief(r, P).volumeMM3, 6)
    // the east half alone, quantised on its own, would start at plateau 0; from the shared Prepared it keeps 2 and 3
    const east: typeof prep = { ...prep, raster: { data: r.data.slice(2), width: 2, height: 1 }, plateaus: prep.plateaus.slice(2) }
    expect(columns(east, P).volumeMM3).toBeCloseTo((P.baseMM + 2 * P.plateMM) + (P.baseMM + 3 * P.plateMM), 6)
  })
  /**
   * The count pass and the fill pass read `plateaus` independently, so a hand-assembled Prepared —
   * the idiom the crop test above uses — whose plateaus do not span its raster desyncs them.
   * Cell (0,1) reads past the plateaus array: its level is NaN, which poisons the count. The fill pass then
   * emits 7 quads — 2 tops, 2 bottoms, and from cell (0,0) its south, west and north boundary walls;
   * every wall of the NaN cell has NaN loop bounds and emits nothing — into a Sink sized from NaN,
   * whose push guard (`v + 4 > NaN`) is false for every quad. `Sink.finish` is what catches it, on
   * the way out, and it is the same guard the overcount test above drives directly.
   */
  it('rejects a Prepared whose plateaus are shorter than its raster', () => {
    const prep: Prepared = { raster: raster(2, 1, () => 0), plateaus: new Uint16Array([0]), hMin: 0, hMax: 0, plateauCount: 1 }
    expect(() => columns(prep, P)).toThrowError('columns: counted NaN quads, emitted 7')
  })
  it('volume equals the sum of column volumes for a pyramid', () => {
    const size = 9
    const r = raster(size, size, (x, y) => 10 * Math.min(x, y, size - 1 - x, size - 1 - y))
    const g = buildRelief(r, P)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    let expected = 0
    for (let i = 0; i < size * size; i++) expected += P.cellMM * P.cellMM * (P.baseMM + Math.floor(r.data[i]! / P.stepM) * P.plateMM)
    expectVolume(g, expected, 4)
  })
  it('diagonal plateau contact stays closed', () => {
    const g = buildRelief(raster(2, 2, (x, y) => ((x + y) % 2 === 0 ? 0 : 10)), P)   // plateaus 0/1 checkerboard
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expectVolume(g, 2 * P.baseMM + 2 * (P.baseMM + P.plateMM))
    const holed = g.indices.slice(0, g.indices.length - 6)   // drop the last wall quad: 6 indices, 2 triangles
    expect(isClosed(g.positions, holed)).toBe(false)
  })
  it('top faces carry region UVs, walls and bottom carry 0,0', () => {
    const g = buildRelief(raster(2, 2, () => 100), P)
    expect(g.uvs.length).toBe((g.positions.length / 3) * 2)
    const quadUv = (q: number) => Array.from(g.uvs.slice(q * 8, q * 8 + 8))
    // Every top comes first, in cell order, so the four tops are quads 0..3; the rest is per cell —
    // bottom, then whichever walls that cell owns. Flat 2×2: cell(0,0) owns west+north walls,
    // (0,1) east+north, (1,0) south+west, (1,1) east+south, so the bottoms land on 4, 7, 10, 13.
    expect(quadUv(0)).toEqual([0, 1, 0, 0.5, 0.5, 0.5, 0.5, 1])       // top of cell (0,0): [j/w, 1−i/h] …
    expect(quadUv(1)).toEqual([0.5, 1, 0.5, 0.5, 1, 0.5, 1, 1])       // top of cell (0,1)
    expect(quadUv(2)).toEqual([0, 0.5, 0, 0, 0.5, 0, 0.5, 0.5])       // top of cell (1,0)
    expect(quadUv(3)).toEqual([0.5, 0.5, 0.5, 0, 1, 0, 1, 0.5])       // top of cell (1,1)
    const zeroes = new Array(8).fill(0)
    for (const q of [4, 7, 10, 13]) expect(quadUv(q)).toEqual(zeroes)                // bottoms
    for (const q of [5, 6, 8, 9, 11, 12, 14, 15]) expect(quadUv(q)).toEqual(zeroes)  // walls
  })
  it('positions are in millimetres with X east and Z south', () => {
    const g = buildRelief(raster(3, 2, () => 0), { ...P, cellMM: 0.5 })
    let maxX = 0, maxZ = 0
    for (let i = 0; i < g.positions.length; i += 3) { maxX = Math.max(maxX, g.positions[i]!); maxZ = Math.max(maxZ, g.positions[i + 2]!) }
    expect(maxX).toBeCloseTo(1.5, 6)
    expect(maxZ).toBeCloseTo(1.0, 6)
  })
  it('[Ruling 8] emits every top face first and reports where the walls begin', () => {
    const r: Raster = { data: new Float32Array([0, 10, 0, 10]), width: 2, height: 2 }
    const g = columns(prepare(r, { ...P, stepM: 10 }), { ...P, stepM: 10 })
    expect(g.topIndexCount).toBe(2 * 2 * 6)
    for (let t = 0; t < g.topIndexCount; t += 3) {
      const y = [0, 1, 2].map((k) => g.positions[g.indices[t + k]! * 3 + 1])
      expect(y[0]).toBe(y[1]); expect(y[1]).toBe(y[2]); expect(y[0]).toBeGreaterThan(0)
    }
    expect(g.indices.length).toBe(triangleCount(g) * 3)
    expect(isClosed(g.positions, g.indices)).toBe(true)
  })
  /**
   * The map lands the right way up only if three conventions agree, and they live in three files that no
   * other test compares: `columns` emits `v = 1 − i/h` for the tops (below), `resampleRgba` writes row 0 =
   * north (core/texture.ts), and `Relief.tsx` sets `flipY = true` on the DataTexture — `DataTexture`
   * defaults it to `false`, and without the flip data row 0 lands at v = 0 and the map is mirrored
   * north-south. This pins the half that lives in core: north is v = 1, and v falls southward.
   */
  it('[§5 UC7] the top UVs put v = 1 on the north edge and fall southward', () => {
    const w = 3, h = 2
    const g = columns(prepare(raster(w, h, () => 0), P), P)
    /** Tops are emitted first in cell order, four vertices per quad, and `Sink.top` writes (u0, v0) at the
     *  cell's north-west corner (x0, z0) and (u0, v1) at its south-west (x0, z1). */
    const uvOfCell = (i: number, j: number) => {
      const o = (i * w + j) * 8
      return { u: g.uvs[o]!, v: g.uvs[o + 1]!, vSouth: g.uvs[o + 3]! }
    }
    expect(uvOfCell(0, 0).v).toBe(1)
    expect(uvOfCell(0, 0).u).toBe(0)
    expect(uvOfCell(0, 0).vSouth).toBe(1 - 1 / h)
    expect(uvOfCell(h - 1, w - 1).vSouth).toBe(0)
    expect(uvOfCell(h - 1, w - 1).u).toBeCloseTo((w - 1) / w, 6)
  })

  it('smoothing runs before quantising when sigma > 0', () => {
    const spike = raster(11, 11, (x, y) => (x === 5 && y === 5 ? 200 : 0))
    expect(buildRelief(spike, P).plateauCount).toBe(21)
    expect(buildRelief(spike, { ...P, smoothSigma: 2 }).plateauCount).toBeLessThan(5)
  })
})
