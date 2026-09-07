import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakePng, fakePngBytes, installImageStubs } from '../../test/browser-stubs'
import { fetchTile, TILE_URL } from './tiles'

/** Terrarium is `h = R*256 + G + B/256 − 32768`, so `R = 128, B = 0` puts the height in G alone:
 *  this 2 × 2 tile decodes to exactly [100, 101, 110, 111] metres. */
const TILE = fakePng(2, 2, (x, y) => [128, 100 + x + 10 * y, 0, 255])
const TILE_BYTES = fakePngBytes(2, 2) // 8 header + 2*2*4 pixels = 24

/** Every fetch that happened, in order — the retry policy is a promise about the network,
 *  so the number of requests is part of the observable outcome, not an internal detail. */
function stubFetch(reply: (attempt: number) => Response): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url)
    return Promise.resolve(reply(urls.length - 1))
  })
  return urls
}

const png = () => new Response(TILE, { status: 200 })

describe('[§4.4] fetchTile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('builds the documented Terrarium URL', () => {
    expect(TILE_URL(12, 2101, 1373)).toBe('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2101/1373.png')
  })

  it('decodes the PNG to metres and reports the transferred bytes', async () => {
    installImageStubs()
    const urls = stubFetch(png)
    const t = await fetchTile(12, 2101, 1373)
    expect(Array.from(t.data!)).toEqual([100, 101, 110, 111])
    expect(t.bytes).toBe(TILE_BYTES)
    expect(urls).toEqual([TILE_URL(12, 2101, 1373)])
  })

  /** Sea and everything outside coverage answer 404. That is partial data, not a failure:
   *  it must resolve to a hole and it must not spend two retries discovering the same 404. */
  it('turns a 404 into a hole without retrying', async () => {
    installImageStubs()
    const urls = stubFetch(() => new Response('', { status: 404 }))
    await expect(fetchTile(12, 2101, 1373)).resolves.toEqual({ data: null, bytes: 0 })
    expect(urls).toHaveLength(1)
  })

  it('retries twice with backoff and then throws the status', async () => {
    vi.useFakeTimers()
    installImageStubs()
    const urls = stubFetch(() => new Response('', { status: 500 }))
    const p = fetchTile(12, 2101, 1373)
    const settled = expect(p).rejects.toThrow('500')
    await vi.runAllTimersAsync()
    await settled
    expect(urls).toHaveLength(3)
  })

  /** The retry is only worth its two waits if it can actually recover: the third attempt's
   *  tile is the one that comes back, decoded, from a call that started on a 500. */
  it('recovers when a later attempt succeeds', async () => {
    vi.useFakeTimers()
    installImageStubs()
    const urls = stubFetch((n) => (n < 2 ? new Response('', { status: 503 }) : png()))
    const p = fetchTile(12, 2101, 1373)
    await vi.runAllTimersAsync()
    const t = await p
    expect(Array.from(t.data!)).toEqual([100, 101, 110, 111])
    expect(urls).toHaveLength(3)
  })

  /** A network-level rejection never reaches `res.status`; it lands in the same catch. */
  it('retries a rejected fetch and rethrows the original error', async () => {
    vi.useFakeTimers()
    installImageStubs()
    const urls: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url)
      return Promise.reject(new Error('offline'))
    })
    const p = fetchTile(12, 2101, 1373)
    const settled = expect(p).rejects.toThrow('offline')
    await vi.runAllTimersAsync()
    await settled
    expect(urls).toHaveLength(3)
  })
})
