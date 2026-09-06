# Plan 2b — Navigate: mini-map, search, drag-to-move, map texture (design)

Date 2026-09-06. Spec `docs/spec.md` v1.4 → v1.5 after this design. Brainstorm was short by the owner's
instruction; every UX choice below is a **Ruling** the owner can reverse.

## Goal

Spec §2 goals 1 and 2 in full: choose a region by searching a place, dragging a square on a map, or dragging
the 3D terrain; see the relief textured with the map or plain. Removes the three interim pieces named in
the plan-2 handoff (centre steppers, hint copy, spec §6 interim sentences).

## Architecture

Four independent slices, each behind the existing stores. Nothing new talks to the worker; the only
`core` change is a one-line reorder so top faces come first in the index buffer.

```
src/store/nominatim.ts     search(q) → Result[]; ≥ 1 s between requests (throttle), parse + validate
src/store/texture.ts       OSM tiles for the region → 1024² canvas, rotation applied → CanvasTexture
src/store/settings.ts      view.texture 'map' | 'plain' (URL key `tex`, default map)
src/store/terrain.ts       dragOffsetM: {east, north} | null — preview offset kept until the next raster lands
src/scene/DragRegion.tsx   left-drag pans the region on a ground plane; right-drag orbits; 300 ms debounce
src/scene/Relief.tsx       two material groups: tops (map texture or plain) and walls (flat tint)
src/ui/MiniMap.tsx         react-leaflet: OSM TileLayer with attribution, region polygon, drag on the polygon
src/ui/Search.tsx          input + Enter → results (≤ 5) → pick; Nominatim attribution beside the results
src/ui/tabs/RegionTab.tsx  Search, MiniMap, size/rotation; centre steppers removed
src/ui/Toolbar.tsx         texture toggle (Segmented map / plain) beside the export button
src/ui/Overlay.tsx         hint: "Drag moves the region · Scroll zooms · Right-drag orbits"
```

Dependency direction unchanged (`ui → store → worker → core`, `scene → store`).

## Rulings (UX and scope)

1. **Search lives in the Region tab only.** Spec §6 lists a search field in the toolbar as well; two inputs
   for one job means duplicated state. UC2 ("type in the Region tab") is the literal. Spec §6 toolbar line
   becomes "texture toggle, export". Costs one spec edit.
2. **Search fires on Enter (or the button), never per keystroke.** Nominatim's usage policy forbids
   autocomplete; the ≥ 1 s throttle still applies to repeated Enters. Results show `display_name`, ≤ 5.
3. **Referer satisfies Nominatim's identification requirement** (spec §11 question 2 → decided). Browsers
   send it; the app cannot set a User-Agent. If Nominatim ever blocks, Photon is the swap — one URL and
   one parser in `store/nominatim.ts`.
4. **`<place>` in the export filename stays `<lat>-<lon>`.** A place name would have to live in the URL to
   survive reload, and the URL is the whole state (§3.4). Spec UC9's "until search exists" clause goes.
5. **The mini-map square is the rotated region polygon** (four corners from `regionCorners`), not an
   axis-aligned rectangle, so rotation is visible. Dragging the polygon moves the centre; the map does not
   pan during that drag; the centre commits on release (UC3). Map zoom fits the region on size change only,
   never on centre change, so the user's own zoom is not fought.
6. **3D drag = left button on the ground plane; orbit = right button; zoom = wheel** (UC4). OrbitControls
   `mouseButtons` set to `{ LEFT: undefined, MIDDLE: DOLLY, RIGHT: ROTATE }`. During the drag the relief
   group is translated by the drag delta (no settings change); on release the centre is committed after
   300 ms; the translation stays until the next raster lands, so the old relief does not jump back while
   the new one loads (§4.3 "the view is never blank").
7. **Map texture: 1024² canvas from OSM tiles over the 45° fetch box, rotation applied with a canvas
   affine, capped at zoom where the box needs ≤ 36 tiles.** Fetched only while `texture === 'map'`; a
   toggle never rebuilds geometry (UC7) and `plain` never fetches OSM. Missing OSM tiles are painted the
   plain tint, not left transparent.
8. **Walls stay a flat tint under the map texture.** Top faces are emitted first in `core/relief.ts`
   (`columns()`), and `ColumnGeometry` gains `topIndexCount`; `Relief.tsx` adds two geometry groups. Same
   triangles, same closedness, one extra number — the STL is unaffected.
9. **E2E adds fixtures, not modes:** one committed Nominatim JSON (real response for "Leuven") and the OSM
   tiles of the default region at the texture zoom, served by the router alongside Terrarium. Tests that
   move the region run with `tex=plain`, so the OSM fixture set stays small.

## Data flow

- **Search:** `Search.tsx` → `search(q)` (throttled fetch, JSON parsed and validated: `lat`, `lon`,
  `display_name` as numbers/strings, else dropped) → results state (component-local) → pick →
  `useSettings.set({ region: { lat, lon } })` → `App` effect → `load()`.
- **Mini-map:** reads `region`; polygon from `regionCorners`; `pointerdown` on the polygon disables map
  dragging and records the start latlng; `pointermove` on the map moves a local copy of the centre (polygon
  follows); `pointerup` → `set({ region: { lat, lon } })`, map dragging re-enabled. External changes (search,
  3D drag) re-centre the map through a `useEffect` on `region.lat/lon`.
- **3D drag:** `DragRegion` renders an invisible ground plane the size of the footprint; `onPointerDown`
  (button 0) captures the pointer, `onPointerMove` computes the delta in mm on the plane → metres
  (`sizeKm·1000 / footprintMM`) → rotated by `rotationDeg` → `metersToLonLat` for the commit, and sets
  `dragOffsetM` for the visual translation; `onPointerUp` commits after 300 ms; `terrain.load()` clears
  `dragOffsetM` when its raster lands.
- **Texture:** `texture.ts` `loadTexture(region)` → OSM tiles (same retry policy as Terrarium) → mosaic
  canvas → 1024² canvas via `ctx.setTransform` (rotation, scale, translate) → `THREE.CanvasTexture`
  (`flipY` per UV convention, `colorSpace = SRGBColorSpace`). Stored in the terrain store as
  `mapTexture: CanvasTexture | null`; `Relief.tsx` uses it for the tops group when `view.texture === 'map'`.

## Error handling

- Search: network failure or non-2xx → inline "Search failed, try again" under the input; empty result →
  "No results". Throttle wait is shown as a disabled button, not a spinner.
- Mini-map: tile failures are Leaflet's own grey tiles; attribution always rendered (never
  `attributionControl: false`).
- Texture: a failed tile is painted the plain tint; every tile failing → texture stays `null` and the
  tops render plain, with the Relief tab's View row saying "map texture unavailable". Never an error
  banner — texture is display-only.
- 3D drag: a pointer cancel releases without committing; a drag shorter than 4 px is a click and commits
  nothing.

## Testing

- Unit (`core`): `columns()` emits top faces first and `topIndexCount === 2 × cells`; existing closedness
  and volume tests unchanged. `store/nominatim.ts` parse/validate on a literal JSON fixture; throttle with
  real timers at 50 ms scale (the interval is a parameter).
- E2E (fixture router extended with the OSM and Nominatim prefixes; anything else still leaks):
  - search: Enter → one Nominatim request → results with attribution → pick → centre in the overlay,
    one load, one build; two Enters within 1 s → second request ≥ 1 s after the first (request
    timestamps in the router).
  - mini-map: OSM attribution visible; polygon drag → centre changes on release only (request count
    unchanged during the drag, one load after); search result re-centres the map.
  - 3D drag: left-drag → one load with a centre that moved in the dragged direction after ≥ 300 ms;
    right-drag → zero loads and the frame changed; `dragOffsetM` visible as a translated mesh (pixel diff)
    before the raster lands.
  - texture: default `tex=map` requests the OSM fixture set and builds a `CanvasTexture` (probe counts
    `texImage2D` uploads); `tex=plain` requests no OSM tile; toggling posts no build message.
- Spec §8 gains the two new fixture kinds in the E2E row.

## Spec edits (v1.5)

§4.1 `ViewSettings.texture` "built with the map layer (plan 2b)" → built; §4.4 table: OSM tiles and
Nominatim now used; §5 UC9 `<place>` clause; §6 toolbar list, the two interim sentences removed, Region
tab wording; §11 question 2 decided; revision line.
