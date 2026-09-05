import type { Region, ReliefParams } from '../core/types'

export type Settings = { region: Region; relief: Omit<ReliefParams, 'cellMM'>; footprintMM: number }

export const DEFAULTS: Settings = {
  region: { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 },
  relief: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5 },
  footprintMM: 297,
}

/** Absent, empty and whitespace-only all count as absent: `Number('')` is a finite 0 and would pass as a real value. */
const num = (q: URLSearchParams, key: string, fallback: number, min = -Infinity, max = Infinity) => {
  const raw = q.get(key)
  const v = Number(raw)
  return raw !== null && raw.trim() !== '' && Number.isFinite(v) ? Math.min(Math.max(v, min), max) : fallback
}

export function parseSettings(search: string): Settings {
  const q = new URLSearchParams(search)
  const d = DEFAULTS
  return {
    region: {
      lat: num(q, 'lat', d.region.lat, -85, 85), lon: num(q, 'lon', d.region.lon, -180, 180),
      sizeKm: num(q, 'size', d.region.sizeKm, 1, 25), rotationDeg: num(q, 'rot', d.region.rotationDeg, -180, 180),
    },
    relief: {
      stepM: num(q, 'step', d.relief.stepM, 1, 500), plateMM: num(q, 'plate', d.relief.plateMM, 0.5, 50),
      baseMM: num(q, 'base', d.relief.baseMM, 0, 50), smoothSigma: num(q, 'smooth', d.relief.smoothSigma, 0, 10),
    },
    footprintMM: num(q, 'foot', d.footprintMM, 50, 1000),
  }
}

export function serializeSettings(s: Settings): string {
  const q = new URLSearchParams({
    lat: s.region.lat.toFixed(6), lon: s.region.lon.toFixed(6), size: String(s.region.sizeKm), rot: String(s.region.rotationDeg),
    step: String(s.relief.stepM), plate: String(s.relief.plateMM), base: String(s.relief.baseMM), smooth: String(s.relief.smoothSigma),
    foot: String(s.footprintMM),
  })
  return `?${q.toString()}`
}
