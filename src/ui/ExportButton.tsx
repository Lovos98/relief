import { useState } from 'react'
import { useSettings } from '../store/settings'
import { useTerrain } from '../store/terrain'

export function ExportButton() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = useTerrain((s) => s.terrain.status === 'ready')
  const building = useTerrain((s) => s.building)
  const exportStl = useTerrain((s) => s.exportStl)
  const { region, relief } = useSettings()
  const name = `relief-${region.lat.toFixed(3)}-${region.lon.toFixed(3)}-${region.sizeKm}km-${relief.stepM}m`

  async function onClick() {
    setBusy(true)
    setError(null)
    try {
      const buf = await exportStl(name)
      const url = URL.createObjectURL(new Blob([buf], { type: 'model/stl' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.stl` })
      /** Safari ignores a click on a detached anchor, and revoking before the browser commits the transfer truncates a 74 MB blob. */
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err: unknown) {
      /** Without this the rejection is invisible: the button just snaps back to "Download STL" and no file arrives. */
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button onClick={onClick} disabled={!ready || busy || building}
        className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">
        {busy ? 'Building STL…' : 'Download STL'}
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </>
  )
}
