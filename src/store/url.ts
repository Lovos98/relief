import { BED_PRESETS, clamp, DEFAULTS, LIMITS, type Bed, type BedPreset, type Settings } from '../core/settings'

/** Absent, empty and whitespace-only all count as absent: `Number('')` is a finite 0 and would pass as a real value. */
const num = (q: URLSearchParams, key: string, fallback: number, range: readonly [number, number]) => {
  const raw = q.get(key)
  const v = Number(raw)
  return raw !== null && raw.trim() !== '' && Number.isFinite(v) ? clamp(v, range) : fallback
}

const flag = (q: URLSearchParams, key: string, fallback: boolean) => {
  const raw = q.get(key)
  return raw === '1' ? true : raw === '0' ? false : fallback
}

/** `hasOwn`, not `in`: `'constructor' in BED_PRESETS` is true, and the spread of a prototype member leaves the bed with no dimensions. */
const isPreset = (v: string | null): v is BedPreset => v === 'custom' || (v !== null && Object.hasOwn(BED_PRESETS, v))

/** A preset carries its own dimensions; `bedw`/`bedd` are read only for `custom`, so a stale pair in a shared link cannot contradict the preset. */
function parseBed(q: URLSearchParams): Bed {
  const raw = q.get('bed')
  const preset = isPreset(raw) ? raw : DEFAULTS.print.bed.preset
  if (preset === 'custom') {
    return { preset, widthMM: num(q, 'bedw', DEFAULTS.print.bed.widthMM, LIMITS.bedMM), depthMM: num(q, 'bedd', DEFAULTS.print.bed.depthMM, LIMITS.bedMM) }
  }
  return { preset, ...BED_PRESETS[preset] }
}

function parseTiles(q: URLSearchParams): { cols: number; rows: number } | undefined {
  const m = q.get('tiles')?.match(/^(\d+)x(\d+)$/)
  return m ? { cols: clamp(Number(m[1]), LIMITS.tiles), rows: clamp(Number(m[2]), LIMITS.tiles) } : undefined
}

export function parseSettings(search: string): Settings {
  const q = new URLSearchParams(search)
  const d = DEFAULTS
  const tilesOverride = parseTiles(q)
  return {
    region: {
      lat: num(q, 'lat', d.region.lat, LIMITS.lat), lon: num(q, 'lon', d.region.lon, LIMITS.lon),
      sizeKm: num(q, 'size', d.region.sizeKm, LIMITS.sizeKm), rotationDeg: num(q, 'rot', d.region.rotationDeg, LIMITS.rotationDeg),
    },
    relief: {
      stepM: num(q, 'step', d.relief.stepM, LIMITS.stepM), plateMM: num(q, 'plate', d.relief.plateMM, LIMITS.plateMM),
      baseMM: num(q, 'base', d.relief.baseMM, LIMITS.baseMM), smoothSigma: num(q, 'smooth', d.relief.smoothSigma, LIMITS.smoothSigma),
    },
    print: {
      footprintMM: num(q, 'foot', d.print.footprintMM, LIMITS.footprintMM),
      bed: parseBed(q),
      marginMM: num(q, 'margin', d.print.marginMM, LIMITS.marginMM),
      ...(tilesOverride && { tilesOverride }),
    },
    view: {
      texture: q.get('tex') === 'plain' ? 'plain' : 'map',
      contours: flag(q, 'contours', d.view.contours), cuts: flag(q, 'cuts', d.view.cuts),
    },
  }
}

export function serializeSettings(s: Settings): string {
  const { region: r, relief: f, print: p, view: v } = s
  const q = new URLSearchParams({
    lat: r.lat.toFixed(6), lon: r.lon.toFixed(6), size: String(r.sizeKm), rot: String(r.rotationDeg),
    step: String(f.stepM), plate: String(f.plateMM), base: String(f.baseMM), smooth: String(f.smoothSigma),
    foot: String(p.footprintMM), bed: p.bed.preset, margin: String(p.marginMM),
    contours: v.contours ? '1' : '0', cuts: v.cuts ? '1' : '0', tex: v.texture,
  })
  if (p.bed.preset === 'custom') { q.set('bedw', String(p.bed.widthMM)); q.set('bedd', String(p.bed.depthMM)) }
  if (p.tilesOverride) q.set('tiles', `${p.tilesOverride.cols}x${p.tilesOverride.rows}`)
  return `?${q.toString()}`
}
