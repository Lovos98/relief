import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MapContainer, Polygon, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { regionCorners } from '../core/geo'
import type { Region } from '../core/types'
import { useSettings } from '../store/settings'

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const round6 = (v: number) => Math.round(v * 1e6) / 1e6
const ring = (r: Region): [number, number][] => regionCorners(r).map((p) => [p.lat, p.lon])

type Drag = {
  fromLat: number; fromLng: number  // pointer at mousedown
  origLat: number; origLon: number  // region centre at mousedown
  lat: number; lon: number          // region centre now
  moved: boolean                    // a bare click must write nothing
}

/** The rotated region as a draggable polygon (Ruling 5). The drag moves a local copy of the centre; the store is written on release (§5 UC3). */
function RegionSquare() {
  const region = useSettings((s) => s.region)
  const set = useSettings((s) => s.set)
  const map = useMap()
  // The ref is what makes this correct — do not "optimise" it back into state. react-leaflet binds these
  // handlers in a passive effect, so a mouseup arriving before React flushes reads the previous handler
  // set; with the gesture in state that snapshot is still null, finish() early-returns, dragging stays
  // disabled and the next button-less hover drags the region against a stale anchor.
  const drag = useRef<Drag | null>(null)
  const [centre, setCentre] = useState<{ lat: number; lon: number } | null>(null)
  const finish = useCallback(() => {
    const d = drag.current
    if (!d) return
    drag.current = null
    setCentre(null)
    map.dragging.enable()
    if (d.moved) set({ region: { lat: round6(d.lat), lon: round6(d.lon) } })
  }, [map, set])
  // A release outside the map container must commit and disarm too.
  useEffect(() => {
    const el = document.documentElement
    L.DomEvent.on(el, 'mouseup', finish)
    return () => { L.DomEvent.off(el, 'mouseup', finish) }
  }, [finish])
  useMapEvents({
    mousemove(e) {
      const d = drag.current
      if (!d || e.originalEvent.buttons === 0) return
      const lat = d.origLat + (e.latlng.lat - d.fromLat)
      const lon = d.origLon + (e.latlng.lng - d.fromLng)
      drag.current = { ...d, lat, lon, moved: d.moved || lat !== d.origLat || lon !== d.origLon }
      setCentre({ lat, lon })
    },
    mouseup: finish,
    mouseout: finish,
  })
  const shown = centre ? { ...region, ...centre } : region
  return (
    <Polygon
      positions={ring(shown)}
      pathOptions={{ color: '#4a7c59', weight: 2, fillOpacity: 0.15 }}
      eventHandlers={{
        mousedown(e) {
          L.DomEvent.stopPropagation(e.originalEvent)
          map.dragging.disable()
          const { lat, lon } = useSettings.getState().region
          drag.current = { fromLat: e.latlng.lat, fromLng: e.latlng.lng, origLat: lat, origLon: lon, lat, lon, moved: false }
        },
      }}
    />
  )
}

/** Follows the centre (search, 3D drag); refits the zoom on a size change only, so the user's own zoom is never fought (Ruling 5). */
function FollowRegion() {
  const { lat, lon, sizeKm } = useSettings((s) => s.region)
  const map = useMap()
  useEffect(() => { map.setView([lat, lon], map.getZoom(), { animate: false }) }, [map, lat, lon])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refit on size only; lat/lon are read at that moment on purpose
  useEffect(() => { map.fitBounds(L.latLngBounds(ring({ lat, lon, sizeKm, rotationDeg: 45 })), { animate: false, padding: [12, 12] }) }, [map, sizeKm])
  return null
}

export function MiniMap() {
  const { lat, lon } = useSettings((s) => s.region)
  return (
    <div data-testid="minimap" className="my-2 h-48 w-full overflow-hidden rounded-md border border-line">
      {/* `minZoom`: at world zoom a 40 px drag of the polygon is tens of degrees, which is not a proportionate
          gesture for a square that is kilometres wide. z3 still shows a whole continent. */}
      <MapContainer center={[lat, lon]} zoom={11} minZoom={3} zoomControl={false} attributionControl className="h-full w-full">
        <TileLayer url={OSM} attribution={ATTRIBUTION} />
        <RegionSquare />
        <FollowRegion />
      </MapContainer>
    </div>
  )
}
