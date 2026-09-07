import { derive, deriveFromGeometry } from '../../core/derive'
import { DEFAULTS, LIMITS } from '../../core/settings'
import { useSettings, useSettingsValue } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Segmented } from '../kit/Segmented'
import { Stepper } from '../kit/Stepper'
import { Toggle } from '../kit/Toggle'
import { TEXTURES } from '../Toolbar'

export function ReliefTab() {
  const settings = useSettingsValue()
  const set = useSettings((s) => s.set)
  const geometry = useTerrain((s) => s.geometry)
  const textureStatus = useTerrain((s) => s.texture.status)
  const { relief, view } = settings
  const d = derive(settings)
  const g = geometry ? deriveFromGeometry(settings, geometry) : null
  const smoothing = relief.smoothSigma > 0
  return (
    <>
      <Section title="Steps">
        <Field label="Step" htmlFor="step">
          <Stepper id="step" value={relief.stepM} min={LIMITS.stepM[0]} max={LIMITS.stepM[1]} step={5} suffix="m" onChange={(stepM) => set({ relief: { stepM } })} />
        </Field>
        <Field label="Plate height" htmlFor="plate">
          <Stepper id="plate" value={relief.plateMM} min={LIMITS.plateMM[0]} max={LIMITS.plateMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(plateMM) => set({ relief: { plateMM } })} />
        </Field>
        <Field label="Base" htmlFor="base">
          <Stepper id="base" value={relief.baseMM} min={LIMITS.baseMM[0]} max={LIMITS.baseMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(baseMM) => set({ relief: { baseMM } })} />
        </Field>
        <Derived label="Plateaus" value={geometry && g ? `${geometry.plateauCount} · ${g.totalHeightMM.toFixed(1)} mm high` : '—'} />
        <Derived label="Exaggeration" value={`${d.exaggeration.toFixed(1)}×`} />
      </Section>
      <Section title="Shape">
        <Field label="Smoothing">
          <Toggle ariaLabel="smoothing" checked={smoothing} onChange={(on) => set({ relief: { smoothSigma: on ? DEFAULTS.relief.smoothSigma : 0 } })} />
        </Field>
        <Field label="Sigma" htmlFor="sigma">
          <Stepper id="sigma" value={relief.smoothSigma} min={0.5} max={LIMITS.smoothSigma[1]} step={0.5} decimals={1} suffix="cells" disabled={!smoothing} onChange={(smoothSigma) => set({ relief: { smoothSigma } })} />
        </Field>
      </Section>
      <Section title="View">
        <Field label="Texture">
          <Segmented ariaLabel="texture" options={TEXTURES} value={view.texture} onChange={(texture) => set({ view: { texture } })} />
        </Field>
        {/* Design § Error handling: `Map` selected but no map on the tops has two causes and the user can see
            neither — a fetch in flight (the tops are plain until it lands) and a mosaic that never arrived.
            Under `Plain` there is nothing to report: the store never fetches, so it sits `idle` by design. */}
        {view.texture === 'map' && textureStatus !== 'ready' && (
          /* Not `Note`: its `mt-2` would float the line between two bordered rows, where it reads as a
             caption for the next control. Padding below instead, so it hangs off the Texture row. */
          <p className="pb-2 text-[11px] leading-snug text-derived">
            {textureStatus === 'loading' ? 'Loading map…' : 'Map texture unavailable.'}
          </p>
        )}
        <Field label="Contour lines">
          <Toggle ariaLabel="contour lines" checked={view.contours} onChange={(contours) => set({ view: { contours } })} />
        </Field>
        <Field label="Cut lines">
          <Toggle ariaLabel="cut lines" checked={view.cuts} onChange={(cuts) => set({ view: { cuts } })} />
        </Field>
        <Note>View settings do not affect the export.</Note>
      </Section>
    </>
  )
}
