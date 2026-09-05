import { Canvas } from '@react-three/fiber'
import { useEffect } from 'react'
import { IsoCamera } from './scene/IsoCamera'
import { Relief } from './scene/Relief'
import { useSettings } from './store/settings'
import { useTerrain } from './store/terrain'
import { ExportButton } from './ui/ExportButton'
import { Overlay } from './ui/Overlay'

export default function App() {
  const region = useSettings((s) => s.region)
  const relief = useSettings((s) => s.relief)
  const load = useTerrain((s) => s.load)
  const rebuild = useTerrain((s) => s.rebuild)

  useEffect(() => { void load(region) }, [load, region])
  useEffect(() => { rebuild() }, [rebuild, relief])

  return (
    <main className="relative h-full bg-neutral-950">
      <Canvas>
        <color attach="background" args={['#161616']} />
        <ambientLight intensity={0.6} />
        <directionalLight position={[300, 500, 200]} intensity={1.2} />
        <IsoCamera />
        <Relief />
        <gridHelper args={[2000, 40, '#2a2a2a', '#222']} position={[0, -0.01, 0]} />
      </Canvas>
      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/90 px-3 py-1.5">
        <span className="text-sm text-neutral-300">relief</span>
        <ExportButton />
      </div>
      <Overlay />
    </main>
  )
}
