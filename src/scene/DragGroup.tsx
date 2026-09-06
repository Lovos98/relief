import type { ReactNode } from 'react'
import { useTerrain } from '../store/terrain'

/** Translates the displayed relief by the drag preview until the next raster lands (§4.3: the old relief stays,
 *  and stays where the user put it). The offset is in print millimetres, which is also the scene's unit. */
export function DragGroup({ children }: { children: ReactNode }) {
  const off = useTerrain((s) => s.dragOffsetMM)
  return <group position={[off?.x ?? 0, 0, off?.z ?? 0]}>{children}</group>
}
