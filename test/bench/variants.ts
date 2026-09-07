import { zipSync } from 'fflate'
import { lonLatToTile, metersToLonLat } from '../../src/core/geo'
import type { ZipEntry } from '../../src/core/export/zip'
import type { ColumnGeometry, Prepared, Region, ReliefParams } from '../../src/core/types'

/**
 * Candidate implementations measured against the shipped ones. Each is a full copy of the
 * production function with exactly one thing changed, because the production functions take no
 * strategy parameter and adding one only to benchmark it would be the change under test.
 * The harness gates every variant on triangle count, closedness and volume against the baseline,
 * so a copy that drifts away from `src/` shows up as a correctness failure, not as a silent win.
 */

// ── Variant 2: one bottom fan per tile instead of one bottom quad per cell ──────────────────────

/** Sink that takes triangles as well as quads; otherwise identical winding to `Sink` in relief.ts. */
class MixedSink {
  readonly pos: Float32Array
  readonly uv: Float32Array
  readonly idx: Uint32Array
  private v = 0
  private i = 0
  constructor(readonly quads: number, readonly tris: number) {
    const verts = quads * 4 + tris * 3
    this.pos = new Float32Array(verts * 3)
    this.uv = new Float32Array(verts * 2)
    this.idx = new Uint32Array(quads * 6 + tris * 3)
  }
  get faces() { return this.i }
  private quad(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0, u3 = 0, v3 = 0,
  ) {
    const v = this.v, p = v * 3, q = v * 2, t = this.i
    if (t + 6 > this.idx.length) throw new Error(`MixedSink: quad overflows the counted ${this.quads} quads / ${this.tris} tris`)
    const P = this.pos, U = this.uv, I = this.idx
    P[p] = ax; P[p + 1] = ay; P[p + 2] = az
    P[p + 3] = bx; P[p + 4] = by; P[p + 5] = bz
    P[p + 6] = cx; P[p + 7] = cy; P[p + 8] = cz
    P[p + 9] = dx; P[p + 10] = dy; P[p + 11] = dz
    U[q] = u0; U[q + 1] = v0; U[q + 2] = u1; U[q + 3] = v1; U[q + 4] = u2; U[q + 5] = v2; U[q + 6] = u3; U[q + 7] = v3
    I[t] = v; I[t + 1] = v + 1; I[t + 2] = v + 2; I[t + 3] = v; I[t + 4] = v + 2; I[t + 5] = v + 3
    this.v = v + 4; this.i = t + 6
  }
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    const v = this.v, p = v * 3, t = this.i
    if (t + 3 > this.idx.length) throw new Error(`MixedSink: triangle overflows the counted ${this.quads} quads / ${this.tris} tris`)
    const P = this.pos, I = this.idx
    P[p] = ax; P[p + 1] = ay; P[p + 2] = az
    P[p + 3] = bx; P[p + 4] = by; P[p + 5] = bz
    P[p + 6] = cx; P[p + 7] = cy; P[p + 8] = cz
    I[t] = v; I[t + 1] = v + 1; I[t + 2] = v + 2
    this.v = v + 3; this.i = t + 3
  }
  top(x0: number, x1: number, y: number, z0: number, z1: number, u0: number, v0: number, u1: number, v1: number) {
    this.quad(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, u0, v0, u0, v1, u1, v1, u1, v0)
  }
  wallX(x: number, z0: number, z1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing < 0) this.quad(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0)
    else this.quad(x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1)
  }
  wallZ(z: number, x0: number, x1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing > 0) this.quad(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
    else this.quad(x0, y0, z, x0, y1, z, x1, y1, z, x1, y0, z)
  }
}

/**
 * `columns` from src/core/relief.ts with the per-cell `s.bottom(...)` replaced by one triangle fan
 * over the tile's own perimeter, apex at the centre of the base.
 *
 * Closedness argument (checked numerically by the harness, not assumed): the boundary walls' lowest
 * segment contributes one y=0 edge per boundary cell, running −x along z=0, −z at x=W, +x along z=H
 * and +z at x=0. The fan's perimeter is walked in exactly the opposite sense, so every boundary edge
 * still appears once forward and once backward. Every fan spoke centre→P is shared by two adjacent
 * fan triangles with opposite orientation. The apex is strictly interior, so no triangle is
 * degenerate, and the covered region and its orientation are unchanged, so the volume is unchanged.
 */
export function columnsFanBottom(prep: Prepared, p: ReliefParams): ColumnGeometry {
  const { plateaus, hMin, hMax, plateauCount } = prep
  const { width: w, height: h } = prep.raster
  const c = p.cellMM
  const levelY = (k: number) => (k === 0 ? 0 : p.baseMM + (k - 1) * p.plateMM)
  const level = (i: number, j: number) => plateaus[i * w + j]! + 1

  let quads = 0, volumeMM3 = 0
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const L = level(i, j)
      const LE = j + 1 < w ? level(i, j + 1) : 0
      const LS = i + 1 < h ? level(i + 1, j) : 0
      quads += 1 + Math.abs(L - LE) + Math.abs(L - LS) + (j === 0 ? L : 0) + (i === 0 ? L : 0)
      volumeMM3 += c * c * levelY(L)
    }
  }
  const perimeter = 2 * w + 2 * h
  const s = new MixedSink(quads, perimeter)

  const wallX = (x: number, z0: number, z1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallX(x, z0, z1, levelY(k), levelY(k + 1), facing)
  }
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallZ(z, x0, x1, levelY(k), levelY(k + 1), facing)
  }
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      const L = level(i, j)
      s.top(x0, x1, levelY(L), z0, z1, j / w, 1 - i / h, (j + 1) / w, 1 - (i + 1) / h)
      const LE = j + 1 < w ? level(i, j + 1) : 0
      if (LE !== L) wallX(x1, z0, z1, Math.min(L, LE), Math.max(L, LE), L > LE ? 1 : -1)
      const LS = i + 1 < h ? level(i + 1, j) : 0
      if (LS !== L) wallZ(z1, x0, x1, Math.min(L, LS), Math.max(L, LS), L > LS ? 1 : -1)
      if (j === 0) wallX(0, z0, z1, 0, L, -1)
      if (i === 0) wallZ(0, x0, x1, 0, L, -1)
    }
  }

  // Perimeter in the same rotational sense the per-cell bottom quads used: +x at z=0, +z at x=W,
  // −x at z=H, −z at x=0. Apex at the centre of the base.
  const W = w * c, H = h * c
  const px = new Float64Array(perimeter), pz = new Float64Array(perimeter)
  let n = 0
  for (let j = 0; j < w; j++) { px[n] = j * c; pz[n] = 0; n++ }
  for (let i = 0; i < h; i++) { px[n] = W; pz[n] = i * c; n++ }
  for (let j = w; j > 0; j--) { px[n] = j * c; pz[n] = H; n++ }
  for (let i = h; i > 0; i--) { px[n] = 0; pz[n] = i * c; n++ }
  const cx = W / 2, cz = H / 2
  for (let k = 0; k < perimeter; k++) {
    const m = (k + 1) % perimeter
    s.tri(cx, 0, cz, px[k]!, 0, pz[k]!, px[m]!, 0, pz[m]!)
  }

  if (s.faces !== s.idx.length) throw new Error(`columnsFanBottom: counted ${s.idx.length / 3} triangles, emitted ${s.faces / 3}`)
  return { positions: s.pos, indices: s.idx, uvs: s.uv, plateauCount, hMin, hMax, volumeMM3 }
}

// ── Variant 6: the defensive slice in export/zip.ts:19 ──────────────────────────────────────────

/** True when fflate's reply already owns its whole buffer, i.e. the slice at zip.ts:19 is a pure copy. */
export function zipSliceIsRedundant(entries: ZipEntry[]): boolean {
  const files = Object.fromEntries(entries.map((e) => [e.name, new Uint8Array(e.data)]))
  const z = zipSync(files, { level: 0 })
  return z.byteOffset === 0 && z.byteLength === z.buffer.byteLength
}

/** `zipStls` that copies only when fflate actually hands back a view into a larger buffer. */
export function zipStlsNoSlice(entries: ZipEntry[]): ArrayBuffer {
  if (entries.length === 0) throw new Error('zipStls: nothing to zip')
  const names = new Set<string>()
  for (const e of entries) {
    if (names.has(e.name)) throw new Error(`zipStls: duplicate entry name ${e.name}`)
    names.add(e.name)
  }
  const files = Object.fromEntries(entries.map((e) => [e.name, new Uint8Array(e.data)]))
  const z = zipSync(files, { level: 0 })
  return (z.byteOffset === 0 && z.byteLength === z.buffer.byteLength
    ? z.buffer
    : z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength)) as ArrayBuffer
}

// ── Variant 3: the affine UV map that `Texture.matrix` would apply on the GPU ────────────────────

/** Six affine coefficients mapping uv in [0,1]² to mosaic texels: x = a·u + b·v + c, y = d·u + e·v + f. */
export type UvAffine = { a: number; b: number; c: number; d: number; e: number; f: number }

type MosaicRef = { width: number; height: number; x0: number; y0: number; z: number }

/** The exact per-texel map `resampleRgba` computes, for one uv point. */
function exactTexel(m: MosaicRef, region: Region, u: number, v: number): { x: number; y: number } {
  const sizeM = region.sizeKm * 1000
  const theta = (region.rotationDeg * Math.PI) / 180
  const cos = Math.cos(theta), sin = Math.sin(theta)
  const north = sizeM * (v - 0.5)
  const east = sizeM * (u - 0.5)
  const p = metersToLonLat(region.lat, region.lon, east * cos - north * sin, east * sin + north * cos)
  const t = lonLatToTile(p.lon, p.lat, m.z)
  return { x: (t.x - m.x0) * 256, y: (t.y - m.y0) * 256 }
}

/**
 * Three exact evaluations pin the affine map — the same three degrees of freedom
 * `Texture.matrix` gets from center/rotation/repeat/offset. Cheap enough to redo per rotation step.
 */
export function uvAffine(m: MosaicRef, region: Region): UvAffine {
  const o = exactTexel(m, region, 0, 0)
  const eu = exactTexel(m, region, 1, 0)
  const ev = exactTexel(m, region, 0, 1)
  return { a: eu.x - o.x, b: ev.x - o.x, c: o.x, d: eu.y - o.y, e: ev.y - o.y, f: o.y }
}

/**
 * Same three degrees of freedom, but anchored at the region centre with central differences instead of
 * at the (0,0) corner — the natural fit when the matrix is expressed as center/rotation/repeat/offset.
 * A centred fit halves the worst-case residual of a corner fit for a smooth non-linearity.
 */
export function uvAffineCentred(m: MosaicRef, region: Region): UvAffine {
  const mid = exactTexel(m, region, 0.5, 0.5)
  const ue = exactTexel(m, region, 1, 0.5), uw = exactTexel(m, region, 0, 0.5)
  const vn = exactTexel(m, region, 0.5, 1), vs = exactTexel(m, region, 0.5, 0)
  const a = ue.x - uw.x, b = vn.x - vs.x, d = ue.y - uw.y, e = vn.y - vs.y
  return { a, b, c: mid.x - (a + b) / 2, d, e, f: mid.y - (d + e) / 2 }
}

/** Largest disagreement, in mosaic texels, between the affine map and the exact one over a k×k grid. */
export function affineMaxTexelError(m: MosaicRef, region: Region, k: number, fit = uvAffine): number {
  const A = fit(m, region)
  let worst = 0
  for (let i = 0; i < k; i++) {
    const v = i / (k - 1)
    for (let j = 0; j < k; j++) {
      const u = j / (k - 1)
      const e = exactTexel(m, region, u, v)
      const dx = A.a * u + A.b * v + A.c - e.x
      const dy = A.d * u + A.e * v + A.f - e.y
      const d = Math.hypot(dx, dy)
      if (d > worst) worst = d
    }
  }
  return worst
}
