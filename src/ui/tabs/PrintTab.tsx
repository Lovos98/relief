import { derive, deriveFromGeometry } from '../../core/derive'
import { BED_PRESETS, FOOTPRINT_PRESETS, LIMITS, type BedPreset } from '../../core/settings'
import { tilePlan } from '../../core/tiling'
import { useSettings, useSettingsValue } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { ExportButton } from '../ExportButton'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Segmented } from '../kit/Segmented'
import { Stepper } from '../kit/Stepper'
import { Toggle } from '../kit/Toggle'
import { TileGrid } from './TileGrid'

const FOOTPRINTS = [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3' }, { value: 'custom', label: 'Custom' }] as const
const BEDS: { value: BedPreset; label: string }[] = [
  { value: 'a1mini', label: 'Bambu A1 mini · 180 × 180' },
  { value: 'a1', label: 'Bambu A1 · 256 × 256' },
  { value: 'x1', label: 'Bambu X1 · 256 × 256' },
  { value: 'mk4', label: 'Prusa MK4 · 250 × 210' },
  { value: 'custom', label: 'Custom' },
]
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

export function PrintTab() {
  const settings = useSettingsValue()
  const set = useSettings((s) => s.set)
  const geometry = useTerrain((s) => s.geometry)
  const { print, view } = settings
  const d = derive(settings)
  const g = geometry ? deriveFromGeometry(settings, geometry) : null
  const footprint = print.footprintMM === FOOTPRINT_PRESETS.a4 ? 'a4' : print.footprintMM === FOOTPRINT_PRESETS.a3 ? 'a3' : 'custom'
  const derivedPlan = tilePlan({ ...print, tilesOverride: undefined })
  // ponytail: three options; a col/row stepper pair if anyone needs 5 × 2
  const tileOptions = [0, 1, 2].map((k) => ({ cols: derivedPlan.cols + k, rows: derivedPlan.rows + k }))
  const selectBed = (preset: BedPreset) =>
    set({ print: { bed: preset === 'custom' ? { preset, widthMM: print.bed.widthMM, depthMM: print.bed.depthMM } : { preset, ...BED_PRESETS[preset] } } })
  return (
    <>
      <Section title="Size">
        <Field label="Footprint">
          <Segmented ariaLabel="footprint" options={FOOTPRINTS} value={footprint} onChange={(v) => { if (v !== 'custom') set({ print: { footprintMM: FOOTPRINT_PRESETS[v] } }) }} />
        </Field>
        <Field label="Width" htmlFor="foot">
          <Stepper id="foot" value={print.footprintMM} min={LIMITS.footprintMM[0]} max={LIMITS.footprintMM[1]} step={10} suffix="mm" onChange={(footprintMM) => set({ print: { footprintMM } })} />
        </Field>
        <Derived label="Scale" value={`1 : ${thousands(d.scale)}`} />
      </Section>
      <Section title="Printer">
        <Field label="Bed" htmlFor="bed">
          <select id="bed" value={print.bed.preset} onChange={(e) => selectBed(e.target.value as BedPreset)}
            className="h-7 rounded-md border border-line bg-control px-2 text-xs text-ink">
            {BEDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </Field>
        {print.bed.preset === 'custom' && (
          <>
            <Field label="Bed width" htmlFor="bedw">
              <Stepper id="bedw" value={print.bed.widthMM} min={LIMITS.bedMM[0]} max={LIMITS.bedMM[1]} step={10} suffix="mm" onChange={(widthMM) => set({ print: { bed: { ...print.bed, widthMM } } })} />
            </Field>
            <Field label="Bed depth" htmlFor="bedd">
              <Stepper id="bedd" value={print.bed.depthMM} min={LIMITS.bedMM[0]} max={LIMITS.bedMM[1]} step={10} suffix="mm" onChange={(depthMM) => set({ print: { bed: { ...print.bed, depthMM } } })} />
            </Field>
          </>
        )}
        <Field label="Margin" htmlFor="margin">
          <Stepper id="margin" value={print.marginMM} min={LIMITS.marginMM[0]} max={LIMITS.marginMM[1]} step={1} suffix="mm" onChange={(marginMM) => set({ print: { marginMM } })} />
        </Field>
        <Field label="Tiles">
          <Segmented ariaLabel="tiles" value={`${d.plan.cols}x${d.plan.rows}`}
            options={tileOptions.map((t) => ({ value: `${t.cols}x${t.rows}`, label: `${t.cols} × ${t.rows}` }))}
            onChange={(v) => {
              const [cols, rows] = v.split('x').map(Number) as [number, number]
              set({ print: { tilesOverride: cols === derivedPlan.cols && rows === derivedPlan.rows ? undefined : { cols, rows } } })
            }} />
        </Field>
        <TileGrid plan={d.plan} />
        {/* The 3D counterpart of TileGrid: same plan, drawn on the model. Sits beside it, not in the View
            section, because what it shows is a printing concern. */}
        <Field label="Cut lines">
          <Toggle ariaLabel="cut lines" checked={view.cuts} onChange={(cuts) => set({ view: { cuts } })} />
        </Field>
        <Derived label="Per tile" value={`${d.plan.tileWidthMM.toFixed(1)} × ${d.plan.tileDepthMM.toFixed(1)} mm`} />
        <Derived label="Grid" value={`${d.gridN} × ${d.gridN} cells · ${d.cellMM.toFixed(3)} mm`} />
        <Derived label="Height" value={g ? `${g.totalHeightMM.toFixed(1)} mm` : '—'} />
        <Derived label="Volume" value={g ? `${g.volumeCM3.toFixed(0)} cm³ · ~${g.weightG.toFixed(0)} g PLA` : '—'} />
        <Note>Cut lines are preview only. Every other setting here changes the export.</Note>
      </Section>
      <Section title="Export">
        <ExportButton />
        <Note>One closed STL per tile; more than one tile downloads a zip.</Note>
      </Section>
    </>
  )
}
