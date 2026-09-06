import { LIMITS } from '../core/settings'

export type Place = { lat: number; lon: number; name: string }

/** Spec §4.4: q, json, limit 5. */
export const NOMINATIM_URL = (q: string) => `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5`

/**
 * Nominatim's policy: at most one request per second. One gate for the whole page.
 * Single-flight: callers queue on a promise chain, so two concurrent callers cannot
 * read the same `last`, compute the same wait and fire together.
 */
export function throttle(gapMs: number, now: () => number = Date.now): () => Promise<void> {
  let last = -Infinity
  let chain: Promise<void> = Promise.resolve()
  return () => {
    chain = chain.then(async () => {
      const wait = last + gapMs - now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      last = now()
    })
    return chain
  }
}
const gate = throttle(1000)

/**
 * A coordinate is a number or a non-empty numeric string, nothing else.
 * `Number('')`, `Number(null)`, `Number([])` and `Number(false)` are all 0 — finite and
 * inside LIMITS — so coercing the raw value would put a junk row at Null Island.
 */
const coord = (v: unknown): number =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN

/** Untrusted JSON in; a malformed row is dropped, never thrown, so one bad row cannot hide the good ones. */
export function parsePlaces(json: unknown): Place[] {
  if (!Array.isArray(json)) return []
  const out: Place[] = []
  for (const row of json) {
    if (typeof row !== 'object' || row === null) continue
    const r = row as Record<string, unknown>
    const lat = coord(r.lat), lon = coord(r.lon)
    const name = typeof r.display_name === 'string' ? r.display_name : ''
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !name) continue
    if (lat < LIMITS.lat[0] || lat > LIMITS.lat[1] || lon < LIMITS.lon[0] || lon > LIMITS.lon[1]) continue
    out.push({ lat, lon, name })
    if (out.length === 5) break
  }
  return out
}

/** Referer identifies the app (spec §11 decided); a non-2xx is an error the Search component shows. */
export async function search(q: string): Promise<Place[]> {
  await gate()
  const res = await fetch(NOMINATIM_URL(q), { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`Search failed (${res.status})`)
  return parsePlaces(await res.json())
}
