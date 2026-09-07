# Edge-smoothing postmortem — why it "worked totally not" in May 2026

Read-only investigation, 2026-09-07. Nothing edited, no subagents. Sources: the Python
repo `Archive/leuven-topology` (2 commits, reflog, fsck, working tree, its untracked
`.playwright-mcp/` snapshot + console logs), the relief spec history, the surviving Claude
transcripts (oldest 2026-08-09; May 2026 is gone), the memory notes, both Obsidian vaults.

Evidence labels used below: **WRITTEN** = found in a file/commit/log/transcript ·
**CODE** = read from the source, no interpretation needed · **INFERRED** = follows from
the code but nobody wrote it down · **UNKNOWN** = the record does not say.

---

## Summary

1. **The only statement that it failed is the owner's, on 2026-09-07 09:21**
   (*"smoothing kunnen we opnieuw proberen maar werkte totaal niet vorige keer"*). No May
   commit, note, TODO or transcript records a verdict. What the record *does* corroborate
   is three concrete breakages on the afternoon of 2026-05-24, plus one design flaw that
   guarantees the output could never have been right.
2. **Documented breakages (WRITTEN):** a `RangeError: Invalid array length` crash in
   `buildWalls` captured in the Playwright console log at 18:30 (the `subdivision` 2ⁿ
   blow-up); "floating islands" from `bezier-fit`; "open/close boundary artefacts" from the
   marching-squares contours of the first toggle version. All three are named in the
   `7fec5a2` commit message as things it *fixed*, and the console log proves the first.
3. **The structural flaw (CODE, never written down):** in every version — viewer toggle,
   viewer dropdown, and the STL exporter — the smoothed curve was used for the **walls
   only**. The **top faces stayed the rectangular grid cells**. The walls therefore never
   met the tops: on the STL side they are offset by half a cell even before smoothing, then
   pulled up to ~3 cells (≈ 5 mm at print scale, one plate height) sideways by the spline;
   in the viewer the walls were computed on a 3× coarser lattice than the tops. Nothing was
   closed, nothing was manifold, and the staircase tops poked through the curved walls.
4. **The dropdown was viewer-only.** The STL exporter had exactly one smoothing (scipy
   `splprep` B-spline through skimage `find_contours`) and received only a boolean; all
   four non-`none` choices mapped to that same algorithm. What was on screen was never what
   would have been printed.
5. **The dropdown lived for about an hour.** Committed 18:38; by 19:39 a viewer without it
   was running on another port; by 19:50 the generated HTML had no edge-smoothing at all.
   The surviving `src/` tree is not a git revert or a backup restore — it is an uncommitted
   forward rewrite (3MF export, 50 mm test cutout, Windows `.bat` hand-off for Jessie's
   brother) built on a *pre-commit* copy of the STL script, with all edge-smoothing removed.
   `git status` still shows the two tracked files as deleted; nothing was committed after
   `7fec5a2`.

---

## Timeline (reconstructed from mtimes, snapshots, console logs, commits — all WRITTEN)

| when (CEST) | what | source |
|---|---|---|
| 05-23 17:46 | first viewer session, port 8780 | `.playwright-mcp/console-…17-46-54Z.log` |
| 05-23 18:20 | `img/image1.png` — a reference map of Leuven, not a screenshot of the tool | file |
| 05-24 11:54–11:56 | viewer GUI has *Smoothing (σ px)* only; STL export of 4 tiles at full res, grid-aligned walls, ~223 k triangles per tile | `page-…09-54-28Z.yml`, `console-…09-54-28Z.log` |
| 05-24 18:02 | GUI still has no *Smooth edges* control | `page-…16-02-28Z.yml` |
| 05-24 18:12–18:13 | `git init`; **`a1e49b1`** "smooth-edge toggle" (initial commit — the whole day's prior work has no history) | reflog |
| 05-24 18:30:21 | **`RangeError: Invalid array length` at `Array.push` ← `quad` ← `buildWalls` ← lil-gui select `_onChange`** — triggered by choosing a dropdown option (the dropdown already exists in the tree, uncommitted) | `console-…16-30-21Z.log` |
| 05-24 18:30:22 → 18:31:20 | snapshots: dropdown `chaikin` → `subdivision` selected → `none` selected (backed off after the crash) | `page-…16-30-22Z` … `16-31-20Z.yml` |
| 05-24 18:36–18:37 | *Algo settings* folder appears: chaikin iters 4, subdivision iters 10, bezier-fit ε 2 | `page-…16-36-44Z` … `16-37-16Z.yml` |
| 05-24 18:38 | **`7fec5a2`** "edge-smoothing strategy dropdown" — message lists the subdivision guard, the bezier-fit island fix, the try/catch | commit |
| 05-24 18:48 | last snapshot with the dropdown (chaikin, 4 iters) | `page-…16-48-27Z.yml` |
| 05-24 19:39 | viewer on **port 8766**, no *Edge smoothing* row, *Stepped plateaus* unchecked, σ 2.5 | `page-…17-39-08Z.yml` |
| 05-24 19:50 | `src/leuven_viewer.html` (1.3 MB generated viewer) written — contains `uStepped`/*Stepped plateaus*, zero smoothing terms | file mtime + grep |
| 05-24 21:20–22:07 | GitHub search "bambustudio-mcp"; `.mcp.json`; `result.json` = Bambu Studio CLI slice, `"Success."` (input unknown) | snapshots, files |
| 05-26 12:04–12:18 | `output/leuven_10m_5mm project.3mf`; everything moved to `src/` + `export_3mf.py`, `export_elevation_excel.py`; Dutch `install.bat` / `run.bat` | mtimes |
| 05-26 19:53–20:05 | Netherlands SRTM tiles + `export_netherlands_excel.py` (unrelated side-quest) | mtimes |
| 09-05 13:52 | owner: *"leuven topology (dit is voor broer jessie afgerond project)"* | transcript `fb3ef25f` |
| 09-05 15:19 | assistant, brainstorm: *"Glad-modus … Bestaat al in je viewer; ik port de methode-dropdown"* — the port was the assistant's proposal, from reading git, not the owner's request | transcript `fb3ef25f` |
| 09-05 19:35 | assistant writes plan-2 Task 0 incl. *"the Python tool's other strategies were never printed"* — assistant's wording, no owner turn says it | transcript `ea58e0d7`, Write tool call |
| 09-07 09:21 | **owner: *"werkte totaal niet vorige keer. wat was mis?"*** — the only recorded verdict | transcript `434c7a04` |

---

## Q1 — What exactly failed

### 1a. Crash: `subdivision` blew the vertex array (WRITTEN + CODE)

Console log, 18:30:21, eight minutes before the dropdown commit:

```
RangeError: Invalid array length
    at Array.push (<anonymous>)
    at quad (http://localhost:8765/:393:9)
    at buildWalls (http://localhost:8765/:445:11)
    at c._onChange (http://localhost:8765/:868:71)
    at HTMLSelectElement.<anonymous> (lil-gui …)
```

`subdivision` is `smoothChaikin` with 10 iterations; each iteration doubles the point
count, so a 500-point ring becomes 512 000 points, times every level, times 4 floats per
quad — the plain `pos` array overflowed. The fix in `7fec5a2` is a `p.length > 1500`
bail-out inside the loop, which means for any real contour `subdivision` stops after 1–2
iterations and is **indistinguishable from `chaikin`**. The commit also wraps `buildWalls`
in `try/catch` that swaps in an *empty* geometry on any throw — i.e. a strategy failure
silently renders no walls at all.

### 1b. Geometry: `bezier-fit` "floating islands" (WRITTEN)

Commit `7fec5a2`: *"Fix bezier-fit floating islands: cap Bézier handles at 1.5×cellS and
raise default DP ε to 2×cell so wild tangents from aggressive DP simplification can no
longer overshoot the terrain boundary."* Douglas-Peucker at ε = 2 cells throws away most
of the staircase vertices; the cubic Bézier through what is left overshoots, so curtain
walls were drawn outside the plateau they belonged to — free-standing curved fins over
lower terrain. The cap reduces, does not remove, the overshoot (a Bézier with G1 tangents
can still leave the control polygon). `dp-spline` (DP + Catmull-Rom) has the same
overshoot class and got no fix.

### 1c. Topology: marching-squares contours had "open/close boundary artefacts" (WRITTEN)

The first version (`a1e49b1`) ran marching squares on the *continuous* field, joined the
segments into polylines by rounding endpoints to 1 % of a cell, then Laplacian-smoothed
50 iterations at α 0.5. `7fec5a2`'s message says the replacement uses *"grid-aligned wall
polylines (topologically correct, no open/close boundary artefacts from MS output)"* — an
admission that MS rings were breaking apart or false-closing (MS vertices are not on a
lattice, so the rounding key fails to match across saddle cells). Also, 50 Laplacian
iterations shrink closed rings toward their centroid (INFERRED — standard behaviour of
unweighted Laplacian on a closed curve), so small plateaus lost area.

### 1d. The flaw nobody wrote down: walls and tops came from different geometry (CODE)

This is the one that makes the rest moot, and it is present in **every** version:

| version | top faces | walls |
|---|---|---|
| viewer `a1e49b1` / `7fec5a2`, stepped + smooth | `buildFlatTerrain()`: one flat quad **per full-res grid cell** at `floor(h/step)·step`; **no risers between cells** (the terrain mesh with the `uStepped` shader is hidden) | curtain quads from contours computed on `sElev`, a **3× subsampled** copy (`ST=3`), then smoothed |
| STL `leuven_dhm_tiles.py` (identical in both commits), `--bezier` on (default) | *"Top surface — nominal rectangular cells (no adjustment needed)"*: quads `[c, c+1]·dx × [r, r+1]·dy` at quantised z | `find_contours(level_field, k+0.5)` on the **integer** level map → vertices at `c+0.5` (pixel-centre midpoints), i.e. **half a cell off the top-face edge at `c+1` before any smoothing**; then `splprep(s = n·(3·cell)²)`, `np.clip` to the tile rectangle, curtain quads from `z_k` to `z_{k+1}` |

Consequences, all INFERRED from that code:

- Nothing shares an edge. The STL is a triangle soup where the curtain walls float near,
  but never on, the plateau edges. Not closed, not manifold; every slicer repair pass would
  either fill the gaps with garbage or drop the walls.
- With the May settings (12 m/px DEM, stride 3 → 36 m cells → 1.66 mm at 390 mm across
  8.4 km; σ ≈ 3 cells) the wall wanders **up to ~5 mm** from the staircase edge it is
  supposed to cover — the same as one 5 mm plate height. The grid tops overhang past the
  wall on the convex side and the wall stands as a free fin inside the plateau on the
  concave side. That is the visual the owner would have seen: curved skins that do not
  belong to the blocky terrain under them.
- In the viewer the flat-cell tops have **no risers at all**; the curtain was meant to hide
  the gaps between cells of different height, but sits on a lattice three cells coarser
  plus the smoothing displacement, so the gaps are visible from any angle that is not
  straight down.
- Open contours at the tile edge are clipped to the rectangle but never joined to the
  perimeter wall → a leak per contour per tile edge.
- Each level's contour is smoothed independently; Chaikin never leaves the local convex
  hull so nested levels stay nested, but DP-spline and Bézier can cross the neighbouring
  level's wall (the "floating island").

### 1e. Preview ≠ export (CODE)

`generate_viewer.py` `7fec5a2` line 38: `bezier = body.get('smoothAlgo', 'chaikin') != 'none'`.
The STL side has one algorithm (splprep B-spline) and a boolean; all four viewer strategies
map to it. Any judgement made on screen said nothing about the file.

### 1f. Performance (WRITTEN + CODE)

Beyond the 2ⁿ crash, the viewer already subsampled 3× *"fast enough for interactive
preview"* (`a1e49b1` comment) — full-res curtain generation was too slow to be live. No
timing numbers survive.

### Was a smooth STL ever printed or sliced? — UNKNOWN

The 11:56 export predates the `--bezier` flag (grid walls, full res — the 223 k
triangles/tile match that exactly). No later export log survives, the timestamped output
directories were gitignored and are gone, `result.json` (22:07, Bambu CLI, "Success") does
not name its input, and the only surviving print file (`output/leuven_10m_5mm project.3mf`,
05-26) comes from the rewritten pipeline that has no edge smoothing. The spec's "never
printed" is the assistant's inference, consistent with the evidence, not a recorded fact.

---

## Q2 — Per-strategy implementation status (all CODE, `7fec5a2:generate_viewer.py`)

| key | implemented? | what it really is | known defect |
|---|---|---|---|
| `none` | yes | identity on the grid-aligned polylines | walls still on the 3× lattice, half-cell-offset problem does not apply here (grid segments are on cell edges) — but tops are riser-less flat cells |
| `chaikin` | yes, ~15 lines | corner cutting, 4 iterations | shrinks small rings; otherwise the sanest of the five |
| `subdivision` | **same function as `chaikin`**, 10 iterations | after the 1500-point guard it stops after 1–2 iterations on any real contour → effectively `chaikin` | crashed the tab before the guard (console log) |
| `dp-spline` | yes, ~10 lines + DP | Douglas-Peucker ε = 2 cells → Catmull-Rom resample at 0.5 cell | overshoots the control polygon; no fix applied |
| `bezier-fit` | yes, ~30 lines | DP ε = 2 cells → piecewise cubic Bézier, G1 tangents, handle ≤ 1.5 cell | "floating islands" (commit); cap reduces, does not eliminate |
| STL export (`--bezier`) | yes, one algorithm | skimage `find_contours` + scipy `splprep` k=3, `s = n·(3·cell)²` | half-cell offset from tops; `except Exception: use raw contour` silently falls back; ignores the dropdown |

None was a stub. All five were wired to the viewer; only a boolean reached the exporter.
Per-algorithm parameters (`Algo settings` folder) were real and live (snapshots show them
changing).

---

## Q3 — Record of the owner reacting

- **May 2026: nothing.** No commit after `7fec5a2`, no TODO, no note, no Obsidian entry
  (both vaults searched: zero hits for the project), no transcript (all pre-2026-08-09
  sessions are gone, including `5b3878c8…` that the memory note points to).
- **Behavioural evidence only:** the dropdown disappeared from the running viewer within
  an hour (19:39 snapshot), the generated HTML at 19:50 has none of it, and the 05-26
  rewrite carried none of it forward while keeping everything else (stride, σ blur, tile
  export, test cutout). The commit-message language itself — "blowup guard", "floating
  islands", "strategy crash leaves an empty geometry instead of a corrupted disposed one" —
  is the closest thing to a contemporaneous verdict.
- **2026-09-05:** the owner never mentioned the smoothing in the brainstorm; the assistant
  proposed porting the dropdown from git history, then parked it to v2 in plan 2 with the
  "never printed" line (its own wording, `ea58e0d7` 19:35).
- **2026-09-07 09:21:** *"werkte totaal niet vorige keer"* — first and only explicit
  statement, four months later.

---

## Q4 — Why the working tree is on a copy without the dropdown

Not a revert (reflog has two entries, both commits; no branches, no stash, `fsck` clean,
no dangling objects). Not a backup restore (no evidence of one). What the tree shows:

- `git status`: `D generate_viewer.py`, `D leuven_dhm_tiles.py`, untracked `src/`, `data/`,
  `excel/`, `output/`, `.bat` files, `.mcp.json`, `result.json`.
- `src/leuven_dhm_tiles.py` (334 lines) shares **zero** lines with either commit's
  additions: no `stride`, no `smooth`, no `smooth_edges`, no `np.fliplr` ("WCS delivers
  mirrored" — present in both commits), grid-aligned walls under differently-worded
  comments, and `CACHE = ../data/leuven_dhm.tif` edited for the new layout. It matches the
  pre-git generation that produced the 11:56 export. **It is an older copy of the STL
  script.**
- `src/generate_viewer.py` (670 lines) is a **newer** file: `POST /export-3mf`,
  `POST /export-test` (50 mm cutout), stride + Gaussian blur moved into `_build_3mf`, and a
  comment *"Cache full-res DEM for export using read_dem (flipud only, no fliplr)"* showing
  the author knew the STL script under it lacked the fliplr fix and compensated in the viewer.
  Its walls are perimeter + bottom only; the stepped look is the `uStepped` shader.

So: on the evening of 05-24 the smoothing branch was abandoned, the simpler pre-commit STL
script was taken as the base, and the viewer was rewritten forward around a 3MF pipeline;
none of it was committed. Whether the older STL file came from a copy on disk or from
hand-stripping `7fec5a2` is UNKNOWN; the effect is identical. The scout report's phrase
"replaced by an older copy" is half right — old STL script, new viewer.

---

## Q5 — What a port into relief must do differently

The failure to design against is **one**: *walls generated from a smoothed curve while
tops stay on the grid.* Everything else (crash, islands, MS artefacts) is secondary and
only visible because that primary flaw meant no output could ever be checked as a solid.

Constraints, in priority order:

1. **One outline per plateau level, used for both top and wall.** Extract the boundary of
   `{plateau ≥ k}` as polygons with holes, smooth *those polygons*, then: top of level k =
   triangulation of (outline_k minus outline_{k+1}) — or simpler, **each level as its own
   closed extruded slab** (`outline_k` extruded by `plateMM`, stacked); wall = extrusion of
   the same polygon edges. Shared polyline ⇒ shared edges ⇒ `isClosed` and `volumeMM3` in
   `test/stl-utils.ts` keep working unchanged. The stacked-slab form is how laser-cut
   contour maps are made and is manifold per shell with no bookkeeping; slicers accept
   touching shells the same way they accept today's four-face edges (spec v1.1 ruling 14).
2. **Nesting must hold after smoothing:** `outline_{k+1} ⊂ outline_k`. Use an operator
   that cannot leave the local convex hull (Chaikin, fixed 2–4 iterations) and assert
   nesting in a test; drop `dp-spline` and `bezier-fit` — they overshoot by construction,
   which is exactly the "floating island". Alternatively smooth the *height field* harder
   (σ already exists) and accept that the outline of a blurred field is smooth enough; that
   costs nothing and is what shipped.
3. **Bound the work by total vertex count, not per polyline**, and never let a guard turn
   one strategy into another silently (the 1500-point bail made `subdivision` = `chaikin`).
4. **Same generator for preview and export.** Automatic in relief if it lives in `core/`
   and runs in the worker for both `build` and `export`; the Python tool broke this rule.
5. **Tile edges close against the perimeter.** Clip outlines to the tile rectangle and
   include the rectangle edge in the polygon; the Python `np.clip` left open ends.
6. **Test it as geometry, not pixels:** closed-mesh check per tile, volume against Σ
   polygon-area × height, nesting assertion, and a triangle budget. The Python version had
   no check of any kind, which is why it could be "fixed" three times in 25 minutes and
   still be wrong.

One more thing to notice: spec §7.1 step 5 describes *"a continuous surface over the
quantised field with rounded transitions"*. That is a **heightfield with a soft step
function** — inherently manifold, no polygon code, essentially today's column mesh with
ramps instead of risers. It is not what the Python tool built (curved curtain walls on a
staircase) and it is the cheapest thing that satisfies the sentence. If the owner's memory
of "smooth" is rounded plateau *edges in plan view*, that needs the polygon route (1–2);
if it is rounded *profiles* (no sharp lip), the heightfield route does it in `relief.ts`
alone. Worth asking before either is planned.

---

## What the record does not say

- Why it failed, in the owner's words, in May — no text survives.
- Whether any smooth STL was ever sliced or printed.
- Whether the 05-26 STL script was an on-disk older copy or a hand-strip.
- Any timing numbers for the curtain generation.
- What the canvas actually looked like in smooth mode (the code hides `terrain` and shows
  riser-less `flatTerrain` plus curtains; the snapshots capture the GUI, not the canvas).
