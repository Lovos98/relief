import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..', 'src')

/** CLAUDE.md §4: `ui → store → worker → core`, plus `scene → store`. Files directly in `src/` (App, main) may import anything. */
const ALLOWED: Record<string, string[]> = {
  core: ['core'],
  worker: ['worker', 'core'],
  store: ['store', 'worker', 'core'],
  scene: ['scene', 'store', 'core'],
  ui: ['ui', 'store', 'core'],
}

/** `from '…'`, bare `import '…'`, `import('…')`, and the `new URL('…/x.worker.ts', import.meta.url)` worker form. */
const IMPORT = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]|new URL\(\s*['"]([^'"]+)['"]/g

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return walk(p)
    return /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) ? [p] : []
  })
}

/** The `src/` subfolder a path belongs to, or null for a file sitting directly in `src/`. */
function folderOf(absPath: string): string | null {
  const parts = relative(SRC, absPath).split(sep)
  return parts.length > 1 ? parts[0]! : null
}

describe('layering', () => {
  it('respects the dependency direction ui → store → worker → core', () => {
    const offenders = walk(SRC).flatMap((file) => {
      const from = folderOf(file)
      if (!from) return []
      const allowed = ALLOWED[from]!
      const src = readFileSync(file, 'utf8')
      return [...src.matchAll(IMPORT)]
        .map((m) => m[1] ?? m[2]!)
        .filter((spec) => spec.startsWith('.'))
        .map((spec) => folderOf(resolve(file, '..', spec)))
        .filter((to): to is string => to !== null && !allowed.includes(to))
        .map((to) => `${relative(SRC, file)} imports ${to}/`)
    })
    expect(offenders).toEqual([])
  })
})
