import type { Page } from '@playwright/test'

/** Counters the page cannot see itself. Installed before any app script runs, read back with `readProbe`. */
export type Probe = {
  builds: number
  exports: number
  buffers: { created: number; deleted: number }
  textures: { uploads: number }
  breakNextBuild: boolean
}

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
 *    rebuilds is a number, not a belief. `texImage2D` on the same context counts texture uploads, so
 *    "the map texture reached the GPU" is a number too.
 */
export async function installProbe(page: Page): Promise<void> {
  // Playwright 1.63's addInitScript resolves to a Disposable; the contract here is Promise<void>.
  await page.addInitScript(() => {
    const probe: Probe = {
      builds: 0,
      exports: 0,
      buffers: { created: 0, deleted: 0 },
      textures: { uploads: 0 },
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
        // texImage2D is overloaded (9-arg pixel form and 6-arg source form); forward every argument
        // untouched so both reach the driver exactly as three.js sent them.
        const upload = ctx.texImage2D as (this: Ctx, ...args: unknown[]) => void
        ctx.texImage2D = function (this: Ctx, ...args: unknown[]) {
          probe.textures.uploads += 1
          return Reflect.apply(upload, this, args)
        } as unknown as typeof ctx.texImage2D
      }
      return ctx
    } as unknown as typeof HTMLCanvasElement.prototype.getContext
  })
}

export function readProbe(page: Page): Promise<Probe> {
  return page.evaluate(() => window.__relief)
}

export function breakNextBuild(page: Page): Promise<void> {
  return page.evaluate(() => {
    window.__relief.breakNextBuild = true
  })
}
