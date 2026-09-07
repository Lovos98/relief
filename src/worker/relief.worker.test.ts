import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkerRequest } from './handle'

/**
 * The shell holds no logic — `handle()` is unit-tested directly in `handle.test.ts`. What is only
 * true of this file is the wiring: that importing it assigns `self.onmessage`, that the reply and
 * every progress message carry the request's own id, and that the reply's buffers go out in the
 * transfer list rather than being copied.
 *
 * Per `.claude/rules/testing.md`, firing the handler by hand pins the TARGET and never the firing:
 * whether a real `Worker` delivers a message here is the E2E tier's claim, not this file's.
 */

const raster = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

type Posted = { msg: { type: string; id: number; [k: string]: unknown }; transfer?: ArrayBuffer[] }

/** `self` is a platform global node does not have. Installing it before the import is the only way
 *  in — the module assigns to it at load. */
async function loadShell() {
  const posted: Posted[] = []
  const stub = {
    onmessage: null as ((e: { data: WorkerRequest }) => void) | null,
    postMessage: (msg: Posted['msg'], transfer?: ArrayBuffer[]) => { posted.push({ msg, transfer }) },
  }
  vi.stubGlobal('self', stub)
  vi.resetModules()
  await import('./relief.worker')
  return { posted, stub }
}

describe('relief.worker shell', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('wires onmessage on import and answers a build with the geometry and its buffers', async () => {
    const { posted, stub } = await loadShell()
    expect(stub.onmessage).toBeTypeOf('function')

    stub.onmessage!({ data: { type: 'build', id: 7, raster, params } })

    expect(posted).toHaveLength(1)
    const { msg, transfer } = posted[0]!
    expect(msg.type).toBe('built')
    expect(msg.id).toBe(7)
    const g = msg.geometry as { plateauCount: number; positions: Float32Array; indices: Uint32Array; uvs: Float32Array; contours: Float32Array }
    expect(g.plateauCount).toBe(4)
    /** Zero-copy, not a clone: the four buffers the reply owns are handed over by identity.
     *  Per element with `toBe` — `toEqual` compares ArrayBuffers by content, so same-byte copies
     *  would pass it, and being the same object is what makes a transfer a transfer. */
    expect(transfer).toHaveLength(4)
    expect(transfer![0]).toBe(g.positions.buffer)
    expect(transfer![1]).toBe(g.indices.buffer)
    expect(transfer![2]).toBe(g.uvs.buffer)
    expect(transfer![3]).toBe(g.contours.buffer)
  })

  it('[§5 UC9] streams progress keyed by the request id before the exported reply', async () => {
    const { posted, stub } = await loadShell()
    const r = { data: new Float32Array(16), width: 4, height: 4 }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) r.data[y * 4 + x] = 10 * x + 40 * (3 - y)

    stub.onmessage!({ data: { type: 'export', id: 42, raster: r, params, name: 'leuven', plan: { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 } } })

    /** Four tiles, so four progress messages and then the file — all under the id 42, because a
     *  progress message with the wrong id updates somebody else's export bar or nobody's. */
    expect(posted.map((p) => [p.msg.type, p.msg.id, p.msg.done, p.msg.total])).toEqual([
      ['progress', 42, 1, 4],
      ['progress', 42, 2, 4],
      ['progress', 42, 3, 4],
      ['progress', 42, 4, 4],
      ['exported', 42, undefined, undefined],
    ])
    expect(posted[0]!.transfer).toBeUndefined()
    const last = posted[4]!
    expect(last.msg.filename).toBe('leuven.zip')
    expect(last.transfer).toHaveLength(1)
    expect(last.transfer![0]).toBe(last.msg.file)
  })

  /** Two requests in a row keep their own ids: a shell that captured the first would answer the
   *  second under the wrong one and the client would drop the reply as unknown. */
  it('answers each request under its own id', async () => {
    const { posted, stub } = await loadShell()
    stub.onmessage!({ data: { type: 'build', id: 1, raster, params } })
    stub.onmessage!({ data: { type: 'build', id: 2, raster, params: { ...params, stepM: 20 } } })
    expect(posted.map((p) => p.msg.id)).toEqual([1, 2])
  })
})
