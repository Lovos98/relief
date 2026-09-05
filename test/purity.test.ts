import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'core')
const BANNED = [/from ['"]react/, /from ['"]three/, /from ['"]zustand/, /from ['"]leaflet/, /\bwindow\b/, /\bdocument\b/]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : []
  })
}

describe('src/core stays pure', () => {
  it('imports no UI, 3D or browser globals', () => {
    const offenders = walk(ROOT).flatMap((file) => {
      const src = readFileSync(file, 'utf8')
      return BANNED.filter((re) => re.test(src)).map((re) => `${file}: ${re}`)
    })
    expect(offenders).toEqual([])
  })
})
