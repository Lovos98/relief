import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useTerrain } from '../store/terrain'

/** The relief mesh; rebuilt when the worker delivers new buffers. Flat shading, plain tint. */
export function Relief() {
  const geometry = useTerrain((s) => s.geometry)
  const geo = useMemo(() => {
    if (!geometry) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(geometry.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(geometry.uvs, 2))
    g.setIndex(new THREE.BufferAttribute(geometry.indices, 1))
    /** No normal attribute on purpose: `flatShading` derives normals from screen-space derivatives and ignores it.
     *  `computeVertexNormals()` here cost 202 ms and 35.7 MB per rebuild for a buffer the shader never reads. */
    g.computeBoundingBox()
    return g
  }, [geometry])
  /** R3F disposes what it made; this geometry was made behind its back, so each rebuild would leak a buffer set. */
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  const size = geo.boundingBox!.max.x
  return (
    <mesh geometry={geo} position={[-size / 2, 0, -size / 2]}>
      <meshStandardMaterial color="#d9d4c3" flatShading roughness={0.9} />
    </mesh>
  )
}
