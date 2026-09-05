import type { Mosaic, Raster } from './types'

export function assembleMosaic(
  tiles: Map<string, Float32Array>,
  range: { x0: number; y0: number; x1: number; y1: number },
  z: number,
  tileSize = 256,
): { mosaic: Mosaic; missing: number } {
  const cols = range.x1 - range.x0 + 1
  const rows = range.y1 - range.y0 + 1
  const width = cols * tileSize
  const height = rows * tileSize
  const data = new Float32Array(width * height)
  let missing = 0
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const t = tiles.get(`${range.x0 + tx}/${range.y0 + ty}`)
      if (!t) { missing++; continue }
      for (let y = 0; y < tileSize; y++) {
        data.set(t.subarray(y * tileSize, (y + 1) * tileSize), (ty * tileSize + y) * width + tx * tileSize)
      }
    }
  }
  return { mosaic: { data, width, height, x0: range.x0, y0: range.y0, z }, missing }
}

export function sampleBilinear(r: Raster, px: number, py: number): number {
  const x = Math.min(Math.max(px, 0), r.width - 1)
  const y = Math.min(Math.max(py, 0), r.height - 1)
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const x1 = Math.min(x0 + 1, r.width - 1), y1 = Math.min(y0 + 1, r.height - 1)
  const fx = x - x0, fy = y - y0
  const at = (i: number, j: number) => r.data[j * r.width + i]!
  const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx
  const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx
  return top * (1 - fy) + bottom * fy
}
