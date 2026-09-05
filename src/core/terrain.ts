/** Terrarium PNG encoding (Mapzen/AWS): h = R*256 + G + B/256 − 32768, metres. */
export function decodeTerrarium(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i++) {
    const o = i * 4
    out[i] = rgba[o]! * 256 + rgba[o + 1]! + rgba[o + 2]! / 256 - 32768
  }
  return out
}
