import { OrbitControls, OrthographicCamera } from '@react-three/drei'
import { useEffect, useRef, type ComponentRef } from 'react'
import { useSettings } from '../store/settings'

/** Isometric-style default view: equal azimuth, ~35° elevation, orthographic. `R` resets it (§6). */
export function IsoCamera() {
  const footprint = useSettings((s) => s.print.footprintMM)
  /** drei's OrbitControls ref is three-stdlib's controls object: `saveState()` records the home view, `reset()` restores it (Context7 2026-09-05). */
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const d = footprint * 1.2
  useEffect(() => {
    /** Saved after mount (and after a footprint change moves the camera), so the home view is this position, not the controls' default. */
    controls.current?.saveState()
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'r' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      /** Typing an r into a field is not a reset. */
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      controls.current?.reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [footprint])
  return (
    <>
      <OrthographicCamera makeDefault position={[d, d * 0.8, d]} zoom={1.6} near={1} far={footprint * 10} />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.1} target={[0, 0, 0]} />
    </>
  )
}
