# Design — smooth surface mode, terrain ghost and a fidelity metric

Date 2026-09-07. Amends spec §7.1 step 5 and §11 Q3. Builds on `main` `c00793c`.

## Why

The product's identity is the terraced relief: elevation floored into plateaus, one plate height
each. That is what makes it printable and legible. But it throws terrain away, and at a 100 m step
it throws away a lot — how much has never been visible or measurable.

This design adds a second, exclusive form: **a continuous surface with no terraces**, exportable as
a real STL. Alongside it, two instruments that make the trade-off legible in either form: a
translucent **ghost** of the raw terrain, and a numeric **fidelity** readout.

### What failed in May 2026, and why it cannot repeat here

A predecessor (`Archive/leuven-topology`, commits `a1e49b1` and `7fec5a2`, 2026-05-24) shipped an
edge-smoothing strategy dropdown that "worked totally not". The postmortem
(`docs/research/2026-09-07-edge-smoothing-postmortem.md`) found two causes, neither of which was ever written
down at the time:

1. **The smoothed curve drove the walls while the tops stayed on the raster grid.** Two geometries
   from two sources, sharing no edges. Never closed, never manifold, in any version.
2. **The dropdown was viewer-only.** The STL exporter had one algorithm behind a boolean
   (`generate_viewer.py:38`: `bezier = body.get('smoothAlgo', 'chaikin') != 'none'`), so what was on
   screen was never what would print.

This design is structurally immune to both:

1. There are **no contours and no walls** in a continuous surface. Every quad's corner heights come
   from one shared table, so neighbouring quads land on identical coordinates and share edges by
   construction. There is no second geometry that can drift.
2. The form is a `relief` setting, not a `view` setting: one generator feeds both the viewport and
   the export. Screen and file cannot diverge because there is only one path.

### Relationship to spec §7.1 step 5

§7.1 step 5 currently reads *"Smooth edges (alternative to 4): a continuous surface over the
quantised field with rounded transitions … ported from the Python tool's strategy dropdown."* That
sentence conflates two different products, which is why it was never actionable:

- **Surface smoothing** — no terraces at all, a continuous surface over the *unquantised* field.
  That is this design.
- **Edge smoothing** — terraces kept, their outlines smoothed into curves. That is the Python
  dropdown, and it stays **v2**, unchanged by this document. Its own postmortem prescribes one
  outline polygon per level driving both the top triangulation and the wall extrusion, Chaikin only.

**Amend §7.1 step 5** to name the two separately, and amend §11 Q3 to apply only to edge smoothing.

## Decisions

Taken with the owner on 2026-09-07:

| # | Decision |
| --- | --- |
| 1 | Smooth mode **exports real STLs**. Not a preview. |
| 2 | It has **the same height as the terraced model** — no new height control, no new scale key. |
| 3 | Presented as a `Form` segmented control, **exclusive**: `Terraced ‖ Smooth`. The existing `Smoothing`/`Sigma` pair is renamed **`Detail`** to end the two-things-called-smoothing collision. |
| 4 | Approach **B**: reuse the existing counted `Sink` with a four-corner quad, rather than a shared-vertex mesh. STL is a triangle soup with no shared vertices, so unshared is the export's native form; and reusing the `Sink` keeps the counted-quad check, the closedness check and the crop path rather than rebuilding that safety net. |
| 5 | The ghost renders the **raw raster** — before blur and before quantise — so it shows the total loss, not just the terracing loss. |

## Data model

`ReliefSettings` gains one field:

```ts
form: 'terraced' | 'smooth'   // default 'terraced', URL key `form`
```

It belongs in `relief` and not `view` because it changes the STL — the distinction the Print tab's
note ("Cut lines are preview only. Every other setting here changes the export.") now guards.

`ViewSettings` gains one field:

```ts
ghost: boolean                // default false, URL key `ghost`
```

**`ReliefGeometry` does not change.** `plateauCount` stays populated and meaningful in both forms —
it counts the contour intervals. No consumer breaks: not the export, not the derived rows, not the
UI.

### Height mapping

```
y(elev) = baseMM + (elev − hMin) / stepM × plateMM
```

The terraced formula without the floor. The consequence the whole A/B rests on: **the smooth surface
passes exactly through the terraced plateau tops.** Same total height, same footprint, same scale —
only the staircase removed. `Step` and `Plate height` keep setting the vertical scale in both forms.

## Core

New file `src/core/surface.ts`. `relief.ts` is already at the size where adding a second generator
would hurt.

```
prepare(input, p)                       ← unchanged: blur, then quantise
   ├─ form 'terraced' → columns(prep, p)   ← unchanged
   └─ form 'smooth'   → surface(prep, p)   ← new
   └─ contourSegments(prep, p)           ← unchanged, correct in both forms
```

`prepare` still quantises in smooth mode. That is not waste: `hMin` and `plateauCount` come out of
it and the contour generator needs both. One pass over the raster, and the two paths keep a shared
preparation.

### `cornerHeights(raster)`

Returns `(w+1) × (h+1)` heights. Raster samples sit at **cell centres** (`contours.ts` documents
this), but a quad needs heights at its **corners**, so each corner is the mean of its adjacent cell
centres, clamped at the edges.

The alternative — treating samples as corners and emitting `(w−1) × (h−1)` cells — was rejected: it
would make the smooth model one cell smaller per axis than the terraced one, destroying the
dimensional identity that decision 2 exists to preserve.

This table is the design's hinge. All three emitters read it, which is what makes the mesh manifold.

### `surface(prep, p)`

Returns the same `ColumnGeometry` as `columns`. Three emissions:

| | quads at `w × h` | at 594² |
| --- | --- | --- |
| tops (four corner heights each) | `w·h` | 352,836 |
| skirt (perimeter, corner heights down to `y = 0`) | `2w + 2h` | 2,376 |
| bottom (one quad; the footprint is a rectangle) | `1` | 1 |
| **total** | | **355,213 quads = 710,426 triangles** |

Against 1,533,580 triangles terraced. The saving is almost entirely the interior walls, which do not
exist when neighbours share their edge.

Needs one new `Sink` method for a non-planar quad; the existing `top()` takes a single `y` and is the
flat special case.

**Volume** must be computed consistently with how the triangles are actually split: the prism under
each triangle is its area times the mean of its three corner heights. `c² × mean-of-four` is only
coincidentally right and must not be used.

### Tiled export

Unchanged in shape: take the tile's cell range, skirt around that range, one bottom. Adjacent tiles
read the same `cornerHeights` table, so they butt together exactly.

## Ghost

`surface()` fed the **raw** raster (`input`, before `gaussianBlur`), using the **model's** height
mapping and `hMin` so the two overlay. Rendered translucent with `depthWrite` off — the pattern
`src/scene/TileCuts.tsx` already establishes.

View-only, never exported, and independent of `form`: it is arguably most useful in terraced mode,
where it shows what a 100 m step discards. It roughly doubles viewport triangles while on.

## Fidelity

Pure function in `core`, one pass over the raster:

```
err(i,j) = modelHeightM(i,j) − rawM(i,j)
```

`rawM` is the raster as it enters `prepare` — already resampled to the print grid and rotated
(§7.1 step 1), but before the blur and before the quantise. That is the same surface the ghost
draws, so the number and the picture describe one thing. It is not the original Terrarium tile data:
the resample is a property of the chosen footprint and grid, not of the user's step and detail
settings, and folding it in would make the metric move when it should not.

Both sides in **metres of terrain**, not millimetres of print — that is the unit in which "how
correct is this" means something. Model height: terraced `hMin + level·stepM`; smooth, the mean of
that cell's four corners.

Three numbers, because RMSE alone misleads:

| | what it tells you |
| --- | --- |
| **RMSE** | the typical error |
| **Max** | the single cliff that RMSE averages away |
| **Bias** | whether the model sits systematically below the terrain |

Bias is not decoration. `quantise` floors, so a terraced model is structurally under the terrain: for
a uniform distribution of remainders the expected RMSE is `stepM/√3` — about **58 m at a 100 m
step**, from the staircase alone. Without the bias term that reads as noise; with it, it reads as
the systematic undershoot it is. In smooth mode the term vanishes entirely and only the blur loss
remains, which makes the two forms comparable as a number rather than as a feeling.

Shown as a derived row in the Relief tab, always visible:

```
Fidelity    12.4 m RMSE · 48 m max · −6.1 m bias
```

This makes `Step` and `Detail` tunable against a figure instead of by eye.

Cost: one extra pass over the raster in the worker, against the 42 ms `buildRelief` currently takes.

## UI

Relief tab, Shape section:

```
Form          [Terraced] [ Smooth ]
Step          100 m
Plate height  5.0 mm
Detail        1.5 cells          ← was Smoothing / Sigma
Vertical      5.0 mm per 100 m   ← derived, always
Height        110.0 mm           ← derived, always
Plateaus      22                 ← derived, terraced only
Fidelity      12.4 m RMSE · 48 m max · −6.1 m bias
```

Ghost goes in the View section beside Contour lines. Print tab and toolbar are untouched: `Volume`,
`Height` and `Grid` derive from the geometry and work in both forms.

## Error handling

No new failure cases, which is itself evidence the design is well-placed.

- `quantise` already throws on an empty raster, in both forms.
- A flat region (`hMax === hMin`) gives one plateau terraced and a flat slab smooth — both closed,
  both valid, no special case.
- A heightfield cannot overhang by construction, so smooth mode introduces no printability
  problem that terraced does not already have.

## Testing

### Hard prerequisite

**The off-plane volume origin must land first.** `test/stl-utils.ts`'s `signedVolume` integrates
about `(0,0,0)`, and every bottom face lies in that plane, contributing exactly zero — so the check
is structurally blind to precisely the face this design replaces (per-cell bottoms become one quad).
Building this first would mean swapping the bottom out while the only instrument that can verify it
is switched off. The fix is already specified in the PR B brief.

### `src/core/surface.test.ts`

| test | what it pins |
| --- | --- |
| corner interpolation | a 3×3 raster against an expected corner table, edges clamped |
| **height mapping** | at `hMin + k·stepM` the surface height is exactly `baseMM + k·plateMM` — the claim the A/B rests on |
| quad count | `w·h + 2w + 2h + 1` |
| closedness | small grid, closed |
| volume | against an analytic ramp, verified from both origins |
| UV orientation | north edge `v = 1` — sibling of the existing I4 test in `relief.test.ts` |
| flat region | `hMax === hMin` → closed, correct volume |

### Cross-form

For one raster and one parameter set: both forms have the **same total height**, and the smooth
volume is **≥** the terraced volume, because terrace floors round down. A cheap, sharp check on the
whole mapping.

### Fidelity

Literal fixtures: a known raster with a hand-computed RMSE, max and bias. Include the analytic case
— a linear ramp quantised at a known step should land near `stepM/√3` with a bias near `−stepM/2`.

### E2E

Switching `Form` puts `form=smooth` in the URL, triggers exactly one rebuild, updates the derived
rows, and the download yields one closed STL per tile. Toggling `ghost` changes the URL and causes
**no** rebuild, no export and no new tile requests — the view-toggle contract UC7 already asserts.

## Out of scope

- **Edge smoothing** (terraces kept, outlines curved). The other axis the owner chose. Stays v2;
  its design constraints are in `docs/research/2026-09-07-edge-smoothing-postmortem.md`.
- Longitude wrapping, the sea-level clamp, and the `LIMITS.footprintMM` cap — all recorded in the
  2026-09-07 handoff, none of them blocked by or blocking this work.
- The fan-bottom optimisation for **terraced** mode. `bench` proved it correct and worth −46%
  triangles, but it is a separate change to `columns`; this design only adopts the one-quad bottom
  for the new generator, where it is the natural form rather than an optimisation.
