import { bench, describe } from 'vitest'
import { toStl } from '../src/core/export/stl'
import { buildRelief } from '../src/core/relief'
import type { Raster, ReliefParams } from '../src/core/types'

/** The A3 default grid (297 mm / 0.5 mm) over synthetic hills with ~18 plateaus — the UC6 case. */
function hills(n: number): Raster {
  const data = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[y * n + x] = 20 + 60 * Math.sin(x / 40) * Math.cos(y / 55) + 30 * Math.sin((x + y) / 90)
  return { data, width: n, height: n }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 0.5, smoothSigma: 1.5 }
const r = hills(594)
const g = buildRelief(r, P)

describe('594² — spec §5 UC6 budget is 200 ms for buildRelief', () => {
  bench('buildRelief', () => { buildRelief(r, P) })
  bench('toStl', () => { toStl(g) })
})
