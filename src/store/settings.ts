import { create } from 'zustand'
import { parseSettings, serializeSettings, type Settings } from './url'

type SettingsStore = Settings & { set: (patch: Partial<Settings>) => void }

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
