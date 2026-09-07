/** Timing, memory and table formatting. No project imports — this half is reusable as-is. */

export type Stat = {
  name: string
  runs: number
  medianMs: number
  p25Ms: number
  p75Ms: number
  minMs: number
  maxMs: number
  /** Largest `process.memoryUsage().arrayBuffers` growth observed across one timed run, in bytes. */
  peakBytes: number
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))]!

export function summarise(name: string, samples: number[], peakBytes: number): Stat {
  const s = [...samples].sort((a, b) => a - b)
  return {
    name, runs: s.length, peakBytes,
    medianMs: pct(s, 0.5), p25Ms: pct(s, 0.25), p75Ms: pct(s, 0.75), minMs: s[0]!, maxMs: s[s.length - 1]!,
  }
}

declare const gc: (() => void) | undefined

/** Full collection between runs so the arrayBuffers delta reflects this run's allocation, not the last one's. */
function collect() {
  if (typeof gc === 'function') { gc(); gc() }
}

/**
 * `warmup` discarded runs, then `runs` timed ones. Peak is the growth of V8's external
 * `arrayBuffers` accounting across the call — for this pipeline that is the number that matters,
 * because every stage's cost is dominated by typed arrays, not by the JS heap.
 */
export function measure<T>(name: string, fn: () => T, runs = 7, warmup = 2): { stat: Stat; last: T } {
  const samples: number[] = []
  let peak = 0
  let last: T | undefined
  for (let i = 0; i < runs + warmup; i++) {
    collect()
    const before = process.memoryUsage().arrayBuffers
    const t0 = performance.now()
    last = fn()
    const t1 = performance.now()
    const after = process.memoryUsage().arrayBuffers
    if (i >= warmup) { samples.push(t1 - t0); peak = Math.max(peak, after - before) }
  }
  return { stat: summarise(name, samples, peak), last: last as T }
}

/**
 * Round-robin over the cases: sample 1 of A, sample 1 of B, sample 2 of A, … Every case then sees the
 * same load profile, which matters on a machine whose load average moves by 30 during a run. Comparing
 * two blocks measured minutes apart is the mistake this avoids.
 */
export function measureMany<T>(cases: { name: string; fn: () => T }[], runs = 7, warmup = 2): { stat: Stat; last: T }[] {
  const samples = cases.map<number[]>(() => [])
  const peaks = cases.map(() => 0)
  const lasts = new Array<T>(cases.length)
  for (let i = 0; i < runs + warmup; i++) {
    for (let c = 0; c < cases.length; c++) {
      collect()
      const before = process.memoryUsage().arrayBuffers
      const t0 = performance.now()
      lasts[c] = cases[c]!.fn()
      const t1 = performance.now()
      const after = process.memoryUsage().arrayBuffers
      if (i >= warmup) { samples[c]!.push(t1 - t0); peaks[c] = Math.max(peaks[c]!, after - before) }
    }
  }
  return cases.map((c, i) => ({ stat: summarise(c.name, samples[i]!, peaks[i]!), last: lasts[i]! }))
}

export async function measureAsync<T>(name: string, fn: () => Promise<T>, runs = 5, warmup = 1): Promise<{ stat: Stat; last: T }> {
  const samples: number[] = []
  let peak = 0
  let last: T | undefined
  for (let i = 0; i < runs + warmup; i++) {
    collect()
    const before = process.memoryUsage().arrayBuffers
    const t0 = performance.now()
    last = await fn()
    const t1 = performance.now()
    const after = process.memoryUsage().arrayBuffers
    if (i >= warmup) { samples.push(t1 - t0); peak = Math.max(peak, after - before) }
  }
  return { stat: summarise(name, samples, peak), last: last as T }
}

export const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
export const ms = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))

/** Median with the p25–p75 band, the shape the report tables use. */
export const spread = (s: Stat) => `${ms(s.medianMs)} (${ms(s.p25Ms)}–${ms(s.p75Ms)}, n=${s.runs})`

export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)))
  const line = (cells: string[]) => `| ${cells.map((c, i) => (c ?? '').padEnd(widths[i]!)).join(' | ')} |`
  return [line(headers), `|${widths.map((w) => '-'.repeat(w + 2)).join('|')}|`, ...rows.map(line)].join('\n')
}
