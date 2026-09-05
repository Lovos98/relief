import { zipSync } from 'fflate'

export type ZipEntry = { name: string; data: ArrayBuffer }

/**
 * Stored, not deflated (`level: 0`): deflating a 75 MB STL takes seconds in the worker for a file that goes
 * straight into a slicer, and slicers read stored archives fine. fflate 0.8 (Context7 2026-09-05): `zipSync(data, opts)`
 * takes `{ [name]: Uint8Array }` and returns a `Uint8Array`; `level` 0 "will store the data without compression".
 */
export function zipStls(entries: ZipEntry[]): ArrayBuffer {
  if (entries.length === 0) throw new Error('zipStls: nothing to zip')
  const names = new Set<string>()
  for (const e of entries) {
    if (names.has(e.name)) throw new Error(`zipStls: duplicate entry name ${e.name}`)
    names.add(e.name)
  }
  const files = Object.fromEntries(entries.map((e) => [e.name, new Uint8Array(e.data)]))
  const zipped = zipSync(files, { level: 0 })
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer
}
