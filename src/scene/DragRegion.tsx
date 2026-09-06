import type { ThreeEvent } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { dragToCentre } from '../core/geo'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

/** R3F swaps `event.target` for its own capture surface (`fiber/dist/.../events` builds it at the call site) and also
 *  captures on the canvas, so a drag that leaves the plane keeps delivering moves. Its `.d.ts` still types `target`
 *  as the DOM `EventTarget | null` it came from, hence the cast. */
type PointerCapture = { setPointerCapture: (id: number) => void; releasePointerCapture: (id: number) => void }
const capture = (e: ThreeEvent<PointerEvent>): PointerCapture => e.target as unknown as PointerCapture

/** Shorter drags are clicks and commit nothing. Scene units are print millimetres. */
const CLICK_MM = 2
/** §5 UC4: a release only refetches once the hand has settled. */
const COMMIT_MS = 300

/** Invisible ground plane: left-drag pans the region (the relief follows the cursor via DragGroup), release commits
 *  after 300 ms. Right button is OrbitControls' (IsoCamera), so this handler ignores every button but the left one.
 *
 *  The material is transparent rather than the mesh invisible: three's `Mesh.raycast` intersects geometry and never
 *  reads the material, but it skips an object with `visible === false` outright. Opacity 0 therefore still hits. */
export function DragRegion() {
  const region = useSettings((s) => s.region)
  const footprint = useSettings((s) => s.print.footprintMM)
  const set = useSettings((s) => s.set)
  const setDragOffset = useTerrain((s) => s.setDragOffset)
  const start = useRef<THREE.Vector3 | null>(null)
  /** The drag distance the timer has not committed yet. A second grab inside the 300 ms window adds to this instead
   *  of replacing it — otherwise the debounce would silently throw the first drag away, which is the opposite of its
   *  job. Not `dragOffsetMM`: that one lives until the raster lands, this one dies when the region moves. */
  const pending = useRef({ x: 0, z: 0 })
  const timer = useRef<number | undefined>(undefined)

  const down = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    /** Context7 /pmndrs/react-three-fiber, events.mdx: "you can access the `setPointerCapture` and
     *  `releasePointerCapture` methods only via `event.target`". */
    capture(e).setPointerCapture(e.pointerId)
    /** This drag supersedes the pending commit; it will re-arm the timer on release. */
    window.clearTimeout(timer.current)
    start.current = e.point.clone()
  }

  const move = (e: ThreeEvent<PointerEvent>) => {
    const s = start.current
    if (!s) return
    setDragOffset({ x: pending.current.x + e.point.x - s.x, z: pending.current.z + e.point.z - s.z })
  }

  const end = (e: ThreeEvent<PointerEvent>, commit: boolean) => {
    const s = start.current
    if (!s) return
    capture(e).releasePointerCapture(e.pointerId)
    start.current = null
    const dx = e.point.x - s.x, dz = e.point.z - s.z
    /** A click and a cancelled drag both leave the pending drag exactly as it was; neither adds to it. */
    const total = commit && Math.hypot(dx, dz) >= CLICK_MM
      ? { x: pending.current.x + dx, z: pending.current.z + dz }
      : { ...pending.current }
    pending.current = total
    setDragOffset(total.x || total.z ? total : null)
    if (!total.x && !total.z) return
    timer.current = window.setTimeout(() => {
      pending.current = { x: 0, z: 0 }
      set({ region: dragToCentre(region, footprint, total.x, total.z) })
    }, COMMIT_MS)
  }

  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
    >
      <planeGeometry args={[footprint * 6, footprint * 6]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}
