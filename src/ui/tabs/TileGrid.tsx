import type { TilePlan } from '../../core/tiling'

/** Plan preview: cols × rows cells at the tile's aspect ratio. The south-west tile (row 0, col 0 — the first file in the zip) is marked. */
export function TileGrid({ plan }: { plan: TilePlan }) {
  // Rendered top row first, so print row 0 (south) lands at the bottom, as on the bed.
  const cells = Array.from({ length: plan.cols * plan.rows }, (_, i) => ({ col: i % plan.cols, row: plan.rows - 1 - Math.floor(i / plan.cols) }))
  return (
    <div aria-label={`${plan.cols} by ${plan.rows} tiles`} className="my-2 grid w-24 gap-0.5" style={{ gridTemplateColumns: `repeat(${plan.cols}, 1fr)` }}>
      {cells.map((c) => (
        <div key={`${c.col}-${c.row}`} className={`rounded-sm ${c.col === 0 && c.row === 0 ? 'bg-accent' : 'bg-line'}`} style={{ aspectRatio: `${plan.tileWidthMM} / ${plan.tileDepthMM}` }} />
      ))}
    </div>
  )
}
