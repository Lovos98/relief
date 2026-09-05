import { PNG } from 'pngjs'

export type Png = { width: number; height: number; data: Uint8Array }

export function decodePng(buf: Buffer): Png {
  const png = PNG.sync.read(buf)
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) }
}

/** Fraction of pixels further than `tolerance` (sum of absolute RGB differences) from the background — App.tsx paints #161616. */
export function nonBackgroundRatio(png: Png, bg: [number, number, number] = [22, 22, 22], tolerance = 30): number {
  let n = 0
  const total = png.width * png.height
  for (let i = 0; i < total; i++) {
    const o = i * 4
    const d = Math.abs(png.data[o]! - bg[0]) + Math.abs(png.data[o + 1]! - bg[1]) + Math.abs(png.data[o + 2]! - bg[2])
    if (d > tolerance) n += 1
  }
  return n / total
}

/** Fraction of pixels whose RGB differ by more than `tolerance` between two same-size frames. */
export function diffRatio(a: Png, b: Png, tolerance = 30): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`diffRatio: ${a.width}×${a.height} vs ${b.width}×${b.height}`)
  let n = 0
  const total = a.width * a.height
  for (let i = 0; i < total; i++) {
    const o = i * 4
    const d = Math.abs(a.data[o]! - b.data[o]!) + Math.abs(a.data[o + 1]! - b.data[o + 1]!) + Math.abs(a.data[o + 2]! - b.data[o + 2]!)
    if (d > tolerance) n += 1
  }
  return n / total
}
