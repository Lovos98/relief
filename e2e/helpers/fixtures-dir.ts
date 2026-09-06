import path from 'node:path'

/** The committed Terrarium fixtures. Resolved from this file, not from `process.cwd()`: the tile server and
 *  the oracle both need the same directory whatever directory the runner was started in. */
export const FIXTURES = path.resolve(import.meta.dirname, '..', 'fixtures', 'terrarium')
