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

/** Every edge must appear exactly twice, once in each direction. */
export function isWatertight(positions: Float32Array, indices: Uint32Array): boolean {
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
    if (n !== 1) return false
    const [p, q] = d.split('|')
    if (edges.get(`${q}|${p}`) !== 1) return false
  }
  return true
}
