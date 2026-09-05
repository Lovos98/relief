# Relief — Settings, Panel and Tiled Export Implementation Plan (plan 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every relief, print and view setting is editable in a three-tab panel, the rebuild after a setting change lands in under 200 ms, and the export produces one closed STL per printer-bed tile, zipped, with tiles that line up.

**Architecture:** `core/` grows four pure modules — `settings.ts` (types, defaults, limits), `tiling.ts` (tile plan, grid size, cropping), `derive.ts` (the grey numbers), `contours.ts` (marching squares) — and `relief.ts` is split into `prepare → columns` so tiles are quantised against one global `hMin`. The geometry sink writes preallocated typed arrays. The terrain store keeps the fetched mosaic and resamples it on rotation and grid changes, so only a moved or resized region refetches. A right-hand panel built from gridplanner's control language edits the store; the scene adds contour lines and cut planes.

**Not in this plan (plan 2b — "navigate"):** mini-map (Leaflet), place search (Nominatim), drag-to-move in 3D, map texture. They add two dependencies and two external services; this plan adds one (fflate) and no services.

**Tech Stack:** Vite 7, React 19, TypeScript 5, three ^0.182, @react-three/fiber ^9.5, @react-three/drei ^10.7, zustand ^5, Tailwind v4, vitest ^4.1, **fflate ^0.8.3** (new), pnpm 11.

**Spec:** `docs/spec.md` v1.3 (Task 0 makes the v1.2 → v1.3 edits; sections referenced as §N below). Previous plan: `docs/superpowers/plans/2026-09-05-relief-vertical-slice.md`. Handoff: `docs/superpowers/handoffs/2026-09-05-vertical-slice-done.md`.

## Global Constraints

- Package manager is **pnpm**; `npm`/`yarn` are blocked by a hook (CLAUDE.md §2).
- `src/core/**` never imports `react`, `three`, `zustand`, `leaflet` and never references `window`, `document` or `fetch` (§3.2; `test/purity.test.ts`). `fflate` is allowed in `core/export/`.
- Dependency direction `ui → store → worker → core`, `scene → store` (`test/architecture.test.ts`). `ui` and `scene` may import `core` for pure helpers; they never import `worker`.
- No mocks anywhere; values in, values out; parse artefacts back (§8, `.claude/rules/testing.md`). No component unit tests — UI is verified with the Playwright MCP (`verify-ui-changes` skill).
- Every coding dispatch sets `model: opus`; `architect`/`spec-verifier` run on `fable` (CLAUDE.md §5). ≤ 3 source files per dispatch (§6) — tasks below say how to split.
- Geometry units are millimetres; axes X east, Y up, Z south; raster row 0 is north (§7.1).
- Defaults (§4.1): 50.883073 N, 4.701060 E, 8 km, 0°, step 10 m, plate 5 mm, base 3 mm, σ 1.5, footprint 297 mm, bed X1 256 × 256, margin 5 mm, contours on, cuts off. Cell 0.5 mm (§7.1). `sizeKm` 1–25.
- Bed presets (§4.1): `a1mini` 180 × 180, `a1` 256 × 256, `x1` 256 × 256, `mk4` 250 × 210, `custom`.
- Tile names (§5 UC9): 1 × 1 → `<name>.stl`; 2 × 2 → `<name>-sw|se|nw|ne.stl`; else `<name>-r{row}c{col}.stl`, 1-based, row 1 at the south, column 1 at the west; more than one tile → `<name>.zip`.
- Rebuild budget (§5 UC6): under 200 ms for the 594² grid once Task 1 lands; measured with `pnpm bench`.
- Spec-numbered behaviour is asserted in a test whose `it(...)` title cites the section (`.claude/rules/testing.md`).
- Context7 before writing any fflate, drei, three, R3F, zustand, Tailwind v4 or Vitest API (CLAUDE.md §14). The plan quotes the API it relied on; re-check, do not trust the plan.

---

## Baseline (measured 2026-09-05 on `main` 01474a9, node 22, M-series)

| | value |
| --- | --- |
| `buildRelief` 594², σ 1.5, synthetic hills | **355 ms** (node); handoff measured ~500 ms in the worker |
| triangles | 1 533 580 |
| `toStl` | 103 ms, 76.7 MB |

The JS-array `Sink` pushes ~9 M numbers one at a time and then copies them into typed arrays. Task 1 removes both.

## File structure

```
src/
  core/
    settings.ts        NEW  Settings/Bed/Print/View types, DEFAULTS, LIMITS, BED_PRESETS, FOOTPRINT_PRESETS, CELL_MM
    tiling.ts          NEW  tilePlan, gridSize, cropPrepared, tileSuffix, lcm
    derive.ts          NEW  derive(settings) → grey numbers; deriveFromGeometry
    contours.ts        NEW  contourSegments (marching squares)
    relief.ts          MOD  Sink → typed arrays; prepare/columns split; volumeMM3; contours wired in
    geo.ts             MOD  regionCorners (shared by regionTiles and the Region tab)
    types.ts           MOD  Prepared, ColumnGeometry, ReliefGeometry.{contours,volumeMM3}
    export/stl.ts      MOD  no per-triangle allocation
    export/zip.ts      NEW  zipStls (fflate, stored)
  worker/
    handle.ts          MOD  export per tile + progress; transferables incl. contours
    relief.worker.ts   MOD  forwards progress
  store/
    url.ts             MOD  print + view keys
    settings.ts        MOD  four-slice merge
    worker-client.ts   NEW  worker instance, ask() with progress, failAll
    tiles.ts           NEW  fetchTile with bytes
    terrain.ts         MOD  keeps mosaic; resample(); exportFile(); exporting progress
  scene/
    Relief.tsx         (unchanged)
    IsoCamera.tsx      MOD  R resets the view
    Contours.tsx       NEW
    TileCuts.tsx       NEW
  ui/
    kit/Button.tsx     NEW  (gridplanner port)
    kit/Stepper.tsx    NEW  (gridplanner NumberStepper port, no zod, suffix inside the control, arrow keys)
    kit/Segmented.tsx  NEW
    kit/Toggle.tsx     NEW
    kit/Field.tsx      NEW  Section, Field, Derived
    Panel.tsx          NEW  320 px, three tabs
    tabs/RegionTab.tsx NEW
    tabs/ReliefTab.tsx NEW
    tabs/PrintTab.tsx  NEW
    tabs/TileGrid.tsx  NEW  plan preview
    Toolbar.tsx        NEW
    ExportButton.tsx   MOD  progress, zip/stl
    Overlay.tsx        MOD  hint text
  App.tsx              MOD  layout, three effects (load / resample / rebuild)
  index.css            MOD  @theme tokens
test/
  relief.bench.ts      NEW
```

---

### Task 0: Spec v1.3, fflate, bench script

**Files:**
- Modify: `docs/spec.md`, `package.json`

**Interfaces:**
- Produces: `fflate` installed; `pnpm bench` runs `vitest bench --run`; spec says what this plan builds.

- [ ] **Step 1: Spec edits (v1.3)**

Apply exactly these edits to `docs/spec.md`:

1. §4.1 `ReliefSettings`: replace the `edges` and `smoothing` lines with
   ```ts
     smoothSigma: number      // Gaussian σ in cells before quantising; 0 = off. Default 1.5
   ```
   and add under Non-goals (§2): `- Smooth-edge geometry and the median smoothing method. **v2** — the stepped column mesh is the product; the Python tool's other strategies were never printed.`
2. §4.1 `ViewSettings`: `texture` stays (plan 2b). Add a sentence after the type block: "`texture` is built with the map layer (plan 2b); `contours` and `cuts` in plan 2."
3. §4.2: replace `tileMM = footprintMM / cols  (and / rows)` with
   ```
   tileWidthMM    = footprintMM / cols
   tileDepthMM    = footprintMM / rows
   gridN          = the multiple of lcm(cols, rows) nearest to footprintMM / 0.5 mm   (§3.6: tile edges on cell edges)
   cellMM         = footprintMM / gridN                                                (0.5 mm exactly when the plan divides 594)
   ```
4. §5 UC5: "Change size or rotation | Size or centre → tiles refetched for the 45° bounding box (covers every rotation); rotation, footprint, bed and margin → resampled from the kept mosaic; rebuild."
5. §5 UC9: after `relief-<place>-<size>km-<step>m.stl` add "(`<place>` is `<lat>-<lon>` to three decimals until search exists)".
6. §7 module layout: `tiling.ts  tilePlan(print) → TilePlan; gridSize; cropPrepared(prepared, plan, tile)`; `relief.ts  prepare(raster, params) → Prepared; columns(prepared, params) → ColumnGeometry; buildRelief = prepare → columns + contours`; add `settings.ts` and `derive.ts` lines.
7. §11 question 3: mark **decided — v2** (see §2).
8. §6 Panel, Region tab: append "Until search and the mini-map land (plan 2b) the Region tab carries latitude and longitude steppers under *Centre*; UC11's banners and their Retry button live in this tab, and the tab label carries a `!` while data is partial or failed."
9. §6 Viewport hint: append "Until drag-to-move lands (plan 2b) the hint reads *Drag orbits · Scroll zooms · R resets the view*."
10. §7 module layout, `ui/`: the shared controls live in `ui/kit/` — `Button.tsx Stepper.tsx Segmented.tsx Toggle.tsx Field.tsx`; tabs in `ui/tabs/` incl. `TileGrid.tsx`.
11. Revision history: `- v1.3 — 2026-09-05 — §2, §4.1, §4.2, §5, §6, §7, §11: edges/median to v2; tile plan per axis and grid rule; rotation resamples; interim centre steppers and hint copy; module split for tiled export. Before plan 2.`

- [ ] **Step 2: Install fflate, add the bench script**

```bash
pnpm add fflate@^0.8.3
```

`package.json` scripts — add:
```json
    "bench": "vitest bench --run",
```

Context7 (`/vitest-dev/vitest`, "bench command") on 2026-09-05: "`vitest bench` runs only benchmark tests"; the `bench` fixture "is only available in files matching the benchmark.include pattern" (default `**/*.{bench,benchmark}.?(c|m)[jt]s?(x)`). `test.include` in `vite.config.ts` does not affect it.

- [ ] **Step 3: Verify and commit**

Run: `pnpm typecheck && pnpm test`
Expected: unchanged, 50 tests pass.

```bash
git add docs/spec.md package.json pnpm-lock.yaml
git commit -m "docs(spec): v1.3 — edges/median to v2, per-axis tile plan, rotation resamples; add fflate and bench script"
```

---

### Task 1: Typed-array Sink, prepare/columns split, volume, STL loop

**Files:**
- Modify: `src/core/types.ts`, `src/core/relief.ts`, `src/core/relief.test.ts`, `src/core/export/stl.ts`
- Create: `test/relief.bench.ts`

Dispatch as one implementer (relief.ts + types.ts + relief.test.ts) and a second for stl.ts + the bench file.

**Interfaces:**
- Consumes: `Raster`, `ReliefParams` from `./types`; `gaussianBlur`
- Produces:
  ```ts
  // types.ts
  export type Prepared = { raster: Raster; plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }
  export type ColumnGeometry = { positions: Float32Array; indices: Uint32Array; uvs: Float32Array; plateauCount: number; hMin: number; hMax: number; volumeMM3: number }
  export type ReliefGeometry = ColumnGeometry & { contours: Float32Array }   // contours filled by Task 5; empty until then
  // relief.ts
  export function quantise(r: Raster, stepM: number): { plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }
  export function prepare(input: Raster, p: ReliefParams): Prepared        // smooth (σ > 0) then quantise
  export function columns(prep: Prepared, p: ReliefParams): ColumnGeometry
  export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry
  export class Sink                                                         // exported for the bench only
  ```

- [ ] **Step 1: Extend the types**

`src/core/types.ts` — replace the `ReliefGeometry` block with:
```ts
/** Smoothed raster plus its quantisation. Tiles are cropped from one Prepared so every tile shares hMin and the plateau count. */
export type Prepared = { raster: Raster; plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }

/** Non-indexed-style buffers: every face has its own vertices (flat shading, easy closedness checks). */
export type ColumnGeometry = {
  positions: Float32Array  // xyz per vertex, mm; X east, Y up, Z south
  indices: Uint32Array     // 3 per triangle, outward-facing CCW
  uvs: Float32Array        // 2 per vertex; top faces map onto the region, walls are 0,0
  plateauCount: number
  hMin: number
  hMax: number
  volumeMM3: number        // Σ cell² · column height — what the print will weigh
}

export type ReliefGeometry = ColumnGeometry & {
  contours: Float32Array   // xyz pairs (line segments), mm; display only — see contours.ts
}
```

- [ ] **Step 2: Extend the relief tests (they must fail first)**

In `src/core/relief.test.ts`, change the import line to `import { buildRelief, columns, prepare, quantise } from './relief'` and add inside `describe('buildRelief (columns)')`:

```ts
  it('[§7.1] a single cell is a box: 6 quads, 12 triangles, volume cell² · base', () => {
    const g = buildRelief(raster(1, 1, () => 50), P)
    expect(triangleCount(g)).toBe(12)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expect(g.volumeMM3).toBeCloseTo(P.baseMM, 6)
    expect(g.positions.length).toBe(6 * 12)   // exactly filled: the count pass and the fill pass agree
    expect(g.indices.length).toBe(6 * 6)
  })
  it('[§4.2] volumeMM3 equals the signed mesh volume', () => {
    const size = 9
    const r = raster(size, size, (x, y) => 10 * Math.min(x, y, size - 1 - x, size - 1 - y))
    const g = buildRelief(r, P)
    expect(g.volumeMM3).toBeCloseTo(signedVolume(g.positions, g.indices), 4)
  })
  it('prepare + columns is buildRelief; a cropped Prepared keeps the global hMin', () => {
    const r = raster(4, 1, (x) => x * 10)                 // 0 10 20 30 → plateaus 0..3
    const prep = prepare(r, P)
    expect(prep.plateauCount).toBe(4)
    expect(Array.from(prep.plateaus)).toEqual([0, 1, 2, 3])
    const g = columns(prep, P)
    expect(g.volumeMM3).toBeCloseTo(buildRelief(r, P).volumeMM3, 6)
    // the east half alone, quantised on its own, would start at plateau 0; from the shared Prepared it keeps 2 and 3
    const east: typeof prep = { ...prep, raster: { data: r.data.slice(2), width: 2, height: 1 }, plateaus: prep.plateaus.slice(2) }
    expect(columns(east, P).volumeMM3).toBeCloseTo((P.baseMM + 2 * P.plateMM) + (P.baseMM + 3 * P.plateMM), 6)
  })
```

Also add to the existing `'a two-level step adds one inner wall and the right volume'` test: `expect(g.volumeMM3).toBeCloseTo(expected, 6)`.

Run: `pnpm test src/core/relief.test.ts`
Expected: FAIL — `columns`/`prepare` are not exported; `volumeMM3` undefined.

- [ ] **Step 3: Rewrite `src/core/relief.ts`**

```ts
import { gaussianBlur } from './smooth'
import type { ColumnGeometry, Prepared, Raster, ReliefGeometry, ReliefParams } from './types'

export function quantise(r: Raster, stepM: number) {
  if (r.data.length === 0) throw new Error(`quantise: empty raster (${r.width}×${r.height}), nothing to quantise`)
  let hMin = Infinity, hMax = -Infinity
  for (const v of r.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  const plateaus = new Uint16Array(r.data.length)
  for (let i = 0; i < r.data.length; i++) plateaus[i] = Math.floor((r.data[i]! - hMin) / stepM)
  return { plateaus, hMin, hMax, plateauCount: Math.floor((hMax - hMin) / stepM) + 1 }
}

/** Smooth (σ > 0), then quantise. Tiles are cropped from the result so they share hMin and the plateau count. */
export function prepare(input: Raster, p: ReliefParams): Prepared {
  const raster = p.smoothSigma > 0 ? gaussianBlur(input, p.smoothSigma) : input
  return { raster, ...quantise(raster, p.stepM) }
}

/**
 * Preallocated geometry sink. `columns` counts its quads first and fills second; a typed array
 * ignores out-of-range writes instead of growing, so the sink checks the count both ways — an
 * undercount would silently drop faces, an overcount would leave zeroed vertices. Every quad gets
 * four fresh vertices (flat shading, unshared edges for the closedness check). Each emitter writes
 * its vertices in the CCW order for its outward normal; nothing is flipped at run time.
 */
export class Sink {
  readonly pos: Float32Array
  readonly uv: Float32Array
  readonly idx: Uint32Array
  private v = 0
  constructor(readonly quads: number) {
    this.pos = new Float32Array(quads * 12)
    this.uv = new Float32Array(quads * 8)
    this.idx = new Uint32Array(quads * 6)
  }
  get count() { return this.v / 4 }
  private push(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0, u3 = 0, v3 = 0,
  ) {
    const v = this.v
    if (v + 4 > this.quads * 4) throw new Error(`Sink: quad ${this.count + 1} exceeds the counted ${this.quads}`)
    const p = v * 3, q = v * 2, t = this.count * 6
    const P = this.pos, U = this.uv, I = this.idx
    P[p] = ax; P[p + 1] = ay; P[p + 2] = az
    P[p + 3] = bx; P[p + 4] = by; P[p + 5] = bz
    P[p + 6] = cx; P[p + 7] = cy; P[p + 8] = cz
    P[p + 9] = dx; P[p + 10] = dy; P[p + 11] = dz
    U[q] = u0; U[q + 1] = v0; U[q + 2] = u1; U[q + 3] = v1; U[q + 4] = u2; U[q + 5] = v2; U[q + 6] = u3; U[q + 7] = v3
    I[t] = v; I[t + 1] = v + 1; I[t + 2] = v + 2; I[t + 3] = v; I[t + 4] = v + 2; I[t + 5] = v + 3
    this.v = v + 4
  }
  /** Horizontal face at height y facing +Y; (u0,v0) sits at (x0,z0), (u1,v1) at (x1,z1). */
  top(x0: number, x1: number, y: number, z0: number, z1: number, u0: number, v0: number, u1: number, v1: number) {
    this.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0, u0, v0, u0, v1, u1, v1, u1, v0)
  }
  /** Horizontal face at y = 0 facing −Y. */
  bottom(x0: number, x1: number, z0: number, z1: number) {
    this.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1)
  }
  /** Vertical face in the plane X = x, spanning z0..z1 and y0..y1, facing ±X. */
  wallX(x: number, z0: number, z1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing < 0) this.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0)
    else this.push(x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1)
  }
  /** Vertical face in the plane Z = z, spanning x0..x1 and y0..y1, facing ±Z. */
  wallZ(z: number, x0: number, x1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing > 0) this.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
    else this.push(x0, y0, z, x0, y1, z, x1, y1, z, x1, y0, z)
  }
}

/**
 * Every cell becomes a column from y=0 to its plateau top. Faces are emitted per cell and,
 * for walls, per plate level (level 0 = the base plane, level 1 = baseMM, level k+1 =
 * baseMM + k·plateMM). That segmentation, plus a bottom quad per cell rather than one big
 * plate, is what keeps the mesh closed (spec v1.1): every edge is used an even number of
 * times with balanced orientation. A wall next to a taller wall is split at every level the
 * taller one is, so no T-junction is ever created. Not every edge is shared by exactly two
 * faces: where two plateaus touch only at a corner, four walls meet along one vertical edge.
 * That is inherent to column geometry and accepted by slicers. Side walls exist only where a
 * neighbour differs (from the lower level to the higher) and along the outer boundary
 * (from level 0). Emission order per cell: top, bottom, east, south, west (j = 0), north (i = 0).
 */
export function columns(prep: Prepared, p: ReliefParams): ColumnGeometry {
  const { plateaus, hMin, hMax, plateauCount } = prep
  const { width: w, height: h } = prep.raster
  const c = p.cellMM
  /** Height of plate level k: 0 → base plane, 1 → top of the base, k → top of plateau k−1. */
  const levelY = (k: number) => (k === 0 ? 0 : p.baseMM + (k - 1) * p.plateMM)
  const level = (i: number, j: number) => plateaus[i * w + j]! + 1

  // Pass 1: count quads and sum the column volumes.
  let quads = 0, volumeMM3 = 0
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const L = level(i, j)
      const LE = j + 1 < w ? level(i, j + 1) : 0
      const LS = i + 1 < h ? level(i + 1, j) : 0
      quads += 2 + Math.abs(L - LE) + Math.abs(L - LS) + (j === 0 ? L : 0) + (i === 0 ? L : 0)
      volumeMM3 += c * c * levelY(L)
    }
  }

  // Pass 2: fill.
  const s = new Sink(quads)
  /** Wall from level a up to level b, one quad per plate level so neighbouring walls share whole edges. */
  const wallX = (x: number, z0: number, z1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallX(x, z0, z1, levelY(k), levelY(k + 1), facing)
  }
  const wallZ = (z: number, x0: number, x1: number, a: number, b: number, facing: 1 | -1) => {
    for (let k = a; k < b; k++) s.wallZ(z, x0, x1, levelY(k), levelY(k + 1), facing)
  }
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const x0 = j * c, x1 = x0 + c, z0 = i * c, z1 = z0 + c
      const L = level(i, j)
      s.top(x0, x1, levelY(L), z0, z1, j / w, 1 - i / h, (j + 1) / w, 1 - (i + 1) / h)
      s.bottom(x0, x1, z0, z1)
      // east: interior difference → wall from the lower level to the higher, facing the lower side
      const LE = j + 1 < w ? level(i, j + 1) : 0
      if (LE !== L) wallX(x1, z0, z1, Math.min(L, LE), Math.max(L, LE), L > LE ? 1 : -1)
      // south
      const LS = i + 1 < h ? level(i + 1, j) : 0
      if (LS !== L) wallZ(z1, x0, x1, Math.min(L, LS), Math.max(L, LS), L > LS ? 1 : -1)
      // west and north boundaries
      if (j === 0) wallX(0, z0, z1, 0, L, -1)
      if (i === 0) wallZ(0, x0, x1, 0, L, -1)
    }
  }
  if (s.count !== quads) throw new Error(`columns: counted ${quads} quads, emitted ${s.count}`)

  return { positions: s.pos, indices: s.idx, uvs: s.uv, plateauCount, hMin, hMax, volumeMM3 }
}

export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const prep = prepare(input, p)
  return { ...columns(prep, p), contours: new Float32Array(0) }   // Task 5 fills contours
}
```

The winding per emitter was derived from the old `quad()` flip rule: `top` and `bottom` were never flipped; `wallX` was flipped for `facing = +1`, `wallZ` for `facing = −1`. If `signedVolume` comes out negative or `isClosed` fails after this rewrite, one emitter's order is wrong — fix the emitter, not the test.

- [ ] **Step 4: Run the relief and STL tests**

Run: `pnpm test src/core/relief.test.ts src/core/export/stl.test.ts src/worker/handle.test.ts`
Expected: all pass, including the untouched UV-order test (`quadUv(0)` = `[0, 1, 0, 0.5, 0.5, 0.5, 0.5, 1]`) — emission order and top-face vertex order are unchanged.

- [ ] **Step 5: STL loop without per-triangle allocation**

`src/core/export/stl.ts` — replace the loop body from `let nx = …` to `o += 2` with:
```ts
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    nx /= len; ny /= len; nz /= len
    view.setFloat32(o, nx, true); view.setFloat32(o + 4, ny, true); view.setFloat32(o + 8, nz, true)
    view.setFloat32(o + 12, p[a]!, true); view.setFloat32(o + 16, p[a + 1]!, true); view.setFloat32(o + 20, p[a + 2]!, true)
    view.setFloat32(o + 24, p[b]!, true); view.setFloat32(o + 28, p[b + 1]!, true); view.setFloat32(o + 32, p[b + 2]!, true)
    view.setFloat32(o + 36, p[c]!, true); view.setFloat32(o + 40, p[c + 1]!, true); view.setFloat32(o + 44, p[c + 2]!, true)
    view.setUint16(o + 48, 0, true)
    o += 50
```

Run: `pnpm test src/core/export/stl.test.ts` — Expected: 4 pass (round-trip, unit normals, header truncation unchanged).

- [ ] **Step 6: Benchmark**

`test/relief.bench.ts`:
```ts
import { test } from 'vitest'
import { buildRelief } from '../src/core/relief'
import { toStl } from '../src/core/export/stl'
import type { Raster, ReliefParams } from '../src/core/types'

/** The A3 default grid (297 mm / 0.5 mm) over synthetic hills with ~18 plateaus — the UC6 case. */
function hills(n: number): Raster {
  const data = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[y * n + x] = 20 + 60 * Math.sin(x / 40) * Math.cos(y / 55) + 30 * Math.sin((x + y) / 90)
  return { data, width: n, height: n }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 0.5, smoothSigma: 1.5 }
const r = hills(594)

test('buildRelief 594² — spec §5 UC6 budget is 200 ms', async ({ bench }) => {
  await bench('buildRelief', () => { buildRelief(r, P) }).run()
})
test('toStl 594²', async ({ bench }) => {
  const g = buildRelief(r, P)
  await bench('toStl', () => { toStl(g) }).run()
})
```

Run: `pnpm bench`
Expected: `buildRelief` mean well under 200 ms (the baseline was 355 ms; the typed-array fill should land around 80–150 ms). Paste the two mean values into the commit message. If the mean is above 200 ms, profile before changing anything else: the usual culprit is the `level()`/`levelY()` closures not being inlined — hoist `plateaus`, `w`, `baseMM`, `plateMM` into locals inside the loops.

- [ ] **Step 7: Full suite, commit**

Run: `pnpm test && pnpm typecheck`
Expected: green.

```bash
git add src/core/types.ts src/core/relief.ts src/core/relief.test.ts src/core/export/stl.ts test/relief.bench.ts
git commit -m "perf(core): typed-array Sink with count/fill passes, prepare/columns split, volumeMM3

buildRelief 594²: 355 ms → <N> ms (pnpm bench). toStl: 103 ms → <N> ms.
prepare() smooths and quantises once so tiles cropped from it share hMin (plan 2 Task 3)."
```

---

### Task 2: Settings model — print and view settings in core, URL keys, store merge

**Files:**
- Create: `src/core/settings.ts`
- Modify: `src/store/url.ts`, `src/store/url.test.ts`, `src/store/settings.ts`, `src/store/settings.test.ts`
- Modify (one-line each, footprint moved into `print`): `src/store/terrain.ts`, `src/scene/IsoCamera.tsx`

Dispatch as: (a) `core/settings.ts` + `store/url.ts` + `store/url.test.ts`; (b) `store/settings.ts` + `store/settings.test.ts` + the two one-line consumers (typecheck is the gate for those).

**Interfaces:**
- Produces:
  ```ts
  // core/settings.ts
  export type BedPreset = 'a1mini' | 'a1' | 'x1' | 'mk4' | 'custom'
  export type Bed = { preset: BedPreset; widthMM: number; depthMM: number }
  export type ReliefSettings = { stepM: number; plateMM: number; baseMM: number; smoothSigma: number }
  export type PrintSettings = { footprintMM: number; bed: Bed; marginMM: number; tilesOverride?: { cols: number; rows: number } }
  export type ViewSettings = { contours: boolean; cuts: boolean }
  export type Settings = { region: Region; relief: ReliefSettings; print: PrintSettings; view: ViewSettings }
  export const BED_PRESETS: Record<Exclude<BedPreset, 'custom'>, { widthMM: number; depthMM: number }>
  export const FOOTPRINT_PRESETS: { a4: 210; a3: 297 }
  export const CELL_MM = 0.5
  export const LIMITS: { lat, lon, sizeKm, rotationDeg, stepM, plateMM, baseMM, smoothSigma, footprintMM, bedMM, marginMM, tiles: readonly [number, number] }
  export const DEFAULTS: Settings
  export const clamp: (v: number, range: readonly [number, number]) => number
  // store/url.ts
  export function parseSettings(search: string): Settings
  export function serializeSettings(s: Settings): string
  // store/settings.ts
  export type SettingsPatch = { region?: Partial<Region>; relief?: Partial<ReliefSettings>; print?: Partial<PrintSettings>; view?: Partial<ViewSettings> }
  export const useSettings   // Settings & { set(patch: SettingsPatch): void }
  ```
- URL keys: existing `lat lon size rot step plate base smooth foot`; new `bed` (preset id), `bedw bedd` (custom only), `margin`, `tiles` (`2x2`, only when overridden), `contours cuts` (`1`/`0`).

- [ ] **Step 1: Write `src/core/settings.ts`**

```ts
import type { Region } from './types'

export type BedPreset = 'a1mini' | 'a1' | 'x1' | 'mk4' | 'custom'
export type Bed = { preset: BedPreset; widthMM: number; depthMM: number }
export type ReliefSettings = { stepM: number; plateMM: number; baseMM: number; smoothSigma: number }
export type PrintSettings = {
  footprintMM: number
  bed: Bed
  marginMM: number
  /** §4.2: honoured only when it does not go below the derived plan; see tiling.ts. */
  tilesOverride?: { cols: number; rows: number }
}
export type ViewSettings = { contours: boolean; cuts: boolean }
export type Settings = { region: Region; relief: ReliefSettings; print: PrintSettings; view: ViewSettings }

/** §4.1 bed sizes, mm (width × depth). */
export const BED_PRESETS = {
  a1mini: { widthMM: 180, depthMM: 180 },
  a1: { widthMM: 256, depthMM: 256 },
  x1: { widthMM: 256, depthMM: 256 },
  mk4: { widthMM: 250, depthMM: 210 },
} as const satisfies Record<Exclude<BedPreset, 'custom'>, { widthMM: number; depthMM: number }>

export const FOOTPRINT_PRESETS = { a4: 210, a3: 297 } as const

/** §7.1 print cell size. The real cell is footprintMM / gridN and equals this exactly when the tile plan divides the grid (tiling.ts). */
export const CELL_MM = 0.5

/** Clamp ranges for every URL value. sizeKm is §4.1/UC12; the rest keep a hand-edited link from reaching geometry code raw. */
export const LIMITS = {
  lat: [-85, 85], lon: [-180, 180], sizeKm: [1, 25], rotationDeg: [-180, 180],
  stepM: [1, 500], plateMM: [0.5, 50], baseMM: [0, 50], smoothSigma: [0, 10],
  footprintMM: [50, 1000], bedMM: [100, 1000], marginMM: [0, 20], tiles: [1, 20],
} as const satisfies Record<string, readonly [number, number]>

export const clamp = (v: number, [min, max]: readonly [number, number]) => Math.min(Math.max(v, min), max)

/** §4.1 defaults — the Leuven print. */
export const DEFAULTS: Settings = {
  region: { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 },
  relief: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5 },
  print: { footprintMM: 297, bed: { preset: 'x1', widthMM: 256, depthMM: 256 }, marginMM: 5 },
  view: { contours: true, cuts: false },
}
```

- [ ] **Step 2: Extend the URL tests (failing first)**

Replace `src/store/url.test.ts` with:
```ts
import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '../core/settings'
import { parseSettings, serializeSettings } from './url'

describe('settings ↔ URL', () => {
  it('[§4.1] empty search yields the Leuven defaults', () => {
    expect(parseSettings('')).toEqual(DEFAULTS)
    expect(parseSettings('?')).toEqual(DEFAULTS)
  })
  it('[§5 UC10] round-trips every field, custom bed and override included', () => {
    const s = {
      region: { lat: 46.5, lon: 7.75, sizeKm: 12, rotationDeg: 30 },
      relief: { stepM: 25, plateMM: 4, baseMM: 2, smoothSigma: 1 },
      print: { footprintMM: 210, bed: { preset: 'custom' as const, widthMM: 300, depthMM: 200 }, marginMM: 8, tilesOverride: { cols: 3, rows: 2 } },
      view: { contours: false, cuts: true },
    }
    expect(parseSettings(serializeSettings(s))).toEqual(s)
  })
  it('round-trips a preset bed without writing its dimensions', () => {
    const url = serializeSettings(DEFAULTS)
    expect(url).toContain('bed=x1')
    expect(url).not.toContain('bedw')
    expect(url).not.toContain('tiles=')
    expect(parseSettings(url)).toEqual(DEFAULTS)
  })
  it('[§5 UC12] clamps size to 1–25 and ignores garbage', () => {
    expect(parseSettings('?size=99').region.sizeKm).toBe(25)
    expect(parseSettings('?size=0.2').region.sizeKm).toBe(1)
    expect(parseSettings('?step=banana').relief.stepM).toBe(DEFAULTS.relief.stepM)
  })
  it('clamps the print values', () => {
    const p = parseSettings('?bed=custom&bedw=10&bedd=5000&margin=50&tiles=99x0').print
    expect(p.bed).toEqual({ preset: 'custom', widthMM: 100, depthMM: 1000 })
    expect(p.marginMM).toBe(20)
    expect(p.tilesOverride).toEqual({ cols: 20, rows: 1 })
  })
  it('a preset bed ignores bedw/bedd; an unknown preset falls back to the default', () => {
    expect(parseSettings('?bed=mk4&bedw=999').print.bed).toEqual({ preset: 'mk4', widthMM: 250, depthMM: 210 })
    expect(parseSettings('?bed=banana').print.bed).toEqual(DEFAULTS.print.bed)
  })
  it('a malformed tiles value is no override', () => {
    expect(parseSettings('?tiles=3x').print.tilesOverride).toBeUndefined()
    expect(parseSettings('?tiles=axb').print.tilesOverride).toBeUndefined()
  })
  it('view flags read 1/0 and fall back on anything else', () => {
    expect(parseSettings('?contours=0&cuts=1').view).toEqual({ contours: false, cuts: true })
    expect(parseSettings('?contours=yes').view.contours).toBe(DEFAULTS.view.contours)
  })
  it('empty values fall back to defaults', () => {
    expect(parseSettings('?lat=&lon=&size=&step=&bed=&margin=')).toEqual(DEFAULTS)
  })
  it('serialises coordinates to 6 decimals', () => {
    expect(serializeSettings(DEFAULTS)).toContain('lat=50.883073')
    expect(serializeSettings(DEFAULTS)).toContain('lon=4.701060')
  })
})
```

Run: `pnpm test src/store/url.test.ts` — Expected: FAIL (no `print`/`view`; import of `../core/settings` resolves after Step 1).

- [ ] **Step 3: Rewrite `src/store/url.ts`**

```ts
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

const isPreset = (v: string | null): v is BedPreset => v === 'custom' || (v !== null && v in BED_PRESETS)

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
    view: { contours: flag(q, 'contours', d.view.contours), cuts: flag(q, 'cuts', d.view.cuts) },
  }
}

export function serializeSettings(s: Settings): string {
  const { region: r, relief: f, print: p, view: v } = s
  const q = new URLSearchParams({
    lat: r.lat.toFixed(6), lon: r.lon.toFixed(6), size: String(r.sizeKm), rot: String(r.rotationDeg),
    step: String(f.stepM), plate: String(f.plateMM), base: String(f.baseMM), smooth: String(f.smoothSigma),
    foot: String(p.footprintMM), bed: p.bed.preset, margin: String(p.marginMM),
    contours: v.contours ? '1' : '0', cuts: v.cuts ? '1' : '0',
  })
  if (p.bed.preset === 'custom') { q.set('bedw', String(p.bed.widthMM)); q.set('bedd', String(p.bed.depthMM)) }
  if (p.tilesOverride) q.set('tiles', `${p.tilesOverride.cols}x${p.tilesOverride.rows}`)
  return `?${q.toString()}`
}
```

Run: `pnpm test src/store/url.test.ts` — Expected: 10 pass.

- [ ] **Step 4: Extend the store tests (failing first)**

Replace `src/store/settings.test.ts` with:
```ts
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '../core/settings'
import { useSettings } from './settings'
import { parseSettings } from './url'

// Node environment: no window, so the debounced replaceState write-back never runs here. It is covered by E2E.
describe('settings store merge', () => {
  beforeEach(() => useSettings.setState(parseSettings('')))

  it('patching one relief field leaves the others alone', () => {
    useSettings.getState().set({ relief: { stepM: 20 } })
    const { relief } = useSettings.getState()
    expect(relief).toEqual({ ...DEFAULTS.relief, stepM: 20 })
  })
  it('patching the region size keeps the coordinates', () => {
    useSettings.getState().set({ region: { sizeKm: 12 } })
    expect(useSettings.getState().region).toEqual({ ...DEFAULTS.region, sizeKm: 12 })
  })
  it('patching the margin keeps footprint and bed; clearing the override removes it', () => {
    useSettings.getState().set({ print: { tilesOverride: { cols: 3, rows: 3 } } })
    useSettings.getState().set({ print: { marginMM: 8 } })
    expect(useSettings.getState().print).toEqual({ ...DEFAULTS.print, marginMM: 8, tilesOverride: { cols: 3, rows: 3 } })
    useSettings.getState().set({ print: { tilesOverride: undefined } })
    expect(useSettings.getState().print.tilesOverride).toBeUndefined()
  })
  it('patching one view flag keeps the other', () => {
    useSettings.getState().set({ view: { cuts: true } })
    expect(useSettings.getState().view).toEqual({ contours: true, cuts: true })
  })

  // App.tsx refetches on region identity and resamples on print-derived values. A new object here means every step change redownloads the tiles.
  it('[§5 UC6] a relief patch keeps the region, print and view object identities', () => {
    const { region, print, view } = useSettings.getState()
    useSettings.getState().set({ relief: { stepM: 20 } })
    const s = useSettings.getState()
    expect(s.region).toBe(region)
    expect(s.print).toBe(print)
    expect(s.view).toBe(view)
  })
  it('a print patch keeps the relief object identity', () => {
    const before = useSettings.getState().relief
    useSettings.getState().set({ print: { marginMM: 8 } })
    expect(useSettings.getState().relief).toBe(before)
  })
})
```

Run: `pnpm test src/store/settings.test.ts` — Expected: FAIL (no `print`/`view` slices).

- [ ] **Step 5: Rewrite `src/store/settings.ts`**

```ts
import { create } from 'zustand'
import type { PrintSettings, ReliefSettings, Settings, ViewSettings } from '../core/settings'
import type { Region } from '../core/types'
import { parseSettings, serializeSettings } from './url'

/** One level of nesting per slice; `bed` and `tilesOverride` are replaced whole. */
export type SettingsPatch = { region?: Partial<Region>; relief?: Partial<ReliefSettings>; print?: Partial<PrintSettings>; view?: Partial<ViewSettings> }

type SettingsStore = Settings & { set: (patch: SettingsPatch) => void }

let writeTimer: number | undefined

/** Hydrates from the URL once; every change is written back, debounced, with replaceState. */
export const useSettings = create<SettingsStore>((set, get) => ({
  ...parseSettings(typeof window === 'undefined' ? '' : window.location.search),
  set: (patch) => {
    /** An untouched slice keeps its identity: `App` refetches on `region` and resamples on `print`, so a fresh object would redo that work on every step change (§5 UC6). */
    set((s) => ({
      ...s,
      region: patch.region ? { ...s.region, ...patch.region } : s.region,
      relief: patch.relief ? { ...s.relief, ...patch.relief } : s.relief,
      print: patch.print ? { ...s.print, ...patch.print } : s.print,
      view: patch.view ? { ...s.view, ...patch.view } : s.view,
    }))
    if (typeof window === 'undefined') return
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => window.history.replaceState(null, '', serializeSettings(get())), 300)
  },
}))

/** UC1: the URL is populated on load, not only after the first change — `set` is what writes it back, and nothing calls `set` on mount. */
if (typeof window !== 'undefined') {
  window.history.replaceState(null, '', serializeSettings(useSettings.getState()))
}
```

`serializeSettings(get())` receives the store object (which also holds `set`); it destructures the four slices and ignores the rest.

- [ ] **Step 6: Move the two `footprintMM` readers**

`src/scene/IsoCamera.tsx`: `const footprint = useSettings((s) => s.footprintMM)` → `useSettings((s) => s.print.footprintMM)`.

`src/store/terrain.ts`: replace `export const CELL_MM = 0.5` with `import { CELL_MM } from '../core/settings'` and in `gridSize()` use `useSettings.getState().print.footprintMM`. (Task 7 replaces `gridSize()` entirely; this keeps the app running in between.)

- [ ] **Step 7: Typecheck, full suite, commit**

Run: `pnpm typecheck && pnpm test`
Expected: green; `url.test.ts` 10, `settings.test.ts` 6.

```bash
git add src/core/settings.ts src/store/url.ts src/store/url.test.ts src/store/settings.ts src/store/settings.test.ts src/store/terrain.ts src/scene/IsoCamera.tsx
git commit -m "feat(settings): print and view settings with URL keys, bed presets, limits; four-slice store merge"
```

---

### Task 3: Tiling — plan, grid size, crop, names

**Files:**
- Create: `src/core/tiling.ts`, `src/core/tiling.test.ts`

**Interfaces:**
- Consumes: `PrintSettings` from `./settings`; `Prepared` from `./types`
- Produces:
  ```ts
  export type TilePlan = { cols: number; rows: number; tileWidthMM: number; tileDepthMM: number }
  /** col 0 = west; row 0 = south (print convention, §5 UC9 "row 1 at the south"). */
  export type TileIndex = { col: number; row: number }
  export function lcm(a: number, b: number): number
  export function tilePlan(p: PrintSettings): TilePlan                          // §4.2 incl. the override rule; throws when the margin eats the bed
  export function gridSize(footprintMM: number, cellMM: number, plan: TilePlan): number   // §3.6 multiple of lcm(cols, rows)
  export function cropPrepared(prep: Prepared, plan: TilePlan, t: TileIndex): Prepared    // same hMin/hMax/plateauCount
  export function tileSuffix(plan: TilePlan, t: TileIndex): string                        // '' | 'sw' … | 'r1c1'
  ```

- [ ] **Step 1: Write the failing tests**

`src/core/tiling.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { DEFAULTS, type PrintSettings } from './settings'
import { prepare } from './relief'
import { cropPrepared, gridSize, lcm, tilePlan, tileSuffix } from './tiling'
import type { Raster } from './types'

const print = (over: Partial<PrintSettings> = {}): PrintSettings => ({ ...DEFAULTS.print, ...over })
const bed = (widthMM: number, depthMM: number) => ({ preset: 'custom' as const, widthMM, depthMM })
const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('tilePlan', () => {
  it('[§4.2] A3 on every preset bed with a 5 mm margin is 2 × 2', () => {
    for (const [w, d] of [[180, 180], [256, 256], [256, 256], [250, 210]]) {   // a1mini, a1, x1, mk4
      expect(tilePlan(print({ bed: bed(w!, d!) })), `${w}×${d}`).toEqual({ cols: 2, rows: 2, tileWidthMM: 148.5, tileDepthMM: 148.5 })
    }
  })
  it('[§4.2] A4 on the X1 is one tile', () => {
    expect(tilePlan(print({ footprintMM: 210 }))).toEqual({ cols: 1, rows: 1, tileWidthMM: 210, tileDepthMM: 210 })
  })
  it('[§4.2] a non-square bed gives a non-square plan', () => {
    expect(tilePlan(print({ footprintMM: 420, bed: bed(250, 210) }))).toEqual({ cols: 2, rows: 3, tileWidthMM: 210, tileDepthMM: 140 })
  })
  it('[§4.2] an override is honoured only at or above the derived plan', () => {
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 3 } })).cols).toBe(3)
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 3 } })).tileWidthMM).toBe(99)
    expect(tilePlan(print({ tilesOverride: { cols: 1, rows: 1 } }))).toEqual(tilePlan(print()))
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 1 } }))).toEqual(tilePlan(print()))
  })
  it('refuses a margin that leaves no bed', () => {
    expect(() => tilePlan(print({ bed: bed(100, 100), marginMM: 50 }))).toThrow(/usable/)
  })
})

describe('gridSize', () => {
  it('[§3.6] stays 594 for 1×1, 2×2 and 3×2; rounds to the nearest multiple otherwise', () => {
    const plan = (cols: number, rows: number) => ({ cols, rows, tileWidthMM: 297 / cols, tileDepthMM: 297 / rows })
    expect(gridSize(297, 0.5, plan(1, 1))).toBe(594)
    expect(gridSize(297, 0.5, plan(2, 2))).toBe(594)
    expect(gridSize(297, 0.5, plan(3, 2))).toBe(594)   // lcm 6
    expect(gridSize(297, 0.5, plan(4, 1))).toBe(596)   // 148.5 → 149 per tile
    expect(gridSize(297, 0.5, plan(5, 3))).toBe(600)   // lcm 15, 39.6 → 40
    expect(gridSize(210, 0.5, plan(1, 1))).toBe(420)
  })
  it('never drops below one lcm unit', () => {
    expect(gridSize(1, 0.5, { cols: 7, rows: 3, tileWidthMM: 1, tileDepthMM: 1 })).toBe(21)
  })
  it('lcm', () => {
    expect(lcm(2, 2)).toBe(2); expect(lcm(3, 2)).toBe(6); expect(lcm(4, 6)).toBe(12); expect(lcm(1, 5)).toBe(5)
  })
})

describe('cropPrepared', () => {
  // 4×4 ramp rising eastwards and northwards: value = 10·x + 40·(3 − y) → plateaus 0..15
  const prep = prepare(raster(4, 4, (x, y) => 10 * x + 40 * (3 - y)), P)
  const plan = { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 }

  it('[§5 UC9] row 0 is the south: the sw tile holds the raster’s bottom-left cells', () => {
    const sw = cropPrepared(prep, plan, { col: 0, row: 0 })
    expect(sw.raster).toMatchObject({ width: 2, height: 2 })
    expect(Array.from(sw.raster.data)).toEqual([40, 50, 0, 10])           // raster rows 2–3, cols 0–1
    expect(Array.from(sw.plateaus)).toEqual([4, 5, 0, 1])
  })
  it('the ne tile keeps the global hMin, hMax and plateau count', () => {
    const ne = cropPrepared(prep, plan, { col: 1, row: 1 })
    expect(Array.from(ne.raster.data)).toEqual([140, 150, 100, 110])
    expect(Array.from(ne.plateaus)).toEqual([14, 15, 10, 11])
    expect(ne).toMatchObject({ hMin: prep.hMin, hMax: prep.hMax, plateauCount: 16 })
  })
  it('tiles partition the raster: every cell appears in exactly one tile', () => {
    const seen = new Float32Array(16)
    let n = 0
    for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
      const t = cropPrepared(prep, plan, { col, row })
      for (const v of t.raster.data) seen[n++] = v
    }
    expect(Array.from(seen).sort((a, b) => a - b)).toEqual(Array.from(prep.raster.data).sort((a, b) => a - b))
  })
  it('refuses a plan that does not divide the raster', () => {
    expect(() => cropPrepared(prep, { cols: 3, rows: 1, tileWidthMM: 1, tileDepthMM: 4 }, { col: 0, row: 0 })).toThrow(/split/)
  })
})

describe('tileSuffix', () => {
  const plan = (cols: number, rows: number) => ({ cols, rows, tileWidthMM: 1, tileDepthMM: 1 })
  it('[§5 UC9] 1×1 has no suffix', () => expect(tileSuffix(plan(1, 1), { col: 0, row: 0 })).toBe(''))
  it('[§5 UC9] 2×2 uses compass names, row 0 south', () => {
    expect(tileSuffix(plan(2, 2), { col: 0, row: 0 })).toBe('sw')
    expect(tileSuffix(plan(2, 2), { col: 1, row: 0 })).toBe('se')
    expect(tileSuffix(plan(2, 2), { col: 0, row: 1 })).toBe('nw')
    expect(tileSuffix(plan(2, 2), { col: 1, row: 1 })).toBe('ne')
  })
  it('[§5 UC9] larger plans use r{row}c{col}, 1-based, row 1 south', () => {
    expect(tileSuffix(plan(3, 2), { col: 0, row: 0 })).toBe('r1c1')
    expect(tileSuffix(plan(3, 2), { col: 2, row: 1 })).toBe('r2c3')
    expect(tileSuffix(plan(2, 1), { col: 1, row: 0 })).toBe('r1c2')
  })
})
```

Run: `pnpm test src/core/tiling.test.ts` — Expected: FAIL, cannot find module './tiling'.

- [ ] **Step 2: Implement `src/core/tiling.ts`**

```ts
import type { PrintSettings } from './settings'
import type { Prepared } from './types'

export type TilePlan = { cols: number; rows: number; tileWidthMM: number; tileDepthMM: number }
/** col 0 = west; row 0 = south (print convention: §5 UC9 "row 1 at the south"). */
export type TileIndex = { col: number; row: number }

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
export const lcm = (a: number, b: number) => (a * b) / gcd(a, b)

/** §4.2: usable bed per axis, ceil to whole tiles. An override applies only when it does not go below the derived plan — fewer tiles than fit is a print that does not fit. */
export function tilePlan(p: PrintSettings): TilePlan {
  const usableW = p.bed.widthMM - 2 * p.marginMM
  const usableD = p.bed.depthMM - 2 * p.marginMM
  if (usableW <= 0 || usableD <= 0) throw new Error(`tilePlan: a ${p.marginMM} mm margin leaves no usable bed on ${p.bed.widthMM}×${p.bed.depthMM}`)
  const derived = { cols: Math.ceil(p.footprintMM / usableW), rows: Math.ceil(p.footprintMM / usableD) }
  const o = p.tilesOverride
  const { cols, rows } = o && o.cols >= derived.cols && o.rows >= derived.rows ? o : derived
  return { cols, rows, tileWidthMM: p.footprintMM / cols, tileDepthMM: p.footprintMM / rows }
}

/** §3.6: grid side in cells — the multiple of lcm(cols, rows) nearest to footprint / cell, so every tile edge lies on a cell edge. */
export function gridSize(footprintMM: number, cellMM: number, plan: TilePlan): number {
  const unit = lcm(plan.cols, plan.rows)
  return Math.max(unit, Math.round(footprintMM / cellMM / unit) * unit)
}

/** One tile's share of a Prepared. The raster's row 0 is north, so tile row 0 (south) takes the last raster rows. hMin, hMax and plateauCount stay global — that is what makes the tiles line up. */
export function cropPrepared(prep: Prepared, plan: TilePlan, t: TileIndex): Prepared {
  const { width: W, height: H } = prep.raster
  if (W % plan.cols !== 0 || H % plan.rows !== 0) throw new Error(`cropPrepared: ${W}×${H} does not split into ${plan.cols}×${plan.rows}`)
  const w = W / plan.cols, h = H / plan.rows
  const x0 = t.col * w
  const y0 = (plan.rows - 1 - t.row) * h
  const data = new Float32Array(w * h)
  const plateaus = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * W + x0
    data.set(prep.raster.data.subarray(from, from + w), y * w)
    plateaus.set(prep.plateaus.subarray(from, from + w), y * w)
  }
  return { raster: { data, width: w, height: h }, plateaus, hMin: prep.hMin, hMax: prep.hMax, plateauCount: prep.plateauCount }
}

const COMPASS = [['sw', 'se'], ['nw', 'ne']] as const

/** §5 UC9 file-name suffix. */
export function tileSuffix(plan: TilePlan, t: TileIndex): string {
  if (plan.cols === 1 && plan.rows === 1) return ''
  if (plan.cols === 2 && plan.rows === 2) return COMPASS[t.row]![t.col]!
  return `r${t.row + 1}c${t.col + 1}`
}
```

- [ ] **Step 3: Run, commit**

Run: `pnpm test src/core/tiling.test.ts` — Expected: 15 pass. Then `pnpm test` — purity guard still green (tiling imports only `./settings` and `./types`).

```bash
git add src/core/tiling.ts src/core/tiling.test.ts
git commit -m "feat(core): tile plan with override rule, lcm grid size, Prepared crop with global hMin, tile names"
```

---

### Task 4: Derived values and region corners

**Files:**
- Create: `src/core/derive.ts`, `src/core/derive.test.ts`
- Modify: `src/core/geo.ts`, `src/core/geo.test.ts`

**Interfaces:**
- Consumes: `Settings`, `CELL_MM` from `./settings`; `tilePlan`, `gridSize` from `./tiling`
- Produces:
  ```ts
  // derive.ts
  export const PLA_G_PER_CM3 = 1.24
  export type Derived = { mmPerMeterXY: number; mmPerMeterZ: number; exaggeration: number; scale: number; plan: TilePlan; usableBedMM: { w: number; d: number }; gridN: number; cellMM: number }
  export function derive(s: Settings): Derived
  export function deriveFromGeometry(s: Settings, g: { plateauCount: number; volumeMM3: number }): { totalHeightMM: number; volumeCM3: number; weightG: number }
  // geo.ts
  export function regionCorners(region: Region): { lon: number; lat: number }[]   // NW, NE, SE, SW after rotation
  ```

- [ ] **Step 1: Failing tests**

`src/core/derive.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { derive, deriveFromGeometry } from './derive'
import { DEFAULTS, type Settings } from './settings'

const withPrint = (print: Partial<Settings['print']>): Settings => ({ ...DEFAULTS, print: { ...DEFAULTS.print, ...print } })

describe('derive', () => {
  it('[§4.2] Leuven defaults: 0.037125 mm/m, 1 : 26936, ×13.47, 2 × 2 on the X1, 594 cells of 0.5 mm', () => {
    const d = derive(DEFAULTS)
    expect(d.mmPerMeterXY).toBeCloseTo(0.037125, 9)
    expect(d.mmPerMeterZ).toBeCloseTo(0.5, 9)
    expect(d.exaggeration).toBeCloseTo(13.468, 3)
    expect(d.scale).toBe(26936)
    expect(d.plan).toEqual({ cols: 2, rows: 2, tileWidthMM: 148.5, tileDepthMM: 148.5 })
    expect(d.usableBedMM).toEqual({ w: 246, d: 246 })
    expect(d.gridN).toBe(594)
    expect(d.cellMM).toBeCloseTo(0.5, 9)
  })
  it('[§4.2] A4 is one tile of 420 cells', () => {
    const d = derive(withPrint({ footprintMM: 210 }))
    expect(d.plan.cols).toBe(1)
    expect(d.gridN).toBe(420)
    expect(d.scale).toBe(38095)   // 8000 m / 210 mm
  })
  it('[§3.6] a 4 × 2 override makes 596 cells of 0.4983 mm', () => {
    const d = derive(withPrint({ tilesOverride: { cols: 4, rows: 2 } }))
    expect(d.plan).toMatchObject({ cols: 4, rows: 2 })
    expect(d.gridN).toBe(596)
    expect(d.cellMM).toBeCloseTo(297 / 596, 9)
  })
})

describe('deriveFromGeometry', () => {
  it('[§4.2] total height = base + (plateaus − 1) · plate; PLA at 1.24 g/cm³', () => {
    const g = deriveFromGeometry(DEFAULTS, { plateauCount: 18, volumeMM3: 250_000 })
    expect(g.totalHeightMM).toBe(3 + 17 * 5)
    expect(g.volumeCM3).toBeCloseTo(250, 9)
    expect(g.weightG).toBeCloseTo(310, 9)
  })
})
```

Append to `src/core/geo.test.ts` (inside the existing `describe`), and change its import line to include `regionCorners`:
```ts
  it('[§6] corners of an unrotated square sit half a side from the centre, NW first', () => {
    const [nw, ne, se, sw] = regionCorners(LEUVEN)
    expect(nw!.lat).toBeGreaterThan(LEUVEN.lat); expect(nw!.lon).toBeLessThan(LEUVEN.lon)
    expect(ne!.lat).toBeGreaterThan(LEUVEN.lat); expect(ne!.lon).toBeGreaterThan(LEUVEN.lon)
    expect(se!.lat).toBeLessThan(LEUVEN.lat); expect(se!.lon).toBeGreaterThan(LEUVEN.lon)
    expect(sw!.lat).toBeLessThan(LEUVEN.lat); expect(sw!.lon).toBeLessThan(LEUVEN.lon)
    expect((nw!.lat - LEUVEN.lat) * 111320).toBeCloseTo(4000, 3)
  })
  it('rotating 90° counter-clockwise moves the NW corner to the SW position', () => {
    const [nw] = regionCorners({ ...LEUVEN, rotationDeg: 90 })
    const [, , , sw0] = regionCorners(LEUVEN)
    expect(nw!.lat).toBeCloseTo(sw0!.lat, 9)
    expect(nw!.lon).toBeCloseTo(sw0!.lon, 9)
  })
```

Run: `pnpm test src/core/derive.test.ts src/core/geo.test.ts` — Expected: FAIL (no module `./derive`; `regionCorners` not exported).

- [ ] **Step 2: Implement `src/core/derive.ts`**

```ts
import { CELL_MM, type Settings } from './settings'
import { gridSize, tilePlan, type TilePlan } from './tiling'

export const PLA_G_PER_CM3 = 1.24

/** §4.2 — shown grey, never editable, never stored. */
export type Derived = {
  mmPerMeterXY: number
  mmPerMeterZ: number
  exaggeration: number
  scale: number              // 1 : scale
  plan: TilePlan
  usableBedMM: { w: number; d: number }
  gridN: number              // cells per side of the print grid
  cellMM: number             // footprint / gridN
}

export function derive(s: Settings): Derived {
  const mmPerMeterXY = s.print.footprintMM / (s.region.sizeKm * 1000)
  const mmPerMeterZ = s.relief.plateMM / s.relief.stepM
  const plan = tilePlan(s.print)
  const gridN = gridSize(s.print.footprintMM, CELL_MM, plan)
  return {
    mmPerMeterXY, mmPerMeterZ,
    exaggeration: mmPerMeterZ / mmPerMeterXY,
    scale: Math.round(1000 / mmPerMeterXY),
    plan,
    usableBedMM: { w: s.print.bed.widthMM - 2 * s.print.marginMM, d: s.print.bed.depthMM - 2 * s.print.marginMM },
    gridN,
    cellMM: s.print.footprintMM / gridN,
  }
}

/** The numbers that need a built geometry: height of the print and the PLA estimate. */
export function deriveFromGeometry(s: Settings, g: { plateauCount: number; volumeMM3: number }) {
  const volumeCM3 = g.volumeMM3 / 1000
  return {
    totalHeightMM: s.relief.baseMM + (g.plateauCount - 1) * s.relief.plateMM,
    volumeCM3,
    weightG: volumeCM3 * PLA_G_PER_CM3,
  }
}
```

- [ ] **Step 3: Add `regionCorners` to `src/core/geo.ts` and reuse it**

Insert before `regionTiles`:
```ts
/** The four corners after rotation (counter-clockwise seen from above), NW, NE, SE, SW. */
export function regionCorners(region: Region): { lon: number; lat: number }[] {
  const half = (region.sizeKm * 1000) / 2
  const theta = rad(region.rotationDeg)
  return [[-half, half], [half, half], [half, -half], [-half, -half]].map(([e, n]) => {
    const east = e! * Math.cos(theta) - n! * Math.sin(theta)
    const north = e! * Math.sin(theta) + n! * Math.cos(theta)
    return metersToLonLat(region.lat, region.lon, east, north)
  })
}
```
and make `regionTiles` use it:
```ts
/** Inclusive tile range covering the rotated square's bounding box. */
export function regionTiles(region: Region, z: number): { x0: number; y0: number; x1: number; y1: number } {
  const corners = regionCorners(region).map((p) => lonLatToTile(p.lon, p.lat, z))
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  return {
    x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)),
    x1: Math.floor(Math.max(...xs)), y1: Math.floor(Math.max(...ys)),
  }
}
```

- [ ] **Step 4: Run, commit**

Run: `pnpm test src/core/derive.test.ts src/core/geo.test.ts` — Expected: 4 + 9 pass (the seven existing geo tests are unchanged — `regionTiles` covers the same corners as before).

```bash
git add src/core/derive.ts src/core/derive.test.ts src/core/geo.ts src/core/geo.test.ts
git commit -m "feat(core): derived print numbers (scale, exaggeration, plan, grid, weight) and region corners"
```

---

### Task 5: Contours — marching squares on the smoothed field

**Files:**
- Create: `src/core/contours.ts`, `src/core/contours.test.ts`
- Modify: `src/core/relief.ts` (the one `buildRelief` line Task 1 left as a stub)

**Interfaces:**
- Consumes: `Prepared`, `ReliefParams` from `./types`; `prepare` from `./relief`
- Produces:
  ```ts
  export const CONTOUR_LIFT_MM = 0.1
  export function contourSegments(prep: Prepared, p: ReliefParams): Float32Array   // xyz pairs per segment, mm, column frame
  // relief.ts: buildRelief(...).contours is now contourSegments(prepare(...), p)
  ```

- [ ] **Step 1: Failing tests**

`src/core/contours.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { CONTOUR_LIFT_MM, contourSegments } from './contours'
import { buildRelief, prepare } from './relief'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
type Line = { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
const lines = (s: Float32Array): Line[] =>
  Array.from({ length: s.length / 6 }, (_, k) => ({ x0: s[k * 6]!, y0: s[k * 6 + 1]!, z0: s[k * 6 + 2]!, x1: s[k * 6 + 3]!, y1: s[k * 6 + 4]!, z1: s[k * 6 + 5]! }))
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

describe('contourSegments', () => {
  it('a flat raster has no contours', () => {
    expect(contourSegments(prepare(raster(3, 3, () => 50), P), P).length).toBe(0)
  })
  it('[§7.1] a ramp yields one vertical line per plateau boundary, at the interpolated crossing, lifted above the upper plateau', () => {
    // 0 7 14 21 across; hMin 0, three plateaus, boundaries at 10 m (between columns 1 and 2) and 20 m (between 2 and 3)
    const seg = lines(contourSegments(prepare(raster(4, 3, (x) => 7 * x), P), P))
    expect(seg).toHaveLength(4)   // two block rows × two boundaries
    const at10 = seg.filter((l) => near(l.y0, P.baseMM + 1 * P.plateMM + CONTOUR_LIFT_MM))
    const at20 = seg.filter((l) => near(l.y0, P.baseMM + 2 * P.plateMM + CONTOUR_LIFT_MM))
    expect(at10).toHaveLength(2)
    expect(at20).toHaveLength(2)
    for (const l of at10) { expect(l.x0).toBeCloseTo(1.5 + 3 / 7, 6); expect(l.x1).toBeCloseTo(1.5 + 3 / 7, 6); expect(l.y1).toBe(l.y0) }
    for (const l of at20) { expect(l.x0).toBeCloseTo(2.5 + 6 / 7, 6); expect(l.x1).toBeCloseTo(2.5 + 6 / 7, 6) }
    expect(at10.map((l) => [l.z0, l.z1].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!)).toEqual([[0.5, 1.5], [1.5, 2.5]])
  })
  it('a single peak gives one closed diamond per level, shrinking with the level', () => {
    const seg = lines(contourSegments(prepare(raster(5, 5, (x, y) => (x === 2 && y === 2 ? 25 : 0)), P), P))
    expect(seg).toHaveLength(8)   // levels 10 and 20, four blocks around the peak each
    for (const [k, radius] of [[1, 0.6], [2, 0.2]] as const) {
      const level = seg.filter((l) => near(l.y0, P.baseMM + k * P.plateMM + CONTOUR_LIFT_MM))
      expect(level).toHaveLength(4)
      const ends = new Map<string, number>()
      for (const l of level) {
        for (const [x, z] of [[l.x0, l.z0], [l.x1, l.z1]]) {
          expect(Math.abs(x! - 2.5) + Math.abs(z! - 2.5)).toBeCloseTo(radius, 6)   // a diamond of that Manhattan radius
          const key = `${x!.toFixed(6)},${z!.toFixed(6)}`
          ends.set(key, (ends.get(key) ?? 0) + 1)
        }
      }
      expect([...ends.values()]).toEqual([2, 2, 2, 2])   // closed: every corner shared by exactly two segments
    }
  })
  it('buildRelief carries the contours of its own Prepared', () => {
    const r = raster(6, 6, (x, y) => 3 * x + 2 * y)
    expect(Array.from(buildRelief(r, P).contours)).toEqual(Array.from(contourSegments(prepare(r, P), P)))
  })
})
```

Run: `pnpm test src/core/contours.test.ts` — Expected: FAIL, cannot find module `./contours`.

- [ ] **Step 2: Implement `src/core/contours.ts`**

```ts
import type { Prepared, ReliefParams } from './types'

/** Lines sit this far above the plateau top they belong to, so they do not fight the face they lie on. */
export const CONTOUR_LIFT_MM = 0.1

/** Marching-squares segments per case, as edge pairs. Edges: 0 top (tl–tr), 1 right (tr–br), 2 bottom (bl–br), 3 left (tl–bl).
 *  Case bits: tl 8, tr 4, br 2, bl 1 (corner ≥ level). Saddles 5 and 10 are resolved at run time by the block centre. */
const SEGS: ReadonlyArray<ReadonlyArray<number>> = [
  [], [3, 2], [2, 1], [3, 1], [0, 1], [], [0, 2], [0, 3],
  [0, 3], [0, 2], [], [0, 1], [3, 1], [1, 2], [3, 2], [],
]

/**
 * Marching squares on the smoothed field (§7.1 step 6) at every plateau boundary hMin + k·stepM,
 * k = 1 … plateauCount − 1. Samples sit at cell centres. The k-th line is drawn at the top of plateau k
 * (baseMM + k·plateMM) plus the lift, so it runs along the upper edge of the step it marks. Display only —
 * nothing here reaches the STL. Output: xyz pairs per segment, mm, the columns' frame (X east, Y up, Z south).
 * Each 2×2 block is visited once and only the levels between its min and max are traced, so the cost is
 * one pass over the raster, not one pass per level.
 */
export function contourSegments(prep: Prepared, p: ReliefParams): Float32Array {
  const { data, width: w, height: h } = prep.raster
  const { hMin, plateauCount } = prep
  const c = p.cellMM
  const out: number[] = []   // ponytail: plain array — contours are ~1 % of the mesh, the counted Sink is not worth it here
  for (let i = 0; i + 1 < h; i++) {
    for (let j = 0; j + 1 < w; j++) {
      const tl = data[i * w + j]!, tr = data[i * w + j + 1]!, bl = data[(i + 1) * w + j]!, br = data[(i + 1) * w + j + 1]!
      const lo = Math.min(tl, tr, bl, br), hi = Math.max(tl, tr, bl, br)
      const kLo = Math.max(1, Math.ceil((lo - hMin) / p.stepM))
      const kHi = Math.min(plateauCount - 1, Math.floor((hi - hMin) / p.stepM))
      for (let k = kLo; k <= kHi; k++) {
        const level = hMin + k * p.stepM
        const idx = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0)
        let segs = SEGS[idx]!
        if (idx === 5) segs = (tl + tr + br + bl) / 4 >= level ? [0, 3, 1, 2] : [0, 1, 3, 2]
        else if (idx === 10) segs = (tl + tr + br + bl) / 4 >= level ? [0, 1, 3, 2] : [0, 3, 1, 2]
        if (segs.length === 0) continue
        const y = p.baseMM + k * p.plateMM + CONTOUR_LIFT_MM
        for (let s = 0; s < segs.length; s += 2) {
          pushEdge(out, segs[s]!, i, j, tl, tr, br, bl, level, c, y)
          pushEdge(out, segs[s + 1]!, i, j, tl, tr, br, bl, level, c, y)
        }
      }
    }
  }
  return Float32Array.from(out)
}

/** The crossing point on one block edge, linear between the two cell centres. Only called on an edge that crosses, so a ≠ b. */
function pushEdge(out: number[], e: number, i: number, j: number, tl: number, tr: number, br: number, bl: number, level: number, c: number, y: number) {
  const t = (a: number, b: number) => (level - a) / (b - a)
  switch (e) {
    case 0: out.push((j + 0.5 + t(tl, tr)) * c, y, (i + 0.5) * c); break
    case 1: out.push((j + 1.5) * c, y, (i + 0.5 + t(tr, br)) * c); break
    case 2: out.push((j + 0.5 + t(bl, br)) * c, y, (i + 1.5) * c); break
    default: out.push((j + 0.5) * c, y, (i + 0.5 + t(tl, bl)) * c)
  }
}
```

- [ ] **Step 3: Wire it into `buildRelief`**

`src/core/relief.ts` — add `import { contourSegments } from './contours'` and replace the `buildRelief` body with:
```ts
export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const prep = prepare(input, p)
  return { ...columns(prep, p), contours: contourSegments(prep, p) }
}
```
(`contours.ts` imports only `./types`, so there is no cycle.)

- [ ] **Step 4: Run, bench, commit**

Run: `pnpm test src/core/contours.test.ts src/core/relief.test.ts src/worker/handle.test.ts && pnpm bench`
Expected: contours 4 pass, relief unchanged; `buildRelief` mean still under 200 ms (contours add roughly 10–30 ms at 594²; if more, the `lo/hi` skip is not working — check `kLo <= kHi` prunes most blocks).

```bash
git add src/core/contours.ts src/core/contours.test.ts src/core/relief.ts
git commit -m "feat(core): marching-squares contour segments per plateau boundary, wired into buildRelief"
```

---

### Task 6: Zip export

**Files:**
- Create: `src/core/export/zip.ts`, `src/core/export/zip.test.ts`

**Interfaces:**
- Consumes: `fflate` (`zipSync`)
- Produces:
  ```ts
  export type ZipEntry = { name: string; data: ArrayBuffer }
  export function zipStls(entries: ZipEntry[]): ArrayBuffer   // stored (level 0); throws on empty list or duplicate names
  ```

- [ ] **Step 1: Failing test**

`src/core/export/zip.test.ts`:
```ts
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseStl, triangleCount } from '../../../test/stl-utils'
import { buildRelief } from '../relief'
import type { Raster, ReliefParams } from '../types'
import { toStl } from './stl'
import { zipStls } from './zip'

const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const asBuffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

describe('zipStls', () => {
  const a = buildRelief(raster(3, 3, (x) => 10 * x), P)
  const b = buildRelief(raster(2, 2, (x, y) => 10 * (x + y)), P)
  const stlA = toStl(a, 'x-sw'), stlB = toStl(b, 'x-se')

  it('[§5 UC9] a stored zip that unpacks to the same STL bytes under the given names', () => {
    const zip = zipStls([{ name: 'x-sw.stl', data: stlA }, { name: 'x-se.stl', data: stlB }])
    const view = new DataView(zip)
    expect(view.getUint32(0, true)).toBe(0x04034b50)   // local file header signature "PK\3\4"
    expect(view.getUint16(8, true)).toBe(0)            // compression method 0 = stored
    const files = unzipSync(new Uint8Array(zip))
    expect(Object.keys(files).sort()).toEqual(['x-se.stl', 'x-sw.stl'])
    expect(files['x-sw.stl']).toEqual(new Uint8Array(stlA))
    expect(parseStl(asBuffer(files['x-se.stl']!)).count).toBe(triangleCount(b))
  })
  it('refuses an empty list and duplicate names', () => {
    expect(() => zipStls([])).toThrow(/nothing/)
    expect(() => zipStls([{ name: 'a.stl', data: stlA }, { name: 'a.stl', data: stlB }])).toThrow(/duplicate/)
  })
})
```

Run: `pnpm test src/core/export/zip.test.ts` — Expected: FAIL, cannot find module `./zip`.

- [ ] **Step 2: Implement `src/core/export/zip.ts`**

```ts
import { zipSync } from 'fflate'

export type ZipEntry = { name: string; data: ArrayBuffer }

/**
 * Stored, not deflated (`level: 0`): deflating a 75 MB STL takes seconds in the worker for a file that goes
 * straight into a slicer, and slicers read stored archives fine. fflate 0.8 (Context7 2026-09-05): `zipSync(data, opts)`
 * takes `{ [name]: Uint8Array }` and returns a `Uint8Array`; `level` 0 "will store the data without compression".
 */
export function zipStls(entries: ZipEntry[]): ArrayBuffer {
  if (entries.length === 0) throw new Error('zipStls: nothing to zip')
  const names = new Set<string>()
  for (const e of entries) {
    if (names.has(e.name)) throw new Error(`zipStls: duplicate entry name ${e.name}`)
    names.add(e.name)
  }
  const files = Object.fromEntries(entries.map((e) => [e.name, new Uint8Array(e.data)]))
  const zipped = zipSync(files, { level: 0 })
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer
}
```

- [ ] **Step 3: Run, commit**

Run: `pnpm test src/core/export/zip.test.ts test/purity.test.ts` — Expected: 2 + 1 pass (`fflate` is not on the purity ban list; `core/export/` may import it per the global constraints).

```bash
git add src/core/export/zip.ts src/core/export/zip.test.ts
git commit -m "feat(core): stored zip of STL entries via fflate, parsed back in the test"
```

---

### Task 7: Worker — per-tile export with progress, contours transferred

**Files:**
- Modify: `src/worker/handle.ts`, `src/worker/handle.test.ts`, `src/worker/relief.worker.ts`

**Interfaces:**
- Consumes: `prepare`, `columns`, `buildRelief` (Task 1); `cropPrepared`, `tileSuffix`, `TilePlan` (Task 3); `zipStls` (Task 6)
- Produces:
  ```ts
  export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
  export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string; plan: TilePlan }
  export type WorkerRequest = BuildRequest | ExportRequest
  export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry }
  export type ExportResponse = { type: 'exported'; id: number; file: ArrayBuffer; filename: string }   // `<name>.stl` or `<name>.zip`
  export type ProgressMessage = { type: 'progress'; id: number; done: number; total: number }
  export type WorkerResponse = BuildResponse | ExportResponse
  export type WorkerMessage = WorkerResponse | ProgressMessage
  export type Progress = (done: number, total: number) => void
  export function handle(req: WorkerRequest, onProgress?: Progress): WorkerResponse
  export function transferables(res: WorkerResponse): ArrayBuffer[]   // built: positions, indices, uvs, contours; exported: file
  ```

- [ ] **Step 1: Extend the tests (failing first)**

Replace `src/worker/handle.test.ts` with:
```ts
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { isClosed, parseStl, signedVolume } from '../../test/stl-utils'
import { buildRelief } from '../core/relief'
import type { Raster } from '../core/types'
import { handle, transferables } from './handle'

const raster = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
const one = { cols: 1, rows: 1, tileWidthMM: 2, tileDepthMM: 2 }
const asBuffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

describe('worker handle()', () => {
  it('builds geometry with contours and echoes the request id', () => {
    const res = handle({ type: 'build', id: 7, raster, params })
    expect(res.type).toBe('built')
    if (res.type !== 'built') return
    expect(res.id).toBe(7)
    expect(res.geometry.plateauCount).toBe(4)
    expect(res.geometry.positions.length % 3).toBe(0)
    expect(res.geometry.contours).toBeInstanceOf(Float32Array)
    const t = transferables(res)
    expect(t).toHaveLength(4)
    expect(t[0]).toBe(res.geometry.positions.buffer)
    expect(t[1]).toBe(res.geometry.indices.buffer)
    expect(t[2]).toBe(res.geometry.uvs.buffer)
    expect(t[3]).toBe(res.geometry.contours.buffer)
  })
  it('[§5 UC9] a one-tile plan exports a single .stl named after the request', () => {
    const res = handle({ type: 'export', id: 8, raster, params, name: 'leuven', plan: one })
    expect(res.type).toBe('exported')
    if (res.type !== 'exported') return
    expect(res.filename).toBe('leuven.stl')
    expect(parseStl(res.file).count).toBeGreaterThan(0)
    const t = transferables(res)
    expect(t).toHaveLength(1)
    expect(t[0]).toBe(res.file)
  })
  it('[§5 UC9] a 2 × 2 plan exports a zip of compass-named tiles that are closed and sum to the whole volume', () => {
    // 4×4 ramp rising east and north; every tile shares the global hMin (Task 3), so the tiles line up
    const r: Raster = { data: new Float32Array(16), width: 4, height: 4 }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) r.data[y * 4 + x] = 10 * x + 40 * (3 - y)
    const plan = { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 }
    const progress: [number, number][] = []
    const res = handle({ type: 'export', id: 9, raster: r, params, name: 'leuven', plan }, (done, total) => progress.push([done, total]))
    if (res.type !== 'exported') throw new Error(res.type)
    expect(res.filename).toBe('leuven.zip')
    expect(progress).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]])
    const files = unzipSync(new Uint8Array(res.file))
    expect(Object.keys(files).sort()).toEqual(['leuven-ne.stl', 'leuven-nw.stl', 'leuven-se.stl', 'leuven-sw.stl'])
    let sum = 0
    for (const name of Object.keys(files)) {
      const g = parseStl(asBuffer(files[name]!))
      expect(isClosed(g.positions, g.indices), name).toBe(true)
      sum += signedVolume(g.positions, g.indices)
    }
    expect(sum).toBeCloseTo(buildRelief(r, params).volumeMM3, 3)
  })
  it('two builds in a row both return, in order', () => {
    const a = handle({ type: 'build', id: 1, raster, params })
    const b = handle({ type: 'build', id: 2, raster, params: { ...params, stepM: 20 } })
    expect([a.id, b.id]).toEqual([1, 2])
    if (a.type === 'built' && b.type === 'built') expect(b.geometry.plateauCount).toBeLessThan(a.geometry.plateauCount)
  })
})
```

Run: `pnpm test src/worker/handle.test.ts` — Expected: FAIL (`plan` unknown, `file`/`filename` undefined, 3 ≠ 4 transferables).

- [ ] **Step 2: Rewrite `src/worker/handle.ts`**

```ts
import { toStl } from '../core/export/stl'
import { zipStls, type ZipEntry } from '../core/export/zip'
import { buildRelief, columns, prepare } from '../core/relief'
import { cropPrepared, tileSuffix, type TilePlan } from '../core/tiling'
import type { Raster, ReliefGeometry, ReliefParams } from '../core/types'

export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string; plan: TilePlan }
export type WorkerRequest = BuildRequest | ExportRequest
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry }
/** One `.stl` for a single tile; a stored `.zip` of `<name>-<suffix>.stl` files otherwise (§5 UC9). */
export type ExportResponse = { type: 'exported'; id: number; file: ArrayBuffer; filename: string }
export type ProgressMessage = { type: 'progress'; id: number; done: number; total: number }
export type WorkerResponse = BuildResponse | ExportResponse
export type WorkerMessage = WorkerResponse | ProgressMessage
export type Progress = (done: number, total: number) => void

/** Pure: no postMessage, no globals. The worker file is a shell around this; `onProgress` is how it reports finished tiles. */
export function handle(req: WorkerRequest, onProgress: Progress = () => {}): WorkerResponse {
  switch (req.type) {
    case 'build':
      return { type: 'built', id: req.id, geometry: buildRelief(req.raster, req.params) }
    case 'export': {
      /** Smoothed and quantised once, so every tile shares hMin and the plateau count (§3.5: tiles are sub-rasters, never cut meshes). */
      const prep = prepare(req.raster, req.params)
      const { cols, rows } = req.plan
      const total = cols * rows
      const entries: ZipEntry[] = []
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const suffix = tileSuffix(req.plan, { col, row })
          const name = suffix ? `${req.name}-${suffix}` : req.name
          const tile = total === 1 ? prep : cropPrepared(prep, req.plan, { col, row })
          entries.push({ name: `${name}.stl`, data: toStl(columns(tile, req.params), name) })
          onProgress(entries.length, total)
        }
      }
      return total === 1
        ? { type: 'exported', id: req.id, file: entries[0]!.data, filename: entries[0]!.name }
        : { type: 'exported', id: req.id, file: zipStls(entries), filename: `${req.name}.zip` }
    }
  }
}

/** Buffers to hand over zero-copy. */
export function transferables(res: WorkerResponse): ArrayBuffer[] {
  if (res.type === 'built') {
    const g = res.geometry
    return [g.positions.buffer, g.indices.buffer, g.uvs.buffer, g.contours.buffer] as ArrayBuffer[]
  }
  return [res.file]
}
```

- [ ] **Step 3: The shell forwards progress**

`src/worker/relief.worker.ts`:
```ts
import { handle, transferables, type ProgressMessage, type WorkerRequest } from './handle'

/** Shell only — everything testable lives in handle(). Progress goes out as its own message stream, keyed by the request id.
 *  An exception thrown here surfaces through the worker's `onerror`, which the client turns into a rejected ask. */
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const progress = (done: number, total: number) => {
    const msg: ProgressMessage = { type: 'progress', id: e.data.id, done, total }
    self.postMessage(msg)
  }
  const res = handle(e.data, progress)
  self.postMessage(res, transferables(res))
}
```

- [ ] **Step 4: Run, commit**

Run: `pnpm test src/worker/handle.test.ts && pnpm typecheck`
Expected: 4 pass. Typecheck FAILS in `src/store/terrain.ts` (`ask` posts `Unsent<WorkerRequest>` without `plan`; `res.stl` no longer exists) — that is Task 8's first step; commit the worker now because its tests are green and the store rewrite is a separate review.

```bash
git add src/worker/handle.ts src/worker/handle.test.ts src/worker/relief.worker.ts
git commit -m "feat(worker): per-tile STL export zipped, tile progress messages, contours in the transfer list"
```

---

### Task 8: Store — worker client, tile fetch, kept mosaic with resample, export with progress

**Files:**
- Create: `src/store/worker-client.ts`, `src/store/tiles.ts`
- Modify: `src/store/terrain.ts`, `src/App.tsx`, `src/ui/ExportButton.tsx`

Dispatch as: (a) `worker-client.ts` + `tiles.ts` + `terrain.ts`; (b) `App.tsx` + `ExportButton.tsx` (typecheck is the gate; the final ExportButton comes in Task 12).

**Interfaces:**
- Consumes: `derive` (Task 4); `WorkerMessage`, `Progress`, `Unsent` shapes from Task 7; `resampleRegion`, `assembleMosaic`, `chooseZoom`, `regionTiles`, `decodeTerrarium` (existing)
- Produces:
  ```ts
  // worker-client.ts
  export type Unsent<T> = T extends WorkerRequest ? Omit<T, 'id'> : never
  export function ask(req: Unsent<WorkerRequest>, onProgress?: Progress): Promise<WorkerResponse>
  // tiles.ts
  export const TILE_URL: (z: number, x: number, y: number) => string
  export type FetchedTile = { data: Float32Array | null; bytes: number }
  export function fetchTile(z: number, x: number, y: number): Promise<FetchedTile>
  // terrain.ts
  export type Centre = { lat: number; lon: number; sizeKm: number }
  export type TerrainState =
    | { status: 'idle' } | { status: 'loading'; done: number; total: number }
    | { status: 'ready'; mosaic: Mosaic; raster: Raster; hMin: number; hMax: number; tileCount: number; bytes: number; missing: number; partial: boolean }
    | { status: 'error'; message: string }
  export type ExportProgress = { done: number; total: number }
  export const useTerrain  // { terrain, geometry, building, buildError, exporting: ExportProgress | null, load(centre), resample(), rebuild(), retry(), exportFile(name): Promise<{ blob: Blob; filename: string }> }
  ```
- **Rebuild has one trigger.** `load()` and `resample()` set a new `raster` and stop; `App`'s third effect rebuilds whenever the raster identity, the relief params or the cell size change. No store action calls `rebuild()` itself, so a grid change costs one build, not two.

- [ ] **Step 1: `src/store/worker-client.ts`**

```ts
import type { Progress, WorkerMessage, WorkerRequest, WorkerResponse } from '../worker/handle'

/** Distributive: a plain `Omit<WorkerRequest, 'id'>` keeps only the keys both variants share, which drops `name` and `plan`. */
export type Unsent<T> = T extends WorkerRequest ? Omit<T, 'id'> : never

type Pending = { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void; onProgress?: Progress }

const worker = new Worker(new URL('../worker/relief.worker.ts', import.meta.url), { type: 'module' })
let nextId = 1
const pending = new Map<number, Pending>()

worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const p = pending.get(e.data.id)
  if (!p) return
  /** Progress shares the id with its request and must not settle it. */
  if (e.data.type === 'progress') { p.onProgress?.(e.data.done, e.data.total); return }
  pending.delete(e.data.id)
  p.resolve(e.data)
}
/** A worker-level failure never reaches onmessage, so every in-flight ask must be rejected here or it hangs forever. */
function failAll(message: string) {
  for (const { reject } of pending.values()) reject(new Error(message))
  pending.clear()
}
worker.onerror = (e) => failAll(e.message || 'The relief worker failed.')
worker.onmessageerror = () => failAll('The relief worker sent a message that could not be read.')

/** Requests are structured-cloned on purpose: the store keeps the raster for the next rebuild. Replies are transferred. */
export function ask(req: Unsent<WorkerRequest>, onProgress?: Progress): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress })
    worker.postMessage({ ...req, id })
  })
}
```

- [ ] **Step 2: `src/store/tiles.ts`**

```ts
import { decodeTerrarium } from '../core/terrain'

export const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

export type FetchedTile = { data: Float32Array | null; bytes: number }

/** 404 → `null` (sea or outside coverage: partial data, §4.4). Anything else retries twice with backoff, then throws. `bytes` feeds the Region tab. */
export async function fetchTile(z: number, x: number, y: number, attempt = 0): Promise<FetchedTile> {
  try {
    const res = await fetch(TILE_URL(z, x, y))
    if (res.status === 404) return { data: null, bytes: 0 }
    if (!res.ok) throw new Error(`${res.status}`)
    const blob = await res.blob()
    const bitmap = await createImageBitmap(blob)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    return { data: decodeTerrarium(img.data, img.width, img.height), bytes: blob.size }
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchTile(z, x, y, attempt + 1) }
    throw err
  }
}
```

- [ ] **Step 3: Rewrite `src/store/terrain.ts`**

```ts
import { create } from 'zustand'
import { derive } from '../core/derive'
import { chooseZoom, regionTiles } from '../core/geo'
import { assembleMosaic } from '../core/mosaic'
import { resampleRegion } from '../core/resample'
import type { Mosaic, Raster, ReliefGeometry } from '../core/types'
import { useSettings } from './settings'
import { fetchTile } from './tiles'
import { ask } from './worker-client'

export type Centre = { lat: number; lon: number; sizeKm: number }

export type TerrainState =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number }
  | { status: 'ready'; mosaic: Mosaic; raster: Raster; hMin: number; hMax: number; tileCount: number; bytes: number; missing: number; partial: boolean }
  | { status: 'error'; message: string }

export type ExportProgress = { done: number; total: number }

type TerrainStore = {
  terrain: TerrainState
  geometry: ReliefGeometry | null
  building: boolean
  /** A failed build is not a failed terrain: it is reported beside the still-usable `ready` state, never in place of it. */
  buildError: string | null
  exporting: ExportProgress | null
  load: (centre: Centre) => Promise<void>
  resample: () => void
  rebuild: () => void
  retry: () => void
  exportFile: (name: string) => Promise<{ blob: Blob; filename: string }>
}

/** Worker params: the cell is the real print cell (footprint / gridN), so the model is exactly footprintMM wide (§3.6). */
function params() {
  const s = useSettings.getState()
  return { ...s.relief, cellMM: derive(s).cellMM }
}

/** The kept mosaic sampled onto the current print grid with the current rotation (§5 UC5: rotation and grid changes never refetch). */
function sample(mosaic: Mosaic) {
  const s = useSettings.getState()
  const raster = resampleRegion(mosaic, s.region, derive(s).gridN)
  let hMin = Infinity, hMax = -Infinity
  for (const v of raster.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  return { raster, hMin, hMax }
}

/** Loads overlap — StrictMode double-invokes the mount effect, and a second centre does not cancel the first.
 *  Only the newest load may write: a slower older one would otherwise land last and overwrite the newer mosaic. */
let generation = 0

export const useTerrain = create<TerrainStore>((set, get) => ({
  terrain: { status: 'idle' },
  geometry: null,
  building: false,
  buildError: null,
  exporting: null,

  /** Fetches the tiles under the 45°-rotated square — the widest bounding box any rotation needs — so rotating later only resamples (§5 UC5). */
  load: async ({ lat, lon, sizeKm }) => {
    const g = ++generation
    set({ buildError: null })
    const z = chooseZoom(lat)
    const range = regionTiles({ lat, lon, sizeKm, rotationDeg: 45 }, z)
    const coords: [number, number][] = []
    for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) coords.push([x, y])
    set({ terrain: { status: 'loading', done: 0, total: coords.length } })
    const tiles = new Map<string, Float32Array>()
    let done = 0, failed = 0, bytes = 0
    await Promise.all(coords.map(async ([x, y]) => {
      try {
        const t = await fetchTile(z, x, y)
        bytes += t.bytes
        if (t.data) tiles.set(`${x}/${y}`, t.data)
      } catch { failed++ }
      if (g !== generation) return
      set({ terrain: { status: 'loading', done: ++done, total: coords.length } })
    }))
    if (g !== generation) return
    if (failed === coords.length) { set({ terrain: { status: 'error', message: 'Could not reach the elevation service.' } }); return }
    const { mosaic, missing } = assembleMosaic(tiles, range, z)
    /** `missing` already counts the tiles that failed — they never reached the map — so adding `failed` would double-count them. */
    set({ terrain: { status: 'ready', mosaic, ...sample(mosaic), tileCount: coords.length, bytes, missing, partial: missing > 0 } })
  },

  resample: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    set({ terrain: { ...t, ...sample(t.mosaic) } })
  },

  rebuild: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    set({ building: true })
    void ask({ type: 'build', raster: t.raster, params: params() })
      .then((res) => { if (res.type === 'built') set({ geometry: res.geometry, building: false, buildError: null }) })
      /** The terrain stays `ready`: discarding it here would strand the raster and disable rebuild and export for good. */
      .catch((err: unknown) => set({ building: false, buildError: err instanceof Error ? err.message : String(err) }))
  },

  retry: () => { void get().load(useSettings.getState().region) },

  exportFile: async (name) => {
    const t = get().terrain
    if (t.status !== 'ready') throw new Error('No terrain loaded')
    const { plan } = derive(useSettings.getState())
    set({ exporting: { done: 0, total: plan.cols * plan.rows } })
    try {
      const res = await ask({ type: 'export', raster: t.raster, params: params(), name, plan }, (done, total) => set({ exporting: { done, total } }))
      if (res.type !== 'exported') throw new Error('Unexpected worker reply')
      const type = res.filename.endsWith('.zip') ? 'application/zip' : 'model/stl'
      return { blob: new Blob([res.file], { type }), filename: res.filename }
    } finally {
      set({ exporting: null })
    }
  },
}))
```

`resampleRegion` runs on the main thread (~30–60 ms at 594²). `// ponytail: main-thread resample; move to the worker if rotation stepping ever stutters.` — add that comment above `sample`.

- [ ] **Step 4: `src/App.tsx` — the three effects**

Replace the component body's hooks and effects (keep the JSX as it is for now; Tasks 10–12 change it):
```tsx
import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { derive } from './core/derive'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { ExportButton } from './ui/ExportButton'
import { Overlay } from './ui/Overlay'

export default function App() {
  const { lat, lon, sizeKm, rotationDeg } = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const gridN = useSettings((s) => derive(s).gridN)
  const cellMM = useSettings((s) => derive(s).cellMM)
  const raster = useTerrain((s) => (s.terrain.status === 'ready' ? s.terrain.raster : null))
  const load = useTerrain((s) => s.load)
  const resample = useTerrain((s) => s.resample)
  const rebuild = useTerrain((s) => s.rebuild)

  /** Three effects, three costs (§5 UC5, UC6): centre or size refetches; rotation or grid size resamples the kept mosaic;
   *  a new raster, new relief params or a new cell size rebuild. Nothing else calls rebuild, so a grid change builds once. */
  useEffect(() => { void load({ lat, lon, sizeKm }) }, [load, lat, lon, sizeKm])
  useEffect(() => { resample() }, [resample, rotationDeg, gridN])
  useEffect(() => { rebuild() }, [rebuild, raster, relief, cellMM])
```
`derive(s)` receives the store object, which also carries `set`; `derive` reads the four slices and ignores the rest. It cannot throw here: `LIMITS` keeps the margin ≤ 20 mm and the bed ≥ 100 mm, so the usable bed is always positive.

- [ ] **Step 5: `src/ui/ExportButton.tsx` — new return shape**

Replace the `onClick` body's first lines and the `busy` state:
```tsx
export function ExportButton() {
  const [error, setError] = useState<string | null>(null)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const building = useTerrain((s) => s.building)
  const exporting = useTerrain((s) => s.exporting)
  const exportFile = useTerrain((s) => s.exportFile)
  const region = useSettings((s) => s.region)
  const stepM = useSettings((s) => s.relief.stepM)
  /** §5 UC9: `<place>` is `<lat>-<lon>` to three decimals until search exists. */
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${stepM}m`

  async function onClick() {
    setError(null)
    try {
      const { blob, filename } = await exportFile(name)
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: filename })
      /** Safari ignores a click on a detached anchor, and revoking before the browser commits the transfer truncates a 74 MB blob. */
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err: unknown) {
      /** Without this the rejection is invisible: the button just snaps back and no file arrives. */
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <>
      <button onClick={onClick} disabled={!ready || building || exporting !== null}
        className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
        {exporting ? `Building ${exporting.done} / ${exporting.total}…` : 'Download'}
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </>
  )
}
```
Remove the `useState` for `busy`; keep the imports (`useState`, `useSettings`, `useTerrain`).

- [ ] **Step 6: Typecheck, suite, browser check, commit**

Run: `pnpm typecheck && pnpm test && pnpm lint` — Expected: green (no store unit tests: the store constructs a real Worker and mocks are banned; plan 3's E2E items 2, 3, 4 and 9 own this file).

Browser (verify-ui-changes): `pnpm dev` if port 2100 is free; `mcp__playwright__browser_navigate` to `http://localhost:2100/?rot=30`; wait for the overlay's elevation range; `mcp__playwright__browser_take_screenshot` — the relief is rotated 30° relative to the grid helper. Navigate to `http://localhost:2100/?rot=30&bed=custom&bedw=120&bedd=120` (3 × 3 plan, gridN 594 → still 594 as lcm 3 divides it) and back to `?rot=30&foot=210` (gridN 420): the overlay's plateau count updates and `mcp__playwright__browser_network_requests` shows **no** new `elevation-tiles-prod` requests after the first load in the same session — reach the second URL by editing `window.location.search` through `replaceState` is not possible, so instead assert it in plan 3; here just confirm each URL loads and renders. Then click the Download button on the default URL: the button reads `Building 1 / 4…` … and a `relief-50.883-4.701-8km-10m.zip` arrives in the browser's download list.

```bash
git add src/store/worker-client.ts src/store/tiles.ts src/store/terrain.ts src/App.tsx src/ui/ExportButton.tsx
git commit -m "feat(store): kept mosaic with resample on rotation and grid change, 45° fetch box, worker client with progress, zip export"
```

---

### Task 9: UI kit — tokens, Button, Stepper, Segmented, Toggle, Field

**Files:**
- Modify: `src/index.css`
- Create: `src/ui/kit/Button.tsx`, `src/ui/kit/Stepper.tsx`, `src/ui/kit/Segmented.tsx`, `src/ui/kit/Toggle.tsx`, `src/ui/kit/Field.tsx`

Dispatch as: (a) `index.css` + `Button.tsx` + `Stepper.tsx`; (b) `Segmented.tsx` + `Toggle.tsx` + `Field.tsx`. No unit tests (frontend rules: no component tests; Vitest collects `.test.ts` only). Gate: `pnpm typecheck && pnpm lint`; the browser check happens in Task 10 when the panel mounts them.

**Interfaces:**
- Produces:
  ```tsx
  // tokens (Tailwind v4 @theme → utilities): bg-canvas bg-panel bg-control border-line text-ink text-dim text-derived bg-accent bg-accent-strong text-warn text-danger
  export function Button(props: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' }): JSX.Element
  export function Stepper(p: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; decimals?: number; suffix?: string; disabled?: boolean; id?: string }): JSX.Element
  export function Segmented<T extends string>(p: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; ariaLabel: string }): JSX.Element
  export function Toggle(p: { checked: boolean; onChange: (v: boolean) => void; ariaLabel: string; disabled?: boolean }): JSX.Element
  export function Section(p: { title: string; children: ReactNode }): JSX.Element
  export function Field(p: { label: string; htmlFor?: string; children: ReactNode }): JSX.Element
  export function Derived(p: { label: string; value: string }): JSX.Element
  export function Note(p: { children: ReactNode }): JSX.Element
  ```

- [ ] **Step 1: Tokens in `src/index.css`**

Tailwind v4 (Context7 2026-09-05): variables declared in `@theme` become utilities — `--color-accent` gives `bg-accent`, `text-accent`, `border-accent`. Values come from the brainstorm mockup (`panel.html`) and gridplanner's zinc panel.
```css
@import "tailwindcss";

/* Semantic tokens (frontend rules): the viewport and the panel share one dark system. */
@theme {
  --color-canvas: #161616;
  --color-panel: #1f1f22;
  --color-control: #2e2e32;
  --color-line: #34343a;
  --color-ink: #e6e6e6;
  --color-dim: #9a9aa0;
  --color-derived: #6e6e74;
  --color-accent: #4a7c59;
  --color-accent-strong: #5e9a70;
  --color-warn: #c98a2b;
  --color-danger: #d0453c;
}

html, body, #root { height: 100%; margin: 0; }
```

- [ ] **Step 2: `src/ui/kit/Button.tsx`**

```tsx
import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' }

const STYLE = {
  default: 'bg-control text-ink border-line hover:border-dim',
  primary: 'bg-accent text-white border-accent hover:bg-accent-strong',
} as const

/** gridplanner's Button on the relief tokens. Native `disabled` styling: opacity, not a colour change alone. */
export function Button({ variant = 'default', className = '', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      {...props}
      className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${STYLE[variant]} ${className}`}
    />
  )
}
```

- [ ] **Step 3: `src/ui/kit/Stepper.tsx`**

Ported from `gridplanner/src/components/ui/NumberStepper.tsx`: same press-and-hold repeat timings, no zod (clamp + round instead), unit inside the control, ↑/↓ keys (frontend rules: "steppers take arrow keys").
```tsx
import { useCallback, useEffect, useRef, useState } from 'react'

type Props = {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  /** Decimals shown and kept; typed values are rounded to this. */
  decimals?: number
  /** Unit inside the control: `10 m`, `5 mm`, `0 °`. */
  suffix?: string
  disabled?: boolean
  /** Reaches the input, so a `<label htmlFor>` and the E2E tests can find it. */
  id?: string
}

const INITIAL_DELAY = 400, SLOW_DELAY = 150, FAST_DELAY = 50, ACCEL_AFTER = 6
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)

/**
 * Free typing, commit on Enter or blur, Escape reverts, ↑/↓ step, − / + repeat while held (accelerating after six).
 * The unit sits inside the bordered control (frontend rules: "units live inside the control").
 */
export function Stepper({ value, onChange, min, max, step = 1, decimals = 0, suffix, disabled = false, id }: Props) {
  const [draft, setDraft] = useState<string | null>(null)   // null = not editing; the prop value is shown
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(value)
  const repeats = useRef(0)
  useEffect(() => { latest.current = value }, [value])

  const commit = useCallback((raw: number) => {
    if (!Number.isFinite(raw)) return
    const factor = 10 ** decimals
    onChange(clamp(Math.round(raw * factor) / factor, min, max))
  }, [onChange, min, max, decimals])

  const stopRepeat = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    repeats.current = 0
  }, [])
  useEffect(() => stopRepeat, [stopRepeat])   // unmounting while a button is held

  const startRepeat = (dir: 1 | -1) => {
    commit(latest.current + dir * step)
    const tick = () => {
      commit(latest.current + dir * step)
      repeats.current += 1
      timer.current = setTimeout(tick, repeats.current > ACCEL_AFTER ? FAST_DELAY : SLOW_DELAY)
    }
    timer.current = setTimeout(tick, INITIAL_DELAY)
  }

  const shown = draft ?? value.toFixed(decimals)
  const side = 'w-6 shrink-0 select-none text-dim hover:bg-line hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'
  return (
    <div className={`inline-flex h-7 items-stretch overflow-hidden rounded-md border border-line bg-control text-xs ${disabled ? 'opacity-40' : ''}`}>
      <button type="button" tabIndex={-1} aria-label="decrease" className={side} disabled={disabled || value <= min}
        onPointerDown={() => startRepeat(-1)} onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}>−</button>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={shown}
        className="w-14 bg-transparent text-center tabular-nums text-ink outline-none"
        onFocus={(e) => { setDraft(value.toFixed(decimals)); e.target.select() }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null) commit(Number(draft)); setDraft(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { if (draft !== null) commit(Number(draft)); setDraft(null); e.currentTarget.blur() }
          else if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur() }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setDraft(null); commit(latest.current + step) }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); commit(latest.current - step) }
        }}
      />
      {suffix && <span className="self-center pr-1.5 text-dim">{suffix}</span>}
      <button type="button" tabIndex={-1} aria-label="increase" className={side} disabled={disabled || value >= max}
        onPointerDown={() => startRepeat(1)} onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}>+</button>
    </div>
  )
}
```

- [ ] **Step 4: `src/ui/kit/Segmented.tsx`**

```tsx
type Option<T extends string> = { value: T; label: string }
type Props<T extends string> = { options: readonly Option<T>[]; value: T; onChange: (v: T) => void; ariaLabel: string }

/** A radio group drawn as one control; the selected segment is the accent block (mockup `.seg`). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel }: Props<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-7 overflow-hidden rounded-md border border-line bg-control text-xs">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={`px-2.5 transition-colors ${o.value === value ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 5: `src/ui/kit/Toggle.tsx`**

```tsx
type Props = { checked: boolean; onChange: (checked: boolean) => void; ariaLabel: string; disabled?: boolean }

/** A switch (mockup `.tog`). The visually hidden on/off text keeps colour from being the only signal. */
export function Toggle({ checked, onChange, ariaLabel, disabled = false }: Props) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={ariaLabel} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative h-[18px] w-[34px] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${checked ? 'bg-accent' : 'bg-line'}`}>
      <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-[left] ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      <span className="sr-only">{checked ? 'on' : 'off'}</span>
    </button>
  )
}
```

- [ ] **Step 6: `src/ui/kit/Field.tsx`**

```tsx
import type { ReactNode } from 'react'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-dim">{title}</h4>
      {children}
    </section>
  )
}

/** Label left, control right — the panel's one row shape. `htmlFor` ties the label to a Stepper's input id. */
export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5">
      <label htmlFor={htmlFor} className="text-xs text-dim">{label}</label>
      {children}
    </div>
  )
}

/** §4.2: grey, never editable. */
export function Derived({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5 text-xs text-derived">
      <span>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[11px] leading-snug text-derived">{children}</p>
}
```

- [ ] **Step 7: Typecheck, lint, commit**

Run: `pnpm typecheck && pnpm lint` — Expected: clean (unused-export warnings are not errors; the components mount in Task 10).

```bash
git add src/index.css src/ui/kit
git commit -m "feat(ui): semantic colour tokens and the gridplanner control kit — Button, Stepper, Segmented, Toggle, Field"
```

---

### Task 10: Panel and the three tabs

**Files:**
- Modify: `src/store/settings.ts` (add `useSettingsValue`), `src/App.tsx` (mount the panel)
- Create: `src/ui/Panel.tsx`, `src/ui/tabs/RegionTab.tsx`, `src/ui/tabs/ReliefTab.tsx`, `src/ui/tabs/PrintTab.tsx`, `src/ui/tabs/TileGrid.tsx`

Dispatch as: (a) `store/settings.ts` + `tabs/RegionTab.tsx` + `tabs/ReliefTab.tsx`; (b) `tabs/PrintTab.tsx` + `tabs/TileGrid.tsx`; (c) `ui/Panel.tsx` + `App.tsx`. Each dispatch carries the frontend rule: **grep `src/ui/kit` before writing any control; the kit is the only place a control lives.**

**Interfaces:**
- Consumes: kit (Task 9); `derive`, `deriveFromGeometry` (Task 4); `tilePlan` (Task 3); `regionCorners`, `chooseZoom`, `metersPerPixel` (geo); `LIMITS`, `DEFAULTS`, `BED_PRESETS`, `FOOTPRINT_PRESETS`, `BedPreset` (Task 2); `useTerrain` (Task 8)
- Produces:
  ```ts
  // store/settings.ts
  export const useSettingsValue: () => Settings   // the four slices as one shallow-stable object, for derive() in components
  // ui
  export function Panel(): JSX.Element            // tabs Region | Relief | Print; the Region label carries " !" while data is partial or failed
  export function RegionTab(): JSX.Element; export function ReliefTab(): JSX.Element; export function PrintTab(): JSX.Element
  export function TileGrid(p: { plan: TilePlan }): JSX.Element
  ```

- [ ] **Step 1: `useSettingsValue` in `src/store/settings.ts`**

zustand v5 (Context7 2026-09-05): a selector that returns a fresh object re-renders on every store change and can loop; `useShallow` from `zustand/react/shallow` "returns a stable reference for selector outputs". Append to the file:
```ts
import { useShallow } from 'zustand/react/shallow'

/** The four slices as one shallow-stable object — what `derive(settings)` wants in a component. */
export const useSettingsValue = (): Settings =>
  useSettings(useShallow(({ region, relief, print, view }) => ({ region, relief, print, view })))
```
(Move the import to the top with the others.)

- [ ] **Step 2: `src/ui/tabs/RegionTab.tsx`**

Until search and the mini-map land (plan 2b) the centre is two steppers — spec §6 as amended in Task 0. UC11's banners live here, with Retry.
```tsx
import { chooseZoom, metersPerPixel, regionCorners } from '../../core/geo'
import { LIMITS } from '../../core/settings'
import { useSettings } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { Button } from '../kit/Button'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Stepper } from '../kit/Stepper'

const deg = (v: number) => v.toFixed(4)
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

export function RegionTab() {
  const region = useSettings((s) => s.region)
  const set = useSettings((s) => s.set)
  const terrain = useTerrain((s) => s.terrain)
  const retry = useTerrain((s) => s.retry)
  const z = chooseZoom(region.lat)
  const [nw, ne, se, sw] = regionCorners(region)
  return (
    <>
      <Section title="Centre">
        <Field label="Latitude" htmlFor="lat">
          <Stepper id="lat" value={region.lat} min={LIMITS.lat[0]} max={LIMITS.lat[1]} step={0.01} decimals={4} suffix="°" onChange={(lat) => set({ region: { lat } })} />
        </Field>
        <Field label="Longitude" htmlFor="lon">
          <Stepper id="lon" value={region.lon} min={LIMITS.lon[0]} max={LIMITS.lon[1]} step={0.01} decimals={4} suffix="°" onChange={(lon) => set({ region: { lon } })} />
        </Field>
        <Note>Search and a map come next; until then, type or step the centre.</Note>
      </Section>
      <Section title="Area">
        <Field label="Size" htmlFor="size">
          <Stepper id="size" value={region.sizeKm} min={LIMITS.sizeKm[0]} max={LIMITS.sizeKm[1]} step={1} suffix="km" onChange={(sizeKm) => set({ region: { sizeKm } })} />
        </Field>
        <Field label="Rotation" htmlFor="rot">
          <Stepper id="rot" value={region.rotationDeg} min={LIMITS.rotationDeg[0]} max={LIMITS.rotationDeg[1]} step={5} suffix="°" onChange={(rotationDeg) => set({ region: { rotationDeg } })} />
        </Field>
        <pre className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
          {`NW ${deg(nw!.lat)} / ${deg(nw!.lon)}   NE ${deg(ne!.lat)} / ${deg(ne!.lon)}\nSW ${deg(sw!.lat)} / ${deg(sw!.lon)}   SE ${deg(se!.lat)} / ${deg(se!.lon)}`}
        </pre>
      </Section>
      <Section title="Elevation data">
        <Derived label="Source" value={`Terrarium · z${z} · ${metersPerPixel(region.lat, z).toFixed(0)} m/px`} />
        <Derived label="Range" value={terrain.status === 'ready' ? `${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m` : '—'} />
        <Derived label="Tiles" value={terrain.status === 'ready' ? `${terrain.tileCount} · ${mb(terrain.bytes)}` : terrain.status === 'loading' ? `${terrain.done} / ${terrain.total}` : '—'} />
        {terrain.status === 'ready' && terrain.partial && (
          <div role="status" className="mt-2 flex items-center justify-between gap-2 rounded-md border border-warn/60 bg-warn/15 px-2 py-1.5 text-xs text-ink">
            <span>Partial data: {terrain.missing} {terrain.missing === 1 ? 'tile' : 'tiles'} missing</span>
            <Button onClick={retry}>Retry</Button>
          </div>
        )}
        {terrain.status === 'error' && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-md border border-danger/60 bg-danger/15 px-2 py-1.5 text-xs text-ink">
            <span>{terrain.message}</span>
            <Button onClick={retry}>Retry</Button>
          </div>
        )}
      </Section>
    </>
  )
}
```

- [ ] **Step 3: `src/ui/tabs/ReliefTab.tsx`**

```tsx
import { derive, deriveFromGeometry } from '../../core/derive'
import { DEFAULTS, LIMITS } from '../../core/settings'
import { useSettings, useSettingsValue } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Stepper } from '../kit/Stepper'
import { Toggle } from '../kit/Toggle'

export function ReliefTab() {
  const settings = useSettingsValue()
  const set = useSettings((s) => s.set)
  const geometry = useTerrain((s) => s.geometry)
  const { relief, view } = settings
  const d = derive(settings)
  const g = geometry ? deriveFromGeometry(settings, geometry) : null
  const smoothing = relief.smoothSigma > 0
  return (
    <>
      <Section title="Steps">
        <Field label="Step" htmlFor="step">
          <Stepper id="step" value={relief.stepM} min={LIMITS.stepM[0]} max={LIMITS.stepM[1]} step={5} suffix="m" onChange={(stepM) => set({ relief: { stepM } })} />
        </Field>
        <Field label="Plate height" htmlFor="plate">
          <Stepper id="plate" value={relief.plateMM} min={LIMITS.plateMM[0]} max={LIMITS.plateMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(plateMM) => set({ relief: { plateMM } })} />
        </Field>
        <Field label="Base" htmlFor="base">
          <Stepper id="base" value={relief.baseMM} min={LIMITS.baseMM[0]} max={LIMITS.baseMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(baseMM) => set({ relief: { baseMM } })} />
        </Field>
        <Derived label="Plateaus" value={geometry && g ? `${geometry.plateauCount} · ${g.totalHeightMM.toFixed(1)} mm high` : '—'} />
        <Derived label="Exaggeration" value={`${d.exaggeration.toFixed(1)}×`} />
      </Section>
      <Section title="Shape">
        <Field label="Smoothing">
          <Toggle ariaLabel="smoothing" checked={smoothing} onChange={(on) => set({ relief: { smoothSigma: on ? DEFAULTS.relief.smoothSigma : 0 } })} />
        </Field>
        <Field label="Sigma" htmlFor="sigma">
          <Stepper id="sigma" value={relief.smoothSigma} min={0.5} max={LIMITS.smoothSigma[1]} step={0.5} decimals={1} suffix="cells" disabled={!smoothing} onChange={(smoothSigma) => set({ relief: { smoothSigma } })} />
        </Field>
      </Section>
      <Section title="View">
        <Field label="Contour lines">
          <Toggle ariaLabel="contour lines" checked={view.contours} onChange={(contours) => set({ view: { contours } })} />
        </Field>
        <Field label="Cut lines">
          <Toggle ariaLabel="cut lines" checked={view.cuts} onChange={(cuts) => set({ view: { cuts } })} />
        </Field>
        <Note>View settings do not affect the export.</Note>
      </Section>
    </>
  )
}
```

- [ ] **Step 4: `src/ui/tabs/TileGrid.tsx`**

```tsx
import type { TilePlan } from '../../core/tiling'

/** Plan preview: cols × rows cells at the tile's aspect ratio. The south-west tile (row 0, col 0 — the first file in the zip) is marked. */
export function TileGrid({ plan }: { plan: TilePlan }) {
  // Rendered top row first, so print row 0 (south) lands at the bottom, as on the bed.
  const cells = Array.from({ length: plan.cols * plan.rows }, (_, i) => ({ col: i % plan.cols, row: plan.rows - 1 - Math.floor(i / plan.cols) }))
  return (
    <div aria-label={`${plan.cols} by ${plan.rows} tiles`} className="my-2 grid w-24 gap-0.5" style={{ gridTemplateColumns: `repeat(${plan.cols}, 1fr)` }}>
      {cells.map((c) => (
        <div key={`${c.col}-${c.row}`} className={`rounded-sm ${c.col === 0 && c.row === 0 ? 'bg-accent' : 'bg-line'}`} style={{ aspectRatio: `${plan.tileWidthMM} / ${plan.tileDepthMM}` }} />
      ))}
    </div>
  )
}
```

- [ ] **Step 5: `src/ui/tabs/PrintTab.tsx`**

Bed presets go in a native `<select>` (five options; a segmented control would not fit 320 px). Tile override is a three-option segmented: the derived plan and the next two square-ish steps up — §4.2 forbids going below the derived plan, so nothing smaller is offered. `// ponytail: three options; a col/row stepper pair if anyone needs 5 × 2`.
```tsx
import { derive, deriveFromGeometry } from '../../core/derive'
import { BED_PRESETS, FOOTPRINT_PRESETS, LIMITS, type BedPreset } from '../../core/settings'
import { tilePlan } from '../../core/tiling'
import { useSettings, useSettingsValue } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { ExportButton } from '../ExportButton'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Segmented } from '../kit/Segmented'
import { Stepper } from '../kit/Stepper'
import { TileGrid } from './TileGrid'

const FOOTPRINTS = [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3' }, { value: 'custom', label: 'Custom' }] as const
const BEDS: { value: BedPreset; label: string }[] = [
  { value: 'a1mini', label: 'Bambu A1 mini · 180 × 180' },
  { value: 'a1', label: 'Bambu A1 · 256 × 256' },
  { value: 'x1', label: 'Bambu X1 · 256 × 256' },
  { value: 'mk4', label: 'Prusa MK4 · 250 × 210' },
  { value: 'custom', label: 'Custom' },
]
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

export function PrintTab() {
  const settings = useSettingsValue()
  const set = useSettings((s) => s.set)
  const geometry = useTerrain((s) => s.geometry)
  const { print } = settings
  const d = derive(settings)
  const g = geometry ? deriveFromGeometry(settings, geometry) : null
  const footprint = print.footprintMM === FOOTPRINT_PRESETS.a4 ? 'a4' : print.footprintMM === FOOTPRINT_PRESETS.a3 ? 'a3' : 'custom'
  const derivedPlan = tilePlan({ ...print, tilesOverride: undefined })
  const tileOptions = [0, 1, 2].map((k) => ({ cols: derivedPlan.cols + k, rows: derivedPlan.rows + k }))
  const selectBed = (preset: BedPreset) =>
    set({ print: { bed: preset === 'custom' ? { preset, widthMM: print.bed.widthMM, depthMM: print.bed.depthMM } : { preset, ...BED_PRESETS[preset] } } })
  return (
    <>
      <Section title="Size">
        <Field label="Footprint">
          <Segmented ariaLabel="footprint" options={FOOTPRINTS} value={footprint} onChange={(v) => { if (v !== 'custom') set({ print: { footprintMM: FOOTPRINT_PRESETS[v] } }) }} />
        </Field>
        <Field label="Width" htmlFor="foot">
          <Stepper id="foot" value={print.footprintMM} min={LIMITS.footprintMM[0]} max={LIMITS.footprintMM[1]} step={10} suffix="mm" onChange={(footprintMM) => set({ print: { footprintMM } })} />
        </Field>
        <Derived label="Scale" value={`1 : ${thousands(d.scale)}`} />
      </Section>
      <Section title="Printer">
        <Field label="Bed" htmlFor="bed">
          <select id="bed" value={print.bed.preset} onChange={(e) => selectBed(e.target.value as BedPreset)}
            className="h-7 rounded-md border border-line bg-control px-2 text-xs text-ink">
            {BEDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </Field>
        {print.bed.preset === 'custom' && (
          <>
            <Field label="Bed width" htmlFor="bedw">
              <Stepper id="bedw" value={print.bed.widthMM} min={LIMITS.bedMM[0]} max={LIMITS.bedMM[1]} step={10} suffix="mm" onChange={(widthMM) => set({ print: { bed: { ...print.bed, widthMM } } })} />
            </Field>
            <Field label="Bed depth" htmlFor="bedd">
              <Stepper id="bedd" value={print.bed.depthMM} min={LIMITS.bedMM[0]} max={LIMITS.bedMM[1]} step={10} suffix="mm" onChange={(depthMM) => set({ print: { bed: { ...print.bed, depthMM } } })} />
            </Field>
          </>
        )}
        <Field label="Margin" htmlFor="margin">
          <Stepper id="margin" value={print.marginMM} min={LIMITS.marginMM[0]} max={LIMITS.marginMM[1]} step={1} suffix="mm" onChange={(marginMM) => set({ print: { marginMM } })} />
        </Field>
        <Field label="Tiles">
          <Segmented ariaLabel="tiles" value={`${d.plan.cols}x${d.plan.rows}`}
            options={tileOptions.map((t) => ({ value: `${t.cols}x${t.rows}`, label: `${t.cols} × ${t.rows}` }))}
            onChange={(v) => {
              const [cols, rows] = v.split('x').map(Number) as [number, number]
              set({ print: { tilesOverride: cols === derivedPlan.cols && rows === derivedPlan.rows ? undefined : { cols, rows } } })
            }} />
        </Field>
        <TileGrid plan={d.plan} />
        <Derived label="Per tile" value={`${d.plan.tileWidthMM.toFixed(1)} × ${d.plan.tileDepthMM.toFixed(1)} mm`} />
        <Derived label="Grid" value={`${d.gridN} × ${d.gridN} cells · ${d.cellMM.toFixed(3)} mm`} />
        <Derived label="Height" value={g ? `${g.totalHeightMM.toFixed(1)} mm` : '—'} />
        <Derived label="Volume" value={g ? `${g.volumeCM3.toFixed(0)} cm³ · ~${g.weightG.toFixed(0)} g PLA` : '—'} />
      </Section>
      <Section title="Export">
        <ExportButton />
        <Note>One closed STL per tile; more than one tile downloads a zip.</Note>
      </Section>
    </>
  )
}
```

- [ ] **Step 6: `src/ui/Panel.tsx`**

```tsx
import { useState } from 'react'
import { useTerrain } from '../store/terrain'
import { PrintTab } from './tabs/PrintTab'
import { RegionTab } from './tabs/RegionTab'
import { ReliefTab } from './tabs/ReliefTab'

const TABS = [{ id: 'region', label: 'Region' }, { id: 'relief', label: 'Relief' }, { id: 'print', label: 'Print' }] as const
type Tab = (typeof TABS)[number]['id']

/** §6: right, 320 px, three tabs. App owns the responsive layout; below 1024 px this stacks under the viewport. */
export function Panel() {
  const [tab, setTab] = useState<Tab>('region')
  /** UC11 lives in the Region tab; the marker says so from the other two. Text, not colour alone. */
  const attention = useTerrain((s) => s.terrain.status === 'error' || (s.terrain.status === 'ready' && s.terrain.partial))
  return (
    <aside aria-label="settings" className="flex w-full shrink-0 flex-col border-line bg-panel text-ink lg:h-full lg:w-80 lg:border-l">
      <div role="tablist" className="flex gap-1 p-3 pb-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex-1 rounded-md py-1.5 text-xs transition-colors ${tab === t.id ? 'bg-accent text-white' : 'bg-control text-dim hover:text-ink'}`}>
            {t.label}{t.id === 'region' && attention ? ' !' : ''}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {tab === 'region' && <RegionTab />}
        {tab === 'relief' && <ReliefTab />}
        {tab === 'print' && <PrintTab />}
      </div>
    </aside>
  )
}
```

- [ ] **Step 7: Mount it in `src/App.tsx`**

Replace the returned JSX with (effects from Task 8 stay):
```tsx
  return (
    <main className="flex h-full flex-col bg-canvas text-ink lg:flex-row">
      <div className="relative min-h-[50vh] flex-1">
        <Canvas>
          <color attach="background" args={['#161616']} />
          <ambientLight intensity={0.6} />
          <directionalLight position={[300, 500, 200]} intensity={1.2} />
          <IsoCamera />
          <Relief />
          <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
        </Canvas>
        <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line bg-panel/90 px-3 py-1.5">
          <span className="text-sm text-ink">relief</span>
          <ExportButton />
        </div>
        <Overlay />
      </div>
      <Panel />
    </main>
  )
```
and add `import { Panel } from './ui/Panel'`.

- [ ] **Step 8: Browser check (verify-ui-changes), then commit**

`pnpm typecheck && pnpm lint` clean. Then with `pnpm dev` on 2100:
1. `mcp__playwright__browser_navigate` → `http://localhost:2100/`; `mcp__playwright__browser_snapshot`: three tabs, Region tab open, Latitude `50.8831`, Size `8 km`, corners printed, Source `Terrarium · z12 · …`.
2. Wait for Range to show numbers (tiles in). Click tab **Relief**; snapshot shows Step `10 m`, Plateaus `N · H mm high`, Exaggeration `13.5×`.
3. Click into the Step input (`#step`), type `20`, press Enter. Within a second the Plateaus row roughly halves and the overlay's plateau count matches. `mcp__playwright__browser_network_requests`: no new `elevation-tiles-prod` request since the first load (UC6).
4. Click tab **Print**: Tiles `2 × 2` selected, a 2 × 2 grid preview, Per tile `148.5 × 148.5 mm`, Grid `594 × 594 cells · 0.500 mm`, Volume shows a number of grams. Choose bed `Bambu A1 mini`: still `2 × 2`, Per tile unchanged (A3 on 170 mm usable is still 2 × 2). Set Footprint `A4`: Tiles `1 × 1`, Grid `420`.
5. Back on **Region**: step Rotation to `30 °`; the relief rotates in the screenshot; no new tile requests.
6. `mcp__playwright__browser_take_screenshot` of the final state; `mcp__playwright__browser_resize` to 900 × 900 and screenshot: the panel is under the viewport, all three tabs reachable.
Report the screenshot paths and anything that looks wrong.

```bash
git add src/store/settings.ts src/ui/Panel.tsx src/ui/tabs src/App.tsx
git commit -m "feat(ui): three-tab settings panel — region centre/size/rotation, relief steps and view, print size/bed/tiles with derived numbers"
```

---

### Task 11: Scene — contour lines, tile cut planes, R resets the view

**Files:**
- Create: `src/scene/Contours.tsx`, `src/scene/TileCuts.tsx`
- Modify: `src/scene/IsoCamera.tsx`, `src/App.tsx` (mount the two)

Dispatch as: (a) `Contours.tsx` + `TileCuts.tsx` + `IsoCamera.tsx`; (b) `App.tsx`.

**Interfaces:**
- Consumes: `geometry.contours` (Task 7 transfers it), `view` flags (Task 2), `derive`/`deriveFromGeometry` (Task 4), `useSettingsValue` (Task 10)
- Produces: `Contours()`, `TileCuts()` scene components; `IsoCamera` handles `R`.

- [ ] **Step 1: `src/scene/Contours.tsx`**

R3F (Context7 2026-09-05): a geometry built imperatively is passed as `geometry={…}` on the object, the same pattern `Relief.tsx` uses; R3F disposes what it made in JSX, not this, so the effect disposes it.
```tsx
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

/** Contour lines from the worker (core/contours.ts), already lifted 0.1 mm above the plateau tops. Display only: the toggle hides, it never rebuilds (§5 UC7). */
export function Contours() {
  const contours = useTerrain((s) => s.geometry?.contours ?? null)
  const visible = useSettings((s) => s.view.contours)
  const footprint = useSettings((s) => s.print.footprintMM)
  const geo = useMemo(() => {
    if (!contours || contours.length === 0) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(contours, 3))
    return g
  }, [contours])
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  /** Same offset as the relief mesh: the model is footprintMM wide and centred on the origin. */
  return (
    <lineSegments geometry={geo} position={[-footprint / 2, 0, -footprint / 2]} visible={visible}>
      <lineBasicMaterial color="#3d5a45" />
    </lineSegments>
  )
}
```

- [ ] **Step 2: `src/scene/TileCuts.tsx`**

```tsx
import * as THREE from 'three'
import { derive, deriveFromGeometry } from '../core/derive'
import { useSettingsValue } from '../store/settings'
import { useTerrain } from '../store/terrain'

const CLEARANCE_MM = 5

/** Translucent vertical planes where the tile plan cuts (§5 UC8): one per interior column and row boundary. JSX geometry, so R3F disposes it. */
export function TileCuts() {
  const settings = useSettingsValue()
  const geometry = useTerrain((s) => s.geometry)
  if (!settings.view.cuts || !geometry) return null
  const { plan } = derive(settings)
  const f = settings.print.footprintMM
  const h = deriveFromGeometry(settings, geometry).totalHeightMM + CLEARANCE_MM
  const xs = Array.from({ length: plan.cols - 1 }, (_, k) => (k + 1) * plan.tileWidthMM - f / 2)
  const zs = Array.from({ length: plan.rows - 1 }, (_, k) => (k + 1) * plan.tileDepthMM - f / 2)
  return (
    <group>
      {xs.map((x) => (
        <mesh key={`x${x}`} position={[x, h / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[f, h]} />
          <meshBasicMaterial color="#4a7c59" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      {zs.map((z) => (
        <mesh key={`z${z}`} position={[0, h / 2, z]}>
          <planeGeometry args={[f, h]} />
          <meshBasicMaterial color="#4a7c59" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}
```

- [ ] **Step 3: `R` in `src/scene/IsoCamera.tsx`**

drei's `OrbitControls` ref is the three-stdlib controls object: `saveState()` records the current camera as the home view, `reset()` restores it (Context7 2026-09-05). The ref type comes from drei itself — `three-stdlib` is not a direct dependency and pnpm will not resolve it.
```tsx
import { OrbitControls, OrthographicCamera } from '@react-three/drei'
import { useEffect, useRef, type ComponentRef } from 'react'
import { useSettings } from '../store/settings'

/** Isometric-style default view: equal azimuth, ~35° elevation, orthographic. `R` resets it (§6). */
export function IsoCamera() {
  const footprint = useSettings((s) => s.print.footprintMM)
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const d = footprint * 1.2
  useEffect(() => {
    /** Saved after mount (and after a footprint change moves the camera), so the home view is this position, not the controls' default. */
    controls.current?.saveState()
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'r' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      /** Typing an r into a field is not a reset. */
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      controls.current?.reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [footprint])
  return (
    <>
      <OrthographicCamera makeDefault position={[d, d * 0.8, d]} zoom={1.6} near={1} far={footprint * 10} />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.1} target={[0, 0, 0]} />
    </>
  )
}
```

- [ ] **Step 4: Mount in `src/App.tsx`**

Inside `<Canvas>`, after `<Relief />`: `<Contours />` and `<TileCuts />`; add the two imports.

- [ ] **Step 5: Browser check, commit**

`pnpm typecheck && pnpm lint`. Then:
1. Navigate to `http://localhost:2100/?contours=1&cuts=1`; wait for the range; screenshot: dark green contour lines along the plateau edges, two translucent green planes crossing the model at its middle (2 × 2 plan).
2. Relief tab → Cut lines off: planes gone, no rebuild (overlay never shows "building"). Contour lines off: lines gone.
3. Drag on the canvas to orbit (`mcp__playwright__browser_drag` from the canvas centre to 100 px right), screenshot; `mcp__playwright__browser_press_key` `r`; screenshot equals the first orientation.
4. Click into the Step input, press `r`: the view does not move and the input holds the draft.

```bash
git add src/scene/Contours.tsx src/scene/TileCuts.tsx src/scene/IsoCamera.tsx src/App.tsx
git commit -m "feat(scene): contour lines and tile cut planes as display-only layers; R resets the isometric view"
```

---

### Task 12: Toolbar, export button, overlay copy, responsive layout

**Files:**
- Create: `src/ui/Toolbar.tsx`
- Modify: `src/ui/ExportButton.tsx`, `src/ui/Overlay.tsx`, `src/App.tsx`

Dispatch as: (a) `Toolbar.tsx` + `ExportButton.tsx` + `Overlay.tsx`; (b) `App.tsx`.

- [ ] **Step 1: `src/ui/ExportButton.tsx` — final form**

```tsx
import { useState } from 'react'
import { derive } from '../core/derive'
import { useSettingsValue } from '../store/settings'
import { useTerrain } from '../store/terrain'
import { Button } from './kit/Button'

/** Safari ignores a click on a detached anchor, and revoking before the browser commits the transfer truncates a 74 MB blob. */
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** §5 UC9: builds per tile in the worker, shows progress, disabled while anything is running. Used in the toolbar and the Print tab. */
export function ExportButton() {
  const [error, setError] = useState<string | null>(null)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const building = useTerrain((s) => s.building)
  const exporting = useTerrain((s) => s.exporting)
  const exportFile = useTerrain((s) => s.exportFile)
  const settings = useSettingsValue()
  const tiles = derive(settings).plan.cols * derive(settings).plan.rows
  const { region, relief } = settings
  /** `<place>` is `<lat>-<lon>` to three decimals until search exists (§5 UC9). */
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${relief.stepM}m`

  async function onClick() {
    setError(null)
    try {
      const { blob, filename } = await exportFile(name)
      download(blob, filename)
    } catch (err: unknown) {
      /** Without this the rejection is invisible: the button just snaps back and no file arrives. */
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  const label = exporting ? `Building ${exporting.done} / ${exporting.total}…` : tiles === 1 ? 'Download STL' : `Download ZIP · ${tiles} tiles`
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" onClick={onClick} disabled={!ready || building || exporting !== null} aria-busy={exporting !== null}>{label}</Button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  )
}
```
(`derive` is called twice on one line for brevity of the diff; if the reviewer minds, bind `const { plan } = derive(settings)`.)

- [ ] **Step 2: `src/ui/Toolbar.tsx`**

```tsx
import { ExportButton } from './ExportButton'

/** §6: floating, top-centre. Search, the texture toggle and settings arrive with plan 2b; this is what exists today. */
export function Toolbar() {
  return (
    <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-panel/90 px-3 py-1.5 backdrop-blur">
      <span className="text-sm font-medium text-ink">relief</span>
      <ExportButton />
    </div>
  )
}
```

- [ ] **Step 3: `src/ui/Overlay.tsx` — copy and the one banner that stays**

UC11's terrain banners moved to the Region tab in Task 10; the build-failure banner stays here because a failed build is not a terrain state.
```tsx
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function Overlay() {
  const region = useSettings((s) => s.region)
  const terrain = useTerrain((s) => s.terrain)
  const geometry = useTerrain((s) => s.geometry)
  const building = useTerrain((s) => s.building)
  const buildError = useTerrain((s) => s.buildError)
  const ns = region.lat >= 0 ? 'N' : 'S', ew = region.lon >= 0 ? 'E' : 'W'
  return (
    <>
      <div className="pointer-events-none absolute bottom-3 left-4 font-mono text-[11px] leading-relaxed text-dim">
        {Math.abs(region.lat).toFixed(4)}° {ns} · {Math.abs(region.lon).toFixed(4)}° {ew}
        <br />
        {region.sizeKm} × {region.sizeKm} km
        {terrain.status === 'ready' && ` · ${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m`}
        {geometry && ` · ${geometry.plateauCount} plateaus`}
        {building && ' · building…'}
      </div>
      {/* Plan 2b replaces this with the spec's "Drag moves the region" line once drag-to-move exists. */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] text-derived">
        Drag orbits · Scroll zooms · R resets the view
      </div>
      {terrain.status === 'loading' && (
        <div className="absolute left-0 top-0 h-0.5 bg-accent transition-[width]" style={{ width: `${(100 * terrain.done) / terrain.total}%` }} />
      )}
      {buildError && (
        <div role="alert" className="pointer-events-none absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-md border border-danger/60 bg-danger/20 px-3 py-1 text-sm text-ink">
          {buildError}
        </div>
      )}
    </>
  )
}
```

- [ ] **Step 4: `src/App.tsx` — final layout**

```tsx
import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { derive } from './core/derive'
import { Contours } from './scene/Contours'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { TileCuts } from './scene/TileCuts'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { Overlay } from './ui/Overlay'
import { Panel } from './ui/Panel'
import { Toolbar } from './ui/Toolbar'

export default function App() {
  const { lat, lon, sizeKm, rotationDeg } = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const gridN = useSettings((s) => derive(s).gridN)
  const cellMM = useSettings((s) => derive(s).cellMM)
  const raster = useTerrain((s) => (s.terrain.status === 'ready' ? s.terrain.raster : null))
  const loading = useTerrain((s) => s.terrain.status === 'loading')
  const load = useTerrain((s) => s.load)
  const resample = useTerrain((s) => s.resample)
  const rebuild = useTerrain((s) => s.rebuild)

  /** Three effects, three costs (§5 UC5, UC6): centre or size refetches; rotation or grid size resamples the kept mosaic;
   *  a new raster, new relief params or a new cell size rebuild. Nothing else calls rebuild, so a grid change builds once. */
  useEffect(() => { void load({ lat, lon, sizeKm }) }, [load, lat, lon, sizeKm])
  useEffect(() => { resample() }, [resample, rotationDeg, gridN])
  useEffect(() => { rebuild() }, [rebuild, raster, relief, cellMM])

  return (
    <main className="flex h-full flex-col bg-canvas text-ink lg:flex-row">
      <div className="relative min-h-[50vh] flex-1">
        {/* §6 loading state: thin bar on top (Overlay) over a dimmed previous relief. */}
        <div className={`h-full transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <Canvas>
            <color attach="background" args={['#161616']} />
            <ambientLight intensity={0.6} />
            <directionalLight position={[300, 500, 200]} intensity={1.2} />
            <IsoCamera />
            <Relief />
            <Contours />
            <TileCuts />
            <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
          </Canvas>
        </div>
        <Toolbar />
        <Overlay />
      </div>
      <Panel />
    </main>
  )
}
```

- [ ] **Step 5: Browser check, commit**

`pnpm typecheck && pnpm lint && pnpm test`. Then:
1. `http://localhost:2100/`: toolbar reads `relief` + `Download ZIP · 4 tiles`; Print tab shows the same button. Set Footprint A4: both read `Download STL`.
2. Region tab, Size → 12 km: the canvas dims and the top bar runs while tiles load; the old relief stays visible; when done, the overlay range updates.
3. Click Download on the default URL: the button cycles `Building 1 / 4…` → `4 / 4` and re-enables; a `relief-50.883-4.701-8km-10m.zip` appears in the download list.
4. Resize to 900 × 900: viewport on top (≥ 50 vh), panel below, toolbar still centred over the viewport.
5. Screenshot desktop and stacked layouts.

```bash
git add src/ui/Toolbar.tsx src/ui/ExportButton.tsx src/ui/Overlay.tsx src/App.tsx
git commit -m "feat(ui): toolbar with tile-aware export button and progress, overlay copy, panel stacks below 1024 px"
```

---

### Task 13: Final wave — bench, full gates, golden path, docs, handoff

**Files:**
- Modify: `.claude/rules/frontend.md` (one line), `docs/spec.md` (revision line if anything moved)
- Create: `docs/superpowers/handoffs/2026-09-05-plan2-done.md`

- [ ] **Step 1: Gates**

Run: `pnpm test && pnpm typecheck && pnpm lint && pnpm build && pnpm bench`
Expected: all green; `buildRelief` mean under 200 ms; `dist/` builds. Record the two bench means for the handoff.

- [ ] **Step 2: Golden path in the browser (verify-ui-changes, one run)**

`http://localhost:2100/?lat=46.5&lon=7.75&size=12&rot=20&step=25&plate=4&base=2&smooth=1&foot=210&bed=mk4&margin=8&contours=1&cuts=1` (a Swiss region with a bigger step):
1. Overlay shows `46.5000° N · 7.7500° E`, `12 × 12 km`, a range in the hundreds or thousands of metres and a plateau count; Region tab shows Rotation `20 °`; Relief tab Step `25 m`, Sigma `1.0 cells`; Print tab Footprint `A4`, bed `Prusa MK4`, Margin `8 mm`, Tiles `1 × 1`.
2. `window.location.search` after a second equals the URL's own keys re-serialised (UC10; check with `mcp__playwright__browser_evaluate`).
3. `?size=99` loads as `25 km`; `?size=0.2` as `1 km` (UC12) — read the Size stepper.
4. Reload the default URL and confirm the first download is a zip with four entries whose names end in `-sw.stl`, `-se.stl`, `-nw.stl`, `-ne.stl` (open the file from the download list with `unzip -l`).
Report: screenshot paths, every mismatch.

- [ ] **Step 3: Rules and spec**

`.claude/rules/frontend.md`, Layering, second bullet: replace "Components read zustand stores. They never import `src/worker/` and never import `src/core/` directly." with "Components read zustand stores. They never import `src/worker/`. Pure helpers from `src/core/` (`derive`, `regionCorners`, `tilePlan`) may be imported — CLAUDE.md §4 and `test/architecture.test.ts` allow `ui → core` and `scene → core`." (This closes the parked frontend.md-vs-§4 disagreement from the plan-1 handoff.)

If any behaviour deviated from spec v1.3 during execution, add the exact section edit and a `v1.4` revision line; otherwise nothing.

- [ ] **Step 4: Handoff**

`docs/superpowers/handoffs/2026-09-05-plan2-done.md` — same shape as the plan-1 handoff: what works (with the bench numbers), what plan 2b needs (mini-map, search, drag-to-move, texture; the interim lat/lon steppers and the interim hint copy to remove), what plan 3's E2E must add on top of the twelve items already listed (UC7 no-rebuild on toggle, UC8 plan updates, UC9 zip naming, resample-without-refetch on rotation, the R key ignoring inputs), deferred minors from both plans, and every ruling taken during execution with its cost.

- [ ] **Step 5: Commit**

```bash
git add .claude/rules/frontend.md docs/spec.md docs/superpowers/handoffs/2026-09-05-plan2-done.md
git commit -m "docs(handoff): plan 2 done — settings panel, contours, cuts, tiled zip export; plan 2b/3 inputs"
```

---

## Self-review (2026-09-05)

**Spec coverage (v1.3 after Task 0).** §4.1 settings + limits → T2. §4.2 derived → T4, shown in T10. §4.3 terrain state + partial → T8/T10. §5 UC1 → unchanged; UC5 → T8 (45° box, resample); UC6 → T1 + T8 (single rebuild trigger); UC7 → T11 (visible toggle, no rebuild); UC8 → T10 Print tab + T11 cuts; UC9 → T3/T6/T7/T12; UC10/UC12 → T2; UC11 → T10 Region tab. §6 viewport/toolbar/panel/tabs/kit/stacking → T9–T12; R key → T11. §7.1 contours → T5. UC2–UC4 and texture are plan 2b by design.

**Types across tasks.** `Prepared`/`ColumnGeometry`/`ReliefGeometry.contours` (T1) used by T3, T5, T7. `TilePlan` (T3) used by T4, T7, T8, T10, T11. `Progress`/`WorkerMessage`/`Unsent` (T7) used by T8. `useSettingsValue` (T10 step 1) used by T10 tabs, T11 `TileCuts`, T12 `ExportButton` — T11 and T12 run after T10. `exportFile → { blob, filename }` (T8) used by T8 step 5 and T12. `Centre` (T8) used by App in T8/T12.

**Known simplifications, each marked in code.** Contour output through a plain array; main-thread resample; three tile-override options; no debounce on stepper hold (each step is a full rebuild, ~200 ms, and the worker serialises them).
