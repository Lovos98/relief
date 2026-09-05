import { useState } from 'react'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function ExportButton() {
  const [error, setError] = useState<string | null>(null)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const building = useTerrain((s) => s.building)
  const exporting = useTerrain((s) => s.exporting)
  const exportFile = useTerrain((s) => s.exportFile)
  const region = useSettings((s) => s.region)
  const stepM = useSettings((s) => s.relief.stepM)
  /** §5 UC9: `<place>` is `<lat>-<lon>` to three decimals until search exists. */
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${stepM}m`

  async function onClick() {
    setError(null)
    try {
      const { blob, filename } = await exportFile(name)
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: filename })
      /** Safari ignores a click on a detached anchor, and revoking before the browser commits the transfer truncates a 74 MB blob. */
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err: unknown) {
      /** Without this the rejection is invisible: the button just snaps back and no file arrives. */
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <>
      <button onClick={onClick} disabled={!ready || building || exporting !== null}
        className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
        {exporting ? `Building ${exporting.done} / ${exporting.total}…` : 'Download'}
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </>
  )
}
