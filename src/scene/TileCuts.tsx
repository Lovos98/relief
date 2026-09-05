import * as THREE from 'three'
import { derive, deriveFromGeometry } from '../core/derive'
import { useSettingsValue } from '../store/settings'
import { useTerrain } from '../store/terrain'

/** The planes stand this far above the print so the cut stays visible over the highest plateau. */
const CLEARANCE_MM = 5

/** Translucent vertical planes where the tile plan cuts (§5 UC8): one per interior column and row boundary. JSX geometry, so R3F disposes it. */
export function TileCuts() {
  const settings = useSettingsValue()
  const geometry = useTerrain((s) => s.geometry)
  if (!settings.view.cuts || !geometry) return null
  const { plan } = derive(settings)
  const f = settings.print.footprintMM
  const h = deriveFromGeometry(settings, geometry).totalHeightMM + CLEARANCE_MM
  const xs = Array.from({ length: plan.cols - 1 }, (_, k) => (k + 1) * plan.tileWidthMM - f / 2)
  const zs = Array.from({ length: plan.rows - 1 }, (_, k) => (k + 1) * plan.tileDepthMM - f / 2)
  return (
    <group>
      {xs.map((x) => (
        <mesh key={`x${x}`} position={[x, h / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[f, h]} />
          <meshBasicMaterial color="#4a7c59" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      {zs.map((z) => (
        <mesh key={`z${z}`} position={[0, h / 2, z]}>
          <planeGeometry args={[f, h]} />
          <meshBasicMaterial color="#4a7c59" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}
