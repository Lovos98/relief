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

## OSM raster tiles — `osm/`

Real map tiles, downloaded once by `download-osm.mjs` and committed, so the texture specs never depend
on the OSM tile servers (CLAUDE.md §14). The router serves them in place of
`https://tile.openstreetmap.org/{z}/{x}/{y}.png`.

Set: zoom 13, x 4201–4204, y 2744–2748 (20 tiles, 4 × 5, ≈ 516 KB). That is exactly what the texture
pipeline asks for at the default region (50.883073 N, 4.701060 E, 8 km): `textureZoom` picks the
deepest zoom whose 45° fetch box needs ≤ 36 tiles, and `loadMosaic` fetches that box. The script
reproduces both formulas inline — it is plain `.mjs` and cannot import the TypeScript in
`src/core/geo.ts` and `src/core/texture.ts`, so keep it in step with them. A tile outside the set
answers 404, which the loader paints with the plain tint (spec §4.4).

© OpenStreetMap contributors, tiles under the Open Database Licence (ODbL), fetched once under the
OSM tile usage policy (identifying User-Agent, 250 ms apart, no bulk downloading).

To widen the set, change `REGION` in `download-osm.mjs` and re-run `node e2e/fixtures/download-osm.mjs`.
Never synthesise a tile.

## Nominatim responses — `nominatim/`

Real search responses, downloaded once by `download-nominatim.mjs` and committed. The router serves
`nominatim/<slug>.json` for `https://nominatim.openstreetmap.org/search?q=…`, where
`slug = q.trim().toLowerCase()`; an unknown slug answers 404.

Set: `leuven`, `rotselaar`, `tremelo` — the raw bodies of
`search?q=<q>&format=json&limit=5`, two results each. Rotselaar (50.9515 N, 4.7094 E) and Tremelo
(50.9919 N, 4.7041 E) sit inside the Terrarium set's coverage above, so a spec can search for one and
then load its region from committed elevation tiles.

Data © OpenStreetMap contributors, under the Open Database Licence (ODbL), fetched once under the
Nominatim usage policy (identifying User-Agent, at most one request per second).

To widen the set, add to `QUERIES` in `download-nominatim.mjs` and re-run
`node e2e/fixtures/download-nominatim.mjs`. Never synthesise a response — and never hand-edit a
downloaded one.
