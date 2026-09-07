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

/** Every glob the coverage config resolves against the tree — the `include` list and the threshold globs. */
function configuredGlobs(): string[] {
  const thresholdGlobs = Object.keys(coverage?.thresholds ?? {}).filter((key) => !NOT_A_GLOB.has(key))
  return [...(coverage?.include ?? []), ...thresholdGlobs]
}

/**
 * Non-test sources only. Vitest excludes `*.test.ts` from coverage by default, so a glob matching
 * nothing but tests yields an empty coverage map just as a glob matching nothing at all does.
 */
function sourcesMatching(glob: string): string[] {
  return globSync(glob, { cwd: ROOT }).filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))
}

describe('coverage config', () => {
  // A threshold over an empty coverage map reports 100% and passes: istanbul's percentage of a zero
  // denominator is 100. So a typo'd key, a renamed folder or a narrowed `include` does not fail the
  // build — it silently switches that gate off while the config still reads like a gate.
  it('gates only on globs that match a real source file, so no threshold can pass on an empty set', () => {
    const globs = configuredGlobs()
    expect(globs.length).toBeGreaterThan(0) // the extraction above still finds the config's globs
    expect(globs.filter((glob) => sourcesMatching(glob).length === 0)).toEqual([])
  })
})
