/** Square region on the globe; sizeKm is the side length. */
export type Region = { lat: number; lon: number; sizeKm: number; rotationDeg: number }

/** Row-major float grid, row 0 at the north edge. Values in metres. */
export type Raster = { data: Float32Array; width: number; height: number }

/** A raster stitched from web-mercator tiles; (x0, y0) is the top-left tile at zoom z. */
export type Mosaic = Raster & { x0: number; y0: number; z: number }

export type ReliefParams = {
  stepM: number       // elevation per plateau
  plateMM: number     // printed height per plateau
  baseMM: number      // solid base under plateau 0
  cellMM: number      // printed size of one grid cell
  smoothSigma: number // gaussian sigma in cells; 0 disables
}

/** Smoothed raster plus its quantisation. Tiles are cropped from one Prepared so every tile shares hMin and the plateau count. */
export type Prepared = { raster: Raster; plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }

/** Non-indexed-style buffers: every face has its own vertices (flat shading, easy closedness checks). */
export type ColumnGeometry = {
  positions: Float32Array  // xyz per vertex, mm; X east, Y up, Z south
  indices: Uint32Array     // 3 per triangle, outward-facing CCW
  uvs: Float32Array        // 2 per vertex; top faces map onto the region, walls are 0,0
  topIndexCount: number    // indices [0, topIndexCount) are the top faces; walls and bottoms follow
  plateauCount: number
  hMin: number
  hMax: number
  volumeMM3: number        // Σ cell² · column height — what the print will weigh
}

export type ReliefGeometry = ColumnGeometry & {
  contours: Float32Array   // xyz pairs (line segments), mm; display only — see contours.ts
}
