import type { Region } from './types'

export type BedPreset = 'a1mini' | 'a1' | 'x1' | 'mk4' | 'custom'
export type Bed = { preset: BedPreset; widthMM: number; depthMM: number }
export type ReliefSettings = { stepM: number; plateMM: number; baseMM: number; smoothSigma: number }
export type PrintSettings = {
  footprintMM: number
  bed: Bed
  marginMM: number
  /** §4.2: honoured only when it does not go below the derived plan; see tiling.ts. */
  tilesOverride?: { cols: number; rows: number }
}
export type ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean }
export type Settings = { region: Region; relief: ReliefSettings; print: PrintSettings; view: ViewSettings }

/** §4.1 bed sizes, mm (width × depth). */
export const BED_PRESETS = {
  a1mini: { widthMM: 180, depthMM: 180 },
  a1: { widthMM: 256, depthMM: 256 },
  x1: { widthMM: 256, depthMM: 256 },
  mk4: { widthMM: 250, depthMM: 210 },
} as const satisfies Record<Exclude<BedPreset, 'custom'>, { widthMM: number; depthMM: number }>

export const FOOTPRINT_PRESETS = { a4: 210, a3: 297 } as const

/** §7.1 print cell size. The real cell is footprintMM / gridN and equals this exactly when the tile plan divides the grid (tiling.ts). */
export const CELL_MM = 0.5

/** Clamp ranges for every URL value. sizeKm is §4.1/UC12; the rest keep a hand-edited link from reaching geometry code raw. */
export const LIMITS = {
  lat: [-85, 85], lon: [-180, 180], sizeKm: [1, 25], rotationDeg: [-180, 180],
  stepM: [1, 500], plateMM: [0.5, 50], baseMM: [0, 50], smoothSigma: [0, 10],
  footprintMM: [50, 1000], bedMM: [100, 1000], marginMM: [0, 20], tiles: [1, 20],
} as const satisfies Record<string, readonly [number, number]>

export const clamp = (v: number, [min, max]: readonly [number, number]) => Math.min(Math.max(v, min), max)

/** §4.1 defaults — the Leuven print. */
export const DEFAULTS: Settings = {
  region: { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 },
  relief: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5 },
  print: { footprintMM: 297, bed: { preset: 'x1', widthMM: 256, depthMM: 256 }, marginMM: 5 },
  view: { texture: 'map', contours: true, cuts: false },
}
