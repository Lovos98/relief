import { Canvas } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { derive } from './core/derive'
import { Contours } from './scene/Contours'
import { CornerLabels } from './scene/CornerLabels'
import { DragGroup } from './scene/DragGroup'
import { DragRegion } from './scene/DragRegion'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { TileCuts } from './scene/TileCuts'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { Overlay } from './ui/Overlay'
import { Panel } from './ui/Panel'
import { Toolbar } from './ui/Toolbar'

export default function App() {
  const { lat, lon, sizeKm, rotationDeg } = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const gridN = useSettings((s) => derive(s).gridN)
  const cellMM = useSettings((s) => derive(s).cellMM)
  const texture = useSettings((s) => s.view.texture)
  const raster = useTerrain((s) => (s.terrain.status === 'ready' ? s.terrain.raster : null))
  const loading = useTerrain((s) => s.terrain.status === 'loading')
  const load = useTerrain((s) => s.load)
  const resample = useTerrain((s) => s.resample)
  const rebuild = useTerrain((s) => s.rebuild)
  const loadTexture = useTerrain((s) => s.loadTexture)
  const resampleTexture = useTerrain((s) => s.resampleTexture)
  const loadedKey = useRef<string | null>(null)

  /** Three effects, three costs (§5 UC5, UC6): centre or size refetches; rotation or grid size resamples the kept mosaic;
   *  a new raster, new relief params or a new cell size rebuild. Nothing else calls rebuild, so a grid change builds once.
   *  The texture is display-only and has its own two effects, in the same shape: a toggle to `map` fetches once and
   *  `plain` never fetches (Ruling 7), and a rotation resamples the kept RGBA mosaic without a round trip. */
  useEffect(() => { void load({ lat, lon, sizeKm }) }, [load, lat, lon, sizeKm])
  useEffect(() => { resample() }, [resample, rotationDeg, gridN])
  useEffect(() => { rebuild() }, [rebuild, raster, relief, cellMM])
  /** One fetch per region, so toggling back to `map` shows the kept mosaic instead of asking OSM again (Ruling 7);
   *  a load that failed leaves the store `idle`, and that is what lets the next toggle retry. `rotationDeg` is
   *  deliberately not a dependency: the loader fetches the 45° box whatever the rotation is, and lands through
   *  `resampleTexture`, which re-reads the live rotation. Listing it would refetch on every rotation step. */
  useEffect(() => {
    const key = `${lat},${lon},${sizeKm}`
    if (texture !== 'map') return
    if (loadedKey.current === key && useTerrain.getState().texture.status !== 'idle') return
    loadedKey.current = key
    /** `loadTexture`'s own `try` ends at the fetch; the resample that follows it allocates 4 MB and runs
     *  outside it (terrain.ts), so an allocation failure rejects here. Unhandled it would strand the store
     *  at `ready` with no rgba — plain tops, no message, and this effect's guard permanently disarmed.
     *  `idle` is the loader's own failure state: the View row reports it and the guard re-arms on it. */
    void loadTexture({ lat, lon, sizeKm, rotationDeg }).catch(() => useTerrain.setState({ texture: { status: 'idle', mosaic: null, rgba: null } }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadTexture, texture, lat, lon, sizeKm])
  useEffect(() => { resampleTexture() }, [resampleTexture, rotationDeg])

  return (
    <main className="flex h-full flex-col bg-canvas text-ink lg:flex-row">
      <div className="relative min-h-[50vh] flex-1">
        {/* §6 loading state: thin bar on top (Overlay) over a dimmed previous relief. */}
        <div className={`h-full transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <Canvas>
            <color attach="background" args={['#161616']} />
            <ambientLight intensity={0.6} />
            <directionalLight position={[300, 500, 200]} intensity={1.2} />
            <IsoCamera />
            {/* §5 UC4: the three layers move with the cursor while a drag is in flight; the grid and the drag plane stay put. */}
            <DragGroup>
              <Relief />
              <Contours />
              <TileCuts />
              <CornerLabels />
            </DragGroup>
            <DragRegion />
            <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
          </Canvas>
        </div>
        <Toolbar />
        <Overlay />
      </div>
      <Panel />
    </main>
  )
}
