/** Test-only geometry checks. Positions are unshared per face, so edges are matched by rounded coordinates. */
export function triangleCount(g: { indices: Uint32Array }): number {
  return g.indices.length / 3
}

export function signedVolume(positions: Float32Array, indices: Uint32Array): number {
  let v = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3]
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}

/** Binary STL → unshared triangle soup, same layout buildRelief produces. */
export function parseStl(buf: ArrayBuffer): { positions: Float32Array; indices: Uint32Array; count: number } {
  const view = new DataView(buf)
  const count = view.getUint32(80, true)
  const positions = new Float32Array(count * 9)
  const indices = new Uint32Array(count * 3)
  for (let t = 0; t < count; t++) {
    const o = 84 + t * 50 + 12     // skip normal
    for (let v = 0; v < 9; v++) positions[t * 9 + v] = view.getFloat32(o + v * 4, true)
    indices[t * 3] = t * 3; indices[t * 3 + 1] = t * 3 + 1; indices[t * 3 + 2] = t * 3 + 2
  }
  return { positions, indices, count }
}

/**
 * Closed-mesh check (spec v1.1): every edge is used an even number of times with balanced
 * orientation — as many forward as backward. Column geometry makes four faces meet along one
 * vertical edge wherever two plateaus touch only at a corner, so 2+2 is legal, not just 1+1.
 * Balance alone still catches a missing or double-wound face: 1+0, 2+1 and 3+1 all fail, and
 * a balanced count is even and ≥ 2 by construction.
 */
export function isClosed(positions: Float32Array, indices: Uint32Array): boolean {
  const key = (i: number) => `${positions[i * 3]!.toFixed(4)},${positions[i * 3 + 1]!.toFixed(4)},${positions[i * 3 + 2]!.toFixed(4)}`
  const edges = new Map<string, number>()
  for (let t = 0; t < indices.length; t += 3) {
    const k = [key(indices[t]!), key(indices[t + 1]!), key(indices[t + 2]!)]
    for (let e = 0; e < 3; e++) {
      const d = `${k[e]}|${k[(e + 1) % 3]}`
      edges.set(d, (edges.get(d) ?? 0) + 1)
    }
  }
  for (const [d, n] of edges) {
    const [p, q] = d.split('|')
    if (edges.get(`${q}|${p}`) !== n) return false
  }
  return true
}
