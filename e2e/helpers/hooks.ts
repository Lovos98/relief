import type { Page } from '@playwright/test'
import { PLAIN_TINT } from '../../src/core/texture'

/** Counters the page cannot see itself. Installed before any app script runs, read back with `readProbe`. */
export type Probe = {
  builds: number
  exports: number
  buffers: { created: number; deleted: number }
  textures: {
    uploads: number
    subUploads: number
    /** The largest pixel buffer uploaded so far — the map mosaic — and how many of its texels carry `PLAIN_TINT`. */
    tint: { texels: number; matches: number }
  }
  breakNextBuild: boolean
}

/** `#d9d4c3` as the three bytes the resampled mosaic actually carries. */
const TINT: [number, number, number] = [1, 3, 5].map((i) => Number.parseInt(PLAIN_TINT.slice(i, i + 2), 16)) as [number, number, number]

declare global {
  interface Window {
    __relief: Probe
  }
}

/**
 * Two observation points, both on prototypes so the app code is untouched (handoff item 18 mandates the
 * postMessage hook; the GL hook is the same idea for item 11):
 *  - `Worker.prototype.postMessage` counts `build` and `export` messages. With `breakNextBuild` set it hands
 *    the worker an empty raster once, so `quantise` throws inside the real worker (item 9).
 *  - WebGL `createBuffer`/`deleteBuffer` on the canvas context count GPU buffers, so disposal across
 *    rebuilds is a number, not a belief.
 *  - Texture uploads are counted on the same context: `uploads` sums `texImage2D` and `texStorage2D`,
 *    `subUploads` counts `texSubImage2D`. Three needs all three entry points — a `DataTexture` goes up
 *    as `texStorage2D` + `texSubImage2D` (r182 sets `useTexStorage` for everything but video), while
 *    `texImage2D` alone catches only the renderer's 1×1 placeholders, seven of them at construction.
 *    Both counters are therefore non-zero on a bare page load: a spec asserts a DELTA across a load or
 *    across the map/plain toggle, never `> 0`.
 *  - The same `texSubImage2D` hook scans the pixel buffer for §4.1's missing-tile tint. The store is not
 *    reachable from the page, so the bytes on their way to the GPU are the only place a spec can see
 *    whether a 404'd texture tile came out tinted or came out as something else entirely.
 */
export async function installProbe(page: Page): Promise<void> {
  // Playwright 1.63's addInitScript resolves to a Disposable; the contract here is Promise<void>.
  await page.addInitScript((tint: [number, number, number]) => {
    const probe: Probe = {
      builds: 0,
      exports: 0,
      buffers: { created: 0, deleted: 0 },
      textures: { uploads: 0, subUploads: 0, tint: { texels: 0, matches: 0 } },
      breakNextBuild: false,
    }
    window.__relief = probe

    type Msg = { type?: string; raster?: unknown }
    const post = Worker.prototype.postMessage as unknown as (
      this: Worker,
      msg: unknown,
      ...rest: unknown[]
    ) => void
    Worker.prototype.postMessage = function (this: Worker, msg: unknown, ...rest: unknown[]) {
      let out = msg
      const m = msg as Msg | null
      if (m && m.type === 'build') {
        probe.builds += 1
        if (probe.breakNextBuild) {
          probe.breakNextBuild = false
          out = { ...m, raster: { data: new Float32Array(0), width: 0, height: 0 } }
        }
      }
      if (m && m.type === 'export') probe.exports += 1
      return post.call(this, out, ...rest)
    } as unknown as typeof Worker.prototype.postMessage

    type Ctx = WebGLRenderingContext & { __probed?: boolean }
    const getContext = HTMLCanvasElement.prototype.getContext as unknown as (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) => unknown
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      const ctx = getContext.call(this, type, ...rest) as Ctx | null
      if (ctx && type.startsWith('webgl') && !ctx.__probed) {
        ctx.__probed = true
        const create = ctx.createBuffer.bind(ctx)
        const del = ctx.deleteBuffer.bind(ctx)
        ctx.createBuffer = () => {
          probe.buffers.created += 1
          return create()
        }
        ctx.deleteBuffer = (b) => {
          probe.buffers.deleted += 1
          del(b)
        }
        // Every tex* entry point is overloaded (9-arg pixel form, 6-arg source form, …); forward the
        // arguments untouched so each reaches the driver exactly as three sent it. `texStorage2D` is
        // WebGL2-only, so a method that is not there is skipped rather than replaced with a stub.
        const gl = ctx as unknown as Record<string, ((...args: unknown[]) => unknown) | undefined>
        const count = (name: string, bump: (args: unknown[]) => void) => {
          const orig = gl[name]
          if (typeof orig !== 'function') return
          gl[name] = function (this: Ctx, ...args: unknown[]) {
            bump(args)
            return Reflect.apply(orig, this, args)
          }
        }
        count('texImage2D', () => (probe.textures.uploads += 1))
        count('texStorage2D', () => (probe.textures.uploads += 1))
        count('texSubImage2D', (args) => {
          probe.textures.subUploads += 1
          // The mosaic goes up through the WebGL2 texStorage path as one full-size call: the 9-argument
          // pixel form, width and height at 4 and 5, the buffer at 8. Every other texture on this page is
          // a placeholder or a label, so "the largest buffer seen" is the mosaic; `>=` keeps the newest of
          // that size, which is the one a spec just triggered.
          const w = args[4], h = args[5], px = args[8]
          if (typeof w !== 'number' || typeof h !== 'number' || !ArrayBuffer.isView(px)) return
          const d = px as unknown as Uint8ClampedArray
          if (d.length !== w * h * 4 || w * h < probe.textures.tint.texels) return
          let matches = 0
          for (let i = 0; i < d.length; i += 4) if (d[i] === tint[0] && d[i + 1] === tint[1] && d[i + 2] === tint[2]) matches += 1
          probe.textures.tint = { texels: w * h, matches }
        })
      }
      return ctx
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  }, TINT)
}

export function readProbe(page: Page): Promise<Probe> {
  return page.evaluate(() => window.__relief)
}

export function breakNextBuild(page: Page): Promise<void> {
  return page.evaluate(() => {
    window.__relief.breakNextBuild = true
  })
}
