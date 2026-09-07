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

/** The four metrics vitest gates on. A threshold missing any of them does not gate that metric. */
const METRICS = ['lines', 'statements', 'functions', 'branches'] as const

type CoverageConfig = {
  enabled?: boolean
  include?: string[]
  exclude?: string[]
  thresholds?: Record<string, unknown>
}

/** Read from the config rather than retyped here: a copy would drift from the thing it guards. */
const coverage = config.test?.coverage as CoverageConfig | undefined

/** The two glob surfaces of the coverage config, kept apart because they are matched against different sets. */
const includeGlobs = coverage?.include ?? []
const thresholdGlobs = Object.keys(coverage?.thresholds ?? {}).filter((key) => !NOT_A_GLOB.has(key))

const matching = (glob: string): string[] => globSync(glob, { cwd: ROOT })

/**
 * A bare directory path is the shape most people write in `exclude`, and vitest honours it — it
 * matches with picomatch `{ contains: true }`, so `'src/core'` swallows `src/core/a.ts`. `globSync`
 * returns only the directory itself, so the contents have to be pulled in explicitly.
 *
 * Does NOT reproduce `contains: true` in general: a bare `'core'` excludes `src/core/a.ts` in vitest
 * and is invisible here. Replicating that needs picomatch, which does not resolve under this pnpm
 * layout, and vendoring the semantics is the coupling to vitest internals declined elsewhere in this file.
 */
const expand = (glob: string): string[] => [...matching(glob), ...matching(`${glob}/**`)]

/**
 * Files that never reach the coverage map, derived from the config rather than assumed:
 *
 * - `test.include` is appended to `coverage.exclude` at runtime (`vitest/dist/chunks/coverage.*.js`,
 *   "Add hard-coded default coverage exclusions"), so vitest's own test globs decide this — not a
 *   hardcoded `*.test.ts`, which would disagree with the config the day someone renames to `*.spec.ts`.
 * - `setupFiles` is appended to the same list, and a setup file may live under a gated glob.
 * - `coverage.exclude` subtracts *after* `include` admits, so it can empty a glob on its own.
 *
 * The config files vitest also appends are not read: they sit at the repo root, so no `src/**`-shaped
 * glob can match one. That stops being true if a glob is ever rooted higher than `src/`.
 */
const notCovered = new Set(
  [...(config.test?.include ?? []), ...[config.test?.setupFiles ?? []].flat(), ...(coverage?.exclude ?? [])].flatMap(
    expand,
  ),
)

/**
 * Only files that can carry coverage — a glob matching nothing but these yields an empty coverage
 * map just as a glob matching nothing at all does.
 *
 * `*.d.ts` is excluded by vitest nowhere at all: it enters the map via `getUntestedFiles` and
 * transforms to zero statements, so a declaration-only glob would gate an empty map. Same vacuous
 * outcome as an unmatched glob, different mechanism.
 *
 * Errs strict on `.js`/`.mjs`, which `include` would admit: known, and no gap for this config, whose
 * globs cover TypeScript only.
 */
function sourcesMatching(glob: string): string[] {
  return matching(glob).filter((p) => /\.tsx?$/.test(p) && !/\.d\.ts$/.test(p) && !notCovered.has(p))
}

/**
 * Two routes to a threshold that gates nothing, and they are NOT the same chain:
 *
 * - `resolveGlobThresholds` coerces every non-number to `undefined`, and `checkThresholds` skips a
 *   glob whose four metrics are all undefined. That is `{}` and `{ lines: '100' }`.
 * - `{ lines: 0 }` takes a different route: `0` IS a number, so the glob is not skipped at all — the
 *   comparison `pct < 0` is simply never true. Same outcome, and the reason `> 0` is the check here
 *   rather than "is a number".
 *
 * `{ lines: 100 }` alone is a third case: valid, gating, and silently leaving the other three open.
 *
 * Two forms are valid vitest and rejected here anyway, both deliberate: the `{ 100: true }` shorthand,
 * and a NEGATIVE threshold, which vitest reads as a max-uncovered count rather than a percentage
 * (`coverage.DM_a_rWm.js:872`). This config spells out four positive percentages; a reader who wants
 * either form has to change this line, which is the point.
 */
function gatesEveryMetric(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const metrics = value as Record<string, unknown>
  return METRICS.every((m) => typeof metrics[m] === 'number' && (metrics[m] as number) > 0)
}

describe('coverage config', () => {
  // A threshold over an empty coverage map passes, so a typo'd key, a renamed folder or a narrowed
  // `include` switches that gate off while the config still reads like a gate. The mechanism is a
  // string comparison, not a percentage: `createCoverageMap({}).getCoverageSummary()` yields
  // `pct: "Unknown"` (istanbul-lib-coverage `blankSummary`), and `"Unknown" < threshold` is false.
  // (`percent(0, 0) → 100` is a different path — it needs a file actually in the map.) Same outcome
  // either way, which is why the guard checks for an empty *file set* rather than for a percentage.
  //
  // WHAT THIS GUARD CLAIMS, exactly: it fails when a glob in `include` or `thresholds` matches no
  // source file on disk, and when `exclude` removes them by a pattern `globSync` also matches.
  //
  // That is deliberately smaller than "complete within the coverage fields it reads". `globSync` and
  // picomatch-with-`{contains: true}` are different matchers, so that larger claim would have to hold
  // for every glob a person might write — and a bare `'core'` in `exclude` already breaks it (see
  // `expand`). The `['src/core']` hole was one instance; there is no basis for calling it the last.
  // Beyond the matcher, the boundary is not `coverage` at all:
  //   - `test.include` is appended to `coverage.exclude` at runtime, so widening it to `src/**/*.ts`
  //     empties every map. Same file, one key over. Read here only to derive `notCovered`, never checked.
  //   - `coverage.provider` and `reporter` change what reaches the map at all.
  //   - A CLI `--coverage.include=…` overrides the resolved config; this reads the static export.
  //   - The matchers genuinely disagree. `include` uses `pm.isMatch(absolute, glob, {contains: true})`,
  //     thresholds use bare `pm(glob)` against `relative(root, file)`, and `globSync` here is a third
  //     agreeing exactly with neither. Any claim of exhaustiveness would have to prove those three
  //     agree, and they do not.
  // Chasing those means coupling this file to vitest's undocumented internals, and a guard that
  // breaks on a patch bump is a guard someone deletes.
  it('as written in vite.config.ts, gates every glob it measures and measures every glob it gates', () => {
    // Measured, not assumed: `enabled: false` disarms nothing on either invocation this repo uses.
    // `--coverage` (CI, ci.yml) overrides the key — coverage is still collected, 741/741, and the
    // thresholds still gate. Without `--coverage` there is no gate to disarm. Kept because it is one
    // line and the key would bite if CI ever moved to config-driven enablement.
    expect(coverage?.enabled).not.toBe(false)

    // Both extractions above still find the config's globs, so neither assertion below is vacuous.
    expect(includeGlobs.length).toBeGreaterThan(0)
    expect(thresholdGlobs.length).toBeGreaterThan(0)

    expect(includeGlobs.filter((glob) => sourcesMatching(glob).length === 0)).toEqual([])

    // A threshold glob is matched against the coverage map, which `include` has already filtered —
    // never against the disk. So it must intersect what `include` admits, not merely match a file:
    // narrowing `include` while leaving a threshold key behind is what silently orphans a gate.
    const included = new Set(includeGlobs.flatMap(sourcesMatching))
    expect(thresholdGlobs.filter((glob) => !sourcesMatching(glob).some((f) => included.has(f)))).toEqual([])

    // The reverse, and the likelier mistake: adding a glob to `include` buys coverage output and no
    // gate. Exact string match, not intersection — an intersection would accept `include: ['src/**']`
    // against one `src/core/**` key while everything else under src/ is measured and ungated.
    // The cost: this REQUIRES key-for-key spelling between `include` and `thresholds`. Two idioms a
    // reasonable person writes fail here — global metrics plus one glob override, and the same file
    // set spelled differently (`src/{core,store,worker}/**`, or `src/core/**/*.ts` against a
    // `src/core/**` key). Both fail loudly, which is the right direction, but neither is a config bug.
    expect(includeGlobs.filter((glob) => !thresholdGlobs.includes(glob))).toEqual([])

    // Keys alone prove nothing: a threshold whose metrics vitest coerces away gates nothing at all.
    expect(thresholdGlobs.filter((glob) => !gatesEveryMetric(coverage?.thresholds?.[glob]))).toEqual([])
  })
})
