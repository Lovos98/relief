import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { PLAIN_TINT } from '../core/texture'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

/** The relief mesh; rebuilt when the worker delivers new buffers. Flat shading, two material groups:
 *  the tops carry the OSM map when it is on and loaded, the walls and bottoms are always the plain tint. */
export function Relief() {
  const geometry = useTerrain((s) => s.geometry)
  const rgba = useTerrain((s) => s.texture.rgba)
  const mapOn = useSettings((s) => s.view.texture === 'map')
  const geo = useMemo(() => {
    if (!geometry) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(geometry.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(geometry.uvs, 2))
    g.setIndex(new THREE.BufferAttribute(geometry.indices, 1))
    /** No normal attribute on purpose: `flatShading` derives normals from screen-space derivatives and ignores it.
     *  `computeVertexNormals()` here cost 202 ms and 35.7 MB per rebuild for a buffer the shader never reads. */
    g.addGroup(0, geometry.topIndexCount, 0)
    g.addGroup(geometry.topIndexCount, geometry.indices.length - geometry.topIndexCount, 1)
    g.computeBoundingBox()
    return g
  }, [geometry])
  /** R3F disposes what it made; this geometry was made behind its back, so each rebuild would leak a buffer set. */
  useEffect(() => () => geo?.dispose(), [geo])
  /** `DataTexture` overrides `flipY` to `false`; the top UVs put v = 1 at north and the resampler's row 0 is north,
   *  so without the flip the map lands mirrored north-south. `needsUpdate` is what uploads the buffer at all. */
  const tex = useMemo(() => {
    if (!rgba) return null
    const t = new THREE.DataTexture(rgba.data, rgba.n, rgba.n)
    t.flipY = true
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }, [rgba])
  useEffect(() => () => tex?.dispose(), [tex])
  if (!geo) return null
  const size = geo.boundingBox!.max.x
  const textured = mapOn && tex !== null
  return (
    <mesh geometry={geo} position={[-size / 2, 0, -size / 2]}>
      {/** `key` remounts the material on the map↔plain switch: `USE_MAP` is a shader define, and three only
        *  recompiles the program when the material's version changes, which setting `map` to null does not do. */}
      <meshStandardMaterial key={textured ? 'map' : 'plain'} attach="material-0" map={textured ? tex : null} color={textured ? '#ffffff' : PLAIN_TINT} flatShading roughness={0.9} />
      <meshStandardMaterial attach="material-1" color={PLAIN_TINT} flatShading roughness={0.9} />
    </mesh>
  )
}
