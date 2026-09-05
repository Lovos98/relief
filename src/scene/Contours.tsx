import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

/** Contour lines from the worker (core/contours.ts), already lifted 0.1 mm above the plateau tops. Display only: the toggle hides, it never rebuilds (§5 UC7). */
export function Contours() {
  const contours = useTerrain((s) => s.geometry?.contours ?? null)
  const visible = useSettings((s) => s.view.contours)
  const footprint = useSettings((s) => s.print.footprintMM)
  const geo = useMemo(() => {
    if (!contours || contours.length === 0) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(contours, 3))
    return g
  }, [contours])
  /** R3F disposes what it made; this geometry was made behind its back, so each rebuild would leak a buffer. */
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  /** Same offset as the relief mesh: the model is footprintMM wide and centred on the origin. */
  return (
    <lineSegments geometry={geo} position={[-footprint / 2, 0, -footprint / 2]} visible={visible}>
      <lineBasicMaterial color="#3d5a45" />
    </lineSegments>
  )
}
