import { CircleMarker, MapContainer, Popup, TileLayer, ZoomControl } from "react-leaflet";
import type { Area } from "../lib/data";
import { areaLabel } from "../lib/data";

export function AreasMap({ areas, large = false }: { areas: Area[]; large?: boolean }) {
  const mappedAreas = areas.filter((area) => area.centroid_latitude != null && area.centroid_longitude != null);
  const center: [number, number] = mappedAreas.length
    ? [Number(mappedAreas[0].centroid_latitude), Number(mappedAreas[0].centroid_longitude)]
    : [9.082, 8.6753];
  return (
    <MapContainer center={center} zoom={mappedAreas.length ? (large ? 10 : 8) : 5} scrollWheelZoom={false} zoomControl={false} className={`reliability-map${large ? " reliability-map--large" : ""}`} aria-label="Map of configured GridReceipt service areas">
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <ZoomControl position="bottomright" />
      {mappedAreas.map((area) => <CircleMarker key={area.id} center={[Number(area.centroid_latitude), Number(area.centroid_longitude)]} radius={large ? 9 : 7} pathOptions={{ color: "#fff", weight: 2, fillColor: "#8b96a3", fillOpacity: 0.8, className: "map-marker map-marker--insufficient" }}>
        <Popup><div className="map-popup"><strong>{area.neighborhood_name ?? area.locality}</strong><span>{areaLabel(area)}</span><span>Area boundary reference · no reliability score available</span></div></Popup>
      </CircleMarker>)}
    </MapContainer>
  );
}
