// One-time fixture download for the E2E tier (CLAUDE.md §14: real responses, downloaded once, committed).
// Saves the raw Nominatim search response for each query under e2e/fixtures/nominatim/<slug>.json,
// where slug = query.trim().toLowerCase(). Re-run only to widen the set; add to QUERIES, never synthesise.
//   node e2e/fixtures/download-nominatim.mjs
import { mkdirSync, writeFileSync } from 'node:fs'

const QUERIES = ['Leuven', 'Rotselaar', 'Tremelo']
const UA = 'relief-e2e-fixtures (https://github.com/Lovos98/relief)'
const GAP_MS = 1_100 // Nominatim's usage policy: at most one request per second.

// Must stay identical to NOMINATIM_URL in src/store/nominatim.ts — a plain .mjs cannot import TS.
const url = (q) => `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5`

mkdirSync('e2e/fixtures/nominatim', { recursive: true })
for (const q of QUERIES) {
  const res = await fetch(url(q), { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`${url(q)}: ${res.status}`)
  const body = await res.text()
  const slug = q.trim().toLowerCase()
  writeFileSync(`e2e/fixtures/nominatim/${slug}.json`, body)
  const first = JSON.parse(body)[0]
  console.log(`${slug}.json  ${body.length} B  ${first?.lat}, ${first?.lon}  ${first?.display_name}`)
  await new Promise((done) => setTimeout(done, GAP_MS))
}
