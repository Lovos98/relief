import path from 'node:path'

const dir = (name: string) => path.resolve(import.meta.dirname, '..', 'fixtures', name)

/** The committed fixtures. Resolved from this file, not from `process.cwd()`: the tile server and
 *  the oracle both need the same directories whatever directory the runner was started in. */
export const FIXTURES = dir('terrarium')
export const OSM_FIXTURES = dir('osm')
export const NOMINATIM_FIXTURES = dir('nominatim')
