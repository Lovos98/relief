# Scout report — worker perf, smoothing history, geographic scope

Read-only investigation, 2026-09-07. Repo at `9bf24ae`. Nothing edited.
Bench numbers: node 22.23 on this Mac, `esbuild`-bundled `src/core/**` run directly on
synthetic 594² hills (same fixture as `test/relief.bench.ts`); two other agents were
active, so treat them as ±20 %. They agree with the handoff figures (42–56 ms build).

---

## Question 1 — what the worker does, and whether it is optimised

### 1.1 What runs where

**Worker** (`src/worker/relief.worker.ts:5-12` shell → `src/worker/handle.ts:19-43`):

| request | steps | files |
|---|---|---|
| `build` | `prepare` = `gaussianBlur` + `quantise` → `columns` → `contourSegments` | `relief.ts:15-18`, `smooth.ts:4-26`, `relief.ts:5-12`, `relief.ts:89-146`, `contours.ts:21-48` |
| `export` | `prepare` once (`handle.ts:25`) → per tile `cropPrepared` → `columns` → `toStl` (`handle.ts:33-34`) → `zipStls` when > 1 tile (`handle.ts:40`); progress per tile | `tiling.ts:32-46`, `export/stl.ts:2-25`, `export/zip.ts:10-20` |

**Main thread**, per event:

| event | work | measured (default Leuven) | where |
|---|---|---|---|
| region load | 9 Terrarium fetches, `createImageBitmap` + `OffscreenCanvas.getImageData` + `decodeTerrarium` (0.1 ms/tile), `assembleMosaic` row-memcpy into 768×768 f32 (2.4 MB) | network-bound | `store/tiles.ts:8-24`, `core/mosaic.ts:3-25`, `store/terrain.ts:92-119` |
| load / rotation / grid change | `resampleRegion` 768² → 594² bilinear with per-cell `metersToLonLat` + `lonLatToTile` (cos, tan, cos, log), then a min/max scan | **21 ms** | `core/resample.ts:10-29`, `store/terrain.ts:57-63`, `App.tsx:37` |
| texture load | 20 OSM fetches at z13, drawn onto a 1024×1280 `OffscreenCanvas`, `getImageData` → 5.2 MB RGBA mosaic kept in the store | network-bound | `store/texture.ts:26-47` |
| **every rotation step** | `resampleRgba` 1024² nearest-neighbour with the same per-texel trig → 4.19 MB `Uint8ClampedArray` → new `DataTexture` upload | **61 ms + 4 MB GPU upload** | `core/texture.ts:15-37`, `store/terrain.ts:151-155`, `App.tsx:55`, `scene/Relief.tsx:30-37` |
| every build result | `BufferGeometry` over the transferred arrays, `computeBoundingBox` over 8.8 M floats, GPU upload of 76 MB | ~10 ms + upload | `scene/Relief.tsx:13-25` |
| export result | `new Blob([res.file])` (browser copies 75 MB), object URL, click | — | `store/terrain.ts:185`, `ui/ExportButton.tsx:8-19` |

**Is the split right?** For the build and export paths, yes: the 42 ms build and the
~260 ms export are off the main thread, and the spec's reason (§3.3: the view keeps
orbiting) holds. The one thing on the wrong side is `resampleRgba`: 61 ms on the main
thread on every rotation step is bigger than the build the worker exists to hide, and it
runs at the stepper's hold-repeat rate. `resampleRegion` (21 ms) is the same shape and is
explicitly deferred by the `ponytail:` comment at `store/terrain.ts:55`. Everything else on
the main thread is either network-bound or a memcpy.

### 1.2 How data crosses the boundary

- **Requests are structured-cloned on purpose** (`store/worker-client.ts:36-43`, rule in
  `CLAUDE.md:166`): the raster is 594² f32 = **1.41 MB** per build/export; the store keeps
  it for the next rebuild. Clone cost is well under 1 ms. Correct choice.
- **Replies are transferred**: `transferables()` (`handle.ts:46-52`) lists
  `positions.buffer`, `indices.buffer`, `uvs.buffer`, `contours.buffer` — 35.1 + 17.5 +
  23.4 + 0.22 MB = **76 MB zero-copy** per build — and `file` for exports. Correct, and the
  only shape that scales (a clone of 76 MB would cost ~40 ms and double peak memory).
- **Hidden copies that exist:**
  1. `core/export/zip.ts:19` — `zipped.buffer.slice(byteOffset, …)` copies the whole
     **74.8 MB** archive once more. fflate's `zipSync` already returns a fresh
     `Uint8Array` at offset 0 covering its whole buffer, so the slice is a defensive
     no-op copy. `zipStls` measures **198 ms**, of which this is roughly a third.
  2. `new Blob([res.file])` at `store/terrain.ts:185` — a third copy of the 75 MB, made
     by the browser. Unavoidable without streaming; not worth fighting.
  3. `contours.ts:47` `Float32Array.from(number[])` — 0.22 MB, acknowledged by the
     `ponytail:` note at `contours.ts:25`. Fine.
  4. The RGBA mosaic (5.2 MB) and the texture (4.19 MB) never cross the boundary; they are
     main-thread only. The `DataTexture` at `Relief.tsx:32` reads the array in place.
- Nothing big is cloned where it could be transferred. The boundary is done right.

### 1.3 Worker lifecycle and concurrency

- **One module worker, created lazily on the first `ask`** (`worker-client.ts:19-34`),
  reused for the life of the page, never terminated or recreated. Pending asks are keyed by
  an incrementing id in a `Map` (`:8-9`); a worker-level `onerror` / `onmessageerror`
  rejects every pending ask (`:12-15`, `:31-32`). A throw inside `handle()` surfaces via
  `onerror` without killing the worker — the next ask still works.
- **Strict FIFO, no cancellation.** `handle()` is synchronous, so every posted request
  runs to completion in order. A superseded build is not cancelled: its geometry is
  received, `set({ geometry })` (`store/terrain.ts:167`), uploaded to the GPU, then
  replaced by the next. There is no cancel/abort anywhere in `src/` (grep).
- **Dedupe, not coalescing.** `lastBuild` (`terrain.ts:78`, `:162-163`) suppresses only an
  exact repeat (same raster identity + same params JSON) — the StrictMode/double-effect
  case. Ten distinct stepper values queue ten builds. `inFlight` (`terrain.ts:74`, `:171`)
  keeps `building` true until the last one lands, which is correct.
- **Build and export share the worker.** An export (~260 ms + the zip) blocks any build
  queued behind it and vice versa. The UI disables Export while `building`
  (`ExportButton.tsx:48`), but a build issued during an export simply waits. Harmless.
- Load-level races are handled separately by `generation` / `textureGeneration`
  (`terrain.ts:67`, `:71`) — those guard fetches, not the worker.

### 1.4 Hot loops, with the real sizes

Default (Leuven, 8 km, A3 297 mm, X1 bed → 2×2 plan, `gridN` 594, `cellMM` 0.5). Sizes
computed from `chooseZoom` / `regionTiles` / `tilePlan` / `gridSize` with the code's own
maths, and cross-checked against the E2E fixture set (15 Terrarium tiles at z12
x 2100–2102 y 1370–1374; 20 OSM tiles at z13 x 4201–4204 y 2744–2748).

| stage | n | complexity | time |
|---|---|---|---|
| elevation tiles | z12 (24.1 m/px at 50.9°), 45° box → **3×3 = 9 tiles**, mosaic 768² f32 = 2.4 MB | — | network |
| OSM tiles | `textureZoom` z13, **4×5 = 20 tiles**, RGBA 1024×1280 = 5.2 MB | — | network |
| `resampleRegion` | 594² = **352 836** samples × (4 transcendental + 4 reads) | O(n²) | 21 ms |
| `gaussianBlur` σ 1.5 | 2 passes × n² × 11 taps = 7.8 M MAC | O(n²·σ) | 15 ms |
| `gaussianBlur` σ 10 (LIMITS max) | 2 × n² × 61 taps = 43 M MAC | | **76 ms** — the only setting that makes the build exceed 100 ms |
| `quantise` | 2 passes over n² | O(n²) | 4 ms |
| `columns` | 2 passes over n²; quads = 352 836 tops + 352 836 bottoms + **24 814 walls** = 730 486 quads = **1 460 972 triangles**; 76 MB of buffers | O(n² + walls) | 31–46 ms |
| `contourSegments` | (n−1)² blocks × levels in range; 11 plateaus | O(n²) | 2.6 ms |
| **`buildRelief` total** | | | **42 ms** (spec budget 200) |
| `resampleRgba` | 1024² = **1 048 576** texels × 4 transcendental | O(N²) | **61 ms, main thread, per rotation step** |
| export 2×2 | prepare once; 4 × (crop 0.1 + `columns` 297² 6.5 + `toStl` 8) ≈ 60 ms; then `zipStls` **198 ms** for 74.8 MB stored | | ~260 ms |
| `toStl` single 594² | 1.46 M × 50 B = 73 MB, `DataView` writes | O(tris) | 30 ms |

Extremes the LIMITS allow: 25 km at 297 mm keeps 594² (grid depends on footprint, not
size) but fetches 7×7 = 49 tiles (12.8 MB mosaic); **footprint 1000 mm on a 1000 mm bed
with margin 0 gives a 1×1 plan and gridN 2000 → 8 M quads, ~860 MB of geometry buffers,
`buildRelief` 608 ms**, and a 300 MB STL. That is the real cliff, not sizeKm.

### 1.5 Verdict and the three things worth doing

The build path is already fine: 42 ms against a 200 ms budget, off-thread, zero-copy
replies, deliberate 1.4 MB clones on the request side. Nothing there needs touching. The
three below are about **file/buffer size**, **rotation stutter**, and **queue depth** — in
that order of payoff — and none is urgent for a hobby project.

**1. One bottom face per tile instead of one per cell.** `core/relief.ts:131`
(`s.bottom(x0, x1, z0, z1)` inside the per-cell loop) and the count at `relief.ts:104`
(`2 +` → `1 +`). The base is a single plane at y = 0; it is emitted as 352 836 quads only so
its edges match the per-cell boundary walls. A fan over the 4·n boundary vertices (4n − 2 =
2374 triangles) matches those walls exactly — every boundary edge appears once in the fan
and once as a wall's bottom edge, every interior fan edge twice with opposite orientation —
so `isClosed` still holds and `volumeMM3` is untouched. Buys **−48 % triangles everywhere
downstream, permanently**: STL 73 → ~38 MB, per-build transfer + GPU upload 76 → ~40 MB,
`toStl` and `zipStls` roughly halved, export ~260 → ~140 ms. Needs a `tri()` on `Sink`
(currently quads only, `relief.ts:38-54`) and new expected counts in `relief.test.ts` /
`stl.test.ts`. The handoffs name "coplanar top-face merging / decimation" as the answer to
the 73 MB; the tops are the hard half (T-junctions between rows), the bottom is the free
half.

**2. Stop resampling the texture on the CPU per rotation step.** `core/texture.ts:15-37`
via `store/terrain.ts:151-155` and the effect at `App.tsx:55`. The top-face UVs are
region-space (`relief.ts:122`) and the RGBA mosaic is an axis-aligned web-mercator image, so
rotation + crop is one 2D affine map — three.js `Texture.matrix` (`matrixAutoUpdate = false`,
or `center`/`rotation`/`repeat`/`offset`) applies it in the vertex shader. Upload the
1024×1280 mosaic once per load as the `DataTexture` (`scene/Relief.tsx:30-37`) and rotation
costs nothing. Mercator non-linearity over the region is < ⅓ texel at every zoom
`textureZoom` picks (0.13 px at 8 km/z13, 0.31 px at 25 km/z11). Buys **−61 ms and −4 MB
upload per rotation step** on the main thread — at the stepper's ~50 ms repeat this is the
difference between a held rotation stuttering and not. The E2E texture probe counts
`texStorage2D`/`texSubImage2D` (`e2e/texture.spec.ts`) and would need its expectation
changed. Lazier fallback if the UV matrix feels too clever: post `resampleRgba` to the
worker like `build` and transfer the 4 MB back — same 61 ms, just off-thread. Measure in the
browser first; 61 ms is the node number.

**3. Coalesce queued builds.** `store/terrain.ts:157-172`. Keep at most one *pending*
request in the client and post it when the in-flight build resolves; a held stepper then
produces 2 builds (first + last) instead of 10, and the main thread receives 2 × 76 MB and
does 2 GPU uploads instead of 10. ~15 lines, no worker change. Buys responsiveness under
held steppers only; at 42 ms per build it is noticeable, not painful, which is why it is
third.

Footnotes, each a one-liner if ever touched: drop the `slice` at `export/zip.ts:19`
(−75 MB memcpy, maybe −60 ms of the 198); `LIMITS.smoothSigma` max 10 costs 76 ms and
`radius = ceil(3σ)` — a cap at 5 keeps it under the rest of the build; the 2000² footprint
cliff could be a `LIMITS.footprintMM` of ~600 if anyone ever hits it.

---

## Question 2 — every smoothing approach ever discussed

Two families were ever on the table: **raster smoothing** (blur the height field before
quantising — changes *which* cells land on which plateau) and **edge smoothing** (keep the
plateaus, but make the *walls* follow curves instead of the pixel staircase — changes the
geometry generator). Only one member of the first family shipped.

Sources searched: `docs/spec.md` and its git history (`a208a74` v1 → `28f421c` v1.3),
`docs/superpowers/{plans,handoffs,specs}`, `CLAUDE.md`, `.superpowers/**` (the brainstorm
mockups contain no smoothing text at all), `git log -S` on the repo, the Python origin
`Archive/leuven-topology` (its git history has two commits, both 2026-05-24), and every
`.jsonl` under `~/.claude/projects/*/`. **No transcript from May 2026 survives** — the
oldest file in `~/.claude/projects` is 2026-08-09, and the session the leuven-topology
memory points at (`5b3878c8…`) is gone. The Python repo's git history is the only record of
the older ideas, and the working tree there was replaced by an *older* copy: the surviving
`src/generate_viewer.py` has neither the toggle nor the dropdown (`git show
7fec5a2:generate_viewer.py` does).

### A. Raster smoothing (before quantise)

**A1. Gaussian blur, σ in cells — SHIPPED.** `src/core/smooth.ts:4-26`, separable, edges
clamped, `radius = ceil(3σ)`; default σ 1.5, `LIMITS.smoothSigma` 0–10; Relief tab toggle +
Sigma stepper (`ui/tabs/ReliefTab.tsx:36-41`). Commit `8a335ae` 2026-09-05 "feat(core):
gaussian smoothing and watertight column relief". Spec §7.1 step 2: *"Gaussian blur with σ
in cells. Removes 30 m staircase noise before quantising; without it plateau edges fray."*
(`docs/spec.md:226-227`). Origin: the Python tool's `read_dem(smooth=)` —
*"Gaussian blur before quantisation — removes single-pixel peaks"*
(`git show a1e49b1:leuven_dhm_tiles.py`, line 122) with `scipy.ndimage.gaussian_filter`, and
the viewer's JS `gaussSmooth` *"(separable, mirrors edges)"*, GUI "Smoothing (σ px)"
default 2.5–3.0. One difference carried over silently: Python mirrors edges, TS clamps.

**A2. Separable box filter — Python fallback only, never in relief.**
`git show a1e49b1:leuven_dhm_tiles.py` lines 127-132: *"Fallback: separable box filter
(3-pass approximation)"*, `k = max(3, int(smooth * 4) | 1)`, `np.convolve` per axis,
used when scipy is missing.

**A3. Median filter — only ever in the first spec draft, never built, never in the
Python tool.** Spec v1 (`git show a208a74:docs/spec.md`, lines 68-69, written by the
assistant in the brainstorm session `fb3ef25f…` at 2026-09-05 15:24):

```ts
edges: 'stepped' | 'smooth'
smoothing: { enabled: boolean; method: 'gauss' | 'median'; sigma: number }
```

and §6 line 162: *"Edges stepped/smooth, smoothing toggle + method + sigma."* Removed in
v1.3 by plan 2 Task 0 (`docs/superpowers/plans/2026-09-05-relief-settings-panel-export.md:104-108`,
commit `28f421c` "edges/median to v2"), which added the non-goal now at `docs/spec.md:33-34`:
*"Smooth-edge geometry and the median smoothing method. v2 — the stepped column mesh is the
product; the Python tool's other strategies were never printed."* Two things to know:
the Python history contains **zero** occurrences of "median" — the attribution to the
Python tool is wrong, the median idea was the spec author's own addition; and no *user*
turn in any surviving transcript mentions median/mediaan — it was proposed, not requested.
(A median is the natural alternative to Gaussian here because it removes single-pixel
spikes without rounding off ridge lines the way a blur does — that is presumably why it
was drafted.)

### B. Edge smoothing (curved walls on the quantised field)

**B1. "Smooth edges" toggle — Python origin, commit `a1e49b1` 2026-05-24 18:13**,
*"feat: smooth-edge toggle for stepped relief viewer and STL generator"*. Two
implementations of the same idea:
- STL side (`leuven_dhm_tiles.py` 154-236): *"step walls follow smooth spline contours
  (skimage + scipy, bezier-like curves)"* — `skimage.measure.find_contours(level_field,
  k + 0.5)` per plateau boundary, then a cubic B-spline `splprep(..., s = n·(3·cell)², k=3)`,
  *"σ ≈ 3 pixels removes the pixel-grid staircase while preserving large-scale curvature"*,
  extruded as curtain walls. CLI `--bezier/--no-bezier`, default on.
- Viewer side (`generate_viewer.py`): marching squares on the continuous field →
  **Laplacian smoothing** (*"moves each point toward the average of its neighbours … 50
  iterations, α 0.5 — pulls points off the grid lattice"*) → Catmull-Rom upsample.

**B2. Strategy dropdown — Python origin, commit `7fec5a2` 2026-05-24 18:38**,
*"feat: edge-smoothing strategy dropdown with per-algorithm settings"*. Replaced the
Laplacian with five selectable strategies, all fed *"grid-aligned wall polylines
(topologically correct, no open/close boundary artefacts from MS output)"*:

| key | algorithm | tunable |
|---|---|---|
| `none` | raw staircase | — |
| `chaikin` | corner-cutting → quadratic B-spline (*"stable, never overshoots convex hull"*) | 4 iterations |
| `subdivision` | Chaikin with 10 iterations, blow-up guard at 1500 pts | iterations 4–16 |
| `dp-spline` | Douglas-Peucker simplify + Catmull-Rom (*"industry-standard cartographic contours"*) | ε = 2 × cell |
| `bezier-fit` | DP + piecewise cubic Bézier, G1 tangents, handles capped at 1.5 × cell (*"prevents floating-island overshoot"*) | ε = 2 × cell |

This is what the spec means by *"Ported from the Python tool's strategy dropdown"*
(`docs/spec.md:233-235`, §7.1 step 5: *"a continuous surface over the quantised field with
rounded transitions, same interface, different vertex generator"*). Status: **v2**, decided
at `docs/spec.md:299-301` (§11 Q3: *"it is the least-tested part"*) and listed at `:267`.
Never started in relief; nothing in `src/` references it.

### C. Adjacent ideas that are not smoothing but sit next to it

- **Corner chamfer** at diagonal plateau contacts — plan-1 ruling 14 (session `fb3ef25f`
  2026-09-05 18:51, repeated in `ea58e0d7` 19:05): *"Als een slicer het ooit weigert:
  hoek-chamfer in v2, zichtbaar en omkeerbaar."* A geometry fix for the four-face edge, not a
  smoothing method.
- **Decimation / coplanar top-face merging** — mesh size, not shape
  (`handoffs/2026-09-05-vertical-slice-done.md:11`, `plan2-done.md:61`). See Q1 #1.
- **Current gap:** the smoothing toggle is *"het enige gelabelde control zonder spec"*
  in E2E (session `cd47f7a0` 2026-09-07 08:23; `.superpowers/RESUME-next.md:80`).

### Which one the user probably means

If "different form of smoothing" means *a different filter on the heights*: **A3 median**
(the only alternative filter ever written down, spec v1 only). If it means *smooth, curved
plateau walls instead of the staircase*: **B2's dropdown** — chaikin / subdivision /
dp-spline / bezier-fit — which the user built and tried in May in the Python viewer, and
which the spec explicitly parked for v2. Given the phrase "a different form of smoothing
than what shipped", B2 is the stronger match: it is the one the user has seen on screen.

---

## Question 3 — Belgium-only or worldwide?

**Worldwide by construction.** Every data source is global and nothing in the code
restricts a region beyond web-mercator's own limits. The Leuven default is cosmetic.

| concern | finding | file:line |
|---|---|---|
| elevation source | AWS/Mapzen Terrarium `elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` — global mosaic (SRTM 30 m within ±60°, GMTED/ETOPO1 beyond and at sea, finer national sources merged in places incl. EU-DEM in Europe). 404 → `null` → counted as a missing tile, never an error. | `src/store/tiles.ts:3`, `:11`; `src/core/mosaic.ts:18` |
| elevation zoom | `chooseZoom(lat, 30 m/px, zMax 14)`: smallest z whose ground resolution ≤ 30 m at the centre latitude → z12 at 51° N, z13 at the equator, z11 at 70°, z9 at 85°. `zMax` never binds. | `src/core/geo.ts:23-31` |
| map source | OSM `tile.openstreetmap.org` — global; `textureZoom` ≤ 36 tiles, `zMax` 17. Mini-map uses the same tiles, `zoom 11`, `minZoom 3`. | `src/store/texture.ts:5`; `src/core/texture.ts:40-46`; `src/ui/MiniMap.tsx:9`, `:91` |
| geocoder | Nominatim `search?q=…&format=json&limit=5` — **no** `countrycodes`, `viewbox`, `bounded` or `accept-language`, so results are worldwide; rows outside `LIMITS.lat/lon` are dropped. 1 req/s gate. | `src/store/nominatim.ts:6`, `:45`, `:25` |
| `LIMITS` | `lat [-85, 85]`, `lon [-180, 180]`, `sizeKm [1, 25]`, `rotationDeg [-180, 180]`; `footprintMM [50, 1000]`, `bedMM [100, 1000]`, `marginMM [0, 20]`, `tiles [1, 20]`. Applied on URL parse and on every centre write. | `src/core/settings.ts:30-34`; `src/store/url.ts:39-40`; `src/store/settings.ts:29-30` |
| default region | Leuven 50.883073 N 4.70106 E, 8 km — "§4.1 defaults — the Leuven print". Only a default; the URL overrides it, the export name uses the live lat/lon. | `src/core/settings.ts:38-44`; `src/ui/ExportButton.tsx:33` |
| projection | Web-mercator tile maths + a local equirectangular offset around the centre (`cos(lat)` scaling); comment says "well under a metre for ≤ 25 km". Correct in both hemispheres; row 0 is always north; N/S/E/W letters are derived from sign. | `src/core/geo.ts:8-21`, `:34-39`; `src/ui/Overlay.tsx:10`; `src/scene/CornerLabels.tsx:5-6` |
| region-specific strings | none — grep for belgi/lambert/31370/3812/flemish/dhm/countrycodes/viewbox finds only the "Leuven print" comment. Flemish 1 m DHM is a spec v2 non-goal (`docs/spec.md:35`), not code. | — |

**Things that do break away from Belgium** (none of them Belgium-specific in the code,
all hidden by the inland default):

1. **Antimeridian — no longitude wrap.** `metersToLonLat` adds degrees without wrapping
   (`geo.ts:36`) and `lonLatToTile` maps lon > 180 to x ≥ 2^z (`geo.ts:10`), so a square
   straddling ±180° (Fiji, Chukotka) requests tiles that do not exist → 404 → "partial
   data". The centre clamp (`store/settings.ts:30`) also stops a drag from crossing 180°.
2. **Poles.** Mercator tiles end at ±85.0511°; `LIMITS.lat` 85 plus a 25 km box reaches
   85.16° → tile y < 0 → 404s. Also at 85° the equirectangular `cos(lat)` factor is 11.5,
   fine numerically but the mm-per-degree approximation is at its worst.
3. **Sea is not sea level.** Terrarium ocean tiles carry bathymetry (negative metres) and
   `quantise` uses the raster minimum as plateau 0 (`relief.ts:7-11`) — there is no clamp at
   0 anywhere in `core/`. A coastal or island region prints the seabed as terraces, not a
   flat sea. This is the first thing a non-Belgian (or a Belgian at the coast) will hit.
4. **Data quality beyond ±60°** is coarser (GMTED ~250 m, ArcticDEM where merged); the
   30 m/px zoom rule still fetches the same z, it just resamples coarse data. Not a code
   limit; the Region tab reports `Terrarium · z · m/px`, not the underlying source.
5. **Tests are Leuven-only at the E2E tier**: fixtures are the 15 z12 tiles and 20 z13 OSM
   tiles around Leuven (`e2e/fixtures/`). Unit tests do cover other latitudes (the plan's
   Swiss 46.5° region in `derive`/`url` tests). Another latitude has never been rendered
   under test.

Net: the app is worldwide; the honest caveats are the antimeridian, ±85°, and bathymetry.
