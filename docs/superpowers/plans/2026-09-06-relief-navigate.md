# Relief Navigate (plan 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search a place, drag the square on a mini-map, drag the terrain in 3D, and see the relief textured with the map — spec §2 goals 1–2, §5 UC2–UC4 and UC7's texture half — with the three interim pieces removed.

**Architecture:** Four slices behind the existing stores. `core` gains one pure texture resampler and a tops-first emission order; `store` gains a throttled Nominatim client, an OSM texture pipeline and a drag-preview offset; `scene` gains a ground-plane drag handler and a two-material relief; `ui` gains Search, MiniMap (react-leaflet) and a texture toggle. Dependency direction unchanged. E2E extends the fixture router with two more hosts and real committed fixtures.

**Tech Stack:** leaflet 1.9 + react-leaflet 5 (React 19), three DataTexture, Nominatim JSON, Playwright fixtures.

**Spec:** `docs/spec.md` v1.4 → v1.5 (Task 0). Design: `docs/superpowers/specs/2026-09-06-plan2b-navigate-design.md` (nine Rulings; this plan implements them as written).

## Global Constraints

- No mocks anywhere (CLAUDE.md §14). E2E serves committed real fixtures for Terrarium, OSM tiles and Nominatim responses; anything else leaving localhost fails the test.
- Attribution is not optional (`.claude/rules/frontend.md`): "© OpenStreetMap contributors" always visible on the mini-map; Nominatim attribution beside search results.
- Nominatim: ≥ 1 s between requests, never per keystroke; Referer is the identification (design Ruling 3).
- View settings never change the export; a texture toggle never posts a build message (UC7).
- URL is the whole state: new key `tex` (`map` | `plain`, default `map`); no place name in the URL (Ruling 4).
- 3D: left-drag pans the region, right-drag orbits, wheel zooms; commit 300 ms after release (UC4). Mini-map: centre follows the drag, rebuild on release (UC3).
- Top faces are emitted first in `columns()`; `ColumnGeometry.topIndexCount` tells where walls begin. STL output unchanged (same quads, same count).
- Texture: 1024² nearest-neighbour resample of an OSM mosaic over the 45° box, zoom capped so the box needs ≤ 36 tiles; missing tiles painted the plain tint `#d9d4c3`.
- Test titles cite the spec section or Ruling. Every new settings key gets a URL round-trip + clamp unit test. Every new `core` function gets literal-fixture tests.
- `pnpm` only; Context7 before any Leaflet / react-leaflet / three texture / R3F event API; every commit passes `pnpm typecheck && pnpm lint && pnpm test`; E2E specs run with `pnpm exec playwright test --project=chromium --workers=1 <file>` (never `pnpm e2e -- …`).
- Never bare `git stash`; typed arrays posted **from** the worker go in the transfer list; requests to the worker are structured-cloned on purpose.

## File structure

```
docs/spec.md                          v1.5 edits (Task 0)
src/core/settings.ts                  ViewSettings.texture; DEFAULTS
src/store/url.ts (+ url.test.ts)      `tex` key
src/core/types.ts                     ColumnGeometry.topIndexCount
src/core/relief.ts (+ relief.test.ts) tops-first emission
src/core/geo.ts (+ geo.test.ts)       dragToCentre()
src/core/texture.ts (+ texture.test.ts)  resampleRgba(), textureZoom()
src/store/nominatim.ts (+ .test.ts)   NOMINATIM_URL, throttle(), parsePlaces(), search()
src/store/texture.ts                  fetchOsmTile(), loadMosaic(): RGBA mosaic with retries
src/store/terrain.ts                  dragOffsetMM + setDragOffset; texture slice (mosaic, rgba, loadTexture, resampleTexture)
src/scene/DragRegion.tsx              ground-plane drag
src/scene/DragGroup.tsx               translates relief/contours/cuts by the preview offset
src/scene/IsoCamera.tsx               mouseButtons: right = rotate, left unmapped
src/scene/Relief.tsx                  two groups, DataTexture
src/ui/Search.tsx                     input + results + attribution
src/ui/MiniMap.tsx                    react-leaflet map, region polygon drag
src/ui/tabs/RegionTab.tsx             Search + MiniMap replace the centre steppers
src/ui/tabs/ReliefTab.tsx             Texture row in View
src/ui/Toolbar.tsx                    texture Segmented
src/ui/Overlay.tsx                    hint copy
src/App.tsx                           DragGroup, DragRegion, texture effect
e2e/fixtures/download-osm.mjs, e2e/fixtures/osm/13/<x>/<y>.png
e2e/fixtures/download-nominatim.mjs, e2e/fixtures/nominatim/{leuven,rotselaar,tremelo}.json
e2e/helpers/tiles.ts                  OSM + Nominatim routes, osmRequests, searches
e2e/helpers/hooks.ts                  textures.uploads (texImage2D)
e2e/helpers/expected.ts               osmTiles(query)
e2e/errors.spec.ts                    item 3 through two search picks (no steppers)
e2e/load.spec.ts                      DEFAULT_URL gains tex=map
e2e/navigate.spec.ts, e2e/drag.spec.ts, e2e/texture.spec.ts
```

Task order: 0 → 1 → {2, 3-deps} → 3 → 4 → 5 → 6 → 7. Tasks 2 and 4 are independent of 3 and 5; the E2E task comes last because Task 3 removes the steppers `errors.spec.ts` uses.

---

### Task 0: Spec v1.5 and the `tex` settings key

**Files:**
- Modify: `docs/spec.md`
- Modify: `src/core/settings.ts`, `src/store/url.ts`
- Test: `src/store/url.test.ts`
- Modify: `e2e/load.spec.ts` (the pinned default URL)

**Interfaces:**
- Produces: `ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean }`; URL key `tex` serialised after `cuts`; `DEFAULTS.view.texture === 'map'`.

- [ ] **Step 1: Spec edits (exact)**

1. §4.1: delete the line "`texture` is built with the map layer (plan 2b); `contours` and `cuts` in plan 2."
2. §4.4 table, Map tiles row, Notes: append " Fetched only while `texture` is `map`; ≤ 36 tiles per texture at a zoom chosen for a 1024² texture." Search row, Notes: append " Search fires on Enter, never per keystroke; the browser's Referer identifies the app."
3. §5 UC9: replace "(`<place>` is `<lat>-<lon>` to three decimals until search exists)" with "(`<place>` is `<lat>-<lon>` to three decimals; a place name is not part of the URL state, so it cannot survive a reload)".
4. §6 Viewport: delete the sentence "Until drag-to-move lands (plan 2b) the hint reads *Drag orbits · Scroll zooms · R resets the view*."
5. §6 Toolbar: "**Toolbar** (floating, top-centre): texture toggle, export."
6. §6 Region tab: delete "Until search and the mini-map land (plan 2b) the Region tab carries latitude and longitude steppers under *Centre*;" and keep "UC11's banners and their Retry button live in this tab, and the tab label carries a `!` while data is partial or failed."
7. §11 item 2 → "Nominatim requires a valid identifying `User-Agent` or `Referer`. **Decided — Referer.** Browsers send it and the app cannot set a User-Agent; Photon is the swap if Nominatim objects."
8. §6 Viewport, after "Bottom-left overlay: centre coordinates, size, elevation range, in monospace.": add "Each corner of the relief carries a small monospace label with that corner's latitude and longitude (four decimals, no compass letters — under rotation the raster's north-west corner is not geographic north-west); display only."
9. Revision history: "- v1.5 — 2026-09-06 — §4.1, §4.4, §5 UC9, §6, §11: search in the Region tab only, texture and search sources, corner labels, interim sentences removed, Referer decided. Before plan 2b."

- [ ] **Step 2: Failing tests**

Append to `src/store/url.test.ts`:

```ts
describe('[§4.1] tex', () => {
  it('defaults to map, round-trips plain, and ignores junk', () => {
    expect(parseSettings('').view.texture).toBe('map')
    expect(parseSettings('?tex=plain').view.texture).toBe('plain')
    expect(parseSettings('?tex=shiny').view.texture).toBe('map')
    const s = parseSettings('?tex=plain')
    expect(serializeSettings(s)).toContain('&contours=1&cuts=0&tex=plain')
    expect(parseSettings(serializeSettings(s)).view.texture).toBe('plain')
  })
})
```

- [ ] **Step 3: Run to see it fail** — `pnpm test -- src/store/url.test.ts` → TS error / `texture` undefined.

- [ ] **Step 4: Implement**

`src/core/settings.ts`:
```ts
export type ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean }
…
  view: { texture: 'map', contours: true, cuts: false },
```
`src/store/url.ts` — in `parseSettings`: `view: { texture: q.get('tex') === 'plain' ? 'plain' : 'map', contours: …, cuts: … }`; in `serializeSettings`, after `cuts`: `tex: v.texture,` inside the `URLSearchParams` literal (so the order is `…contours, cuts, tex`).

`e2e/load.spec.ts`: `DEFAULT_URL` ends with `&contours=1&cuts=0&tex=map`.

- [ ] **Step 5: Verify** — `pnpm typecheck && pnpm lint && pnpm test` green; `pnpm exec playwright test --project=chromium --workers=1 e2e/load.spec.ts` 3 passed.

- [ ] **Step 6: Commit** — `docs(spec): v1.5 — search in the Region tab, texture and search sources, interim sentences removed; view.texture with URL key tex`

---

### Task 1: Top faces first

**Files:**
- Modify: `src/core/types.ts`, `src/core/relief.ts`
- Test: `src/core/relief.test.ts`

**Interfaces:**
- Produces: `ColumnGeometry.topIndexCount: number` — indices `[0, topIndexCount)` are the top faces (2 triangles per cell, in cell order i-major then j), the rest are bottoms and walls. `buildRelief` spreads it through unchanged. `worker/handle.ts` needs no change (transferables are the buffers).

- [ ] **Step 1: Failing test** — append to `src/core/relief.test.ts` (uses the file's existing `ReliefParams` fixture `P`; if the file names it differently, use that name):

```ts
it('[Ruling 8] emits every top face first and reports where the walls begin', () => {
  const r: Raster = { data: new Float32Array([0, 10, 0, 10]), width: 2, height: 2 }
  const g = columns(prepare(r, { ...P, stepM: 10 }), { ...P, stepM: 10 })
  expect(g.topIndexCount).toBe(2 * 2 * 6)
  for (let t = 0; t < g.topIndexCount; t += 3) {
    const y = [0, 1, 2].map((k) => g.positions[g.indices[t + k]! * 3 + 1])
    expect(y[0]).toBe(y[1]); expect(y[1]).toBe(y[2]); expect(y[0]).toBeGreaterThan(0)
  }
  expect(g.indices.length).toBe(triangleCount(g) * 3)
  expect(isClosed(g.positions, g.indices)).toBe(true)
})
```

- [ ] **Step 2: Run** — fails: `topIndexCount` undefined.

- [ ] **Step 3: Implement** — in `columns()` replace the single fill loop with two:

```ts
  // Pass 2a: every top face, in cell order, so the first h·w quads are the tops (Relief.tsx puts the map on them).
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
      const LE = j + 1 < w ? level(i, j + 1) : 0
      if (LE !== L) wallX(x1, z0, z1, Math.min(L, LE), Math.max(L, LE), L > LE ? 1 : -1)
      const LS = i + 1 < h ? level(i + 1, j) : 0
      if (LS !== L) wallZ(z1, x0, x1, Math.min(L, LS), Math.max(L, LS), L > LS ? 1 : -1)
      if (j === 0) wallX(0, z0, z1, 0, L, -1)
      if (i === 0) wallZ(0, x0, x1, 0, L, -1)
    }
  }
  …
  return { positions: s.pos, indices: s.idx, uvs: s.uv, topIndexCount, plateauCount, hMin, hMax, volumeMM3 }
```
Update the doc comment's "Emission order" sentence. `types.ts`: add `topIndexCount: number   // indices [0, topIndexCount) are the top faces; walls and bottoms follow` to `ColumnGeometry`.

- [ ] **Step 4: Verify** — `pnpm test` all green (closedness, volumes, worker tests unchanged); `pnpm bench` once, note buildRelief mean (two loops cost nothing measurable).
- [ ] **Step 5: Commit** — `feat(core): top faces first with topIndexCount so the map texture can stop at the walls`

---

### Task 2: Nominatim client and the Search component

**Files:**
- Create: `src/store/nominatim.ts`, `src/store/nominatim.test.ts`, `src/ui/Search.tsx`

**Interfaces:**
- Produces: `NOMINATIM_URL(q)`, `throttle(gapMs, now?)`, `parsePlaces(json): Place[]`, `search(q): Promise<Place[]>`, `type Place = { lat: number; lon: number; name: string }`; `<Search />` (writes `set({ region: { lat, lon } })` on pick).

- [ ] **Step 1: Failing tests** — `src/store/nominatim.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { NOMINATIM_URL, parsePlaces, throttle } from './nominatim'

describe('[§4.4] nominatim', () => {
  it('builds the documented query', () => {
    expect(NOMINATIM_URL('Leuven, BE')).toBe('https://nominatim.openstreetmap.org/search?q=Leuven%2C%20BE&format=json&limit=5')
  })
  it('keeps well-formed rows, drops the rest, caps at five', () => {
    const rows = [
      { lat: '50.879', lon: '4.7011', display_name: 'Leuven, Vlaams-Brabant, België' },
      { lat: 'x', lon: '4.7', display_name: 'bad lat' },
      { lat: '50.9', lon: '4.6' },
      { lat: '95', lon: '4.6', display_name: 'off the map' },
      'not an object',
      ...Array.from({ length: 6 }, (_, k) => ({ lat: String(50 + k), lon: '4', display_name: `p${k}` })),
    ]
    const p = parsePlaces(rows)
    expect(p[0]).toEqual({ lat: 50.879, lon: 4.7011, name: 'Leuven, Vlaams-Brabant, België' })
    expect(p).toHaveLength(5)
    expect(parsePlaces({ not: 'an array' })).toEqual([])
  })
  it('[Ruling 2] spaces requests by at least the gap', async () => {
    const gate = throttle(40)
    const t0 = Date.now()
    await gate(); await gate(); await gate()
    expect(Date.now() - t0).toBeGreaterThanOrEqual(80)
  })
})
```

- [ ] **Step 2: Run** — fails, module missing.
- [ ] **Step 3: Implement** — `src/store/nominatim.ts`:

```ts
import { LIMITS } from '../core/settings'

export type Place = { lat: number; lon: number; name: string }

/** Spec §4.4: q, json, limit 5. */
export const NOMINATIM_URL = (q: string) => `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5`

/** Nominatim's policy: at most one request per second. One gate for the whole page. */
export function throttle(gapMs: number, now: () => number = Date.now): () => Promise<void> {
  let last = -Infinity
  return async () => {
    const wait = last + gapMs - now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    last = now()
  }
}
const gate = throttle(1000)

/** Untrusted JSON in; a malformed row is dropped, never thrown, so one bad row cannot hide the good ones. */
export function parsePlaces(json: unknown): Place[] {
  if (!Array.isArray(json)) return []
  const out: Place[] = []
  for (const row of json) {
    if (typeof row !== 'object' || row === null) continue
    const r = row as Record<string, unknown>
    const lat = Number(r.lat), lon = Number(r.lon)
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
```

`src/ui/Search.tsx` (check `src/ui/kit/Button.tsx` first: if it does not forward `type`, use a plain `<button type="submit" className=…>` styled like it and report the gap):

```tsx
import { useState } from 'react'
import { search, type Place } from '../store/nominatim'
import { useSettings } from '../store/settings'
import { Button } from './kit/Button'

type State = { status: 'idle' } | { status: 'busy' } | { status: 'done'; places: Place[] } | { status: 'error'; message: string }

/** §5 UC2: type, Enter, pick. Fires on Enter only (Ruling 2); attribution sits beside the results (frontend rules). */
export function Search() {
  const set = useSettings((s) => s.set)
  const [q, setQ] = useState('')
  const [state, setState] = useState<State>({ status: 'idle' })
  async function run() {
    const query = q.trim()
    if (!query) return
    setState({ status: 'busy' })
    try { setState({ status: 'done', places: await search(query) }) }
    catch (err: unknown) { setState({ status: 'error', message: err instanceof Error ? err.message : String(err) }) }
  }
  function pick(p: Place) {
    set({ region: { lat: p.lat, lon: p.lon } })
    setState({ status: 'idle' })
    setQ('')
  }
  return (
    <div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run() }}>
        <input id="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place" aria-label="search a place"
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-control px-2 text-xs text-ink outline-none focus:border-accent" />
        <Button type="submit" disabled={state.status === 'busy'}>Search</Button>
      </form>
      {state.status === 'error' && <p role="alert" className="mt-1 text-[11px] text-danger">{state.message}</p>}
      {state.status === 'done' && (
        <>
          <ul aria-label="search results" className="mt-1 divide-y divide-line/60 rounded-md border border-line">
            {state.places.length === 0 && <li className="px-2 py-1 text-[11px] text-derived">No results</li>}
            {state.places.map((p) => (
              <li key={`${p.lat},${p.lon}`}>
                <button type="button" onClick={() => pick(p)} className="w-full px-2 py-1 text-left text-xs text-ink hover:bg-line">{p.name}</button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-derived">Search by Nominatim · © OpenStreetMap contributors</p>
        </>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Verify** — `pnpm typecheck && pnpm lint && pnpm test` green (Search is not yet rendered; Task 3 mounts it).
- [ ] **Step 5: Commit** — `feat(search): throttled Nominatim client with validated results and the Search component`

---

### Task 3: Mini-map, and the centre steppers go

**Files:**
- Create: `src/ui/MiniMap.tsx`
- Modify: `src/ui/tabs/RegionTab.tsx`, `package.json` (deps)

**Interfaces:**
- Consumes: `regionCorners` (core/geo), `useSettings`, `<Search />`.
- Produces: `<MiniMap />` — `data-testid="minimap"`, OSM tiles with Leaflet's attribution control, the region as a `Polygon` (class `leaflet-interactive`), drag on the polygon moves the centre and commits on mouseup/mouseout.

- [ ] **Step 1: Install** — `pnpm add leaflet@^1.9.4 react-leaflet@^5.0.0 && pnpm add -D @types/leaflet@^1.9.12`. Context7: `/websites/react-leaflet_js` "MapContainer TileLayer Polygon useMap useMapEvents" and `/leaflet/leaflet` "map.dragging.disable, DomEvent.stopPropagation, fitBounds padding".

- [ ] **Step 2: Implement** — `src/ui/MiniMap.tsx`:

```tsx
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useState } from 'react'
import { MapContainer, Polygon, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { regionCorners } from '../core/geo'
import type { Region } from '../core/types'
import { useSettings } from '../store/settings'

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const round6 = (v: number) => Math.round(v * 1e6) / 1e6
const ring = (r: Region): [number, number][] => regionCorners(r).map((p) => [p.lat, p.lon])

/** The rotated region as a draggable polygon (Ruling 5). The drag moves a local copy of the centre; the store is written on release (§5 UC3). */
function RegionSquare() {
  const region = useSettings((s) => s.region)
  const set = useSettings((s) => s.set)
  const map = useMap()
  const [drag, setDrag] = useState<{ fromLat: number; fromLng: number; lat: number; lon: number } | null>(null)
  const finish = () => {
    if (!drag) return
    map.dragging.enable()
    set({ region: { lat: round6(drag.lat), lon: round6(drag.lon) } })
    setDrag(null)
  }
  useMapEvents({
    mousemove(e) { if (drag) setDrag({ ...drag, lat: region.lat + (e.latlng.lat - drag.fromLat), lon: region.lon + (e.latlng.lng - drag.fromLng) }) },
    mouseup: finish,
    mouseout: finish,
  })
  const shown = drag ? { ...region, lat: drag.lat, lon: drag.lon } : region
  return (
    <Polygon
      positions={ring(shown)}
      pathOptions={{ color: '#4a7c59', weight: 2, fillOpacity: 0.15 }}
      eventHandlers={{
        mousedown(e) {
          L.DomEvent.stopPropagation(e.originalEvent)
          map.dragging.disable()
          setDrag({ fromLat: e.latlng.lat, fromLng: e.latlng.lng, lat: region.lat, lon: region.lon })
        },
      }}
    />
  )
}

/** Follows the centre (search, 3D drag); refits the zoom on a size change only, so the user's own zoom is never fought (Ruling 5). */
function FollowRegion() {
  const { lat, lon, sizeKm } = useSettings((s) => s.region)
  const map = useMap()
  useEffect(() => { map.setView([lat, lon], map.getZoom(), { animate: false }) }, [map, lat, lon])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refit on size only; lat/lon are read at that moment on purpose
  useEffect(() => { map.fitBounds(L.latLngBounds(ring({ lat, lon, sizeKm, rotationDeg: 45 })), { animate: false, padding: [12, 12] }) }, [map, sizeKm])
  return null
}

export function MiniMap() {
  const { lat, lon } = useSettings((s) => s.region)
  return (
    <div data-testid="minimap" className="my-2 h-48 w-full overflow-hidden rounded-md border border-line">
      <MapContainer center={[lat, lon]} zoom={11} zoomControl={false} attributionControl className="h-full w-full">
        <TileLayer url={OSM} attribution={ATTRIBUTION} />
        <RegionSquare />
        <FollowRegion />
      </MapContainer>
    </div>
  )
}
```

`src/ui/tabs/RegionTab.tsx`: replace the whole `Centre` section with

```tsx
      <Section title="Place">
        <Search />
        <MiniMap />
      </Section>
```
import `Search` and `MiniMap`; drop `LIMITS.lat/lon` use if nothing else needs it (keep `LIMITS` for size/rotation).

- [ ] **Step 3: Verify in the browser** — `pnpm dev` (:2100), open `/`, Region tab: map with OSM tiles and the © line, the square around Leuven; drag the square → overlay coordinates change on release and the relief rebuilds; type `Rotselaar` + Enter → results with the Nominatim line → pick → map recentres, relief rebuilds. Screenshots via `.superpowers/pw-fallback.cjs` if the Playwright MCP is down. `pnpm typecheck && pnpm lint && pnpm test` green. Note: `e2e/errors.spec.ts` item 3 now fails (it used `#lat`) — expected until Task 6.
- [ ] **Step 4: Commit** — `feat(ui): Leaflet mini-map with a draggable rotated region and OSM attribution; search in the Region tab; centre steppers removed`

---

### Task 4: Drag-to-move in 3D

**Files:**
- Modify: `src/core/geo.ts` (+ `geo.test.ts`), `src/store/terrain.ts`
- Create: `src/scene/DragRegion.tsx`, `src/scene/DragGroup.tsx`
- Modify: `src/scene/IsoCamera.tsx`, `src/ui/Overlay.tsx`, `src/App.tsx`

(Seven files: dispatch as two — 4a core+store, 4b scene+ui+App.)

**Interfaces:**
- Produces: `dragToCentre(region, footprintMM, dxMM, dzMM): { lat, lon }` (core/geo) — the centre after the terrain under the cursor was dragged by (dx east, dz south) millimetres on the plane: the centre moves the opposite way; rotation applied like `resample.ts`. Terrain store: `dragOffsetMM: { x: number; z: number } | null`, `setDragOffset(o)`; `load()` clears it when its raster lands.

- [ ] **Step 1: Failing test** — `src/core/geo.test.ts`:

```ts
describe('[§5 UC4] dragToCentre', () => {
  it('moves the centre against the drag, scaled by the print scale', () => {
    const r = { lat: 50, lon: 4, sizeKm: 8, rotationDeg: 0 }
    const c = dragToCentre(r, 297, 10, 0)                       // 10 mm east on the plane = 269.36 m of ground
    expect(c.lat).toBeCloseTo(50, 9)
    expect(c.lon).toBeCloseTo(4 - 269.3602 / (111320 * Math.cos((50 * Math.PI) / 180)), 6)
    const s = dragToCentre(r, 297, 0, 10)                       // 10 mm south → centre moves north
    expect(s.lat).toBeCloseTo(50 + 269.3602 / 111320, 6)
  })
  it('turns with the region', () => {
    const c = dragToCentre({ lat: 50, lon: 4, sizeKm: 8, rotationDeg: 90 }, 297, 10, 0)
    expect(c.lon).toBeCloseTo(4, 9)                              // a plane-east drag on a 90° region is a north–south move
    expect(c.lat).not.toBeCloseTo(50, 4)
  })
})
```

- [ ] **Step 2: Implement (4a)** — `src/core/geo.ts`:

```ts
/** §5 UC4: the ground under the cursor followed the drag, so the centre moves the other way. Plane X is east, Z is south, in mm; rotation as in resample.ts. */
export function dragToCentre(region: Region, footprintMM: number, dxMM: number, dzMM: number): { lat: number; lon: number } {
  const mPerMM = (region.sizeKm * 1000) / footprintMM
  const east = -dxMM * mPerMM, north = dzMM * mPerMM
  const th = rad(region.rotationDeg)
  return metersToLonLat(region.lat, region.lon, east * Math.cos(th) - north * Math.sin(th), east * Math.sin(th) + north * Math.cos(th))
}
```
`src/store/terrain.ts`: add to the store type `dragOffsetMM: { x: number; z: number } | null; setDragOffset: (o: { x: number; z: number } | null) => void`; initial `dragOffsetMM: null`; `setDragOffset: (o) => set({ dragOffsetMM: o })`; in `load()`'s final `set({ terrain: { status: 'ready', … } })` add `dragOffsetMM: null` (the new raster is drawn at the origin, the preview offset has done its job — §4.3). `pnpm test` green; commit `feat(core,store): dragToCentre and the drag preview offset`.

- [ ] **Step 3: Implement (4b)** — Context7 `/pmndrs/react-three-fiber` "pointer capture onPointerDown onPointerMove event.point". `src/scene/DragRegion.tsx`:

```tsx
import type { ThreeEvent } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { dragToCentre } from '../core/geo'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

const CLICK_MM = 2      // shorter drags are clicks and commit nothing
const COMMIT_MS = 300   // §5 UC4

/** Invisible ground plane: left-drag pans the region (the relief follows the cursor via DragGroup), release commits after 300 ms. Right button is OrbitControls' (IsoCamera). */
export function DragRegion() {
  const region = useSettings((s) => s.region)
  const footprint = useSettings((s) => s.print.footprintMM)
  const set = useSettings((s) => s.set)
  const setDragOffset = useTerrain((s) => s.setDragOffset)
  const start = useRef<THREE.Vector3 | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const down = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.target.setPointerCapture(e.pointerId)
    start.current = e.point.clone()
  }
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!start.current) return
    setDragOffset({ x: e.point.x - start.current.x, z: e.point.z - start.current.z })
  }
  const end = (e: ThreeEvent<PointerEvent>, commit: boolean) => {
    if (!start.current) return
    e.target.releasePointerCapture(e.pointerId)
    const dx = e.point.x - start.current.x, dz = e.point.z - start.current.z
    start.current = null
    if (!commit || Math.hypot(dx, dz) < CLICK_MM) { setDragOffset(null); return }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => set({ region: dragToCentre(region, footprint, dx, dz) }), COMMIT_MS)
  }
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} onPointerDown={down} onPointerMove={move} onPointerUp={(e) => end(e, true)} onPointerCancel={(e) => end(e, false)}>
      <planeGeometry args={[footprint * 6, footprint * 6]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}
```
`src/scene/DragGroup.tsx`:
```tsx
import type { ReactNode } from 'react'
import { useTerrain } from '../store/terrain'
/** Translates the displayed relief by the drag preview until the next raster lands (§4.3: the old relief stays, and stays where the user put it). */
export function DragGroup({ children }: { children: ReactNode }) {
  const off = useTerrain((s) => s.dragOffsetMM)
  return <group position={[off?.x ?? 0, 0, off?.z ?? 0]}>{children}</group>
}
```
`src/scene/IsoCamera.tsx`: `import * as THREE from 'three'` and on `OrbitControls` add `mouseButtons={{ MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }}` (LEFT unmapped → three-stdlib's `onMouseDown` falls to `NONE`; Context7 `/pmndrs/drei` "OrbitControls mouseButtons" to confirm the prop passes through).
`src/App.tsx`: wrap `<Relief /><Contours /><TileCuts />` in `<DragGroup>…</DragGroup>` and add `<DragRegion />` as a sibling; remove the plan-2b comment.
`src/ui/Overlay.tsx`: hint → `Drag moves the region · Scroll zooms · Right-drag orbits`; delete the "Plan 2b replaces this" comment.

- [ ] **Step 4: Verify in the browser** — left-drag the terrain: it follows the cursor, then after release the overlay coordinates change and a rebuild lands at the origin; a click does nothing; right-drag orbits; wheel zooms; `R` still resets. Gates green.
- [ ] **Step 5: Commit** — `feat(scene): left-drag pans the region with a live preview and a 300 ms commit; right-drag orbits; hint copy`

---

### Task 5: Map texture

**Files:**
- Create: `src/core/texture.ts`, `src/core/texture.test.ts`, `src/store/texture.ts`
- Modify: `src/store/terrain.ts`, `src/scene/Relief.tsx`, `src/ui/Toolbar.tsx`, `src/ui/tabs/ReliefTab.tsx`, `src/App.tsx`

(Dispatch as 5a core (2 files), 5b store (2 files), 5c scene+ui+App (4 files).)

**Interfaces:**
- Produces (core): `type RgbaMosaic = { data: Uint8ClampedArray; width; height; x0; y0; z }`, `resampleRgba(m, region, n): Uint8ClampedArray` (n×n×4, row 0 = north, nearest neighbour, same sample points as `resampleRegion`), `textureZoom(region, maxTiles = 36, zMax = 17): number`.
- Produces (store): `loadMosaic(region): Promise<RgbaMosaic>` in `store/texture.ts` (OSM fetch with the Terrarium retry policy, failed/404 tiles painted `#d9d4c3`); terrain store gains `texture: { status: 'idle' | 'loading' | 'ready'; mosaic: RgbaMosaic | null; rgba: { data: Uint8ClampedArray; n: number } | null }`, `loadTexture(region)`, `resampleTexture()`; `TEXTURE_N = 1024`.
- Produces (scene): `Relief.tsx` renders two material groups; tops carry the `DataTexture` when `view.texture === 'map'` and `rgba` exists, plain otherwise; walls always plain.

- [ ] **Step 1: Failing core tests** — `src/core/texture.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { tileToLonLat } from './geo'
import { resampleRgba, textureZoom, type RgbaMosaic } from './texture'

/** Two z12 tiles side by side: left red, right blue. */
function twoTiles(): RgbaMosaic {
  const data = new Uint8ClampedArray(512 * 256 * 4)
  for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) { const o = (y * 512 + x) * 4; data[o] = x < 256 ? 255 : 0; data[o + 2] = x < 256 ? 0 : 255; data[o + 3] = 255 }
  return { data, width: 512, height: 256, x0: 2101, y0: 1373, z: 12 }
}
describe('[Ruling 7] resampleRgba', () => {
  it('splits a region straddling the tile seam left/right at 0° and top/bottom at 90°', () => {
    const seam = tileToLonLat(2102, 1373.5, 12)
    const region = { lat: seam.lat, lon: seam.lon, sizeKm: 2, rotationDeg: 0 }
    const a = resampleRgba(twoTiles(), region, 4)
    expect(Array.from(a.subarray(0, 4))).toEqual([255, 0, 0, 255])        // row 0, col 0 → west → red
    expect(Array.from(a.subarray(12, 16))).toEqual([0, 0, 255, 255])      // row 0, col 3 → east → blue
    const b = resampleRgba(twoTiles(), { ...region, rotationDeg: 90 }, 4)
    expect(Array.from(b.subarray(0, 4))).toEqual(Array.from(b.subarray(12, 16)))   // one colour per row now
    expect(Array.from(b.subarray(0, 4))).not.toEqual(Array.from(b.subarray(48, 52)))
  })
  it('[Ruling 7] picks the deepest zoom whose 45° box needs at most 36 tiles', () => {
    const z = textureZoom({ lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 })
    expect(z).toBe(13)
    expect(textureZoom({ lat: 50.883073, lon: 4.70106, sizeKm: 25, rotationDeg: 0 })).toBeLessThan(13)
  })
})
```

- [ ] **Step 2: Implement (5a)** — `src/core/texture.ts`:

```ts
import { lonLatToTile, metersToLonLat, regionTiles } from './geo'
import type { Region } from './types'

export type RgbaMosaic = { data: Uint8ClampedArray; width: number; height: number; x0: number; y0: number; z: number }

/** Nearest-neighbour resample of an RGBA tile mosaic onto n×n, row 0 north — the sample points of resample.ts, so texel (i, j) covers grid cell (i, j). */
export function resampleRgba(m: RgbaMosaic, region: Region, n: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4)
  const sizeM = region.sizeKm * 1000
  const th = (region.rotationDeg * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th)
  for (let i = 0; i < n; i++) {
    const north = sizeM * (0.5 - (i + 0.5) / n)
    for (let j = 0; j < n; j++) {
      const east = sizeM * ((j + 0.5) / n - 0.5)
      const p = metersToLonLat(region.lat, region.lon, east * cos - north * sin, east * sin + north * cos)
      const t = lonLatToTile(p.lon, p.lat, m.z)
      const px = Math.min(m.width - 1, Math.max(0, Math.floor((t.x - m.x0) * 256)))
      const py = Math.min(m.height - 1, Math.max(0, Math.floor((t.y - m.y0) * 256)))
      const s = (py * m.width + px) * 4, d = (i * n + j) * 4
      out[d] = m.data[s]!; out[d + 1] = m.data[s + 1]!; out[d + 2] = m.data[s + 2]!; out[d + 3] = 255
    }
  }
  return out
}

/** Deepest zoom whose 45° fetch box needs ≤ maxTiles tiles (OSM usage policy, Ruling 7). */
export function textureZoom(region: Region, maxTiles = 36, zMax = 17): number {
  for (let z = zMax; z > 0; z--) {
    const r = regionTiles({ ...region, rotationDeg: 45 }, z)
    if ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) <= maxTiles) return z
  }
  return 0
}
```
`pnpm test` green (purity test passes: no DOM). Commit `feat(core): RGBA mosaic resampler and the texture zoom rule`.

- [ ] **Step 3: Implement (5b)** — `src/store/texture.ts`:

```ts
import { regionTiles } from '../core/geo'
import { textureZoom, type RgbaMosaic } from '../core/texture'
import type { Region } from '../core/types'

export const OSM_URL = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
const TINT = '#d9d4c3'

/** Same retry policy as tiles.ts; a tile that stays missing is painted the plain tint — texture is display-only, never an error (design § Error handling). */
async function fetchOsm(z: number, x: number, y: number, attempt = 0): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(OSM_URL(z, x, y))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${res.status}`)
    return await createImageBitmap(await res.blob())
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchOsm(z, x, y, attempt + 1) }
    console.error(`osm ${z}/${x}/${y} failed after retries`, err)
    return null
  }
}

export async function loadMosaic(region: Region): Promise<RgbaMosaic> {
  const z = textureZoom(region)
  const r = regionTiles({ ...region, rotationDeg: 45 }, z)
  const cols = r.x1 - r.x0 + 1, rows = r.y1 - r.y0 + 1
  const canvas = new OffscreenCanvas(cols * 256, rows * 256)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = TINT
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const jobs: Promise<void>[] = []
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
    jobs.push(fetchOsm(z, x, y).then((bmp) => { if (bmp) ctx.drawImage(bmp, (x - r.x0) * 256, (y - r.y0) * 256) }))
  }
  await Promise.all(jobs)
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { data: img.data, width: img.width, height: img.height, x0: r.x0, y0: r.y0, z }
}
```
`src/store/terrain.ts` additions (keep the file under 200 lines; if it crosses, move the texture slice to `store/texture-slice.ts` and report):

```ts
import { resampleRgba, type RgbaMosaic } from '../core/texture'
import { loadMosaic } from './texture'
export const TEXTURE_N = 1024
export type TextureState = { status: 'idle' | 'loading' | 'ready'; mosaic: RgbaMosaic | null; rgba: { data: Uint8ClampedArray; n: number } | null }
…  texture: TextureState
   loadTexture: (region: Region) => Promise<void>
   resampleTexture: () => void
…
let textureGeneration = 0
…
  texture: { status: 'idle', mosaic: null, rgba: null },
  /** UC7: display only — never touches geometry. Only the newest load writes (same guard as load()). */
  loadTexture: async (region) => {
    const g = ++textureGeneration
    set((s) => ({ texture: { ...s.texture, status: 'loading' } }))
    const mosaic = await loadMosaic(region)
    if (g !== textureGeneration) return
    set({ texture: { status: 'ready', mosaic, rgba: { data: resampleRgba(mosaic, region, TEXTURE_N), n: TEXTURE_N } } })
  },
  resampleTexture: () => {
    const t = get().texture
    if (!t.mosaic) return
    set({ texture: { ...t, rgba: { data: resampleRgba(t.mosaic, useSettings.getState().region, TEXTURE_N), n: TEXTURE_N } } })
  },
```
`src/store/terrain.test.ts`: add one node test for `resampleTexture` on a literal mosaic (two-colour, as in the core test) through the store: set `texture.mosaic`, call `resampleTexture()`, assert the first texel colour at rotation 0 vs 90 (mirrors the core test at the store boundary; `useSettings.setState` for the rotation). Commit `feat(store): OSM mosaic loader and the texture slice`.

- [ ] **Step 4: Implement (5c)** — Context7 `/mrdoob/three.js` "DataTexture flipY colorSpace SRGBColorSpace needsUpdate" and `/pmndrs/react-three-fiber` "attach material-0 material array". `src/scene/Relief.tsx`:

```tsx
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

const PLAIN = '#d9d4c3'

/** Two groups: tops (map texture or plain) and walls + bottoms (always plain) — Ruling 8. The texture's row 0 is north and the top UVs put v = 1 at north, hence flipY. */
export function Relief() {
  const geometry = useTerrain((s) => s.geometry)
  const rgba = useTerrain((s) => s.texture.rgba)
  const mapOn = useSettings((s) => s.view.texture === 'map')
  const geo = useMemo(() => {
    if (!geometry) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(geometry.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(geometry.uvs, 2))
    g.setIndex(new THREE.BufferAttribute(geometry.indices, 1))
    g.addGroup(0, geometry.topIndexCount, 0)
    g.addGroup(geometry.topIndexCount, geometry.indices.length - geometry.topIndexCount, 1)
    g.computeBoundingBox()
    return g
  }, [geometry])
  useEffect(() => () => geo?.dispose(), [geo])
  const tex = useMemo(() => {
    if (!rgba) return null
    const t = new THREE.DataTexture(rgba.data, rgba.n, rgba.n)
    t.flipY = true
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }, [rgba])
  useEffect(() => () => tex?.dispose(), [tex])
  if (!geo) return null
  const size = geo.boundingBox!.max.x
  const textured = mapOn && tex !== null
  return (
    <mesh geometry={geo} position={[-size / 2, 0, -size / 2]}>
      <meshStandardMaterial attach="material-0" map={textured ? tex : null} color={textured ? '#ffffff' : PLAIN} flatShading roughness={0.9} />
      <meshStandardMaterial attach="material-1" color={PLAIN} flatShading roughness={0.9} />
    </mesh>
  )
}
```
`src/ui/Toolbar.tsx`: between the title and the export button: `<Segmented ariaLabel="texture" options={TEXTURES} value={texture} onChange={(texture) => set({ view: { texture } })} />` with `const TEXTURES = [{ value: 'map', label: 'Map' }, { value: 'plain', label: 'Plain' }] as const` and the store reads. `src/ui/tabs/ReliefTab.tsx` View section: a `Field label="Texture"` with the same `Segmented` above the contour row (one setting, two entry points — spec §6 lists both). `src/App.tsx`: `const texture = useSettings((s) => s.view.texture); const loadTexture = useTerrain((s) => s.loadTexture); const resampleTexture = useTerrain((s) => s.resampleTexture)` and two effects mirroring the terrain ones: `useEffect(() => { if (texture === 'map') void loadTexture({ lat, lon, sizeKm, rotationDeg }) }, [loadTexture, texture, lat, lon, sizeKm])` and `useEffect(() => { resampleTexture() }, [resampleTexture, rotationDeg])`. Add to the App comment: "texture is display-only and has its own two effects; a toggle to `map` fetches once, `plain` never fetches (Ruling 7)".

- [ ] **Step 5: Verify in the browser** — default view shows OSM on the tops, plain walls; toolbar `Plain` → plain tops, no rebuild (overlay unchanged, no `building…`), `Map` → textured again without a network round trip; rotate 45° → texture turns with the relief; the Relief tab's Texture row mirrors the toolbar. Gates green; `pnpm test` includes the store test.
- [ ] **Step 6: Commit** — `feat(texture): OSM map on the top faces, plain walls, toolbar and Relief-tab toggle`

---

### Task 6: E2E — fixtures, router hosts, four specs

**Files:**
- Create: `e2e/fixtures/download-osm.mjs`, `e2e/fixtures/osm/13/<x>/<y>.png` (run once), `e2e/fixtures/download-nominatim.mjs`, `e2e/fixtures/nominatim/{leuven,rotselaar,tremelo}.json` (run once), `e2e/navigate.spec.ts`, `e2e/drag.spec.ts`, `e2e/texture.spec.ts`
- Modify: `e2e/helpers/tiles.ts`, `e2e/helpers/hooks.ts`, `e2e/helpers/expected.ts`, `e2e/errors.spec.ts`, `e2e/fixtures/README.md`

(Dispatch as 6a fixtures + README (scripts, run, commit), 6b helpers (3 files), 6c errors.spec + navigate.spec, 6d drag.spec + texture.spec.)

**Interfaces:**
- `TileServer` gains `osmRequests: string[]` (keys `z/x/y`), `searches: { q: string; at: number }[]`, `osmMissing: Set<string>`; routes `https://tile.openstreetmap.org/{z}/{x}/{y}.png` → `e2e/fixtures/osm/`, and `https://nominatim.openstreetmap.org/search?…` → `e2e/fixtures/nominatim/<slug>.json` where `slug = q.trim().toLowerCase()`; an unknown slug answers 404 (no synthesis). The leak guard admits exactly those two hosts in addition to Terrarium.
- Probe gains `textures: { uploads: number }` counting `texImage2D` on the canvas context.
- Oracle gains `osmTiles(query): string[]` (keys the texture pipeline requests: `textureZoom` + 45° box) and `placeFixture(slug): { lat, lon, name }` (first row of the committed JSON, parsed with `parsePlaces`).

- [ ] **Step 1 (6a): downloaders** — `download-osm.mjs`: same inline geo maths as `download.mjs`'s sibling in Task 1 of plan 3, computes `textureZoom` (≤ 36 tiles, from z17 down) and the 45° box for the default region, fetches with a `User-Agent: relief-e2e-fixtures (https://github.com/Lovos98/relief)` header, 250 ms apart, writes `e2e/fixtures/osm/<z>/<x>/<y>.png`; prints the key list. Expected: z13, 16–25 tiles, ≈ 300–600 KB. `download-nominatim.mjs`: for `['Leuven', 'Rotselaar', 'Tremelo']`, fetch `NOMINATIM_URL(q)` with the same UA, 1 100 ms apart, save the raw JSON as `e2e/fixtures/nominatim/<slug>.json`. README: add both sets, their licences (OSM tiles: ODbL, © OpenStreetMap contributors; Nominatim data: ODbL), and the rule "never synthesise". Commit `test(e2e): committed OSM tiles and Nominatim responses for the navigate specs`.

- [ ] **Step 2 (6b): helpers** — `tiles.ts`: add `OSM_PREFIX`, `NOMINATIM_PREFIX`; the predicate stays "http(s) and not localhost"; in the handler, before the Terrarium branch: OSM → key from the path, push `osmRequests`, 404 if in `osmMissing` or no file, else fulfil; Nominatim → parse `q` from `URL.searchParams`, push `{ q, at: Date.now() }`, fulfil `application/json` from the slug file or 404; anything else → `leaks`. `hooks.ts`: in the context wrapper also wrap `texImage2D` (`probe.textures.uploads += 1`). `expected.ts`: `osmTiles(query)` (import `textureZoom` from `src/core/texture`) and `placeFixture(slug)` (read + `parsePlaces` from `src/store/nominatim`). Gates green; commit `test(e2e): router serves OSM and Nominatim fixtures; texture upload probe; oracle helpers`.

- [ ] **Step 3 (6c): errors.spec item 3 + navigate.spec** — rewrite the overlapping-loads test: `const a = placeFixture('rotselaar'), b = placeFixture('tremelo')`; oracle `expectedFor(`${Q}&lat=${a.lat}&lon=${a.lon}`)` etc.; `tab('Region')`; type `Rotselaar` in `#search`, Enter, click the first result (`getByRole('list', { name: 'search results' }).getByRole('button').first()`) — load A (delayed 2 500 ms as before); type `Tremelo`, Enter (the gate waits ≤ 1 s), pick → load B; assert as before. `navigate.spec.ts`:

```ts
import { expect, test } from './helpers/app'
import { expectedFor, placeFixture } from './helpers/expected'
const Q = '?foot=100&tex=plain'   // texture off: this spec is about where the region goes, not what it looks like

test('[§5 UC2] search on Enter, pick a result, the region jumps there and rebuilds', async ({ relief, page }) => {
  await relief.open(Q)
  const p = placeFixture('rotselaar')
  const e = expectedFor(`${Q}&lat=${p.lat}&lon=${p.lon}`)
  const requests = relief.tiles.requests.length
  await relief.tab('Region')
  await page.locator('#search').fill('Rotselaar')
  await page.locator('#search').press('Enter')
  const results = page.getByRole('list', { name: 'search results' })
  await expect(results.getByRole('button').first()).toHaveText(p.name)
  await expect(relief.panel.getByText('Search by Nominatim · © OpenStreetMap contributors')).toBeVisible()
  expect(relief.tiles.searches.map((s) => s.q)).toEqual(['Rotselaar'])
  await results.getByRole('button').first().click()
  await expect(relief.overlay).toContainText(`${Math.abs(p.lat).toFixed(4)}° N · ${Math.abs(p.lon).toFixed(4)}° E`)
  await expect(relief.overlay).toContainText(`${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`)
  expect(relief.tiles.requests.length).toBe(requests + e.tiles.length)
})

test('[Ruling 2] two searches are at least a second apart and never fire per keystroke', async ({ relief, page }) => {
  await relief.open(Q)
  await relief.tab('Region')
  const box = page.locator('#search')
  await box.fill('Leuven')
  await page.waitForTimeout(700)
  expect(relief.tiles.searches).toHaveLength(0)
  await box.press('Enter')
  await box.fill('Tremelo')
  await box.press('Enter')
  await expect.poll(() => relief.tiles.searches.length).toBe(2)
  expect(relief.tiles.searches[1]!.at - relief.tiles.searches[0]!.at).toBeGreaterThanOrEqual(1000)
})

test('[§5 UC3] dragging the square on the mini-map moves the centre on release only', async ({ relief, page }) => {
  await relief.open(Q)
  await relief.tab('Region')
  const map = page.getByTestId('minimap')
  await expect(map.getByText('© OpenStreetMap contributors')).toBeVisible()
  const square = map.locator('path.leaflet-interactive')
  const box = (await square.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const before = new URL(page.url()).searchParams
  const requests = relief.tiles.requests.length
  await page.mouse.move(cx, cy); await page.mouse.down()
  await page.mouse.move(cx + 40, cy + 10, { steps: 8 })
  expect(relief.tiles.requests.length, 'no load during the drag').toBe(requests)
  await page.mouse.up()
  await expect.poll(() => new URL(page.url()).searchParams.get('lon')).not.toBe(before.get('lon'))
  const after = new URL(page.url()).searchParams
  expect(Number(after.get('lon'))).toBeGreaterThan(Number(before.get('lon')))   // dragged east
  expect(Number(after.get('lat'))).toBeLessThan(Number(before.get('lat')))      // and south
  await expect.poll(() => relief.tiles.requests.length).toBe(requests + 9)
})
```

- [ ] **Step 4 (6d): drag.spec + texture.spec** —

```ts
// e2e/drag.spec.ts
import { expect, test } from './helpers/app'
import { settled } from './helpers/frames'
import { diffRatio } from './helpers/pixels'
const Q = '?foot=100&tex=plain'

test('[§5 UC4] left-drag pans the region: preview follows, one load after the 300 ms commit, centre moves against the drag', async ({ relief, page }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  await relief.open(Q)
  const canvas = page.locator('canvas')
  const clip = (await canvas.boundingBox())!
  const home = await settled(page, clip)
  const before = new URL(page.url()).searchParams
  const requests = relief.tiles.requests.length
  relief.tiles.delayNext(9, 3_000)
  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'left' })
  await page.mouse.move(cx + 120, cy, { steps: 10 }); await page.mouse.up({ button: 'left' })
  const moved = await settled(page, clip)
  expect(diffRatio(home, moved), 'the relief followed the cursor before any load').toBeGreaterThan(0.02)
  await expect.poll(() => relief.tiles.requests.length, { timeout: 5_000 }).toBe(requests + 9)
  const after = new URL(page.url()).searchParams
  expect(Number(after.get('lon'))).toBeLessThan(Number(before.get('lon')))     // dragged east → centre west
  expect(after.get('lat')).toBe(before.get('lat'))
  expect((await relief.probe()).builds).toBe(1)                                // the commit's build lands only when its raster does
})

test('[§5 UC4] right-drag orbits and loads nothing', async ({ relief, page }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  await relief.open(Q)
  const canvas = page.locator('canvas')
  const clip = (await canvas.boundingBox())!
  const home = await settled(page, clip)
  const requests = relief.tiles.requests.length
  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'right' })
  await page.mouse.move(cx + 120, cy + 40, { steps: 10 }); await page.mouse.up({ button: 'right' })
  const orbited = await settled(page, clip)
  expect(diffRatio(home, orbited)).toBeGreaterThan(0.02)
  await page.waitForTimeout(800)
  expect(relief.tiles.requests.length).toBe(requests)
  expect(new URL(page.url()).search).toContain('lat=50.883073&lon=4.701060')
})
```

```ts
// e2e/texture.spec.ts
import { expect, test } from './helpers/app'
import { osmTiles } from './helpers/expected'

test('[§5 UC7][Ruling 7] the default map texture fetches exactly the OSM set once and uploads a texture; plain fetches nothing', async ({ relief, page }) => {
  await relief.open('?foot=100')
  const set = osmTiles('?foot=100')
  await expect.poll(() => relief.tiles.osmRequests.length, { timeout: 15_000 }).toBe(set.length)
  expect([...relief.tiles.osmRequests].sort()).toEqual([...set].sort())
  await expect.poll(async () => (await relief.probe()).textures.uploads).toBeGreaterThan(0)
  const { builds } = await relief.probe()
  await relief.toolbar.getByRole('radiogroup', { name: 'texture' }).getByRole('radio', { name: 'Plain' }).click()
  await page.waitForTimeout(500)
  await relief.toolbar.getByRole('radiogroup', { name: 'texture' }).getByRole('radio', { name: 'Map' }).click()
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds, 'UC7: a texture toggle never rebuilds').toBe(builds)
  expect(relief.tiles.osmRequests.length, 'the mosaic is kept; toggling back does not refetch').toBe(set.length)
  await expect.poll(() => new URL(page.url()).searchParams.get('tex')).toBe('map')
})

test('[Ruling 7] tex=plain never touches OSM', async ({ relief }) => {
  await relief.open('?foot=100&tex=plain')
  await relief.page.waitForTimeout(1_000)
  expect(relief.tiles.osmRequests).toEqual([])
})
```
Note for 6d: the first drag test's `builds === 1` holds because the commit's load is delayed 3 s and the assertion runs right after the 9 requests are issued; if the run is slow enough for the delayed tiles to land first, assert `≤ 2` and say so.

- [ ] **Step 5: Verify** — each spec green locally (chromium, `--workers=1`); `pnpm e2e` on CI green after the push. Commit per sub-dispatch: `test(e2e): item 3 through search picks; UC2/UC3 navigate spec`, `test(e2e): UC4 drag spec and the texture spec`.

---

### Task 7: Handoff

Controller writes `docs/superpowers/handoffs/<date>-plan2b-done.md`: what works, rulings, deferred minors, commits; spec stays v1.5.

---

### Task 8: Corner labels in 3D (owner decision 2026-09-06: always on, coordinates only)

**Files:**
- Create: `src/scene/CornerLabels.tsx`
- Modify: `src/App.tsx` (mount inside `DragGroup`, after `TileCuts`)
- Test: `e2e/navigate.spec.ts` (one more test) — or `e2e/labels.spec.ts` if navigate.spec is not yet on the branch

**Interfaces:**
- Consumes: `regionCorners(region)` (core/geo) — returns `[NW, NE, SE, SW]` of the *rotated* square; the mesh corner `(−f/2, −f/2)` is raster cell (0, 0) = `corners[0]`, then clockwise: `(+f/2, −f/2)` = `[1]`, `(+f/2, +f/2)` = `[2]`, `(−f/2, +f/2)` = `[3]` (same convention as `resample.ts`: row 0 north, column 0 west, before rotation). `footprintMM` from settings.
- Produces: four `<div data-testid="corner-label">` elements with text `50.9190° N · 4.6443° E` (the overlay's format: `Math.abs(v).toFixed(4)` + hemisphere letter), rendered by drei's `Html` (Context7 2026-09-06: `Html` "ties HTML content to any object of your scene, projected to the object's whereabouts"; `center` adds a −50 %/−50 % transform; `pointerEvents` prop; `zIndexRange` default `[16777271, 0]`).

- [ ] **Step 1: Failing E2E test** (append to `e2e/navigate.spec.ts`, or a new `e2e/labels.spec.ts` with the same imports):

```ts
test('[§6] the four corner labels carry the rotated corners’ coordinates', async ({ relief, page }) => {
  const q = '?foot=100&tex=plain&rot=30'
  await relief.open(q)
  const s = parseSettings(q)                       // import { parseSettings } from '../src/store/url'
  const corners = regionCorners(s.region)          // import { regionCorners } from '../src/core/geo'
  const fmt = (p: { lat: number; lon: number }) =>
    `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? 'N' : 'S'} · ${Math.abs(p.lon).toFixed(4)}° ${p.lon >= 0 ? 'E' : 'W'}`
  const labels = page.getByTestId('corner-label')
  await expect(labels).toHaveCount(4)
  await expect(labels).toHaveText(corners.map(fmt))   // same order as regionCorners: NW, NE, SE, SW of the rotated square
  const { builds } = await relief.probe()
  await relief.tab('Region')
  await relief.setStepper('rot', 45)
  await expect(labels.first()).toHaveText(fmt(regionCorners({ ...s.region, rotationDeg: 45 })[0]!))
  expect((await relief.probe()).builds).toBe(builds + 1)   // the rotation rebuilt once; labels themselves never post anything
})
```

- [ ] **Step 2: Run** — fails: zero `corner-label` elements.

- [ ] **Step 3: Implement** — `src/scene/CornerLabels.tsx` (Context7 `/pmndrs/drei` "Html" before writing):

```tsx
import { Html } from '@react-three/drei'
import { regionCorners } from '../core/geo'
import { useSettings } from '../store/settings'

const fmt = (p: { lat: number; lon: number }) =>
  `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? 'N' : 'S'} · ${Math.abs(p.lon).toFixed(4)}° ${p.lon >= 0 ? 'E' : 'W'}`

/**
 * §6: one label per relief corner with that corner's coordinates. Mesh corner (−f/2, −f/2) is raster (0, 0),
 * which resample.ts samples at the rotated square's local north-west — regionCorners()[0]; the rest go clockwise.
 * Coordinates only: under rotation the local corners are not the compass corners. Display only, no store writes.
 */
export function CornerLabels() {
  const region = useSettings((s) => s.region)
  const f = useSettings((s) => s.print.footprintMM)
  const corners = regionCorners(region)
  const at: [number, number][] = [[-f / 2, -f / 2], [f / 2, -f / 2], [f / 2, f / 2], [-f / 2, f / 2]]
  return (
    <>
      {at.map(([x, z], k) => (
        <Html key={k} position={[x, 0, z]} center pointerEvents="none" zIndexRange={[5, 0]}>
          <div data-testid="corner-label" className="whitespace-nowrap rounded bg-canvas/80 px-1 font-mono text-[10px] text-dim">
            {fmt(corners[k]!)}
          </div>
        </Html>
      ))}
    </>
  )
}
```
`src/App.tsx`: `<CornerLabels />` as the last child of `<DragGroup>` so the labels follow the drag preview. `zIndexRange={[5, 0]}` keeps the labels under the toolbar (`z-10`) and the overlay.

- [ ] **Step 4: Verify** — spec green; in the browser the labels sit at the four base corners, follow orbit/zoom, update on rotation and on a 3D drag commit, and stay under the toolbar. `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 5: Commit** — `feat(scene): coordinate labels at the four relief corners`

## Self-review

- Spec coverage: UC2 (T2, T3, T6), UC3 (T3, T6), UC4 (T4, T6), UC7 texture (T5, T6), §4.1 `texture` key (T0), §4.4 sources (T0, T2, T5), §6 toolbar/Region tab/hint (T3–T5), §7.1 step 7 UVs with walls tinted (T1, T5), interim removal (T0, T3, T4), §11 Q2 (T0).
- Placeholders: none — every step carries its code or exact edit.
- Types: `topIndexCount` (T1 → T5), `dragToCentre` (T4a → T4b), `RgbaMosaic`/`resampleRgba`/`textureZoom` (T5a → T5b/T6), `TextureState.rgba` (T5b → T5c), `TileServer.osmRequests/searches` and `placeFixture/osmTiles` (T6b → T6c/6d) — names match across tasks.
