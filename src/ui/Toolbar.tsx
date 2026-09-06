import { useSettings } from '../store/settings'
import { ExportButton } from './ExportButton'
import { Segmented } from './kit/Segmented'

/** One setting, two entry points (spec §6): the Relief tab renders the same options. */
export const TEXTURES = [{ value: 'map', label: 'Map' }, { value: 'plain', label: 'Plain' }] as const

/** §6: floating, top-centre. Search and settings arrive with the rest of plan 2b; this is what exists today. */
export function Toolbar() {
  const texture = useSettings((s) => s.view.texture)
  const set = useSettings((s) => s.set)
  return (
    <div role="toolbar" className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-panel/90 px-3 py-1.5 backdrop-blur">
      <span className="text-sm font-medium text-ink">relief</span>
      <Segmented ariaLabel="texture" options={TEXTURES} value={texture} onChange={(texture) => set({ view: { texture } })} />
      <ExportButton />
    </div>
  )
}
