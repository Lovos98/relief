import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useState } from 'react'
import { MapContainer, Polygon, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { regionCorners } from '../core/geo'
import type { Region } from '../core/types'
import { useSettings } from '../store/settings'

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const round6 = (v: number) => Math.round(v * 1e6) / 1e6
const ring = (r: Region): [number, number][] => regionCorners(r).map((p) => [p.lat, p.lon])

/** The rotated region as a draggable polygon (Ruling 5). The drag moves a local copy of the centre; the store is written on release (§5 UC3). */
function RegionSquare() {
  const region = useSettings((s) => s.region)
  const set = useSettings((s) => s.set)
  const map = useMap()
  const [drag, setDrag] = useState<{ fromLat: number; fromLng: number; lat: number; lon: number } | null>(null)
  const finish = () => {
    if (!drag) return
    map.dragging.enable()
    set({ region: { lat: round6(drag.lat), lon: round6(drag.lon) } })
    setDrag(null)
  }
  useMapEvents({
    mousemove(e) { if (drag) setDrag({ ...drag, lat: region.lat + (e.latlng.lat - drag.fromLat), lon: region.lon + (e.latlng.lng - drag.fromLng) }) },
    mouseup: finish,
    mouseout: finish,
  })
  const shown = drag ? { ...region, lat: drag.lat, lon: drag.lon } : region
  return (
    <Polygon
      positions={ring(shown)}
      pathOptions={{ color: '#4a7c59', weight: 2, fillOpacity: 0.15 }}
      eventHandlers={{
        mousedown(e) {
          L.DomEvent.stopPropagation(e.originalEvent)
          map.dragging.disable()
          setDrag({ fromLat: e.latlng.lat, fromLng: e.latlng.lng, lat: region.lat, lon: region.lon })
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
      <MapContainer center={[lat, lon]} zoom={11} zoomControl={false} attributionControl className="h-full w-full">
        <TileLayer url={OSM} attribution={ATTRIBUTION} />
        <RegionSquare />
        <FollowRegion />
      </MapContainer>
    </div>
  )
}
