import { Html } from '@react-three/drei'
import { regionCorners } from '../core/geo'
import { useSettings } from '../store/settings'

const fmt = (p: { lat: number; lon: number }) =>
  `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? 'N' : 'S'} · ${Math.abs(p.lon).toFixed(4)}° ${p.lon >= 0 ? 'E' : 'W'}`

/** §6: one label per relief corner with that corner's coordinates. The mesh spans [−f/2, +f/2] on X (east) and
 *  Z (south), and `cellMM = footprintMM / gridN` exactly, so the mesh footprint is `footprintMM` with no rounding.
 *  Mesh corner (−f/2, −f/2) is west-north = raster cell (0, 0), which resample.ts samples at the rotated square's
 *  local north-west — regionCorners()[0]; the rest follow the same walk: (+,−) NE, (+,+) SE, (−,+) SW.
 *  Coordinates only, no compass letters: under rotation the local corners are not the compass corners.
 *  Display only — reads the settings store, writes nothing, posts nothing.
 *  `zIndexRange` caps the z-index at 5 (drei's default is [16777271, 0]) so the labels stay under the toolbar's z-10.
 *  Click-through is `wrapperClass`, not drei's `pointerEvents` prop: that prop only reaches `transformInnerStyles`,
 *  which Html renders in `transform` mode only, so here it is inert and a drag started on a corner label was
 *  swallowed instead of moving the region (measured). `wrapperClass` lands on Html's outermost div and the
 *  descendants inherit it, so the whole label is click-through, the way the overlay is. */
export function CornerLabels() {
  const region = useSettings((s) => s.region)
  const f = useSettings((s) => s.print.footprintMM)
  const corners = regionCorners(region)
  const at: [number, number][] = [
    [-f / 2, -f / 2],
    [f / 2, -f / 2],
    [f / 2, f / 2],
    [-f / 2, f / 2],
  ]
  return (
    <>
      {at.map(([x, z], k) => (
        <Html key={k} position={[x!, 0, z!]} center wrapperClass="pointer-events-none" zIndexRange={[5, 0]}>
          <div data-testid="corner-label" className="whitespace-nowrap rounded bg-canvas/80 px-1 font-mono text-[10px] text-dim">
            {fmt(corners[k]!)}
          </div>
        </Html>
      ))}
    </>
  )
}
