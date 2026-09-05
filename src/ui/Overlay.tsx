import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function Overlay() {
  const region = useSettings((s) => s.region)
  const terrain = useTerrain((s) => s.terrain)
  const geometry = useTerrain((s) => s.geometry)
  const building = useTerrain((s) => s.building)
  const buildError = useTerrain((s) => s.buildError)
  const ns = region.lat >= 0 ? 'N' : 'S', ew = region.lon >= 0 ? 'E' : 'W'
  return (
    <>
      <div data-testid="overlay" className="pointer-events-none absolute bottom-3 left-4 font-mono text-[11px] leading-relaxed text-dim">
        {Math.abs(region.lat).toFixed(4)}° {ns} · {Math.abs(region.lon).toFixed(4)}° {ew}
        <br />
        {region.sizeKm} × {region.sizeKm} km
        {terrain.status === 'ready' && ` · ${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m`}
        {geometry && ` · ${geometry.plateauCount} plateaus`}
        {building && ' · building…'}
      </div>
      {/* Plan 2b replaces this with the spec's "Drag moves the region" line once drag-to-move exists. */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] text-derived">
        Drag orbits · Scroll zooms · R resets the view
      </div>
      {terrain.status === 'loading' && (
        <div className="absolute left-0 top-0 h-0.5 bg-accent transition-[width]" style={{ width: `${(100 * terrain.done) / terrain.total}%` }} />
      )}
      {buildError && (
        <div role="alert" className="pointer-events-none absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-md border border-danger/60 bg-danger/20 px-3 py-1 text-sm text-ink">
          {buildError}
        </div>
      )}
    </>
  )
}
