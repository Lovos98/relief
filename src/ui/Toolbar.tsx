import { ExportButton } from './ExportButton'

/** §6: floating, top-centre. Search, the texture toggle and settings arrive with plan 2b; this is what exists today. */
export function Toolbar() {
  return (
    <div role="toolbar" aria-label="toolbar" className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-panel/90 px-3 py-1.5 backdrop-blur">
      <span className="text-sm font-medium text-ink">relief</span>
      <ExportButton />
    </div>
  )
}
