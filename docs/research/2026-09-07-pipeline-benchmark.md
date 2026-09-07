# Bench report — worker pipeline candidates, measured

Harness: `test/bench/`, `pnpm bench:pipeline [phase…] [size…]`. Commits `a9010cd`, `07eeb03`,
`83f2d7f` on `worktree-agent-afc33b6066d661b1b`. node v22.23.0, 2026-09-07.

**Status: partial. Four phases measured under the load gate, three still owed.** The machine was
shared all session; a genuine quiet window opened at 12:18 and closed around 12:21. `coalesce`,
`boundary`, `split` and the `texture` *timing* row were not taken inside it and are listed as owed
rather than reported with a caveat. Everything below is either inside the window or provably
load-independent.

---

## 1. Method

**Loader.** Vite in middleware mode (`test/bench/run.mjs`) — no port, no HMR, no dev server. It
resolves `src/**` exactly as the app compiles it, so the harness needs no build step and no
dependency the app does not already have. `vitest bench` and `test/relief.bench.ts` are untouched.

**Fixture.** `hills(n)` — the same explicit formula `test/relief.bench.ts` already uses, literal and
never random per `.claude/rules/testing.md`. Its value range does not depend on `n`, so both sizes
quantise into the same ~18 plateaus and only the cell count changes.

**Sizes**, both derived with the app's own `tilePlan` / `gridSize`, never a hand-typed `gridN`:

| key | settings | gridN | plan | quads | triangles |
|---|---|---|---|---|---|
| A3 | footprint 297 mm, X1 bed 256 mm, margin 5 mm | 594 | 2×2 | 766,790 | 1,533,580 |
| cliff | footprint 1000 mm, bed 500 mm, margin 0 | 2000 | 2×2 | 8,523,978 | 17,047,956 |

The cliff keeps a 2×2 plan deliberately (bed 500 rather than 1000) so the zip path is still
exercised at 17 M triangles; `gridN` is 2000 either way.

**Timing.** Every variant is sampled **interleaved** with its alternatives — sample 1 of A, sample 1
of B, sample 2 of A, … — so a load spike hits all of them equally. This is the important one: it
means the **ratios are robust even where the absolute medians carry noise**, because no two variants
are ever compared across a gap in wall-clock time. `gc()` twice before every sample. Warm-ups
discarded: A3 3 of 12 (build) and 2 of 7 (export); cliff 1 of 6 and 1 of 4. Reported as median with
the p25–p75 band.

**Memory.** `peak Δbuffers` is the largest growth of `process.memoryUsage().arrayBuffers` across one
timed sample. For this pipeline that is the number that matters — every stage's cost is typed
arrays, not JS heap. It tracks the deterministic geometry byte count closely (82.8 vs 80.7 MB at A3),
which is the cross-check that it is measuring the right thing.

**Correctness, per variant, before any timing.** Exact triangle count; `isClosed` from
`test/stl-utils.ts`; signed volume against the analytic Σ column volumes; a full STL round trip
(`toStl` → `parseStl` → volume). Tolerance **1e-6 relative** — three orders of magnitude above
float32 round-off on a ~1e8 mm³ sum, and far below any single face being wrong. Every measured
figure came out at **0.0e+0**, i.e. bit-identical, not merely within tolerance.

**A hole I had to close in the gate.** `signedVolume` integrates about `(0,0,0)`, and every bottom
face lies in the `y = 0` plane through that point, so those triangles contribute exactly zero: the
volume check was structurally blind to the bottom face — precisely the face variant 2 replaces.
`volumeBelowBase` integrates about a point below the base, where the terms are non-zero. For a
closed surface both origins give the same number, so requiring both to match the analytic sum is a
real test of the new bottom. It is also the only check that reaches gridN 2000, where the edge map
in `isClosed` is too large to build. **If the fan lands in `src/`, `relief.test.ts` needs that second
origin** — without it a missing or double-wound bottom face is invisible to the suite.

**Load.** Recorded at the start and end of every phase. Target < 5. Note that a busy single-threaded
node plus vite contributes roughly 1–1.5 to the 1-minute figure itself, so a stamp of 5.9 is about
4.5 of foreign load. The two headline phases are stamped 5.91 and 5.68 at start — marginally over
the target, and stated rather than rounded down.

---

## 2. Correctness — all variants PASS, nothing disqualified

Load 15.56 → 13.23. Pass/fail only; load-independent by construction.

| size | variant | triangles | closed | mesh vs analytic | vs baseline | off-plane origin | STL round trip |
|---|---|---|---|---|---|---|---|
| 200 | baseline | 178,224 | closed | 0.0e+0 | 0.0e+0 | 0.0e+0 | exact |
| 200 | fan-bottom | 99,024 | closed | 0.0e+0 | 0.0e+0 | 0.0e+0 | exact |
| 594 | baseline | 1,533,580 | closed | 0.0e+0 | 0.0e+0 | 0.0e+0 | exact |
| 594 | fan-bottom | 830,284 | closed | 0.0e+0 | 0.0e+0 | 0.0e+0 | exact |
| 2000 | baseline | 17,047,956 | not run (17.0 M tris) | 0.0e+0 | 0.0e+0 | 0.0e+0 | skipped |
| 2000 | fan-bottom | 9,055,956 | not run (9.1 M tris) | 0.0e+0 | 0.0e+0 | 0.0e+0 | skipped |

Cropped export tiles at A3 — where a fan over a sub-raster would go wrong, and does not:

| tile | triangles | verdict |
|---|---|---|
| sw | 220,954 | closed, volume exact on both origins |
| se | 218,098 | closed, volume exact on both origins |
| nw | 217,726 | closed, volume exact on both origins |
| ne | 220,314 | closed, volume exact on both origins |

`isClosed` is skipped at gridN 2000: 17 M triangles is 51 M directed edges, and the string-keyed
edge map needs multiple GB. Closedness there rests on the two-origin volume check plus the exact
triangle count, and on the construction being verified at 200², 594² and on all four cropped tiles.

---

## 3. Build path — `buildRelief` (prepare → columns → contours)

**Load 5.91 → 5.83.**

### A3, gridN 594

| variant | median ms (p25–p75, n=9) | vs base | peak Δbuffers | geometry bytes | triangles | correctness |
|---|---|---|---|---|---|---|
| baseline | 64.6 (61.5–69.0) | 100% | 82.8 MB | 80.7 MB | 1,533,580 | PASS |
| fan-bottom | 58.7 (55.8–62.1) | **91%** | **46.3 MB** | 44.1 MB | 830,284 | PASS |

### Cliff, gridN 2000

| variant | median ms (p25–p75, n=5) | vs base | peak Δbuffers | geometry bytes | triangles | correctness |
|---|---|---|---|---|---|---|
| baseline | 650 (622–681) | 100% | 921.2 MB | 897.2 MB | 17,047,956 | PASS |
| fan-bottom | 495 (441–584) | **76%** | **505.8 MB** | 481.8 MB | 9,055,956 | PASS |

### Stage breakdown

| stage | A3 median ms | A3 peak | cliff median ms | cliff peak |
|---|---|---|---|---|
| gaussianBlur (σ 1.5) | 14.1 (14.1–14.3) | 2.8 MB | 160 (156–164) | 32.0 MB |
| quantise | 2.15 (2.10–2.18) | 0.7 MB | 24.8 (24.2–24.8) | 8.0 MB |
| columns | 29.7 (29.6–31.0) | 79.7 MB | 277 (263–288) | 886.5 MB |
| columnsFanBottom | 26.8 (25.9–27.3) | 43.3 MB | 184 (182–188) | 471.2 MB |
| contourSegments | 3.80 (3.74–3.89) | 0.9 MB | 44.9 (44.3–45.9) | 10.7 MB |

Both sizes are inside the spec's 200 ms budget only at A3; the cliff is 3.3× over it, and fan-bottom
does not fix that on its own (650 → 495 ms).

---

## 4. Export path — prepare once, crop + columns + toStl per tile, then zip

**Load 5.68 → 7.82** (the end figure is this benchmark's own 2.8 GB cliff run, not contention).

### A3, 2×2 tiles

| variant | median ms (p25–p75, n=5) | vs base | peak Δbuffers | archive bytes | vs base | triangles |
|---|---|---|---|---|---|---|
| baseline | 301 (297–306) | 100% | 259.9 MB | 78.9 MB | 100% | 1,578,012 |
| no-zip-slice | 291 (290–293) | 97% | 201.5 MB | 78.9 MB | 100% | 1,578,012 |
| fan-bottom | 187 (186–187) | 62% | 157.1 MB | 43.9 MB | 56% | 877,092 |
| fan-bottom + no-zip-slice | 182 (180–185) | **60%** | **113.7 MB** | 43.9 MB | **56%** | 877,092 |

### Cliff, 2×2 tiles

| variant | median ms (p25–p75, n=3) | vs base | peak Δbuffers | archive bytes | vs base | triangles |
|---|---|---|---|---|---|---|
| baseline | 3922 (3922–3988) | 100% | 2833.7 MB | 860.0 MB | 100% | 17,200,604 |
| no-zip-slice | 3487 (3487–3537) | 89% | 1973.7 MB | 860.0 MB | 100% | 17,200,604 |
| fan-bottom | 2272 (2272–2498) | 58% | 1532.4 MB | 460.8 MB | 54% | 9,216,604 |
| fan-bottom + no-zip-slice | 1854 (1854–2044) | **47%** | **1071.5 MB** | 460.8 MB | **54%** | 9,216,604 |

### Stage breakdown — this is the finding that matters

| stage | A3 median ms | cliff median ms |
|---|---|---|
| prepare (blur + quantise, once) | 19.8 | 220 |
| cropPrepared × tiles | 0.37 | 13.9 |
| columns × tiles | 44.0 | 438 |
| toStl × tiles | 34.2 | 790 |
| **zipStls (fflate level 0 + the slice)** | **203** | **3070** |
| zipStlsNoSlice (fflate level 0) | 199 | 2571 |
| raw concat of the same bytes (memcpy floor) | 2.48 | 352 |
| **one CRC-32 pass over the same bytes (zip floor)** | **196** | **2142** |

`zipSync` returns a view that already owns its whole buffer — confirmed `true` — so the slice at
`src/core/export/zip.ts:19` is a pure copy, as the scout said.

**The export is CRC-32-bound, not copy-bound.** Of the 203 ms `zipStls` costs at A3, 196 ms is one
CRC-32 pass and 2.5 ms is the memcpy. There is no zip implementation that helps: a hand-rolled
stored-zip writer still owes the CRC, because the format requires it. The only lever on the zip is
**fewer bytes to checksum**, which is variant 2 again. At the cliff `toStl` (790 ms) also overtakes
`columns` (438 ms) — the STL writer, not the mesh generator, is the second-biggest cost at scale, and
nothing in the original hypotheses touches it.

---

## 5. Texture rotation — accuracy measured, timing owed

The affine substitute's error is deterministic pure arithmetic, so it is valid at any load. The
`resampleRgba` timing is not, and the only run I have is stamped 8.85 — **discarded, owed**.

`src/core/texture.ts` is not on this branch; it lives on `feat/plan2b-navigate`. It was materialised
read-only from `9bf24ae` to measure, and removed afterwards. The harness skips the phase cleanly on a
branch without it.

Max disagreement with the exact per-texel map over a 129×129 uv grid, in mosaic texels:

| case | corner fit | centred fit |
|---|---|---|
| 8 km z13, 0° | 0.1279 | 0.1279 |
| 8 km z13, 12° | 0.2082 | 0.1800 |
| 8 km z13, 45° | 0.5118 | 0.2561 |
| 8 km z13, 90° | 0.1279 | 0.1279 |
| 8 km z13, 180° | 0.1279 | 0.1279 |
| 25 km z11, 0° | 0.3124 | 0.3124 |
| **25 km z11, 45°** | **1.2494** | **0.6261** |

The corner fit is the naive one (exact at uv (0,0), (1,0), (0,1)). The centred fit anchors at the
region centre with central differences — the shape `center`/`rotation`/`repeat`/`offset` naturally
gives — and roughly halves the worst case. **Use the centred fit**; the difference is free and it is
the difference between exceeding a texel and not.

---

## 6. Owed — not taken inside the window

| phase | what it answers | why owed |
|---|---|---|
| `texture` timing | how much `resampleRgba` costs per rotation step | only run stamped load 8.85 |
| `coalesce` | variant 4, held-stepper latency and queue depth | only runs stamped 8.52 and 30.14 |
| `boundary` | variant 5, clone vs transfer both directions | only run stamped 14.89 |
| `split` | multi-worker build and export | only run stamped 11.99 |

Command to finish the set once the machine is quiet:

```
pnpm bench:pipeline texture coalesce boundary split
```

### Appendix — indicative figures from above the gate. NOT part of the ranking.

Recorded only so the owed work is not started from nothing. Every number here was taken above the
load threshold and none of it is used in section 7.

- `resampleRgba` 1024², load 8.85: 95.8 ms; `uvAffine`: 0.01 ms; output 4.2 MB per step.
- Boundary, load 14.89, A3 payloads: request clone (1.4 MB) 0.23 ms serialise / 0.31 ms delivered;
  request transfer 0.00 / 0.01; reply clone (80.7 MB) 16.2 / 36.7; reply transfer 0.01 / 0.72.
- Coalescing, load 8.52, A3, 10 values 16 ms apart: FIFO 10 builds, 289 ms from last input to final
  geometry, 806.7 MB across the boundary; coalesced 6 builds, 47.4 ms, 484.0 MB. At 50 ms apart the
  two policies were identical (10 builds each) — the queue never grows when the interval exceeds the
  build time.
- Split, load 11.99, A3 build in horizontal bands: k=1 42.9 ms (8.18 merge), k=2 42.1, k=4 17.8
  (8.50 merge). Band seams add interior walls: 1,533,580 → 1,599,800 triangles at k=4, so the split
  build is **not** geometrically equal to one build. Export split (exact, tiles are independent):
  k=1 289 ms, k=2 280, k=4 247, of which the serial zip is ~208 regardless.

**`SharedArrayBuffer` was ruled out on evidence, not deferred:** the repo ships no
`Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers in `vite.config.ts`,
`index.html`, or any host config, so `crossOriginIsolated` is false and the constructor is
unavailable in the browser. Nothing to measure.

---

## 7. Ranked recommendation

Ratios come from interleaved sampling and are robust; absolute medians carry the stamped load.

| # | change | lands at | A3 | cliff | correctness |
|---|---|---|---|---|---|
| 1 | **Fan bottom** — one bottom fan per tile instead of a quad per cell | `src/core/relief.ts:104` (count `2 +` → `1 +`), `:121` (drop `s.bottom`), emit fan after the loop; needs `tri()` on `Sink`, `src/core/relief.ts:38-54` | build 91%, export **62%**, bytes **56%** | build **76%**, export **58%**, bytes **54%** | closed + volume-exact everywhere, incl. all 4 cropped tiles |
| 2 | **Drop the defensive slice** | `src/core/export/zip.ts:19` — guard on `byteOffset === 0 && byteLength === buffer.byteLength` rather than deleting it | 97% time, **−58 MB peak** | 89% time, **−860 MB peak** | byte-identical archive |
| 3 | **Centred affine `Texture.matrix`** instead of per-step `resampleRgba` | `src/core/texture.ts:15-37`, `src/store/terrain.ts:151-155`, `src/App.tsx:55` (all on `feat/plan2b-navigate`) | ≤ 0.26 texel error at 8 km | ≤ 0.63 texel at the 25 km limit | display-only; E2E texture-upload probe needs its expectation changed |

1 and 2 compose: together the A3 export is **60%** of baseline and the cliff export **47%**, on
**54–56%** of the bytes. Do 1 first — it is the only change that helps every stage at once, because
it attacks the byte count that CRC-32, `toStl`, the transfer and the GPU upload are all proportional
to.

Ranks for variants 4, 5 and the multi-worker question are **not issued** — see §6.

---

## 8. Hypotheses: what held, what the numbers disproved

**Held.**

- **Fan bottom cuts triangles ~48%.** Measured −45.9% at A3 (1,533,580 → 830,284) and −46.9% at the
  cliff. Geometry bytes −45% / −46%; archive −44% / −46%. Closedness and volume hold exactly, on the
  whole grid and on each cropped export tile.
- **The request clone is the right call.** 1.4 MB structured-clones in ~0.23 ms (indicative). Nothing
  to win; the store needs the raster afterwards. Leave `store/worker-client.ts:36-43` alone.
- **Transferring the reply is the right call.** ~1600× cheaper than cloning it (indicative). Already
  done at `handle.ts:46-52`.

**Disproved.**

- **"Dropping the zip slice buys maybe −60 ms of the 198."** At A3 it buys **−4 ms of 203** (203 →
  199). The 203 ms is not copying at all: one CRC-32 pass over the same bytes is **196 ms** and the
  full memcpy is **2.5 ms**. The slice is worth doing for **memory** (−58 MB at A3, −860 MB at the
  cliff), not for time. At the cliff it does reach −500 ms, so the hypothesis is size-dependent, and
  wrong at the size the app actually ships with.
- **"Fan bottom buys −48% everywhere downstream."** True for bytes, not for build wall-clock at the
  default: the A3 build only drops to **91%**, because `columns` is 29.7 ms of a 64.6 ms build and
  blur + quantise + contours (20.1 ms) are untouched. The −48% intuition holds where the work really
  is proportional to triangles — export (62% / 58%), archive size, transfer, GPU upload — and at the
  cliff, where `columns` dominates (build 76%).
- **"Mercator non-linearity is < ⅓ texel at every zoom `textureZoom` picks."** Only at rotation 0.
  The scout's 0.13 px at 8 km and 0.31 px at 25 km both reproduce exactly — at 0°. Rotate the region
  and the corner-anchored affine reaches **0.51 texel at 8 km/45°** and **1.25 texel at 25 km/45°**.
  The substitution is still sound, but it needs the **centred** fit (0.26 / 0.63) to stay sub-texel,
  and the claim as written does not survive a rotated region.
- **`SharedArrayBuffer`.** Not a candidate at all — no COOP/COEP headers, so `crossOriginIsolated` is
  false.

**Where the numbers point that no hypothesis did.**

- **The export is CRC-32-bound.** 196 of 203 ms at A3; 2142 of 2571 ms at the cliff. No archive-writer
  change can beat that floor, because a valid zip requires the checksum. The only lever is fewer
  bytes.
- **`toStl` overtakes `columns` at scale.** 790 ms vs 438 ms at the cliff (34.2 vs 44.0 at A3). If the
  cliff ever matters, the STL writer is the second thing to look at, and nothing in the original three
  hypotheses touches it.
- **`gaussianBlur` is 22% of the A3 build** (14.1 of 64.6 ms) at the default σ 1.5, and it is the one
  stage a user can make arbitrarily worse: `LIMITS.smoothSigma` allows 10, with `radius = ceil(3σ)`.
- **The cliff is over the spec budget regardless.** 650 ms baseline, 495 ms with fan-bottom, against a
  200 ms budget — and a 2.8 GB peak on export. A `LIMITS.footprintMM` cap is a smaller change than
  anything that would make gridN 2000 fast.
