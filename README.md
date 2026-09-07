# Relief

Pick any square region on a map, get a 3D-printable stepped relief of it. Elevation,
geometry and STL export all happen in the browser — there is no backend.

![The Matterhorn at 8 × 8 km, quantised into 24 plateaus of 100 m](docs/hero.png)

## What it does

- **Choose a region** anywhere in the world: search a place, drag the square on the
  mini-map, or drag the 3D terrain itself.
- **See it stepped**, live, in an isometric view — textured with the map or plain, with
  contour lines, rebuilt as you change settings.
- **Configure the print**: step height, plate height, base, smoothing, footprint, and your
  printer's bed.
- **Download a closed STL**, split into tiles that fit the bed; more than one tile comes
  back as a zip.
- **Share the exact state** — every setting lives in the URL, so a link reproduces the model.

## How it works

1. Fetch Terrarium elevation tiles for the region and decode them
   (`h = R·256 + G + B/256 − 32768`).
2. Resample the mosaic onto the print grid, applying rotation. Cells are 0.5 mm.
3. Optionally smooth (Gaussian, σ in cells) — without it, quantised plateau edges fray.
4. Quantise: `plateau = floor((h − hMin) / stepM)`.
5. Build one closed column per cell, from the base plane to `baseMM + plateau × plateMM`.
   A side wall exists only where a neighbour's plateau differs, so neighbouring faces share
   whole edges. There is no boolean operation anywhere — the mesh is closed by construction.
6. Contours come from marching squares on the smoothed field. Display only; they are not
   exported.

Heavy work runs in a Web Worker, so the 3D view keeps orbiting while a region rebuilds.

## Running it

```bash
pnpm install
pnpm dev          # http://localhost:2100
pnpm test         # vitest
pnpm typecheck    # tsc --noEmit
pnpm lint         # eslint
pnpm build        # typecheck + vite build
pnpm e2e          # playwright, against committed fixture tiles
```

## Layout

```
src/core/     pure TypeScript — no React, three.js or DOM (enforced by a test)
src/worker/   handle.ts is pure; relief.worker.ts is the postMessage shell
src/store/    zustand; settings.ts mirrors the URL, terrain.ts owns fetch + geometry
src/scene/    React Three Fiber
src/ui/       panel, toolbar, overlay
```

Dependency direction is `ui → store → worker → core`, plus `scene → store`. `core` imports
nothing from the other folders, and components never talk to the worker directly.

## Data sources

| | |
| --- | --- |
| Elevation | [Terrarium tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data (~30 m) |
| Map tiles | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors |
| Search | [Nominatim](https://nominatim.org/) |

## Docs

- [`docs/spec.md`](docs/spec.md) — what the product does and why.
- [`CLAUDE.md`](CLAUDE.md) — how agents work on this repo.
