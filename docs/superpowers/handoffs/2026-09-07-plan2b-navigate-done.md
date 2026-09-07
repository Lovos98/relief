# Handoff — plan 2b (navigate) merged, what phase 6 and the next PRs inherit

Date 2026-09-07, session 10:22 → 12:10. Branch `feat/plan2b-navigate`, 34 commits off `main` `e5f3a04`,
fast-forwarded to `c4d5b61` and pushed. CI run **34109434405 on c4d5b61: success** — typecheck, lint,
**116 unit tests / 19 files**, **33 E2E passed in 5.2 min** across chromium *and* webkit. This is the first
time WebKit saw the branch; it is CI-only here (Playwright 1.63 + macOS 26 breaks it locally).

The branch arrived at this session already implemented and reviewed, with a final whole-branch review of
**0 Critical · 4 Important · 15 Minor, "merge with fixes"**. This session ran the fix wave, one scoped
re-review, an unplanned merge-blocker fix, and the merge.

## What landed in the fix wave

One implementer, one scoped re-review, all seven items verdicted ADDRESSED.

- **I1 — the region is clamped again.** Plan 2b deleted the clamped centre steppers and added three
  unclamped writers (`MiniMap.tsx`, `DragRegion.tsx`, `Search.tsx`). `useSettings.set` now clamps
  `region.lat`/`lon` through the same `clamp`/`LIMITS` object that `parseSettings` uses — verified as one
  object, not a second set of literals, which is what keeps the §3.4 URL round-trip honest. `minZoom={3}`
  on the mini-map's `MapContainer` is the ergonomic half.
  Numbers that made it Important: lat 89.5 gave tile y −25…−23, lon 181.5 gave x 4112 at n=4096 — every
  Terrarium tile 404s, `terrain` goes to `error`, and Retry re-ran the same impossible region.
- **I2 — a dead tile server is reported, not rendered.** `loadMosaic` throws when every tile misses; a
  *partial* miss still resolves with the hole painted `PLAIN_TINT` `#d9d4c3`. The throw lands in
  `terrain.ts`'s catch → `idle`, which re-arms `App.tsx`'s dedupe guard, so retry works again. Before this,
  a dead OSM rendered as a uniform `#d9d4c3` field on `status:'ready'` and the guard blocked every retry.
- **Texture states are surfaced** (`ReliefTab.tsx`): "map texture unavailable" for `idle && tex=map`,
  a loading hint for `loading`. Written design error handling that had never been implemented.
- **`.catch` on `loadTexture`** (`App.tsx`) — `resampleTexture` runs outside `loadTexture`'s `try`, so an
  OOM in `resampleRgba` rejected an unhandled promise and stranded the store at `{ready, rgba:null}`.
- **I3 — the drag spec bounds magnitude, not just direction** (`e2e/drag.spec.ts`).
- **I4 — one UV unit test** pinning the north edge's `v === 1` (`src/core/relief.test.ts`), covering three
  orientation conventions composed by hand across `relief.ts`, `texture.ts` and `Relief.tsx`.
- **The `osmMissing` spec exists** (`e2e/texture.spec.ts`) — one texture tile forced to 404, the upload
  still asserted, §4.1's tint asserted. It was dead scaffolding before, which reads as coverage that is not
  there, and it now guards I2's partial-miss path.

## The merge blocker nobody had seen

`e2e/canvas.spec.ts` "R returns to the home view" was **red on the branch head**, at
`diffRatio 0.054579166666666665` against `< 0.005`, and reproduced byte-identically at `f421584`. The final
review had not re-run Playwright — it relied on the ledger for `drag`, `texture` and `navigate` only — so a
plan-2b regression reached the merge gate unseen.

Cause: plan 2b gave the left button to `DragRegion` (`IsoCamera.tsx:37` binds only MIDDLE and RIGHT), so the
spec's "drag orbits" step panned the region and committed a new centre, while `r` resets the camera and not
the region. `docs/spec.md:164` already said "Right-drag orbits". Commit order settles it: the remap is
`1c413a4`, the last canvas.spec touch is `9c59fd9`, which is older. **The app was correct; the test's premise
was stale.** Fixed spec-side (`f14a0c3`) by orbiting with the button that orbits, plus an assertion after the
reset pinning that lat/lon did not change — the guard whose absence let this rot silently.

**Rot class worth designing against, not just this instance:** *a plan changed an input binding and only the
specs written for that plan were updated.* Swept for a second instance — `drag.spec.ts` and
`navigate.spec.ts` are the only other `page.mouse.down()` users and both are correct. No outbreak, but the
class is real and cheap to state in a plan's Global Constraints.

## Rulings made this session

1. **`minZoom={3}` shipped inside I1** rather than as a deferred minor — I1's own fix text names it and it is
   one prop. *Cost if wrong: one prop to revert.*
2. **The 6d item landed its spec instead of deleting `TileServer.osmMissing`.** The review left it either/or;
   I2 makes an all-miss throw, so "partial miss still tints" needed a guard. *Cost if wrong: one more E2E
   spec to maintain.*
3. **Review Minors 2–5 and 7–15 deferred**, the three "wrong — do not act on these" **closed, not deferred**
   (Leaflet `keyboard={false}` would worsen accessibility; the throttle's "poisoned chain" is unreachable;
   sharing `formatLatLon` with the specs would let them assert the implementation against itself).
4. **The canvas failure got its own fix dispatch, outside the one-fix-wave rule** — it is not a residual
   review finding, it is the branch failing its own merge gate, and CI runs E2E on both engines.
5. **The I3 ceiling was tightened from `< 1.0` to `< 0.8` region widths.** The re-reviewer's own caveat was
   that 1.0 cleared the named 8.8 km anomaly (1.10 widths) by only 10%. This one is now backed by evidence
   rather than argument: mutating `DRAG_PX` 120 → 200 fails at **0.884 widths**, which sits inside the
   (0.8, 1.0) band — the old ceiling would have passed that drag in silence. Measured drag is 0.530 widths,
   a 1.51× margin.

## Known and deferred — read before touching the texture lifecycle

- **The texture lifecycle is one state machine spread over four files** written by four agents: the dedupe
  key in `App.tsx`, the generation in `terrain.ts`, the null-swallowing in `texture.ts`, the render-vs-effect
  ordering in `Relief.tsx`. The final review found Minors 1–4 there and noted no per-task review could have —
  they only appear when the four are read together. **Consolidate before the next feature touches it.**
- Every spec on this branch asserts direction, presence or count. I3 and I4 were the same gap seen from two
  features. Worth a plan-level constraint: *one assertion pins a value, not just a sign.*
- "Loading map…" is implemented but unasserted — transient against local fixtures; pinning it needs an
  OSM-delay knob on `TileServer`.
- Selecting Map from inside the Relief tab can flash "map texture unavailable" for one frame. Unreachable on
  page load. Separating "never loaded" from "load failed" needs a fourth texture status.
- `set` still does not clamp `sizeKm`/`rotationDeg`. No unclamped writer exists for them today (the steppers
  clamp), so §3.4 holds — but a fourth writer would break it the way three did for the centre.
- `serializeSettings`'s `toFixed(6)` makes the URL round-trip narrower than `url.test.ts` implies.
- **Longitude wrapping is the deferred half of I1.** Regions crossing ±180° 404 today (`geo.ts:36`). Clamping
  was the merge-blocking fix; wrapping needs `parseSettings` to match.

## Findings from parallel investigations (not part of the merge)

- **The volume oracle cannot detect a broken bottom face.** `test/stl-utils.ts`'s `signedVolume` integrates
  about (0,0,0) and every bottom face lies in the y=0 plane *through* that point, contributing exactly zero.
  A missing, doubled or reverse-wound bottom is invisible to the geometry suite today. A second integration
  about a point below the base fixes it, agrees to 0.0e+0 everywhere, and is the only oracle that survives
  gridN 2000 where `isClosed`'s edge map cannot be built. **Routed into PR B.**
- **The build path is not the bottleneck** — `buildRelief` is 42 ms against a 200 ms budget. The standing
  candidate is one fan bottom per tile instead of per-cell bottom quads: correctness verified closed with
  exact volume at gridN 200/594/2000 and per cropped export tile, cutting triangles 1,533,580 → 830,284
  (−46%) at the default and 17.0 M → 9.1 M at the footprint cliff. Timings were **not** taken — the machine
  never got quiet enough, and a benchmark on a busy box is a wrong result, not a slow one.
- `SharedArrayBuffer` is out on evidence: no COOP/COEP headers, so `crossOriginIsolated` is false.
- **The app is worldwide by construction** (global Terrarium mosaic, latitude-adaptive zoom, unrestricted
  Nominatim; Leuven is only `DEFAULTS`). Three real edges: no longitude wrap, ±85° plus a 25 km box exceeds
  mercator, and **no sea-level clamp** — `quantise` uses the raster minimum, so coasts and islands print
  bathymetry as terraces.
- **The edge-smoothing postmortem is written** (`docs/research/2026-09-07-edge-smoothing-postmortem.md`, kept outside git).
  Root cause of the Python predecessor's failure: the smoothed curve drove the **walls** while the **tops**
  stayed on the raster grid, so nothing shared an edge — never closed, never manifold, in any version. Second
  cause: the strategy dropdown was viewer-only; the STL exporter had one algorithm behind a boolean, so the
  screen never matched the file. A re-port needs one outline polygon per plateau level, smoothed once, driving
  both the top triangulation and the wall extrusion. Chaikin only — dp-spline and bezier-fit overshoot by
  construction.

## Decided with Laurens, for later

- **Smoothing: both axes, separately controllable** — `Terraces on/off` + `Edge smooth` (plateau outlines) +
  `Surface round` (soft-step heightfield, which is what spec §7.1 step 5 actually describes). Recommended
  order: surface round first (a heightfield filter reusing `smooth.ts`, no contour geometry, no manifold
  risk), edge smooth second.
- **Belgium optimisation while staying worldwide**, ascending cost: a Nominatim `viewbox` bias *without*
  `bounded`; a region-aware elevation provider (DHMV / SPW 1 m LiDAR, endpoints unverified) behind the
  existing `TILE_URL` function shape with Terrarium as fallback; a sea-level clamp.
- **A compass needle, not N/E/S/W edge labels** — spec §6:161-163 forbids compass letters on a rotating
  raster, and edge labels inherit exactly that problem.
- **Preset view buttons (Top/N/E/S/W/Iso) before any Fusion-style ViewCube**, reusing the `r` camera-reset
  machinery already covered by `canvas.spec.ts`.
- **NL/EN i18n is blocked behind a `data-testid` sweep** — all 8 E2E specs select on visible text, so a
  language switcher breaks the whole suite at once.

## Machine notes

- `pnpm exec playwright test --project=chromium --workers=1 --output=<private dir> e2e/<name>.spec.ts`.
  **Never** `pnpm e2e -- …` — pnpm forwards the `--` and the whole suite runs.
- **A load-gate one-liner that parses `uptime` with an unquoted `$l` passes vacuously in zsh** — it does not
  word-split, so the parsed value is empty. One agent's gate "cleared" at load 19.8 this way. Use `${=var}`
  or an array, and echo the raw `uptime` beside the parsed value.
- The Playwright MCP browser is shared between sessions on this Mac; other sessions steer the same tab. Use a
  spec run or `.superpowers/pw-fallback.cjs`. Verify a suspected UI bug with a clean 40 s poll before
  reporting it.
- `.claude/worktrees` is now git-ignored (`930d335`) — agent worktrees were sitting untracked in the repo root.

## Next

Phase 6 (design approved, belongs to 2b): `vercel.json` copied from `Personal/gridplanner`; Vercel project
`relief` in team `lovos98s-projects`; domain `relief.laurensvos.be`; CNAME → `cname.vercel-dns.com` DNS-only
in Cloudflare (needs `op signin`); README with a render as hero; a fourth entry in the `projects` array of
`Personal/laurensvos.be/src/pages/index.astro`. **`favicon.ico` is missing (404 in the console)** — found
during the demo, fold it in.

Then **PR B (test gates)** and **PR A (centre coordinates)**, briefs written at
`.superpowers/sdd/2026-09-07-relief-gates/{prB,prA}-brief.md`.
