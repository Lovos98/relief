import { useState } from 'react'
import { derive } from '../core/derive'
import { useSettingsValue } from '../store/settings'
import { useTerrain } from '../store/terrain'
import { Button } from './kit/Button'

/** Safari ignores a click on a detached anchor, and revoking before the browser commits the transfer truncates a 74 MB blob. */
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  /** A throwing click must still detach the anchor and free the blob, or a 74 MB archive stays pinned for the session. */
  try {
    a.click()
  } finally {
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/** §5 UC9: builds per tile in the worker, shows progress, disabled while anything is running. Used in the toolbar and the Print tab. */
export function ExportButton() {
  const [error, setError] = useState<string | null>(null)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const building = useTerrain((s) => s.building)
  const exporting = useTerrain((s) => s.exporting)
  const exportFile = useTerrain((s) => s.exportFile)
  const settings = useSettingsValue()
  const { plan } = derive(settings)
  const tiles = plan.cols * plan.rows
  const { region, relief } = settings
  /** `<place>` is `<lat>-<lon>` to three decimals until search exists (§5 UC9). */
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${relief.stepM}m`

  async function onClick() {
    setError(null)
    try {
      const { blob, filename } = await exportFile(name)
      download(blob, filename)
    } catch (err: unknown) {
      /** Without this the rejection is invisible: the button just snaps back and no file arrives. */
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  const label = exporting ? `Building ${exporting.done} / ${exporting.total}…` : tiles === 1 ? 'Download STL' : `Download ZIP · ${tiles} tiles`
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" onClick={onClick} disabled={!ready || building || exporting !== null} aria-busy={exporting !== null}>{label}</Button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  )
}
