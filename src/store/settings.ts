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
    set((s) => ({ ...s, ...patch, region: { ...s.region, ...patch.region }, relief: { ...s.relief, ...patch.relief } }))
    if (typeof window === 'undefined') return
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => {
      const { region, relief, footprintMM } = get()
      window.history.replaceState(null, '', serializeSettings({ region, relief, footprintMM }))
    }, 300)
  },
}))
