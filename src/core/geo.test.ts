import { describe, expect, it } from 'vitest'
import { chooseZoom, dragToCentre, lonLatToTile, metersPerPixel, metersToLonLat, regionCorners, regionTiles, tileToLonLat } from './geo'

const LEUVEN = { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 }

describe('web-mercator tile maths', () => {
  it('maps the origin and the edges of the world', () => {
    expect(lonLatToTile(0, 0, 0)).toEqual({ x: 0.5, y: 0.5 })
    expect(lonLatToTile(-180, 0, 1).x).toBeCloseTo(0, 9)
    expect(lonLatToTile(180, 0, 1).x).toBeCloseTo(2, 9)
    expect(lonLatToTile(0, 85.0511287798, 3).y).toBeCloseTo(0, 6)
  })
  it('round-trips', () => {
    const t = lonLatToTile(LEUVEN.lon, LEUVEN.lat, 12)
    const back = tileToLonLat(t.x, t.y, 12)
    expect(back.lon).toBeCloseTo(LEUVEN.lon, 9)
    expect(back.lat).toBeCloseTo(LEUVEN.lat, 9)
  })
  it('scales metres per pixel with latitude and zoom', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03, 1)
    expect(metersPerPixel(60, 0)).toBeCloseTo(156543.03 / 2, 0)
    expect(metersPerPixel(0, 1)).toBeCloseTo(156543.03 / 2, 1)
  })
  it('chooses the smallest zoom at or under 30 m/px, capped at 14', () => {
    expect(chooseZoom(LEUVEN.lat)).toBe(12)      // z12 ≈ 24 m at 50.9°; z11 ≈ 48 m
    expect(chooseZoom(0)).toBe(13)               // z12 = 38 m at the equator, z13 = 19 m
    expect(chooseZoom(89, 0.001)).toBe(14)       // impossible target hits the cap
  })
  it('offsets in metres', () => {
    const p = metersToLonLat(LEUVEN.lat, LEUVEN.lon, 1000, 0)
    expect(p.lat).toBeCloseTo(LEUVEN.lat, 9)
    expect((p.lon - LEUVEN.lon) * 111320 * Math.cos((LEUVEN.lat * Math.PI) / 180)).toBeCloseTo(1000, 3)
    const q = metersToLonLat(LEUVEN.lat, LEUVEN.lon, 0, -1000)
    expect((q.lat - LEUVEN.lat) * 111320).toBeCloseTo(-1000, 3)
  })
  it('covers an 8 km square at z12 with a small tile range', () => {
    const r = regionTiles(LEUVEN, 12)
    expect(r.x1 - r.x0 + 1).toBeGreaterThanOrEqual(2)
    expect(r.x1 - r.x0 + 1).toBeLessThanOrEqual(4)
    expect(r.y1 - r.y0 + 1).toBeGreaterThanOrEqual(2)
    expect(r.y1 - r.y0 + 1).toBeLessThanOrEqual(4)
    const centre = lonLatToTile(LEUVEN.lon, LEUVEN.lat, 12)
    expect(centre.x).toBeGreaterThanOrEqual(r.x0)
    expect(centre.x).toBeLessThan(r.x1 + 1)
  })
  it('rotation widens the covered range, never narrows it', () => {
    // 25 km, not 8: at 8 km the 0.648 and 0.916 tile half-spans both floor to the same
    // range, so tile quantisation would hide a missing rotation. At 25 km the widening
    // is 2.03 → 2.86 half-tiles, which crosses two boundaries on each axis.
    const a = regionTiles({ ...LEUVEN, sizeKm: 25, rotationDeg: 0 }, 12)
    const b = regionTiles({ ...LEUVEN, sizeKm: 25, rotationDeg: 45 }, 12)
    expect(b.x1 - b.x0).toBeGreaterThan(a.x1 - a.x0)
    expect(b.y1 - b.y0).toBeGreaterThan(a.y1 - a.y0)
  })
  it('[§6] corners of an unrotated square sit half a side from the centre, NW first', () => {
    const [nw, ne, se, sw] = regionCorners(LEUVEN)
    expect(nw!.lat).toBeGreaterThan(LEUVEN.lat); expect(nw!.lon).toBeLessThan(LEUVEN.lon)
    expect(ne!.lat).toBeGreaterThan(LEUVEN.lat); expect(ne!.lon).toBeGreaterThan(LEUVEN.lon)
    expect(se!.lat).toBeLessThan(LEUVEN.lat); expect(se!.lon).toBeGreaterThan(LEUVEN.lon)
    expect(sw!.lat).toBeLessThan(LEUVEN.lat); expect(sw!.lon).toBeLessThan(LEUVEN.lon)
    expect((nw!.lat - LEUVEN.lat) * 111320).toBeCloseTo(4000, 3)
  })
  it('rotating 90° counter-clockwise moves the NW corner to the SW position', () => {
    const [nw] = regionCorners({ ...LEUVEN, rotationDeg: 90 })
    const [, , , sw0] = regionCorners(LEUVEN)
    expect(nw!.lat).toBeCloseTo(sw0!.lat, 9)
    expect(nw!.lon).toBeCloseTo(sw0!.lon, 9)
  })
})

/** Degrees, so the precisions are ground distances: 9 decimals is well under a millimetre —
 *  the axis the drag never touched — and 6 is ~0.1 m, inside the equirectangular approximation. */
describe('[§5 UC4] dragToCentre', () => {
  it('moves the centre against the drag, scaled by the print scale', () => {
    const r = { lat: 50, lon: 4, sizeKm: 8, rotationDeg: 0 }
    const c = dragToCentre(r, 297, 10, 0)                       // 10 mm east on the plane = 269.36 m of ground
    expect(c.lat).toBeCloseTo(50, 9)
    expect(c.lon).toBeCloseTo(4 - 269.3602 / (111320 * Math.cos((50 * Math.PI) / 180)), 6)
    const s = dragToCentre(r, 297, 0, 10)                       // 10 mm south → centre moves north
    expect(s.lat).toBeCloseTo(50 + 269.3602 / 111320, 6)
  })
  it('turns with the region', () => {
    const c = dragToCentre({ lat: 50, lon: 4, sizeKm: 8, rotationDeg: 90 }, 297, 10, 0)
    expect(c.lon).toBeCloseTo(4, 9)                              // a plane-east drag on a 90° region is a north–south move
    expect(c.lat).toBeCloseTo(50 - 269.3602 / 111320, 6)         // …and it goes south: a mirrored rotation would move it north
  })
})
