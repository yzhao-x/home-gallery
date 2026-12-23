import { MapContainer, TileLayer, CircleMarker } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

export const MiniMap = ({ id, latitude, longitude }: { id: string, latitude: number, longitude: number }) => {
  return (
    <MapContainer className="tf-minimap-map" key={`${id}-${latitude}-${longitude}`} center={[latitude, longitude]} zoom={13} zoomControl={false} scrollWheelZoom={false} style={{ width: '100%', height: '100%' }}>
      <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <CircleMarker center={[latitude, longitude]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#d0021b', fillOpacity: 1 }} />
    </MapContainer>
  )
}
