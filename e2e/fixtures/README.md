# E2E fixture tiles

Real Terrarium elevation tiles, downloaded once by `download.mjs` and committed, so the E2E run never
depends on AWS being up (CLAUDE.md §14, spec §8). Playwright's request router serves them in place of
`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` — see `e2e/helpers/tiles.ts`.

Set: zoom 12, x 2100–2102, y 1370–1374 (15 tiles, 3 × 5) around Leuven (50.883073 N, 4.701060 E).
Covers the default 8 km region and the 9 km, 12 km, 50.95 N and 51.0 N variants the specs use. A tile
outside the set answers 404, which the app treats as a missing tile (spec §4.4) — the 25 km clamp
case runs partial on purpose.

Source: Mapzen / AWS Open Data "Terrain Tiles", https://registry.opendata.aws/terrain-tiles/.
Attribution per the registry: the tiles are derived from public-domain and openly licensed sources
(SRTM, EU-DEM, GMTED, ETOPO1 and others); see the registry page for the full list.
Encoding: `h = R·256 + G + B/256 − 32768` metres.

To widen the set, extend `XS`/`YS` in `download.mjs` and re-run `node e2e/fixtures/download.mjs`.
Never synthesise a tile.
