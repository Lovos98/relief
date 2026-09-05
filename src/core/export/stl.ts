/** Binary STL, little-endian, millimetres. Normals are recomputed from the winding. */
export function toStl(g: { positions: Float32Array; indices: Uint32Array }, name = 'relief'): ArrayBuffer {
  const triangles = g.indices.length / 3
  const buf = new ArrayBuffer(84 + triangles * 50)
  const view = new DataView(buf)
  new Uint8Array(buf, 0, 80).set(new TextEncoder().encode(name).slice(0, 80))   // bytes, not code units
  view.setUint32(80, triangles, true)
  let o = 84
  const p = g.positions
  for (let t = 0; t < g.indices.length; t += 3) {
    const a = g.indices[t]! * 3, b = g.indices[t + 1]! * 3, c = g.indices[t + 2]! * 3
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len
    view.setFloat32(o, nx, true); view.setFloat32(o + 4, ny, true); view.setFloat32(o + 8, nz, true)
    o += 12
    for (const i of [a, b, c]) { view.setFloat32(o, p[i]!, true); view.setFloat32(o + 4, p[i + 1]!, true); view.setFloat32(o + 8, p[i + 2]!, true); o += 12 }
    view.setUint16(o, 0, true); o += 2
  }
  return buf
}
