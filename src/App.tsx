import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { derive } from './core/derive'
import { Contours } from './scene/Contours'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { TileCuts } from './scene/TileCuts'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { ExportButton } from './ui/ExportButton'
import { Overlay } from './ui/Overlay'
import { Panel } from './ui/Panel'

export default function App() {
  const { lat, lon, sizeKm, rotationDeg } = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const gridN = useSettings((s) => derive(s).gridN)
  const cellMM = useSettings((s) => derive(s).cellMM)
  const raster = useTerrain((s) => (s.terrain.status === 'ready' ? s.terrain.raster : null))
  const load = useTerrain((s) => s.load)
  const resample = useTerrain((s) => s.resample)
  const rebuild = useTerrain((s) => s.rebuild)

  /** Three effects, three costs (§5 UC5, UC6): centre or size refetches; rotation or grid size resamples the kept mosaic;
   *  a new raster, new relief params or a new cell size rebuild. Nothing else calls rebuild, so a grid change builds once. */
  useEffect(() => { void load({ lat, lon, sizeKm }) }, [load, lat, lon, sizeKm])
  useEffect(() => { resample() }, [resample, rotationDeg, gridN])
  useEffect(() => { rebuild() }, [rebuild, raster, relief, cellMM])

  return (
    <main className="flex h-full flex-col bg-canvas text-ink lg:flex-row">
      <div className="relative min-h-[50vh] flex-1">
        <Canvas>
          <color attach="background" args={['#161616']} />
          <ambientLight intensity={0.6} />
          <directionalLight position={[300, 500, 200]} intensity={1.2} />
          <IsoCamera />
          <Relief />
          <Contours />
          <TileCuts />
          <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
        </Canvas>
        <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-line bg-panel/90 px-3 py-1.5">
          <span className="text-sm text-ink">relief</span>
          <ExportButton />
        </div>
        <Overlay />
      </div>
      <Panel />
    </main>
  )
}
