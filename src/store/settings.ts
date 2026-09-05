import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { PrintSettings, ReliefSettings, Settings, ViewSettings } from '../core/settings'
import type { Region } from '../core/types'
import { parseSettings, serializeSettings } from './url'

/** One level of nesting per slice; `bed` and `tilesOverride` are replaced whole. */
export type SettingsPatch = { region?: Partial<Region>; relief?: Partial<ReliefSettings>; print?: Partial<PrintSettings>; view?: Partial<ViewSettings> }

type SettingsStore = Settings & { set: (patch: SettingsPatch) => void }

let writeTimer: number | undefined

/** Hydrates from the URL once; every change is written back, debounced, with replaceState. */
export const useSettings = create<SettingsStore>((set, get) => ({
  ...parseSettings(typeof window === 'undefined' ? '' : window.location.search),
  set: (patch) => {
    /** An untouched slice keeps its identity: `App` refetches on `region` and resamples on `print`, so a fresh object would redo that work on every step change (§5 UC6). */
    set((s) => ({
      ...s,
      region: patch.region ? { ...s.region, ...patch.region } : s.region,
      relief: patch.relief ? { ...s.relief, ...patch.relief } : s.relief,
      print: patch.print ? { ...s.print, ...patch.print } : s.print,
      view: patch.view ? { ...s.view, ...patch.view } : s.view,
    }))
    if (typeof window === 'undefined') return
    window.clearTimeout(writeTimer)
    writeTimer = window.setTimeout(() => window.history.replaceState(null, '', serializeSettings(get())), 300)
  },
}))

/** The four slices as one shallow-stable object — what `derive(settings)` wants in a component.
 *  zustand v5: a selector returning a fresh object re-renders on every store change; `useShallow` keeps the reference stable. */
export const useSettingsValue = (): Settings =>
  useSettings(useShallow(({ region, relief, print, view }) => ({ region, relief, print, view })))

/** UC1: the URL is populated on load, not only after the first change — `set` is what writes it back, and nothing calls `set` on mount. */
if (typeof window !== 'undefined') {
  window.history.replaceState(null, '', serializeSettings(useSettings.getState()))
}
