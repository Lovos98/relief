# Relief — Product Specification

Pick any region on a map, get a 3D-printable stepped relief of it. Runs entirely in the
browser at `relief.laurensvos.be`. This document is the source of truth for WHAT the
product does and WHY; implementation plans under `docs/superpowers/plans/` say HOW.

## 1. Context

In May 2026 a Python tool (`Archive/leuven-topology`) produced a stepped relief of Leuven
(8 × 8 km, 10 m steps) for a 3D print. It worked once, for one place, on one machine, with
a 500 MB data folder. Relief turns that into a tool anyone can use from a URL, and into a
portfolio piece for laurensvos.be.

The Python tool's decisions carry over where they were right: contour intervals as
physical plates, the scale math, smoothing before quantising, and multi-tile output for
printers smaller than the footprint.

## 2. Goals

v1 delivers, end to end, without a backend:

1. Choose a square region anywhere in the world by searching a place, dragging a square
   on a map, or dragging the 3D terrain itself.
2. See the stepped relief in an isometric 3D view, textured with the map or plain, with
   contour lines, rebuilt live as settings change.
3. Configure step height, plate height, base, smoothing, footprint, and printer bed.
4. Download a closed, printable STL, split into tiles that fit the chosen printer bed.
5. Share the exact state as a URL.

### Non-goals for v1 (named so they are not accidentally built)

- 3MF export with tile placement, and the 50 × 50 mm test cutout. **v2.**
- Smooth-edge geometry and the median smoothing method. **v2** — the stepped column mesh is
  the product; the Python tool's other strategies were never printed.
- Flemish 1 m DHM or any source finer than ~30 m. **v2**, needs a backend or preprocessing.
- Accounts, saving, project lists. The URL is the project.
- Undo/redo. There is nothing to edit except settings.
- Mobile-first layout. Desktop ≥ 1024 px first; smaller screens get a stacked fallback.
- A Rust/WASM core. See §10.

## 3. Architectural pillars

1. **Static site, no backend.** Elevation from AWS's public Terrarium tiles, map tiles from
   OpenStreetMap, search from Nominatim, export built in the browser. Nothing to run,
   nothing to leak.
2. **`core/` is pure.** No React, no three.js, no DOM. Rasters in, typed arrays out.
   Testable without a browser; replaceable by another implementation behind the same
   signatures.
3. **Heavy work in a Web Worker.** Not for speed — for a 3D view that keeps orbiting while
   a region rebuilds. Typed arrays cross the boundary zero-copy.
4. **The URL is the settings store.** Hydrate from it on load, write back (debounced) on
   every change. No localStorage, no save button.
5. **Closed by construction.** Geometry is generated per grid cell as closed columns, split
   at every plate level so neighbouring faces share whole edges; there is no boolean
   operation anywhere. Where two diagonal plateaus touch only at a corner, the shared
   vertical edge belongs to four faces — a non-manifold edge that is inherent to column
   geometry and that slicers accept. "Closed" therefore means: every edge is used an even
   number of times with balanced orientation, which still catches any missing wall. Tiles
   are generated from sub-rasters, never cut from a mesh.
6. **Print resolution drives the grid, not the data.** The source raster is resampled to a
   grid whose cell size in millimetres is chosen for the print, so tile boundaries fall on
   cell boundaries and mesh density follows the footprint.

## 4. Data and state

### 4.1 Settings (all in the URL)

```ts
type RegionSettings = { lat: number; lon: number; sizeKm: number; rotationDeg: number }
type ReliefSettings = {
  stepM: number            // elevation per plate, default 10
  plateMM: number          // printed height per plate, default 5
  baseMM: number           // solid base under the lowest plate, default 3
  smoothSigma: number      // Gaussian σ in cells before quantising; 0 = off. Default 1.5
}
type PrintSettings = {
  footprintMM: number      // width of the whole model, default 297 (A3)
  bed: { preset: 'a1mini' | 'a1' | 'x1' | 'mk4' | 'custom'; widthMM: number; depthMM: number }
  marginMM: number         // default 5
  tilesOverride?: { cols: number; rows: number }   // may only exceed the derived plan
}
type ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean }
```

Defaults reproduce the Leuven print: 50.883073 N, 4.701060 E, 8 km, 0°, 10 m, 5 mm,
3 mm, σ 1.5, A3, Bambu X1 (256 × 256), 5 mm margin, map texture,
contours on, cuts off.

Limits: `sizeKm` 1–25. Above 25 km the grid gets too large to export comfortably and 30 m
data no longer says much per plate.

### 4.2 Derived values (shown grey, never editable)

```
mmPerMeterXY   = footprintMM / (sizeKm * 1000)
mmPerMeterZ    = plateMM / stepM
exaggeration   = mmPerMeterZ / mmPerMeterXY
scale          = 1 : round(1 / mmPerMeterXY * 1000)
plateauCount   = floor((hMax - hMin) / stepM) + 1
totalHeightMM  = baseMM + (plateauCount - 1) * plateMM
usableBedMM    = bed - 2 * marginMM  (per axis)
tilePlan       = { cols: ceil(footprintMM / usableBedW), rows: ceil(footprintMM / usableBedD) }
tileWidthMM    = footprintMM / cols
tileDepthMM    = footprintMM / rows
gridN          = the multiple of lcm(cols, rows) nearest to footprintMM / 0.5 mm   (§3.6: tile edges on cell edges)
cellMM         = footprintMM / gridN                                                (0.5 mm exactly when the plan divides 594)
```

`tilesOverride` is accepted only if `cols >= tilePlan.cols && rows >= tilePlan.rows`.
Choosing fewer tiles than fit is not a setting; it is a print that does not fit.

### 4.3 Terrain state (not in the URL)

```ts
type TerrainState =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number }
  | { status: 'ready'; raster: Float32Array; width: number; height: number;
      hMin: number; hMax: number; missing: number; partial: boolean }
  | { status: 'error'; message: string }
```

`missing` is the number of tiles still absent after retries; `partial` is `missing > 0`.
A missing tile (sea, outside coverage) is filled with 0 m. The banner names the count. The previous `ready` raster stays on screen during `loading` and after
`error`; the view is never blank once something has loaded.

### 4.4 External sources

| Source | URL | Notes |
| --- | --- | --- |
| Elevation | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` | `h = R*256 + G + B/256 − 32768`. Zoom: smallest `z ≤ 14` whose ground resolution at the region's latitude is ≤ 30 m. |
| Map tiles | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Attribution "© OpenStreetMap contributors" always visible. Usage policy allows a low-traffic tool; MapTiler is the swap if that changes. Fetched only while `texture` is `map`; ≤ 36 tiles per texture at a zoom chosen for a 1024² texture. |
| Search | `https://nominatim.openstreetmap.org/search?q=…&format=json&limit=5` | ≥ 1 s between requests, attribution shown next to results. Search fires on Enter, never per keystroke; the browser's Referer identifies the app. |

Failed tile fetches retry twice with backoff; a tile still missing after that is `partial`
data, not an error. A network failure on every tile is an `error`.

## 5. Use cases

| # | Use case | Behaviour |
| --- | --- | --- |
| UC1 | Open the app | Leuven defaults load; relief appears within a few seconds; URL is populated. |
| UC2 | Search a place | Type in the Region tab, pick a result, region centre jumps there, relief rebuilds. |
| UC3 | Drag the square on the mini-map | Centre follows the drag; rebuild on release. |
| UC4 | Drag the terrain in 3D | Left-drag pans the region (not the camera); rebuild on release, debounced 300 ms. Right-drag orbits, scroll zooms. |
| UC5 | Change size or rotation | Size or centre → tiles refetched for the 45° bounding box (covers every rotation); rotation, footprint, bed and margin → resampled from the kept mosaic; rebuild. |
| UC6 | Change any Relief setting | Rebuild from the cached raster; no refetch. Under 1 s for 8 km in v1; the 200 ms target applies once the geometry sink writes typed arrays instead of JS arrays (first task of plan 2). |
| UC7 | Toggle texture / contours / cuts | Display only; no rebuild of geometry. |
| UC8 | Set footprint or bed | Tile plan and tile size update; cut lines update if shown. |
| UC9 | Export STL | Worker builds per-tile solids; 1 × 1 → `relief-<place>-<size>km-<step>m.stl` (`<place>` is `<lat>-<lon>` to three decimals; a place name is not part of the URL state, so it cannot survive a reload); more → `.zip` with one `.stl` per tile. A 2 × 2 plan uses compass names (`sw`, `se`, `nw`, `ne`); larger plans use `r{row}c{col}`, row 1 at the south. Button shows progress and is disabled while running. |
| UC10 | Share | Copy the URL; opening it reproduces the exact state. |
| UC11 | Partial or failed data | Region tab shows "partial data: N tiles missing" or the error with a retry button. Previous relief stays. |
| UC12 | Region too large | Size stepper stops at 25 km; the URL is clamped on load. |

## 6. User interface

Layout A from the brainstorm: the gridplanner model.

- **Viewport**: full-bleed three.js canvas, dark background, isometric default camera
  (azimuth 45°, elevation ~35°), orbit controls, `R` resets the view. Bottom-left overlay:
  centre coordinates, size, elevation range, in monospace. Each corner of the relief carries a
  small monospace label with that corner's latitude and longitude (four decimals, no compass
  letters — under rotation the raster's north-west corner is not geographic north-west);
  display only. Bottom-centre hint: "Drag moves the region · Scroll zooms · Right-drag
  orbits". Loading state: a thin progress bar at the top of the viewport and a dimmed previous
  relief.
- **Toolbar** (floating, top-centre): texture toggle, export.
- **Panel** (right, 320 px, three tabs):
  - *Region*: search, mini-map (Leaflet, OSM tiles, draggable square, attribution), size
    and rotation steppers, corner coordinates, derived: source, elevation range, tile count
    and bytes. UC11's banners and their Retry button live in this tab, and the tab label
    carries a `!` while data is partial or failed.
  - *Relief*: step, plate height, base; derived plateaus and total height, exaggeration.
    Smoothing sigma (0 = off). View: texture, contours, cuts. Note: "View settings do not
    affect the export."
  - *Print*: footprint presets A4 / A3 / custom width; derived scale. Bed preset or
    custom width × depth, margin; derived tile plan with a small grid preview, tile size,
    estimated volume and weight (PLA 1.24 g/cm³). Export STL button.
- **Panel components** are copied from gridplanner (`Panel`, `Stepper`, `Segmented`,
  `Toggle`, toolbar styling) so the two tools look like siblings.
- **Below 1024 px** the panel stacks under the viewport. Nothing is hidden, nothing is
  redesigned.

Copy is English. Numbers use the unit as a suffix inside the control (`10 m`, `5 mm`).

## 7. Module layout

```
src/
  core/                  pure TypeScript, no React/three/DOM imports (enforced by a test)
    terrain.ts           decodeTerrarium(png: ImageData) → Float32Array
    geo.ts               WGS84 ↔ tile xyz, metres per pixel, region → tile list, rotation
    resample.ts          bilinear resample of the fetched mosaic to the print grid, with rotation
    settings.ts          settings types, defaults, and clamping
    derive.ts            the derived values of §4.2 from the settings
    relief.ts            prepare(raster, params) → Prepared; columns(prepared, params) → ColumnGeometry;
                         buildRelief = prepare → columns + contours
    contours.ts          marchingSquares(raster, levels) → Float32Array line segments
    tiling.ts            tilePlan(print) → TilePlan; gridSize; cropPrepared(prepared, plan, tile)
    export/stl.ts        toStl(geometry) → ArrayBuffer (binary STL, mm)
    export/zip.ts        zipStls(entries) → Blob (fflate)
  worker/
    handle.ts            pure message handler: {type:'build'|'export', raster, params} → typed arrays
    relief.worker.ts     postMessage shell around handle()
  store/
    settings.ts          zustand; URL hydration and write-back
    terrain.ts           zustand; TerrainState and the fetch pipeline
  scene/                 React Three Fiber
    Relief.tsx  Contours.tsx  TileCuts.tsx  IsoCamera.tsx  DragRegion.tsx
  ui/
    Toolbar.tsx  Panel.tsx  Overlay.tsx  MiniMap.tsx
    kit/         the shared controls: Button.tsx Stepper.tsx Segmented.tsx Toggle.tsx Field.tsx
    tabs/        RegionTab.tsx  ReliefTab.tsx  PrintTab.tsx  TileGrid.tsx
  App.tsx
```

Dependency direction: `ui → store → worker → core`; `scene → store`. `core` imports
nothing from the other folders. Components never talk to the worker directly.

### 7.1 Relief algorithm (`core/relief.ts`)

1. **Resample** the fetched mosaic to the print grid: the cell is `footprintMM / gridN` per
   §4.2, which is 0.5 mm exactly whenever the tile plan divides the grid — an A3 footprint is
   594 × 594 cells and a 2 × 2 tile plan gives 297 × 297 per tile. Bilinear, rotation applied
   here.
2. **Smooth** (optional): Gaussian blur with σ in cells. Removes 30 m staircase noise
   before quantising; without it plateau edges fray.
3. **Quantise**: `plateau = floor((h − hMin) / stepM)`.
4. **Columns** (stepped edges): every cell is a rectangular column from the base plane to
   `baseMM + plateau × plateMM`. Top face always; a side wall only where the neighbour's
   plateau differs, spanning the lower to the higher of the two; one bottom face per tile.
   Result: one closed manifold per tile.
5. **Smooth edges** (alternative to 4): **v2**, see §2. A continuous surface over the
   quantised field with rounded transitions, same interface, different vertex generator.
   Ported from the Python tool's strategy dropdown.
6. **Contours**: marching squares on the *smoothed* field at every plateau level. Display
   only.
7. **UVs**: the top faces map onto the OSM mosaic; walls take a flat per-plateau tint.

## 8. Testing strategy

No mocks anywhere. Tests assert values in, values out, or a real browser.

| Layer | What | Tooling |
| --- | --- | --- |
| Unit, `core/` | Known rasters — flat, ramp, pyramid, saddle, two-level step — with exact expected plateau counts, triangle counts, and volumes. Terrarium decode against hand-computed pixels. Geo math against published tile coordinates. Resample + rotation round-trips. Tile plan for every bed preset and the override rule. | Vitest |
| Export round-trip | Parse the produced STL back: triangle count matches, the mesh is closed (every edge used an even number of times with balanced orientation; four-face edges at diagonal plateau contacts allowed), volume equals Σ column volumes from the raster. Zip contains one entry per tile with the expected names. | Vitest |
| Worker contract | `worker/relief.worker.ts` is a thin `postMessage` shell around `handle(msg)` in `worker/handle.ts`; the test calls `handle()` directly: typed arrays of the expected lengths come back, and a second build while one is running is queued, not lost. | Vitest |
| Purity guard | A test that fails if any file under `core/` imports from `react`, `three`, `zustand`, or references `window`/`document`. | Vitest |
| E2E | Load the app with fixture tiles served locally (no live AWS/OSM in CI), wait for the relief, change step, assert plateau count in the overlay, export, assert a non-empty download with a valid STL header and the expected triangle count. | Playwright |

Coverage target for `core/`: 90 % lines. UI coverage is not measured; the E2E run is
the UI test.

## 9. Implementation phasing (informational; the plan elaborates)

0. Process import from a sibling project (agents, hooks, rules, templates, CLAUDE.md), Vite
   scaffold, pnpm, vitest, playwright, MIT licence, public GitHub repo `Lovos98/relief`,
   GitHub Actions running typecheck + unit + E2E on every push.
1. `core/`: terrain decode, geo, resample, relief (stepped), tiling, STL, zip — with tests.
2. Worker + stores + URL state.
3. Scene: relief mesh, isometric camera, texture toggle, contours.
4. UI: panel, tabs, steppers, mini-map, search, drag-to-move.
5. Export flow, tile cut lines, progress and error states.
6. E2E, Vercel deploy, `relief.laurensvos.be` CNAME, headers, README with the Leuven
   print photo, portfolio card on laurensvos.be.
- v2 candidates: 3MF with tile placement, 50 mm test cutout, smooth-edge variants, 1 m
  DHM, Rust core.

## 10. Key design choices and trade-offs

- **Columns, not CSG.** three-bvh-csg powers gridplanner because bins need pockets cut
  out. A relief is a heightfield: everything derives from the grid, and per-cell columns are
  closed by construction. CSG would add a dependency, runtime cost, and the classic
  non-manifold failure modes, for nothing.
- **Grid at print resolution.** Resampling the data to 0.5 mm cells means the mesh
  density is a print decision, and tiles always split on cell boundaries. The cost is that
  30 m data gets oversampled ~4× — harmless, the smoothing pass handles it.
- **TypeScript, not Rust.** 8 km at 30 m is 270 × 270 source cells and a 594² print grid;
  build time is tens of milliseconds. Rust/WASM would speed up what is already fast and add
  a toolchain. The narrow `buildRelief` signature keeps that door open for the 1 m DHM.
- **Vite, not Next.** gridplanner uses Next as a bundler only. Relief has no routes and no
  server; Vite produces a smaller static bundle with less machinery.
- **Web Worker from day one.** Cheap now, painful to retrofit once the store and scene
  assume synchronous rebuilds.
- **STL per tile in a zip, not one STL.** A single STL with several tiles is one object to
  a slicer; users would have to split it. One file per tile, named by position, is what a
  slicer expects. The zip needs fflate (8 KB), which 3MF needs anyway.
- **OSM tiles directly.** Free, no key, fine for portfolio traffic. If traffic grows, the
  tile URL template is the only thing that changes.

## 11. Open questions

1. A photo of the printed Leuven relief for the README and the portfolio card. Without it
   the hero is a render.
2. Nominatim requires a valid identifying `User-Agent` or `Referer`. **Decided — Referer.**
   Browsers send it and the app cannot set a User-Agent; Photon is the swap if Nominatim
   objects.
3. Whether the "smooth edges" variant ships in v1 or moves to v2 with the other extras.
   **Decided — v2** (see §2). The spec listed it in v1 because the Python tool had it; it is
   the least-tested part.

## 12. References

- Terrarium tile format and endpoint: Mapzen/AWS "Terrain Tiles" open data registry.
- OpenStreetMap tile usage policy; Nominatim usage policy.
- `Personal/gridplanner` — UI components and visual language to copy.
- `Archive/leuven-topology` — the Python origin: scale math, smoothing, tile export.
- Brainstorm mockups: `.superpowers/brainstorm/*/content/{layout-v2,panel}.html`.

## Revision history

- v1 — 2026-09-05 — initial specification from the brainstorm (five approved sections).
- v1.1 — 2026-09-05 — §2, §3.5, §8: "watertight/manifold" relaxed to "closed" after Task 4 found the four-face edge at diagonal plateau contacts.
- v1.2 — 2026-09-05 — §4.3 ready.missing; §5 UC6 latency target staged; after the final review.
- v1.3 — 2026-09-05 — §2, §4.1, §4.2, §5, §6, §7, §11: edges/median to v2; tile plan per axis and grid rule; rotation resamples; interim centre steppers and hint copy; module split for tiled export. Before plan 2.
- v1.4 — 2026-09-06 — §7.1 step 1 defers the cell size to §4.2's gridN rule. After plan 2.
- v1.5 — 2026-09-06 — §4.1, §4.4, §5 UC9, §6, §11: search in the Region tab only, texture and search sources, corner labels, interim sentences removed, Referer decided. Before plan 2b.
