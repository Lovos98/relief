import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function Overlay() {
  const region = useSettings((s) => s.region)
  const terrain = useTerrain((s) => s.terrain)
  const geometry = useTerrain((s) => s.geometry)
  const buildError = useTerrain((s) => s.buildError)
  const retry = useTerrain((s) => s.retry)
  const ns = region.lat >= 0 ? 'N' : 'S', ew = region.lon >= 0 ? 'E' : 'W'
  return (
    <>
      <div className="pointer-events-none absolute bottom-3 left-4 font-mono text-[11px] leading-relaxed text-neutral-400">
        {Math.abs(region.lat).toFixed(4)}° {ns} · {Math.abs(region.lon).toFixed(4)}° {ew}
        <br />
        {region.sizeKm} × {region.sizeKm} km
        {terrain.status === 'ready' && ` · ${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m`}
        {geometry && ` · ${geometry.plateauCount} plateaus`}
      </div>
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] text-neutral-600">
        Drag orbits · Scroll zooms
      </div>
      {terrain.status === 'loading' && (
        <div className="absolute left-0 top-0 h-0.5 bg-emerald-600 transition-[width]" style={{ width: `${(100 * terrain.done) / terrain.total}%` }} />
      )}
      {/* A build failure keeps the terrain `ready`, so its banner can share the screen with the partial one — stack, never overlap. */}
      <div className="absolute left-1/2 top-16 z-10 flex -translate-x-1/2 flex-col items-center gap-1.5 text-sm">
        {terrain.status === 'error' && (
          <div className="flex items-center gap-2 rounded bg-red-900/80 px-3 py-1">
            {terrain.message}
            <button onClick={retry} className="rounded bg-red-800 px-2 py-0.5 text-xs font-medium text-white">Retry</button>
          </div>
        )}
        {buildError && <div className="rounded bg-red-900/80 px-3 py-1">{buildError}</div>}
        {terrain.status === 'ready' && terrain.partial && (
          <div className="rounded bg-amber-900/80 px-3 py-1">
            Partial data: {terrain.missing} {terrain.missing === 1 ? 'tile' : 'tiles'} missing
          </div>
        )}
      </div>
    </>
  )
}
