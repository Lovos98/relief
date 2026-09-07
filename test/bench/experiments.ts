import { toStl } from '../../src/core/export/stl'
import { zipStls, type ZipEntry } from '../../src/core/export/zip'
import { contourSegments } from '../../src/core/contours'
import { columns, prepare, quantise } from '../../src/core/relief'
import { gaussianBlur } from '../../src/core/smooth'
import { cropPrepared, tileSuffix } from '../../src/core/tiling'
import type { ColumnGeometry, Prepared, Raster, ReliefParams } from '../../src/core/types'
import { isClosed, parseStl, signedVolume } from '../stl-utils'
import { hills, type Size } from './fixtures'
import { measureMany, type Stat } from './measure'
import { columnsFanBottom, zipStlsNoSlice } from './variants'

export type ColumnsFn = (prep: Prepared, p: ReliefParams) => ColumnGeometry
export type ZipFn = (entries: ZipEntry[]) => ArrayBuffer

export const COLUMN_VARIANTS: { name: string; fn: ColumnsFn }[] = [
  { name: 'baseline', fn: columns },
  { name: 'fan-bottom', fn: columnsFanBottom },
]

/** Above this many triangles the string-keyed edge map in `isClosed` costs more memory than the run is worth. */
const CLOSEDNESS_LIMIT = 2_000_000

export type Verdict = {
  triangles: number
  closed: string
  bytes: number
  analyticVolumeMM3: number
  meshVolumeMM3: number
  stlVolumeMM3: number | null
  /** |mesh − analytic| / analytic and |mesh − baseline mesh| / baseline. */
  relAnalytic: number
  relBaseline: number
  /** Same volume integrated about a point below the base — the only check that sees the bottom face. */
  relShifted: number
  ok: boolean
}

export const TOLERANCE = 1e-6

export const geometryBytes = (g: ColumnGeometry) => g.positions.byteLength + g.uvs.byteLength + g.indices.byteLength

/**
 * Signed volume about a point `dy` below the base instead of about the origin.
 *
 * `signedVolume` in test/stl-utils.ts integrates about (0,0,0), and every bottom face lies in the
 * y = 0 plane through that point, so its scalar triple products are identically zero: the volume
 * check cannot see the bottom face at all. That is precisely the face the fan variant replaces.
 * Translating the mesh makes those terms non-zero; for a closed surface the result is unchanged, so
 * requiring both origins to agree with the analytic column sum is a real test of the new bottom.
 */
export function volumeBelowBase(positions: Float32Array, indices: Uint32Array, dy = 1): number {
  let v = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3
    const ax = positions[a]!, ay = positions[a + 1]! + dy, az = positions[a + 2]!
    const bx = positions[b]!, by = positions[b + 1]! + dy, bz = positions[b + 2]!
    const cx = positions[c]!, cy = positions[c + 1]! + dy, cz = positions[c + 2]!
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}

/**
 * A variant is a candidate only if it is closed, has the volume the raster implies, and survives an
 * STL round trip. Volumes are compared relative to the analytic Σ column volumes — the number the
 * weight estimate in the UI already uses — at `TOLERANCE`, which is three orders of magnitude above
 * float32 round-off on a 1e8 mm³ sum and still far below any real face being wrong.
 */
export function verify(g: ColumnGeometry, baselineMeshVolume: number | null, withStl: boolean): Verdict {
  const triangles = g.indices.length / 3
  const meshVolumeMM3 = signedVolume(g.positions, g.indices)
  const closed = triangles <= CLOSEDNESS_LIMIT
    ? (isClosed(g.positions, g.indices) ? 'closed' : 'NOT CLOSED')
    : `not run (${(triangles / 1e6).toFixed(1)} M tris)`
  let stlVolumeMM3: number | null = null
  if (withStl) {
    const parsed = parseStl(toStl(g, 'bench'))
    if (parsed.count !== triangles) throw new Error(`STL round trip: ${parsed.count} triangles, expected ${triangles}`)
    stlVolumeMM3 = signedVolume(parsed.positions, parsed.indices)
  }
  const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b)
  const relAnalytic = rel(meshVolumeMM3, g.volumeMM3)
  const relBaseline = baselineMeshVolume === null ? 0 : rel(meshVolumeMM3, baselineMeshVolume)
  const relStl = stlVolumeMM3 === null ? 0 : rel(stlVolumeMM3, meshVolumeMM3)
  const relShifted = rel(volumeBelowBase(g.positions, g.indices), g.volumeMM3)
  return {
    triangles, closed, bytes: geometryBytes(g),
    analyticVolumeMM3: g.volumeMM3, meshVolumeMM3, stlVolumeMM3, relAnalytic, relBaseline, relShifted,
    ok: closed !== 'NOT CLOSED' && relAnalytic < TOLERANCE && relBaseline < TOLERANCE
      && relStl < TOLERANCE && relShifted < TOLERANCE,
  }
}

// ── Build path ──────────────────────────────────────────────────────────────────────────────────

export type BuildResult = { stat: Stat; verdict: Verdict; contourBytes: number }

/**
 * `buildRelief` with the column generator swapped: prepare → columns → contours, exactly handle.ts's
 * build. Every variant is sampled interleaved with the others, so a load spike hits them all equally.
 */
export function benchBuilds(size: Size, runs: number, warmup: number, withStl: boolean): BuildResult[] {
  const raster = hills(size.gridN)
  const results = measureMany(COLUMN_VARIANTS.map((v) => ({
    name: v.name,
    fn: () => {
      const prep = prepare(raster, size.params)
      return { ...v.fn(prep, size.params), contours: contourSegments(prep, size.params) }
    },
  })), runs, warmup)
  let baselineMeshVolume: number | null = null
  return results.map((r) => {
    const verdict = verify(r.last, baselineMeshVolume, withStl)
    baselineMeshVolume ??= verdict.meshVolumeMM3
    return { stat: r.stat, verdict, contourBytes: r.last.contours.byteLength }
  })
}

/** Where the build's milliseconds actually go, so a variant that targets the wrong stage is visible. */
export function benchBuildStages(size: Size, runs: number, warmup: number): Stat[] {
  const raster = hills(size.gridN)
  const blurred = gaussianBlur(raster, size.params.smoothSigma)
  const prep = prepare(raster, size.params)
  return measureMany<unknown>([
    { name: 'gaussianBlur', fn: () => gaussianBlur(raster, size.params.smoothSigma) },
    { name: 'quantise', fn: () => quantise(blurred, size.params.stepM) },
    { name: 'columns', fn: () => columns(prep, size.params) },
    { name: 'columnsFanBottom', fn: () => columnsFanBottom(prep, size.params) },
    { name: 'contourSegments', fn: () => contourSegments(prep, size.params) },
  ], runs, warmup).map((r) => r.stat)
}

// ── Export path ─────────────────────────────────────────────────────────────────────────────────

export type ExportResult = { stat: Stat; bytes: number; entries: number; triangles: number }

/**
 * handle.ts's export branch with the column generator and the zip step swapped. Kept as a copy
 * rather than a parameter on `handle`, because adding that parameter is itself a change under test.
 */
export function exportOnce(size: Size, raster: Raster, cols: ColumnsFn, zip: ZipFn): { file: ArrayBuffer; entries: number; triangles: number } {
  const prep = prepare(raster, size.params)
  const total = size.plan.cols * size.plan.rows
  const entries: ZipEntry[] = []
  let triangles = 0
  for (let row = 0; row < size.plan.rows; row++) {
    for (let col = 0; col < size.plan.cols; col++) {
      const suffix = tileSuffix(size.plan, { col, row })
      const name = suffix ? `bench-${suffix}` : 'bench'
      const tile = total === 1 ? prep : cropPrepared(prep, size.plan, { col, row })
      const g = cols(tile, size.params)
      triangles += g.indices.length / 3
      entries.push({ name: `${name}.stl`, data: toStl(g, name) })
    }
  }
  const file = total === 1 ? entries[0]!.data : zip(entries)
  return { file, entries: entries.length, triangles }
}

export function benchExports(size: Size, runs: number, warmup: number): ExportResult[] {
  const raster = hills(size.gridN)
  return measureMany(EXPORT_VARIANTS.map((v) => ({
    name: v.label, fn: () => exportOnce(size, raster, v.cols, v.zip),
  })), runs, warmup).map((r) => ({ stat: r.stat, bytes: r.last.file.byteLength, entries: r.last.entries, triangles: r.last.triangles }))
}

export const EXPORT_VARIANTS: { label: string; cols: ColumnsFn; zip: ZipFn }[] = [
  { label: 'baseline', cols: columns, zip: zipStls },
  { label: 'no-zip-slice', cols: columns, zip: zipStlsNoSlice },
  { label: 'fan-bottom', cols: columnsFanBottom, zip: zipStls },
  { label: 'fan-bottom + no-zip-slice', cols: columnsFanBottom, zip: zipStlsNoSlice },
]

/** One buffer holding all the entry bytes back to back — the floor any archive format has to pay. */
function concatEntries(entries: ZipEntry[]): ArrayBuffer {
  const total = entries.reduce((a, e) => a + e.data.byteLength, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const e of entries) { out.set(new Uint8Array(e.data), o); o += e.data.byteLength }
  return out.buffer
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c
  }
  return t
})()

/**
 * One CRC-32 pass over the same bytes. Every zip entry needs one whatever writes the archive, so this
 * is the floor a hand-rolled stored-zip writer would still pay — it says whether replacing fflate
 * could help at all.
 */
function crc32Pass(entries: ZipEntry[]): number {
  let c = -1
  for (const e of entries) {
    const b = new Uint8Array(e.data)
    for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8)
  }
  return (c ^ -1) >>> 0
}

/** Where the export's milliseconds go. The last rows separate fflate's own work from the floor. */
export function benchExportStages(size: Size, runs: number, warmup: number): Stat[] {
  const raster = hills(size.gridN)
  const prep = prepare(raster, size.params)
  const total = size.plan.cols * size.plan.rows
  const tiles: Prepared[] = []
  for (let row = 0; row < size.plan.rows; row++) {
    for (let col = 0; col < size.plan.cols; col++) tiles.push(total === 1 ? prep : cropPrepared(prep, size.plan, { col, row }))
  }
  const entries: ZipEntry[] = tiles.map((t, i) => ({ name: `t${i}.stl`, data: toStl(columns(t, size.params), `t${i}`) }))
  const geoms = tiles.map((t) => columns(t, size.params))
  return measureMany<unknown>([
    { name: 'prepare (blur + quantise, once)', fn: () => prepare(raster, size.params) },
    { name: 'cropPrepared x tiles', fn: () => tiles.map((_, i) => cropPrepared(prep, size.plan, { col: i % size.plan.cols, row: (i / size.plan.cols) | 0 })) },
    { name: 'columns x tiles', fn: () => tiles.map((t) => columns(t, size.params)) },
    { name: 'toStl x tiles', fn: () => geoms.map((g, i) => toStl(g, `t${i}`)) },
    { name: 'zipStls (fflate level 0 + the slice)', fn: () => zipStls(entries) },
    { name: 'zipStlsNoSlice (fflate level 0)', fn: () => zipStlsNoSlice(entries) },
    { name: 'raw concat of the same bytes (memcpy floor)', fn: () => concatEntries(entries) },
    { name: 'one CRC-32 pass over the same bytes (zip floor)', fn: () => crc32Pass(entries) },
  ], runs, warmup).map((r) => r.stat)
}

/** Per-tile verdicts for the export path: a fan over a cropped tile is where an off-by-one would show. */
export function verifyExportTiles(size: Size, fn: ColumnsFn, baseline: ColumnsFn): Verdict[] {
  const prep = prepare(hills(size.gridN), size.params)
  const total = size.plan.cols * size.plan.rows
  const out: Verdict[] = []
  for (let row = 0; row < size.plan.rows; row++) {
    for (let col = 0; col < size.plan.cols; col++) {
      const tile = total === 1 ? prep : cropPrepared(prep, size.plan, { col, row })
      const g0 = baseline(tile, size.params)
      out.push(verify(fn(tile, size.params), signedVolume(g0.positions, g0.indices), true))
    }
  }
  return out
}

/** Correctness only, no timing — the gate that disqualifies a variant before it is ever measured. */
export function verifyOnly(size: Size, withStl: boolean): { name: string; verdict: Verdict }[] {
  const raster = hills(size.gridN)
  let baselineMeshVolume: number | null = null
  return COLUMN_VARIANTS.map((v) => {
    const prep = prepare(raster, size.params)
    const verdict = verify(v.fn(prep, size.params), baselineMeshVolume, withStl)
    baselineMeshVolume ??= verdict.meshVolumeMM3
    return { name: v.name, verdict }
  })
}
