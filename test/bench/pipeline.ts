import { loadavg } from 'node:os'
import { regionTiles } from '../../src/core/geo'
import { columns, prepare } from '../../src/core/relief'
import { contourSegments } from '../../src/core/contours'
import { DEFAULTS } from '../../src/core/settings'
import { toStl } from '../../src/core/export/stl'
import type { Region } from '../../src/core/types'
import { benchBoundary, benchBuildSplit, benchExportSplit, Pool, stepperRun } from './boundary'
import { benchBuilds, benchBuildStages, benchExports, benchExportStages, COLUMN_VARIANTS, EXPORT_VARIANTS, TOLERANCE, verifyExportTiles, verifyOnly, type Verdict } from './experiments'
import { A3, CLIFF, hills, SIZES, SMALL, type Size } from './fixtures'
import { mb, measure, ms, spread, table } from './measure'
import { affineMaxTexelError, columnsFanBottom, uvAffine, uvAffineCentred, zipSliceIsRedundant } from './variants'

/** The harness is a reporting tool: stdout is its product, so this is the one place a bare log belongs. */
const say = (s = '') => process.stdout.write(`${s}\n`)
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ')
function heading(title: string) {
  say()
  say(`## ${title}`)
  say(`_load average at start: ${load()}_`)
  say()
}

/** Runs and warm-ups per size: the cliff allocates ~0.9 GB per build, so it gets fewer of both. */
const REPS: Record<string, { runs: number; warmup: number; exportRuns: number; exportWarmup: number }> = {
  a3: { runs: 9, warmup: 3, exportRuns: 5, exportWarmup: 2 },
  cliff: { runs: 5, warmup: 1, exportRuns: 3, exportWarmup: 1 },
}
const reps = (s: Size) => REPS[s.key] ?? REPS.a3!

/** `pnpm bench:pipeline build a3` runs one phase at one size; no filter means every size. */
let sizeFilter: string[] = []
const sizes = () => SIZES.filter((s) => sizeFilter.length === 0 || sizeFilter.includes(s.key))

const verdictCell = (v: Verdict) =>
  `${v.ok ? 'PASS' : 'FAIL'} · ${v.closed} · vol ${v.relAnalytic.toExponential(1)} vs analytic, ${v.relBaseline.toExponential(1)} vs baseline, ${v.relShifted.toExponential(1)} off-plane`

// ── build ───────────────────────────────────────────────────────────────────────────────────────

function phaseBuild() {
  heading('Build path — `buildRelief` (prepare → columns → contours)')
  for (const size of sizes()) {
    const r = reps(size)
    const withStl = size.key === 'a3'
    say(`### ${size.label} — gridN ${size.gridN}, cell ${size.params.cellMM} mm`)
    say()
    const results = benchBuilds(size, r.runs, r.warmup, withStl)
    const baselineMs = results[0]!.stat.medianMs
    const rows = results.map((res, i) => [
      COLUMN_VARIANTS[i]!.name,
      spread(res.stat),
      `${(res.stat.medianMs / baselineMs * 100).toFixed(0)}%`,
      mb(res.stat.peakBytes),
      mb(res.verdict.bytes + res.contourBytes),
      res.verdict.triangles.toLocaleString('en-US'),
      verdictCell(res.verdict),
    ])
    say(table(['variant', 'median ms (p25–p75, n)', 'vs base', 'peak Δbuffers', 'geometry bytes', 'triangles', 'correctness'], rows))
    say()
    say('Stage breakdown:')
    say()
    say(table(['stage', 'median ms (p25–p75, n)', 'peak Δbuffers'],
      benchBuildStages(size, r.runs, r.warmup).map((s) => [s.name, spread(s), mb(s.peakBytes)])))
    say()
  }
  say('Closedness is also checked on a small grid where the O(edges) string map is cheap:')
  say()
  say(table(['case', 'triangles', 'correctness'], benchBuilds(SMALL, 3, 1, true).map((res, i) =>
    [`${SMALL.label} / ${COLUMN_VARIANTS[i]!.name}`, res.verdict.triangles.toLocaleString('en-US'), verdictCell(res.verdict)])))
}

// ── export ──────────────────────────────────────────────────────────────────────────────────────

function phaseExport() {
  heading('Export path — prepare once, crop + columns + toStl per tile, then zip')
  for (const size of sizes()) {
    const r = reps(size)
    say(`### ${size.label} — ${size.plan.cols}x${size.plan.rows} tiles`)
    say()
    const results = benchExports(size, r.exportRuns, r.exportWarmup)
    const baselineMs = results[0]!.stat.medianMs, baselineBytes = results[0]!.bytes
    const rows = results.map((res, i) => [
      EXPORT_VARIANTS[i]!.label, spread(res.stat), `${(res.stat.medianMs / baselineMs * 100).toFixed(0)}%`,
      mb(res.stat.peakBytes), mb(res.bytes), `${(res.bytes / baselineBytes * 100).toFixed(0)}%`,
      res.triangles.toLocaleString('en-US'),
    ])
    say(table(['variant', 'median ms (p25–p75, n)', 'vs base', 'peak Δbuffers', 'archive bytes', 'vs base', 'triangles'], rows))
    say()
    say('Stage breakdown (baseline generator):')
    say()
    say(table(['stage', 'median ms (p25–p75, n)', 'peak Δbuffers'],
      benchExportStages(size, r.exportRuns, r.exportWarmup).map((st) => [st.name, spread(st), mb(st.peakBytes)])))
    say()
    if (size.key === 'a3') {
      say('Per-tile correctness of the fan generator on the cropped tiles the export actually writes:')
      say()
      say(table(['tile', 'triangles', 'correctness'],
        verifyExportTiles(size, columnsFanBottom, columns).map((v, i) => [`tile ${i + 1}`, v.triangles.toLocaleString('en-US'), verdictCell(v)])))
      say()
    }
  }
  // The claim under test at export/zip.ts:19.
  const raster = hills(A3.gridN)
  const prep = prepare(raster, A3.params)
  const entry = { name: 'a.stl', data: toStl(columns(prep, A3.params), 'a') }
  say(`fflate \`zipSync\` returns a view that already owns its whole buffer: **${zipSliceIsRedundant([entry])}** — so the slice at \`src/core/export/zip.ts:19\` is a pure copy.`)
}

// ── texture ─────────────────────────────────────────────────────────────────────────────────────

type TextureModule = {
  resampleRgba: (m: { data: Uint8ClampedArray; width: number; height: number; x0: number; y0: number; z: number }, region: Region, n: number) => Uint8ClampedArray
  textureZoom: (region: Region, maxTiles?: number, zMax?: number) => number
}

async function phaseTexture() {
  heading('Texture rotation — `resampleRgba` on the main thread vs an affine `Texture.matrix`')
  const spec = '../../src/core/texture'
  const mod: TextureModule | null = await import(spec).then((m) => m as TextureModule).catch(() => null)
  if (!mod) {
    say('`src/core/texture.ts` is not on this branch (it lives on `feat/plan2b-navigate`); phase skipped.')
    say('Copy the file in and re-run to reproduce the numbers in the report.')
    return
  }
  const region: Region = DEFAULTS.region
  const z = mod.textureZoom(region)
  const t = regionTiles({ ...region, rotationDeg: 45 }, z)
  const width = (t.x1 - t.x0 + 1) * 256, height = (t.y1 - t.y0 + 1) * 256
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i++) data[i] = i & 0xff
  const mosaic = { data, width, height, x0: t.x0, y0: t.y0, z }
  const n = 1024

  const cpu = measure('resampleRgba', () => mod.resampleRgba(mosaic, { ...region, rotationDeg: 12 }, n), 9, 3)
  const gpu = measure('uvAffine', () => uvAffine(mosaic, { ...region, rotationDeg: 12 }), 9, 3)
  say(table(['step', 'median ms (p25–p75, n)', 'peak Δbuffers', 'output bytes'], [
    ['resampleRgba (per rotation step, main thread)', spread(cpu.stat), mb(cpu.stat.peakBytes), mb(cpu.last.byteLength)],
    ['uvAffine (per rotation step, would replace it)', spread(gpu.stat), mb(gpu.stat.peakBytes), '0.0 MB'],
  ]))
  say()
  say(`OSM mosaic at the default region: z${z}, ${width}x${height} px (${mb(data.byteLength)}).`)
  say()
  const wide: Region = { ...region, sizeKm: 25 }
  const zw = mod.textureZoom(wide)
  const tw = regionTiles({ ...wide, rotationDeg: 45 }, zw)
  const wideMosaic = { data, width: (tw.x1 - tw.x0 + 1) * 256, height: (tw.y1 - tw.y0 + 1) * 256, x0: tw.x0, y0: tw.y0, z: zw }
  const cases: [string, typeof mosaic, Region][] = [
    ...[0, 12, 45, 90, 180].map((deg) => [`8 km z${z}, ${deg}°`, mosaic, { ...region, rotationDeg: deg }] as [string, typeof mosaic, Region]),
    [`25 km z${zw}, 0°`, wideMosaic, { ...wide, rotationDeg: 0 }],
    [`25 km z${zw}, 45°`, wideMosaic, { ...wide, rotationDeg: 45 }],
  ]
  say('Accuracy of the affine substitute — max disagreement with the exact per-texel map over a 129x129 uv grid:')
  say()
  say(table(['case', 'corner fit (texels)', 'centred fit (texels)'], cases.map(([name, mo, re]) => [
    name,
    affineMaxTexelError(mo, re, 129, uvAffine).toFixed(4),
    affineMaxTexelError(mo, re, 129, uvAffineCentred).toFixed(4),
  ])))
}

// ── coalesce ────────────────────────────────────────────────────────────────────────────────────

/** Held-stepper schedules: values arriving faster than, around, and slower than one build. */
const STEPPERS: { size: Size; steps: number; intervalMs: number }[] = [
  { size: A3, steps: 10, intervalMs: 16 },
  { size: A3, steps: 10, intervalMs: 50 },
  { size: CLIFF, steps: 5, intervalMs: 50 },
]

async function phaseCoalesce() {
  heading('Build coalescing — a held stepper against one real worker')
  const pool = await Pool.open(1)
  const rows: string[][] = []
  for (const s of STEPPERS) {
    if (!sizes().includes(s.size)) continue
    for (const coalesce of [false, true]) {
      const r = await stepperRun(pool, s.size, coalesce, s.steps, s.intervalMs)
      rows.push([
        `${s.size.label}, ${s.steps} values ${s.intervalMs} ms apart`,
        coalesce ? 'coalesced (1 pending)' : 'as shipped (FIFO)',
        String(r.builds), ms(r.totalMs), ms(r.latencyMs), mb(r.bytes),
      ])
    }
  }
  await pool.close()
  say(table(['schedule', 'queue policy', 'builds run', 'total ms', 'ms from last input to final geometry', 'bytes crossing the boundary'], rows))
}

// ── boundary ────────────────────────────────────────────────────────────────────────────────────

async function phaseBoundary() {
  heading('Worker boundary — structured clone vs transfer, both directions')
  say('`SharedArrayBuffer` is not a candidate: the app ships no `Cross-Origin-Opener-Policy` /')
  say('`Cross-Origin-Embedder-Policy` headers (none in `vite.config.ts`, `index.html` or any host')
  say('config), so `crossOriginIsolated` is false and the constructor is unavailable in the browser.')
  say()
  for (const size of sizes()) {
    const r = reps(size)
    const raster = hills(size.gridN)
    const prep = prepare(raster, size.params)
    const g = columns(prep, size.params)
    const contours = contourSegments(prep, size.params)
    say(`### ${size.label}`)
    say()
    const dirs = await benchBoundary(size, g, contours, r.exportRuns, r.exportWarmup)
    say(table(['direction', 'payload', 'postMessage (serialise) ms', 'delivered after ms'],
      dirs.map((d) => [d.name, mb(d.bytes), spread(d.serialiseMs), spread(d.deliverMs)])))
    say()
  }
}

// ── split ───────────────────────────────────────────────────────────────────────────────────────

async function phaseSplit() {
  heading('Does splitting across workers help?')
  say('Build split: horizontal bands of one shared `Prepared`, merged back into one buffer set.')
  say('Not geometrically equal to a single build — the band seams gain interior walls — so this is')
  say('an upper bound on the parallel win, measured against the same work on one worker.')
  say()
  for (const size of sizes()) {
    const r = reps(size)
    const rows: string[][] = []
    for (const k of [1, 2, 4]) {
      const res = await benchBuildSplit(size, k, r.exportRuns, r.exportWarmup)
      rows.push([size.label, String(k), spread(res.stat), ms(res.mergeMs), res.triangles.toLocaleString('en-US')])
    }
    say(table(['size', 'workers', 'median ms (p25–p75, n)', 'of which merge', 'triangles'], rows))
    say()
  }
  say('Export split: the tiles are already independent, so this split is exact.')
  say()
  const rows: string[][] = []
  for (const size of sizes()) {
    const r = reps(size)
    for (const k of [1, 2, 4]) {
      const res = await benchExportSplit(size, k, r.exportRuns, r.exportWarmup)
      rows.push([size.label, String(k), spread(res.stat), ms(res.mergeMs)])
    }
  }
  say(table(['size', 'workers', 'median ms (p25–p75, n)', 'of which zip'], rows))
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────────

/** Load-insensitive: pass/fail only, safe to run on a busy machine. */
function phaseVerify() {
  heading('Correctness gate — no timing, safe under any load')
  const rows: string[][] = []
  for (const size of [SMALL, ...sizes()]) {
    const withStl = size.gridN <= 1000
    for (const { name, verdict } of verifyOnly(size, withStl)) {
      rows.push([
        size.label, name, verdict.triangles.toLocaleString('en-US'), verdict.closed,
        verdict.analyticVolumeMM3.toExponential(6),
        verdict.relAnalytic.toExponential(1),
        verdict.relBaseline.toExponential(1),
        verdict.relShifted.toExponential(1),
        verdict.stlVolumeMM3 === null ? 'skipped' : verdict.stlVolumeMM3.toExponential(6),
        verdict.ok ? 'PASS' : 'FAIL',
      ])
    }
  }
  say(table(['size', 'variant', 'triangles', 'closed', 'analytic volume mm3', 'mesh vs analytic', 'mesh vs baseline', 'off-plane origin', 'STL volume mm3', 'verdict'], rows))
  say()
  say('Export tiles (the cropped sub-rasters the export actually writes), A3:')
  say()
  say(table(['tile', 'triangles', 'correctness'],
    verifyExportTiles(A3, columnsFanBottom, columns).map((v, i) => [`tile ${i + 1}`, v.triangles.toLocaleString('en-US'), verdictCell(v)])))
}

const PHASES: Record<string, () => void | Promise<void>> = {
  verify: phaseVerify,
  build: phaseBuild,
  export: phaseExport,
  texture: phaseTexture,
  coalesce: phaseCoalesce,
  boundary: phaseBoundary,
  split: phaseSplit,
}

export async function main(argv: string[]) {
  sizeFilter = argv.filter((a) => SIZES.some((s) => s.key === a))
  const wanted = argv.filter((a) => a in PHASES)
  /** `verify` is not in the default set: the timed phases already gate on the same checks. */
  const names = wanted.length > 0 ? wanted : Object.keys(PHASES).filter((n) => n !== 'verify')
  say(`# relief bench — node ${process.version}, ${new Date().toISOString()}`)
  say()
  say(`Load average at start: **${load()}**. Volume tolerance: relative ${TOLERANCE}.`)
  for (const name of names) await PHASES[name]!()
  say()
  say(`_load average at end: ${load()}_`)
}
