import { globSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import config from '../vite.config'

const ROOT = join(__dirname, '..')

/**
 * The keys of `coverage.thresholds` that are metric names or flags rather than globs. Mirrors the
 * skip list in vitest's own `resolveThresholds` (`vitest/dist/chunks/coverage.*.js`): every other
 * key is treated as a glob and matched with picomatch against the path relative to the config root.
 */
const NOT_A_GLOB = new Set(['perFile', 'autoUpdate', '100', 'lines', 'statements', 'functions', 'branches'])

type CoverageConfig = { include?: string[]; thresholds?: Record<string, unknown> }

/** Read from the config rather than retyped here: a copy would drift from the thing it guards. */
const coverage = config.test?.coverage as CoverageConfig | undefined

/** The two glob surfaces of the coverage config, kept apart because they are matched against different sets. */
const includeGlobs = coverage?.include ?? []
const thresholdGlobs = Object.keys(coverage?.thresholds ?? {}).filter((key) => !NOT_A_GLOB.has(key))

/**
 * Only files that can carry coverage, for two different reasons — a glob matching nothing but these
 * yields an empty coverage map just as a glob matching nothing at all does.
 *
 * `*.test.ts`: vitest's default `coverage.exclude` is `[]`; test files are excluded because
 * `test.include` is appended to it at runtime (`vitest/dist/chunks/coverage.*.js`, "Add hard-coded
 * default coverage exclusions"), so they never reach the map.
 *
 * `*.d.ts`: excluded by vitest nowhere at all. It enters the map via `getUntestedFiles` and
 * transforms to zero statements, so a declaration-only glob would gate an empty map — same vacuous
 * outcome, different mechanism.
 *
 * Errs strict on `.js`/`.mjs`, which `include` would admit: known, and no gap for this config, whose
 * globs cover TypeScript only.
 */
function sourcesMatching(glob: string): string[] {
  return globSync(glob, { cwd: ROOT }).filter(
    (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && !/\.d\.ts$/.test(p),
  )
}

describe('coverage config', () => {
  // A threshold over an empty coverage map reports 100% and passes: istanbul's percentage of a zero
  // denominator is 100. So a typo'd key, a renamed folder or a narrowed `include` does not fail the
  // build — it silently switches that gate off while the config still reads like a gate.
  it('gates only on globs that match a real source file, so no threshold can pass on an empty set', () => {
    // Both extractions above still find the config's globs, so neither assertion below is vacuous.
    expect(includeGlobs.length).toBeGreaterThan(0)
    expect(thresholdGlobs.length).toBeGreaterThan(0)

    expect(includeGlobs.filter((glob) => sourcesMatching(glob).length === 0)).toEqual([])

    // A threshold glob is matched against the coverage map, which `include` has already filtered —
    // never against the disk. So it must intersect what `include` admits, not merely match a file:
    // narrowing `include` while leaving a threshold key behind is what silently orphans a gate.
    const included = new Set(includeGlobs.flatMap(sourcesMatching))
    expect(thresholdGlobs.filter((glob) => !sourcesMatching(glob).some((f) => included.has(f)))).toEqual([])
  })
})
