import { OrbitControls, OrthographicCamera } from '@react-three/drei'
import { useSettings } from '../store/settings'

/** Isometric-style default view: equal azimuth, ~35° elevation, orthographic. */
export function IsoCamera() {
  const footprint = useSettings((s) => s.print.footprintMM)
  const d = footprint * 1.2
  return (
    <>
      <OrthographicCamera makeDefault position={[d, d * 0.8, d]} zoom={1.6} near={1} far={footprint * 10} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.1} target={[0, 0, 0]} />
    </>
  )
}
