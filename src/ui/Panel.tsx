import { useState } from 'react'
import { useTerrain } from '../store/terrain'
import { PrintTab } from './tabs/PrintTab'
import { RegionTab } from './tabs/RegionTab'
import { ReliefTab } from './tabs/ReliefTab'

const TABS = [{ id: 'region', label: 'Region' }, { id: 'relief', label: 'Relief' }, { id: 'print', label: 'Print' }] as const
type Tab = (typeof TABS)[number]['id']

/** §6: right, 320 px, three tabs. App owns the responsive layout; below 1024 px this stacks under the viewport. */
export function Panel() {
  const [tab, setTab] = useState<Tab>('region')
  /** UC11 lives in the Region tab; the marker says so from the other two. Text, not colour alone. */
  const attention = useTerrain((s) => s.terrain.status === 'error' || (s.terrain.status === 'ready' && s.terrain.partial))
  return (
    <aside aria-label="settings" className="flex w-full shrink-0 flex-col border-line bg-panel text-ink lg:h-full lg:w-80 lg:border-l">
      <div role="tablist" className="flex gap-1 p-3 pb-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex-1 rounded-md py-1.5 text-xs transition-colors ${tab === t.id ? 'bg-accent text-white' : 'bg-control text-dim hover:text-ink'}`}>
            {t.label}{t.id === 'region' && attention ? ' !' : ''}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {tab === 'region' && <RegionTab />}
        {tab === 'relief' && <ReliefTab />}
        {tab === 'print' && <PrintTab />}
      </div>
    </aside>
  )
}
