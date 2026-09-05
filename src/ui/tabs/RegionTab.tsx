import { chooseZoom, metersPerPixel, regionCorners } from '../../core/geo'
import { LIMITS } from '../../core/settings'
import { useSettings } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { Button } from '../kit/Button'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Stepper } from '../kit/Stepper'

const deg = (v: number) => v.toFixed(4)
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

export function RegionTab() {
  const region = useSettings((s) => s.region)
  const set = useSettings((s) => s.set)
  const terrain = useTerrain((s) => s.terrain)
  const retry = useTerrain((s) => s.retry)
  const z = chooseZoom(region.lat)
  const [nw, ne, se, sw] = regionCorners(region)
  return (
    <>
      <Section title="Centre">
        <Field label="Latitude" htmlFor="lat">
          <Stepper id="lat" value={region.lat} min={LIMITS.lat[0]} max={LIMITS.lat[1]} step={0.01} decimals={4} suffix="°" onChange={(lat) => set({ region: { lat } })} />
        </Field>
        <Field label="Longitude" htmlFor="lon">
          <Stepper id="lon" value={region.lon} min={LIMITS.lon[0]} max={LIMITS.lon[1]} step={0.01} decimals={4} suffix="°" onChange={(lon) => set({ region: { lon } })} />
        </Field>
        <Note>Search and a map come next; until then, type or step the centre.</Note>
      </Section>
      <Section title="Area">
        <Field label="Size" htmlFor="size">
          <Stepper id="size" value={region.sizeKm} min={LIMITS.sizeKm[0]} max={LIMITS.sizeKm[1]} step={1} suffix="km" onChange={(sizeKm) => set({ region: { sizeKm } })} />
        </Field>
        <Field label="Rotation" htmlFor="rot">
          <Stepper id="rot" value={region.rotationDeg} min={LIMITS.rotationDeg[0]} max={LIMITS.rotationDeg[1]} step={5} suffix="°" onChange={(rotationDeg) => set({ region: { rotationDeg } })} />
        </Field>
        <pre className="mt-2 font-mono text-[11px] leading-relaxed text-dim">
          {`NW ${deg(nw!.lat)} / ${deg(nw!.lon)}   NE ${deg(ne!.lat)} / ${deg(ne!.lon)}\nSW ${deg(sw!.lat)} / ${deg(sw!.lon)}   SE ${deg(se!.lat)} / ${deg(se!.lon)}`}
        </pre>
      </Section>
      <Section title="Elevation data">
        <Derived label="Source" value={`Terrarium · z${z} · ${metersPerPixel(region.lat, z).toFixed(0)} m/px`} />
        <Derived label="Range" value={terrain.status === 'ready' ? `${Math.round(terrain.hMin)} – ${Math.round(terrain.hMax)} m` : '—'} />
        <Derived label="Tiles" value={terrain.status === 'ready' ? `${terrain.tileCount} · ${mb(terrain.bytes)}` : terrain.status === 'loading' ? `${terrain.done} / ${terrain.total}` : '—'} />
        {terrain.status === 'ready' && terrain.partial && (
          <div role="status" className="mt-2 flex items-center justify-between gap-2 rounded-md border border-warn/60 bg-warn/15 px-2 py-1.5 text-xs text-ink">
            <span>Partial data: {terrain.missing} {terrain.missing === 1 ? 'tile' : 'tiles'} missing</span>
            <Button onClick={retry}>Retry</Button>
          </div>
        )}
        {terrain.status === 'error' && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-md border border-danger/60 bg-danger/15 px-2 py-1.5 text-xs text-ink">
            <span>{terrain.message}</span>
            <Button onClick={retry}>Retry</Button>
          </div>
        )}
      </Section>
    </>
  )
}
