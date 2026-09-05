import { create } from 'zustand'
import { parseSettings, serializeSettings, type Settings } from './url'

/** Nested-partial: the merge below already supports patching one field of region/relief. */
export type SettingsPatch = { region?: Partial<Settings['region']>; relief?: Partial<Settings['relief']>; footprintMM?: number }

type SettingsStore = Settings & { set: (patch: SettingsPatch) => void }

let writeTimer: number | undefined

/** Hydrates from the URL once; every change is written back, debounced, with replaceState. */
export const useSettings = create<SettingsStore>((set, get) => ({
  ...parseSettings(typeof window === 'undefined' ? '' : window.location.search),
  set: (patch) => {
    /** An untouched slice keeps its identity: `App` refetches on `region`, so a fresh object would redownload every tile on a step change (§5 UC6). */
    set((s) => ({
      ...s, ...patch,
      region: patch.region ? { ...s.region, ...patch.region } : s.region,
      relief: patch.relief ? { ...s.relief, ...patch.relief } : s.relief,
    }))
    if (typeof window === 'undefined') return
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => {
      const { region, relief, footprintMM } = get()
      window.history.replaceState(null, '', serializeSettings({ region, relief, footprintMM }))
    }, 300)
  },
}))

/** UC1: the URL is populated on load, not only after the first change — `set` is what writes it back, and nothing calls `set` on mount. */
if (typeof window !== 'undefined') {
  const { region, relief, footprintMM } = useSettings.getState()
  window.history.replaceState(null, '', serializeSettings({ region, relief, footprintMM }))
}
