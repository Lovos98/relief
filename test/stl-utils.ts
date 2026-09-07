import { expect } from 'vitest'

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

/**
 * Signed volume about `(−dx, −dy, −dz)` instead of about the origin.
 *
 * `signedVolume` integrates about (0,0,0), and **any face lying in a coordinate plane through the
 * integration point has an identically-zero scalar triple product** — a face in x = 0 zeroes all
 * three terms because `ax = bx = cx = 0`, and likewise for y = 0 and z = 0. `columns` lays out
 * `x0 = j·c`, `z0 = i·c` from zero and puts the bottom at y = 0, so a mesh has faces in all three
 * of those planes: the bottoms, the west boundary wall (`wallX(0, …)`) and the north boundary wall
 * (`wallZ(0, …)`). The volume check cannot see any of them, and a cropped export tile restarts its
 * coordinates at zero, so every tile has the same three blind planes.
 *
 * Offsetting on all three axes at once makes every such term non-zero in one evaluation. The
 * defaults are unequal on purpose: equal offsets can leave a diagonal face degenerate. For a closed
 * surface the result is unchanged by any translation, so requiring both origins to agree is a real
 * test of the faces the origin hides.
 */
export function volumeOffOrigin(positions: Float32Array, indices: Uint32Array, dx = 1, dy = 2, dz = 3): number {
  let v = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3
    const ax = positions[a]! + dx, ay = positions[a + 1]! + dy, az = positions[a + 2]! + dz
    const bx = positions[b]! + dx, by = positions[b + 1]! + dy, bz = positions[b + 2]! + dz
    const cx = positions[c]! + dx, cy = positions[c + 1]! + dy, cz = positions[c + 2]! + dz
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}

/**
 * Asserts a mesh reads the same volume from both origins, to a relative 1e-6 — three orders above
 * float32 round-off on a 1e8 mm³ sum, far below any real face being wrong. This is the half of the
 * volume check that can see a face in a coordinate plane at all; `signedVolume` alone is blind to
 * every one of them.
 *
 * `label` names the mesh when several are asserted in a loop.
 */
export function expectOriginsAgree(g: { positions: Float32Array; indices: Uint32Array }, label?: string): void {
  const v = signedVolume(g.positions, g.indices)
  expect(Math.abs(volumeOffOrigin(g.positions, g.indices) - v), label).toBeLessThanOrEqual(1e-6 * Math.abs(v))
}

/**
 * Asserts a mesh's volume against an expected value, from both origins. `precision` is
 * `toBeCloseTo`'s decimal places and applies to the expected value only.
 */
export function expectVolume(g: { positions: Float32Array; indices: Uint32Array }, expectedMM3: number, precision = 6, label?: string): void {
  expect(signedVolume(g.positions, g.indices), label).toBeCloseTo(expectedMM3, precision)
  expectOriginsAgree(g, label)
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
