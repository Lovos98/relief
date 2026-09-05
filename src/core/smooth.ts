import type { Raster } from './types'

/** Separable Gaussian blur, edges clamped. sigma in cells; 0 copies. */
export function gaussianBlur(r: Raster, sigma: number): Raster {
  if (sigma <= 0) return { data: new Float32Array(r.data), width: r.width, height: r.height }
  const radius = Math.ceil(sigma * 3)
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let k = -radius; k <= radius; k++) { kernel[k + radius] = Math.exp(-(k * k) / (2 * sigma * sigma)); sum += kernel[k + radius]! }
  for (let k = 0; k < kernel.length; k++) kernel[k]! /= sum

  const { width, height } = r
  const tmp = new Float32Array(width * height)
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += kernel[k + radius]! * r.data[y * width + Math.min(Math.max(x + k, 0), width - 1)]!
    tmp[y * width + x] = acc
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let acc = 0
    for (let k = -radius; k <= radius; k++) acc += kernel[k + radius]! * tmp[Math.min(Math.max(y + k, 0), height - 1) * width + x]!
    out[y * width + x] = acc
  }
  return { data: out, width, height }
}
