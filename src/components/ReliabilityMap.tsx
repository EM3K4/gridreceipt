import { CircleMarker, MapContainer, Popup, TileLayer, ZoomControl } from "react-leaflet";
import { demoAreas, type AreaReliabilityState } from "../data/demo";

const colors: Record<AreaReliabilityState, string> = {
  reliable: "#78a92e",
  unstable: "#e6a33a",
  insufficient: "#8b96a3",
};

interface ReliabilityMapProps {
  large?: boolean;
  filteredStates?: AreaReliabilityState[];
}

export function ReliabilityMap({ large = false, filteredStates }: ReliabilityMapProps) {
  const areas = filteredStates
    ? demoAreas.filter((area) => filteredStates.includes(area.state))
    : demoAreas;

  return (
    <MapContainer
      center={[6.55, 3.38]}
      zoom={large ? 12 : 11}
      scrollWheelZoom={false}
      zoomControl={false}
      className={`reliability-map${large ? " reliability-map--large" : ""}`}
      aria-label="Demonstration map of area-level reliability states"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <ZoomControl position="bottomright" />
      {areas.map((area) => (
        <CircleMarker
          key={area.id}
          center={area.position}
          radius={area.state === "insufficient" ? 10 : 13}
          pathOptions={{
            color: "#ffffff",
            weight: 3,
            fillColor: colors[area.state],
            fillOpacity: area.state === "insufficient" ? 0.55 : 0.94,
            dashArray: area.state === "insufficient" ? "3 4" : undefined,
            className: `map-marker map-marker--${area.state}`,
          }}
        >
          <Popup>
            <div className="map-popup">
              <strong>{area.name}</strong>
              <span>{area.locality} · Demonstration data</span>
              <span>
                {area.index === null ? "Insufficient data" : `Illustrative index ${area.index}/100`}
              </span>
              <span>{area.reports} {area.reports === 1 ? "report" : "reports"}{area.reports < 5 ? " · small sample" : ""}</span>
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
