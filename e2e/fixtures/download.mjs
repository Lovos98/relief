// One-time fixture download for the E2E tier (CLAUDE.md §14: real tiles, downloaded once, committed).
// Fetches the 3 × 5 block of z12 Terrarium tiles around Leuven that the specs need and writes them under
// e2e/fixtures/terrarium/<z>/<x>/<y>.png. Re-run only to widen the set; widen XS/YS, never synthesise.
//   node e2e/fixtures/download.mjs
import { mkdirSync, writeFileSync } from 'node:fs'

const Z = 12
const XS = [2100, 2101, 2102]
const YS = [1370, 1371, 1372, 1373, 1374]

for (const x of XS) {
  for (const y of YS) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    const dir = `e2e/fixtures/terrarium/${Z}/${x}`
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/${y}.png`, Buffer.from(await res.arrayBuffer()))
    console.log(`${Z}/${x}/${y}.png`)
  }
}
