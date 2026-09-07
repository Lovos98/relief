import { contourSegments } from './contours'
import { gaussianBlur } from './smooth'
import type { ColumnGeometry, Prepared, Raster, ReliefGeometry, ReliefParams } from './types'

export function quantise(r: Raster, stepM: number) {
  if (r.data.length === 0) throw new Error(`quantise: empty raster (${r.width}×${r.height}), nothing to quantise`)
  let hMin = Infinity, hMax = -Infinity
  for (const v of r.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  const plateaus = new Uint16Array(r.data.length)
  for (let i = 0; i < r.data.length; i++) plateaus[i] = Math.floor((r.data[i]! - hMin) / stepM)
  return { plateaus, hMin, hMax, plateauCount: Math.floor((hMax - hMin) / stepM) + 1 }
}

/** Smooth (σ > 0), then quantise. Tiles are cropped from the result so they share hMin and the plateau count. */
export function prepare(input: Raster, p: ReliefParams): Prepared {
  const raster = p.smoothSigma > 0 ? gaussianBlur(input, p.smoothSigma) : input
  return { raster, ...quantise(raster, p.stepM) }
}

/**
 * Preallocated geometry sink. An emitter counts its quads first and fills second; a typed array
 * ignores out-of-range writes instead of growing, so the sink checks the count both ways itself:
 * `push` rejects the quad past the counted total (an undercount would silently drop faces), and
 * `finish` — the only way to the buffers — rejects a total that was never filled (an overcount
 * would leave zeroed vertices, degenerate triangles at the origin) and a count of zero, the one
 * mismatch equality cannot see. Every quad gets four fresh
 * vertices (flat shading, unshared edges for the closedness check). Each emitter writes its
 * vertices in the CCW order for its outward normal; nothing is flipped at run time.
 */
export class Sink {
  private readonly pos: Float32Array
  private readonly uv: Float32Array
  private readonly idx: Uint32Array
  private v = 0
  constructor(readonly quads: number) {
    this.pos = new Float32Array(quads * 12)
    this.uv = new Float32Array(quads * 8)
    this.idx = new Uint32Array(quads * 6)
  }
  get count() { return this.v / 4 }
  /** The only way out: an emitter whose count and fill disagree cannot reach the buffers. `label` names it in the error. */
  finish(label: string): { positions: Float32Array; indices: Uint32Array; uvs: Float32Array } {
    if (this.quads === 0) throw new Error(`${label}: nothing to emit`)   // 0 === 0 is the one mismatch the check below cannot see
    if (this.count !== this.quads) throw new Error(`${label}: counted ${this.quads} quads, emitted ${this.count}`)
    return { positions: this.pos, indices: this.idx, uvs: this.uv }
  }
  private push(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0, u3 = 0, v3 = 0,
  ) {
    const v = this.v
    if (v + 4 > this.quads * 4) throw new Error(`Sink: quad ${this.count + 1} exceeds the counted ${this.quads}`)
    const p = v * 3, q = v * 2, t = this.count * 6
    const P = this.pos, U = this.uv, I = this.idx
    P[p] = ax; P[p + 1] = ay; P[p + 2] = az
    P[p + 3] = bx; P[p + 4] = by; P[p + 5] = bz
    P[p + 6] = cx; P[p + 7] = cy; P[p + 8] = cz
    P[p + 9] = dx; P[p + 10] = dy; P[p + 11] = dz
    U[q] = u0; U[q + 1] = v0; U[q + 2] = u1; U[q + 3] = v1; U[q + 4] = u2; U[q + 5] = v2; U[q + 6] = u3; U[q + 7] = v3
    I[t] = v; I[t + 1] = v + 1; I[t + 2] = v + 2; I[t + 3] = v; I[t + 4] = v + 2; I[t + 5] = v + 3
    this.v = v + 4
  }
  /** Horizontal face at height y facing +Y; (u0,v0) sits at (x0,z0), (u1,v1) at (x1,z1). */
  top(x0: number, x1: number, y: number, z0: number, z1: number, u0: number, v0: number, u1: number, v1: number) {
    this.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, u0, v0, u0, v1, u1, v1, u1, v0)
  }
  /** Horizontal face at y = 0 facing −Y. */
  bottom(x0: number, x1: number, z0: number, z1: number) {
    this.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1)
  }
  /** Vertical face in the plane X = x, spanning z0..z1 and y0..y1, facing ±X. */
  wallX(x: number, z0: number, z1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing < 0) this.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0)
    else this.push(x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1)
  }
  /** Vertical face in the plane Z = z, spanning x0..x1 and y0..y1, facing ±Z. */
  wallZ(z: number, x0: number, x1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing > 0) this.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
    else this.push(x0, y0, z, x0, y1, z, x1, y1, z, x1, y0, z)
  }
}

/**
 * Every cell becomes a column from y=0 to its plateau top. Faces are emitted per cell and,
 * for walls, per plate level (level 0 = the base plane, level 1 = baseMM, level k+1 =
 * baseMM + k·plateMM). That segmentation, plus a bottom quad per cell rather than one big
 * plate, is what keeps the mesh closed (spec v1.1): every edge is used an even number of
 * times with balanced orientation. A wall next to a taller wall is split at every level the
 * taller one is, so no T-junction is ever created. Not every edge is shared by exactly two
 * faces: where two plateaus touch only at a corner, four walls meet along one vertical edge.
 * That is inherent to column geometry and accepted by slicers. Side walls exist only where a
 * neighbour differs (from the lower level to the higher) and along the outer boundary
 * (from level 0). Emission order: first every top face in cell order (i-major, then j), so the
 * first h·w quads are the tops and `topIndexCount` says where they end; then, per cell, bottom,
 * east, south, west (j = 0), north (i = 0).
 */
export function columns(prep: Prepared, p: ReliefParams): ColumnGeometry {
  const { plateaus, hMin, hMax, plateauCount } = prep
  const { width: w, height: h } = prep.raster
  const c = p.cellMM
  /** Height of plate level k: 0 → base plane, 1 → top of the base, k → top of plateau k−1. */
  const levelY = (k: number) => (k === 0 ? 0 : p.baseMM + (k - 1) * p.plateMM)
  const level = (i: number, j: number) => plateaus[i * w + j]! + 1

  // Pass 1: count quads and sum the column volumes.
  let quads = 0, volumeMM3 = 0
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const L = level(i, j)
      const LE = j + 1 < w ? level(i, j + 1) : 0
      const LS = i + 1 < h ? level(i + 1, j) : 0
      quads += 2 + Math.abs(L - LE) + Math.abs(L - LS) + (j === 0 ? L : 0) + (i === 0 ? L : 0)
      volumeMM3 += c * c * levelY(L)
    }
  }

  // Pass 2: fill.
  const s = new Sink(quads)
  /** Wall from level a up to level b, one quad per plate level so neighbouring walls share whole edges. */
  const wallX = (x: number, z0: number, z1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallX(x, z0, z1, levelY(k), levelY(k + 1), facing)
  }
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallZ(z, x0, x1, levelY(k), levelY(k + 1), facing)
  }
  // Pass 2a: every top face, in cell order, so the first h·w quads are the tops (the map texture stops there).
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      s.top(x0, x1, levelY(level(i, j)), z0, z1, j / w, 1 - i / h, (j + 1) / w, 1 - (i + 1) / h)
    }
  }
  const topIndexCount = s.count * 6
  // Pass 2b: bottoms and walls.
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      const L = level(i, j)
      s.bottom(x0, x1, z0, z1)
      // east: interior difference → wall from the lower level to the higher, facing the lower side
      const LE = j + 1 < w ? level(i, j + 1) : 0
      if (LE !== L) wallX(x1, z0, z1, Math.min(L, LE), Math.max(L, LE), L > LE ? 1 : -1)
      // south
      const LS = i + 1 < h ? level(i + 1, j) : 0
      if (LS !== L) wallZ(z1, x0, x1, Math.min(L, LS), Math.max(L, LS), L > LS ? 1 : -1)
      // west and north boundaries
      if (j === 0) wallX(0, z0, z1, 0, L, -1)
      if (i === 0) wallZ(0, x0, x1, 0, L, -1)
    }
  }

  return { ...s.finish('columns'), topIndexCount, plateauCount, hMin, hMax, volumeMM3 }
}

export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const prep = prepare(input, p)
  return { ...columns(prep, p), contours: contourSegments(prep, p) }
}
