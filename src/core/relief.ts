import { gaussianBlur } from './smooth'
import type { Raster, ReliefGeometry, ReliefParams } from './types'

export function quantise(r: Raster, stepM: number) {
  if (r.data.length === 0) throw new Error(`quantise: empty raster (${r.width}×${r.height}), nothing to quantise`)
  let hMin = Infinity, hMax = -Infinity
  for (const v of r.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  const plateaus = new Uint16Array(r.data.length)
  for (let i = 0; i < r.data.length; i++) plateaus[i] = Math.floor((r.data[i]! - hMin) / stepM)
  return { plateaus, hMin, hMax, plateauCount: Math.floor((hMax - hMin) / stepM) + 1 }
}

/** Growable geometry sink; every quad gets four fresh vertices. */
class Sink {
  pos: number[] = []
  uv: number[] = []
  idx: number[] = []
  /** Push a quad a→b→c→d, flipping if its normal does not point along `want`. */
  quad(a: number[], b: number[], c: number[], d: number[], want: [number, number, number], uvs?: number[][]) {
    const nx = (b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!)
    const ny = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!)
    const nz = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)
    const flip = nx * want[0] + ny * want[1] + nz * want[2] < 0
    const order = flip ? [a, d, c, b] : [a, b, c, d]
    const uvo = uvs ? (flip ? [uvs[0]!, uvs[3]!, uvs[2]!, uvs[1]!] : uvs) : [[0, 0], [0, 0], [0, 0], [0, 0]]
    const base = this.pos.length / 3
    for (let k = 0; k < 4; k++) { this.pos.push(...order[k]!); this.uv.push(...uvo[k]!) }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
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
 * (from level 0). No two faces share vertices, so the result is flat-shaded.
 */
export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const r = p.smoothSigma > 0 ? gaussianBlur(input, p.smoothSigma) : input
  const { plateaus, hMin, hMax, plateauCount } = quantise(r, p.stepM)
  const { width: w, height: h } = r
  const c = p.cellMM
  /** Height of plate level k: 0 → base plane, 1 → top of the base, k → top of plateau k−1. */
  const levelY = (k: number) => (k === 0 ? 0 : p.baseMM + (k - 1) * p.plateMM)
  const level = (i: number, j: number) => plateaus[i * w + j]! + 1
  const s = new Sink()

  /** Wall in the X=x plane between z0..z1, from level a up to level b, one quad per level. */
  const wallX = (x: number, z0: number, z1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.quad([x, levelY(k), z0], [x, levelY(k), z1], [x, levelY(k + 1), z1], [x, levelY(k + 1), z0], [facing, 0, 0])
  }
  /** Wall in the Z=z plane between x0..x1, from level a up to level b, one quad per level. */
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.quad([x0, levelY(k), z], [x1, levelY(k), z], [x1, levelY(k + 1), z], [x0, levelY(k + 1), z], [0, 0, facing])
  }

  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      const L = level(i, j), y = levelY(L)
      s.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [0, 1, 0],
        [[j / w, 1 - i / h], [j / w, 1 - (i + 1) / h], [(j + 1) / w, 1 - (i + 1) / h], [(j + 1) / w, 1 - i / h]])
      s.quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, -1, 0])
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

  return {
    positions: new Float32Array(s.pos), indices: new Uint32Array(s.idx), uvs: new Float32Array(s.uv),
    plateauCount, hMin, hMax,
  }
}
