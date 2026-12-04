"use client";

import "leaflet/dist/leaflet.css";

import * as React from "react";
import { CircleMarker, GeoJSON, MapContainer, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import type { Layer, PathOptions } from "leaflet";
import { useTheme } from "next-themes";

import { useI18n } from "@/lib/i18n";
import { LEVEL_HEX, patternInfo, scoreLevel } from "@/lib/labels";
import type { CitizenReport, DMAInfo, PriorityQueueItem } from "@/lib/types";

function FitBounds({ dmas }: { dmas: DMAInfo[] }) {
  const map = useMap();
  const done = React.useRef(false);
  React.useEffect(() => {
    if (done.current || dmas.length === 0) return;
    const lats = dmas.map((d) => d.centroid_lat);
    const lons = dmas.map((d) => d.centroid_lon);
    map.fitBounds(
      [
        [Math.min(...lats) - 0.01, Math.min(...lons) - 0.01],
        [Math.max(...lats) + 0.01, Math.max(...lons) + 0.01],
      ],
      { padding: [20, 20] }
    );
    done.current = true;
  }, [dmas, map]);
  return null;
}

export default function DmaMap({
  dmas,
  queue,
  reports,
  showSites,
  showReports,
  onSelect,
}: {
  dmas: DMAInfo[];
  queue: PriorityQueueItem[];
  reports: CitizenReport[];
  showSites: boolean;
  showReports: boolean;
  onSelect: (dmaId: string) => void;
}) {
  const { lang, num, t } = useI18n();
  const { resolvedTheme } = useTheme();
  const byId = React.useMemo(() => new Map(queue.map((q) => [q.dma_id, q])), [queue]);
  const dark = resolvedTheme === "dark";

  const tiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

  return (
    <MapContainer key={dark ? "dark" : "light"} center={[23.78, 90.39]} zoom={12} scrollWheelZoom className="size-full" style={{ minHeight: 420 }}>
      <TileLayer
        url={tiles}
        className={dark ? "map-tiles-dark" : undefined}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      />
      <FitBounds dmas={dmas} />

      {dmas.map((d) => {
        const q = byId.get(d.dma_id);
        const score = q?.priority_score ?? 0;
        const color = LEVEL_HEX[scoreLevel(score)];
        const style: PathOptions = {
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.28,
          dashArray: d.boundary_is_generated ? "5 5" : undefined,
        };
        const label = `${d.name} · ${num(score, 0)}`;
        const bind = (layer: Layer) => {
          layer.on("click", () => onSelect(d.dma_id));
        };
        return (
          <React.Fragment key={d.dma_id}>
            {d.boundary_geojson && (
              <GeoJSON key={`${d.dma_id}-${score}-${dark}`} data={d.boundary_geojson} style={style} onEachFeature={(_, l) => bind(l)}>
                <Tooltip sticky>{label}</Tooltip>
              </GeoJSON>
            )}
            <CircleMarker
              center={[d.centroid_lat, d.centroid_lon]}
              radius={8 + score / 8}
              pathOptions={{ color: "#fff", weight: 2, fillColor: color, fillOpacity: 0.95 }}
              eventHandlers={{ click: () => onSelect(d.dma_id) }}
            >
              <Tooltip direction="top" offset={[0, -6]}>
                <b>{d.name}</b>
                <br />
                {q ? patternInfo(q.pattern_type, lang).label : ""} · {t("common.score")} {num(score, 0)}
              </Tooltip>
            </CircleMarker>
            {showSites &&
              d.critical_sites.map((s) => (
                <CircleMarker
                  key={s.site_id}
                  center={[s.lat, s.lon]}
                  radius={6}
                  pathOptions={{ color: "#fff", weight: 2, fillColor: "#7c3aed", fillOpacity: 1 }}
                >
                  <Popup>
                    <b>{s.name}</b>
                    <br />
                    {s.site_type} · {d.name}
                  </Popup>
                </CircleMarker>
              ))}
          </React.Fragment>
        );
      })}

      {showReports &&
        reports
          .filter((r) => r.lat !== null && r.lon !== null)
          .map((r) => (
            <CircleMarker
              key={r.report_id}
              center={[r.lat as number, r.lon as number]}
              radius={5}
              pathOptions={{ color: "#fff", weight: 1.5, fillColor: "#0ea5e9", fillOpacity: 1 }}
            >
              <Popup>
                <span lang="bn">{r.text}</span>
                <br />
                <small>
                  {r.report_id} · {r.channel}
                </small>
              </Popup>
            </CircleMarker>
          ))}
    </MapContainer>
  );
}
