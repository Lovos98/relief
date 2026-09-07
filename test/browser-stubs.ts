import { vi } from 'vitest'

/**
 * The image half of the browser platform, which node does not have: `createImageBitmap` and
 * `OffscreenCanvas`. These are platform seams, not doubles of anything this project owns — the
 * code under test (`store/tiles.ts`, `store/texture.ts`) is the real function, unmodified.
 *
 * The stub composites for real: `drawImage` blits at the given offset and `getImageData` reads
 * the pixels back, so a mosaic test that asserts a colour at a seam is asserting the loader's
 * arithmetic and not the stub's.
 */

/** Raw-RGBA stand-in for a PNG: uint32 width, uint32 height, then `w * h` RGBA bytes.
 *  Real bytes in a real `Blob`, so `blob.size` — what `fetchTile` reports as `bytes` — is exact. */
export function fakePng(width: number, height: number, pixel: (x: number, y: number) => readonly [number, number, number, number]): ArrayBuffer {
  const buf = new Uint8Array(8 + width * height * 4)
  const view = new DataView(buf.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y)
      const o = 8 + (y * width + x) * 4
      buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = a
    }
  }
  return buf.buffer
}

/** The size `fakePng` produces, which is what `blob.size` reports. */
export const fakePngBytes = (width: number, height: number) => 8 + width * height * 4

type Bitmap = { width: number; height: number; data: Uint8ClampedArray }

/** `#rrggbb` → the four channel values `fillRect` writes. Only the form `PLAIN_TINT` uses. */
function parseHex(css: string): [number, number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css)
  if (!m) throw new Error(`browser-stubs: unsupported fillStyle ${css}`)
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16), 255]
}

class StubContext {
  fillStyle = '#000000'
  constructor(private readonly canvas: StubCanvas) {}

  fillRect(x: number, y: number, w: number, h: number): void {
    const px = parseHex(this.fillStyle)
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const o = ((y + j) * this.canvas.width + x + i) * 4
        this.canvas.data.set(px, o)
      }
    }
  }

  drawImage(bmp: Bitmap, dx: number, dy: number): void {
    for (let j = 0; j < bmp.height; j++) {
      const from = bmp.data.subarray(j * bmp.width * 4, (j + 1) * bmp.width * 4)
      this.canvas.data.set(from, ((dy + j) * this.canvas.width + dx) * 4)
    }
  }

  getImageData(x: number, y: number, w: number, h: number) {
    const out = new Uint8ClampedArray(w * h * 4)
    for (let j = 0; j < h; j++) {
      const start = ((y + j) * this.canvas.width + x) * 4
      out.set(this.canvas.data.subarray(start, start + w * 4), j * w * 4)
    }
    return { data: out, width: w, height: h }
  }
}

class StubCanvas {
  readonly data: Uint8ClampedArray
  private readonly ctx = new StubContext(this)
  constructor(readonly width: number, readonly height: number) {
    this.data = new Uint8ClampedArray(width * height * 4)
  }
  getContext(kind: string) {
    if (kind !== '2d') throw new Error(`browser-stubs: unsupported context ${kind}`)
    return this.ctx
  }
}

/** Installs both globals. Undo with `vi.unstubAllGlobals()` in `afterEach`. */
export function installImageStubs(): void {
  vi.stubGlobal('OffscreenCanvas', StubCanvas)
  vi.stubGlobal('createImageBitmap', async (blob: Blob): Promise<Bitmap> => {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const width = view.getUint32(0), height = view.getUint32(4)
    return { width, height, data: new Uint8ClampedArray(bytes.subarray(8)) }
  })
}
