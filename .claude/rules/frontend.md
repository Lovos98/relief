---
paths:
  - "src/ui/**"
  - "src/scene/**"
  - "src/store/**"
  - "src/App.tsx"
---

# Frontend Rules

## Layering

- Dependency direction is `ui → store → worker → core`, plus `scene → store`.
- Components read zustand stores. They never import `src/worker/`. Pure helpers from `src/core/` (`derive`, `regionCorners`, `tilePlan`) may be imported — CLAUDE.md §4 and `test/architecture.test.ts` allow `ui → core` and `scene → core`.
- `src/core/` imports nothing from the other folders — no React, no three, no zustand, no `window`, no `document`, no `fetch`. The architecture test enforces this.
- `src/worker/relief.worker.ts` holds no logic. It is a `postMessage` shell around `handle()` in `src/worker/handle.ts`.

## State

- **The URL is the settings store.** `store/settings.ts` hydrates from the query string on load and writes back debounced on every change. No localStorage, no save button.
- Every value read from the URL is parsed, validated and clamped before it reaches the store. A hand-edited link never throws and never reaches geometry code raw.
- `store/terrain.ts` owns the fetch pipeline and the geometry state. Components read it; they never start a fetch themselves.
- Derived values (plateau count, total height, scale, tile plan, volume, weight) are computed from the stores, never stored as a second copy that can drift.
- A rebuild never blocks the canvas. Loading is a thin top progress bar over a dimmed previous relief; the old geometry stays until the new one lands.

## UX rules

- **View settings never change the export.** Texture, contours and cut lines are display-only, and the panel says so.
- **Derived values are grey and never editable.**
- **Units live inside the control**: `10 m`, `5 mm`, `1 : 25000` as a suffix, not as a separate label.
- **Attribution is not optional.** "© OpenStreetMap contributors" is visible on the mini-map, and the Nominatim attribution sits next to search results. No setting hides either.
- **Keyboard-fast input**: deterministic tab order, Enter commits, steppers take arrow keys, `R` resets the view.
- **Colour is never the only signal**: icons and text reinforce status.
- **Partial data is a state, not an error.** "partial data: N tiles missing" with a retry, previous relief still on screen.

## Tailwind

- Use semantic colour tokens over raw `gray-500`-style values, so the dark viewport and the panel stay in one system.
- The app is dark-first. A component that only reads correctly on white is a bug.
- Desktop ≥ 1024 px first. Below that the panel stacks under the viewport: nothing hidden, nothing redesigned.

## Components

- Prefer composition over props bloat.
- Lift state only when needed; favor co-location.
- One concern per file; large files (> 400 lines) are a signal to split.
- No component unit tests. UI is verified by Playwright E2E and the Playwright MCP golden path (`verify-ui-changes` skill) — spec §8 makes the E2E run the UI test, and Vitest runs in a node environment collecting `.test.ts` only. A component that wants a unit test is holding logic that belongs in `src/core/` or `src/store/`.
- **Component-exists check BEFORE building any UI control.** Before writing a new
  control, dialog, list, or any reusable-looking piece of UI: grep `src/ui/` for an
  existing component that covers it. Found one → use it, extending only if needed.
  Found none but the same naked element pattern already exists at 2+ call sites →
  build the shared component and use it; report the other call sites as migration
  candidates, do not migrate them in the same pass. This is ponytail rung 2 made
  mandatory for UI work; every subagent dispatch that builds UI must carry this
  instruction. `Stepper`, `Segmented` and `Toggle` already exist — a fourth
  one-off numeric input is the failure mode this rule prevents.
- **A segmented icon control is not a labelled radio list.** They are different
  patterns for the check above: finding one is not finding the other, and one
  shared component covering both would be a config object with two layouts in it.

## React Three Fiber

- Scene components read stores and render. Geometry is built in the worker and arrives as typed arrays; a scene component never computes a mesh.
- Reuse buffers. Allocating a new `Float32Array` per frame is the R3F beginner bug that shows up as GC stutter while orbiting.
- Dispose geometries and materials you create imperatively. R3F disposes what it made; it does not dispose what you made behind its back.
- Keep the render loop free of React state writes. A `setState` per frame re-renders the tree 60 times a second.

## Logging

- **No raw `console.*` in production code**, with one exception: a `console.error`
  in an error boundary or a caught fetch failure, where the user already sees the
  failure and the console line is the only diagnostic. Everything else — progress,
  timings, "got here" — comes out before commit.
- Never log a full raster, a full typed array, or a whole geometry. Log its length.
