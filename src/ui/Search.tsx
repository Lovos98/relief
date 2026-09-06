import { useState } from 'react'
import { search, type Place } from '../store/nominatim'
import { useSettings } from '../store/settings'
import { Button } from './kit/Button'

type State = { status: 'idle' } | { status: 'busy' } | { status: 'done'; places: Place[] } | { status: 'error'; message: string }

/** §5 UC2: type, Enter, pick. Fires on Enter only (Ruling 2); attribution sits beside the results (frontend rules). */
export function Search() {
  const set = useSettings((s) => s.set)
  const [q, setQ] = useState('')
  const [state, setState] = useState<State>({ status: 'idle' })
  async function run() {
    const query = q.trim()
    if (!query) return
    setState({ status: 'busy' })
    try { setState({ status: 'done', places: await search(query) }) }
    catch (err: unknown) { setState({ status: 'error', message: err instanceof Error ? err.message : String(err) }) }
  }
  function pick(p: Place) {
    set({ region: { lat: p.lat, lon: p.lon } })
    setState({ status: 'idle' })
    setQ('')
  }
  return (
    <div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run() }}>
        <input id="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place" aria-label="search a place"
          className="h-7 min-w-0 flex-1 rounded-md border border-line bg-control px-2 text-xs text-ink outline-none focus:border-accent" />
        <Button type="submit" disabled={state.status === 'busy'}>Search</Button>
      </form>
      {state.status === 'error' && (
        <div role="alert" className="mt-1 rounded-md border border-danger/60 bg-danger/15 px-2 py-1 text-xs text-ink">{state.message}</div>
      )}
      {state.status === 'done' && (
        <>
          <ul aria-label="search results" className="mt-1 divide-y divide-line/60 rounded-md border border-line">
            {state.places.length === 0 && <li className="px-2 py-1 text-[11px] text-derived">No results</li>}
            {state.places.map((p) => (
              <li key={`${p.lat},${p.lon}`}>
                <button type="button" onClick={() => pick(p)} className="w-full px-2 py-1 text-left text-xs text-ink hover:bg-line">{p.name}</button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-derived">Search by Nominatim · © OpenStreetMap contributors</p>
        </>
      )}
    </div>
  )
}
