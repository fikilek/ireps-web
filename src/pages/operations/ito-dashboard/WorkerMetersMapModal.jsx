/* eslint-disable no-unused-vars -- JSX component tags are reported as unused by this project ESLint config. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { APIProvider, Map, useMap } from "@vis.gl/react-google-maps";
import { skipToken } from "@reduxjs/toolkit/query";
import { doc, getDoc } from "firebase/firestore";

import { db } from "../../../firebase";
import { useGetWardBoundaryByPcodeQuery } from "../../../redux/mapWardsApi";
import { NAV } from "../dashboard/operationsSummary";
import {
  WORKER_MAP_LEGEND,
  readWorkerLivePoint,
  resolveWorkerMapPoints,
} from "./workerMetersMap";

const googleMapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

const FALLBACK_CENTER = {
  lat: -26.461472069502317,
  lng: 28.50667220650696,
};

function parseGeometry(geometry) {
  if (!geometry) return null;

  if (typeof geometry === "string") {
    try {
      return JSON.parse(geometry);
    } catch {
      return null;
    }
  }

  return geometry;
}

function normalizeRing(ring) {
  if (!Array.isArray(ring)) return [];

  return ring
    .map((coordinate) => {
      const [lng, lat] = Array.isArray(coordinate) ? coordinate : [];
      return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
        ? { lat: Number(lat), lng: Number(lng) }
        : null;
    })
    .filter(Boolean);
}

function geoJsonGeometryToPolygonPaths(geometry) {
  if (!geometry) return [];

  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    const polygonPaths = geometry.coordinates
      .map(normalizeRing)
      .filter((ring) => ring.length >= 3);

    return polygonPaths.length > 0 ? [polygonPaths] : [];
  }

  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates
      .map((polygon) =>
        Array.isArray(polygon)
          ? polygon.map(normalizeRing).filter((ring) => ring.length >= 3)
          : [],
      )
      .filter((polygonPaths) => polygonPaths.length > 0);
  }

  return [];
}

function WardOutlineLayer({ geometry, hasPins }) {
  const map = useMap();
  const polygonsRef = useRef([]);

  const polygonPathSets = useMemo(
    () => geoJsonGeometryToPolygonPaths(parseGeometry(geometry)),
    [geometry],
  );

  useEffect(() => {
    polygonsRef.current.forEach((polygon) => polygon.setMap(null));
    polygonsRef.current = [];

    if (!map || !window.google?.maps || polygonPathSets.length === 0) return undefined;

    const bounds = new window.google.maps.LatLngBounds();

    const polygons = polygonPathSets.map((polygonPaths) => {
      polygonPaths.forEach((ring) => {
        ring.forEach((point) => bounds.extend(point));
      });

      const polygon = new window.google.maps.Polygon({
        paths: polygonPaths,
        strokeColor: "#0f766e",
        strokeOpacity: 0.85,
        strokeWeight: 2.5,
        fillColor: "#0f766e",
        fillOpacity: 0.06,
        clickable: false,
        zIndex: 10,
      });

      polygon.setMap(map);
      return polygon;
    });

    polygonsRef.current = polygons;

    if (!hasPins && !bounds.isEmpty()) {
      map.fitBounds(bounds, 42);
    }

    return () => {
      polygonsRef.current.forEach((item) => item.setMap(null));
      polygonsRef.current = [];
    };
  }, [map, polygonPathSets, hasPins]);

  return null;
}

function WorkerMetersLayer({
  markers,
  selectedId,
  workerLivePoint,
  workerName,
  onSelect,
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !window.google?.maps) return undefined;

    const created = [];
    const bounds = new window.google.maps.LatLngBounds();

    for (const item of markers) {
      const isSelected = item.id === selectedId;
      const position = { lat: item.lat, lng: item.lng };

      bounds.extend(position);

      const marker = new window.google.maps.Marker({
        map,
        position,
        title: `${item.meterNo} · ${item.letter} · ${item.status.label}`,
        zIndex: isSelected ? 40 : 25,
        label: {
          text: item.status.badge,
          color: "#ffffff",
          fontSize: "11px",
          fontWeight: "700",
        },
        icon: {
          path: window.google.maps.SymbolPath.CIRCLE,
          scale: isSelected ? 12 : 9.5,
          fillColor: item.status.color,
          fillOpacity: 1,
          strokeColor: isSelected ? "#0f172a" : "#ffffff",
          strokeWeight: isSelected ? 3 : 2,
        },
      });

      marker.addListener("click", () => onSelect?.(item.id));
      created.push(marker);
    }

    if (workerLivePoint) {
      const livePos = { lat: workerLivePoint.lat, lng: workerLivePoint.lng };
      bounds.extend(livePos);

      const workerMarker = new window.google.maps.Marker({
        map,
        position: livePos,
        title: `${workerName || "Field worker"} (live location)`,
        zIndex: 35,
        label: {
          text: "W",
          color: "#ffffff",
          fontSize: "10px",
          fontWeight: "800",
        },
        icon: {
          path: window.google.maps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: "#0f172a",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });

      created.push(workerMarker);
    }

    if (!bounds.isEmpty() && !selectedId) {
      map.fitBounds(bounds, 56);
    }

    return () => {
      created.forEach((m) => m.setMap(null));
    };
  }, [map, markers, selectedId, workerLivePoint, workerName, onSelect]);

  return null;
}

export default function WorkerMetersMapModal({
  worker,
  jobs = [],
  wardPcode = "",
  wardNo = "",
  liveLocation = null,
  onOpenMeter = null,
  onClose,
}) {
  const [metersById, setMetersById] = useState({});
  const [premisesById, setPremisesById] = useState({});
  const [loadingCoords, setLoadingCoords] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [selectedId, setSelectedId] = useState(null);

  const { data: wardBoundary } = useGetWardBoundaryByPcodeQuery(
    wardPcode ? { wardPcode } : skipToken,
  );

  const astIds = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.astId).filter(Boolean))),
    [jobs],
  );
  const premiseIds = useMemo(
    () => Array.from(new Set(jobs.map((job) => job.premiseId).filter(Boolean))),
    [jobs],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadLocations() {
      if (!astIds.length && !premiseIds.length) {
        setMetersById({});
        setPremisesById({});
        setLoadingCoords(false);
        return;
      }

      setLoadingCoords(true);
      setLoadError("");

      try {
        const [meterSnaps, premiseSnaps] = await Promise.all([
          Promise.all(astIds.map((id) => getDoc(doc(db, "asts", id)))),
          Promise.all(premiseIds.map((id) => getDoc(doc(db, "premises", id)))),
        ]);

        if (cancelled) return;

        const nextMeters = {};
        for (const snap of meterSnaps) {
          if (snap.exists()) nextMeters[snap.id] = { id: snap.id, ...snap.data() };
        }

        const nextPremises = {};
        for (const snap of premiseSnaps) {
          if (snap.exists()) nextPremises[snap.id] = { id: snap.id, ...snap.data() };
        }

        setMetersById(nextMeters);
        setPremisesById(nextPremises);
      } catch (error) {
        if (!cancelled) {
          setLoadError(error?.message || "Could not load meter coordinates.");
        }
      } finally {
        if (!cancelled) setLoadingCoords(false);
      }
    }

    loadLocations();

    return () => {
      cancelled = true;
    };
  }, [astIds, premiseIds]);

  const { located, missingGps } = useMemo(
    () => resolveWorkerMapPoints({ jobs, metersById, premisesById }),
    [jobs, metersById, premisesById],
  );

  const workerLivePoint = useMemo(
    () => readWorkerLivePoint(liveLocation),
    [liveLocation],
  );

  const selectedJob = useMemo(
    () => located.find((item) => item.id === selectedId) || null,
    [located, selectedId],
  );

  const defaultCenter = useMemo(() => {
    if (located.length) return { lat: located[0].lat, lng: located[0].lng };
    if (workerLivePoint) return workerLivePoint;

    const cLat = Number(wardBoundary?.centroid?.lat ?? wardBoundary?.centroid?.latitude);
    const cLng = Number(wardBoundary?.centroid?.lng ?? wardBoundary?.centroid?.longitude);
    if (Number.isFinite(cLat) && Number.isFinite(cLng)) return { lat: cLat, lng: cLng };

    return FALLBACK_CENTER;
  }, [located, workerLivePoint, wardBoundary]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event) {
      if (event.key === "Escape") onClose?.();
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  if (typeof document === "undefined" || !worker) return null;

  return createPortal(
    <div
      style={styles.overlay}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section
        style={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="worker-meters-map-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header style={styles.header}>
          <div style={styles.headerText}>
            <div style={styles.eyebrow}>Worker Meters Map</div>
            <h2 id="worker-meters-map-title" style={styles.title}>
              {worker.name}
            </h2>
            <div style={styles.contextLine}>
              <span>
                <strong>Provider:</strong> {worker.provider || worker.role || NAV}
              </span>
              <span>
                <strong>Ward:</strong> {wardNo || wardPcode || NAV}
              </span>
              <span>
                <strong>Total meters:</strong> {jobs.length}
              </span>
              <span>
                <strong>On map:</strong> {located.length}
              </span>
              {missingGps.length ? (
                <span style={styles.missingWarn}>
                  <strong>Missing GPS:</strong> {missingGps.length}
                </span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            style={styles.closeButton}
            onClick={onClose}
            aria-label={`Close map for ${worker.name}`}
          >
            Close
          </button>
        </header>

        <div style={styles.body}>
          <div style={styles.legend}>
            {WORKER_MAP_LEGEND.map((item) => (
              <span key={item.label} style={styles.legendItem}>
                <span style={{ ...styles.legendDot, background: item.color }}>
                  {item.badge}
                </span>
                {item.label}
              </span>
            ))}
            {workerLivePoint ? (
              <span style={styles.legendItem}>
                <span style={{ ...styles.legendDot, background: "#0f172a" }}>W</span>
                Worker live GPS
              </span>
            ) : null}
          </div>

          {loadError ? (
            <div style={styles.errorCard}>
              <strong>Could not load all meter locations.</strong>
              <span>{loadError}</span>
            </div>
          ) : null}

          {loadingCoords ? (
            <div style={styles.stateCard}>
              <strong>Loading meter coordinates...</strong>
              <span>Reading GPS positions for {jobs.length} jobs.</span>
            </div>
          ) : !googleMapsApiKey ? (
            <div style={styles.stateCard}>
              <strong>Google Maps key missing.</strong>
              <span>VITE_GOOGLE_MAPS_API_KEY is required to display the map.</span>
            </div>
          ) : located.length === 0 && !workerLivePoint ? (
            <div style={styles.stateCard}>
              <strong>No GPS coordinates available for these meters.</strong>
              <span>
                None of the {jobs.length} jobs for {worker.name} have meter or premise GPS coordinates recorded.
              </span>
            </div>
          ) : (
            <div style={styles.mapShell}>
              <APIProvider apiKey={googleMapsApiKey}>
                <Map
                  defaultCenter={defaultCenter}
                  defaultZoom={15}
                  mapTypeId="roadmap"
                  gestureHandling="greedy"
                  disableDefaultUI={false}
                  style={{ width: "100%", height: "100%" }}
                  onClick={() => setSelectedId(null)}
                >
                  <WardOutlineLayer
                    geometry={wardBoundary?.geometry}
                    hasPins={located.length > 0 || Boolean(workerLivePoint)}
                  />
                  <WorkerMetersLayer
                    markers={located}
                    selectedId={selectedId}
                    workerLivePoint={workerLivePoint}
                    workerName={worker.name}
                    onSelect={setSelectedId}
                  />
                </Map>
              </APIProvider>
            </div>
          )}

          {selectedJob ? (
            <div style={styles.selectedCard}>
              <div style={styles.selectedMain}>
                <div style={styles.selectedTitleRow}>
                  <strong style={styles.selectedMeter}>{selectedJob.meterNo}</strong>
                  <span style={styles.workTag}>{selectedJob.letter}</span>
                  <span
                    style={{
                      ...styles.statusTag,
                      background: selectedJob.status.softBg,
                      color: selectedJob.status.text,
                    }}
                  >
                    {selectedJob.status.label}
                  </span>
                  <span style={styles.gpsTag}>{selectedJob.gpsSource}</span>
                </div>
                <div style={styles.selectedMeta}>
                  <span>ERF {selectedJob.erfNo}</span>
                  <span>·</span>
                  <span>{selectedJob.address}</span>
                </div>
              </div>
              {onOpenMeter ? (
                <button
                  type="button"
                  style={styles.openMeterButton}
                  onClick={() => onOpenMeter(selectedJob.id)}
                >
                  Open meter details
                </button>
              ) : null}
            </div>
          ) : located.length > 0 ? (
            <p style={styles.hint}>Click any marker on the map to inspect its meter and job status.</p>
          ) : null}

          {!loadingCoords && missingGps.length > 0 ? (
            <div style={styles.missingBox}>
              <strong>Meters without GPS coordinates ({missingGps.length}):</strong>
              <ul style={styles.missingList}>
                {missingGps.map((item) => (
                  <li key={item.id}>
                    <strong>{item.meterNo}</strong> · {item.letter} · {item.status.label} · ERF {item.erfNo} · {item.address}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <footer style={styles.footer}>
          <span style={styles.sourceNote}>
            Showing live ITO jobs for {worker.name} in the current ward and transaction filter.
          </span>
          <button type="button" style={styles.doneButton} onClick={onClose}>
            Close
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

const styles = {
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 3300,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "1rem",
    background: "rgba(15, 23, 42, 0.68)",
    backdropFilter: "blur(2px)",
  },
  modal: {
    width: "min(1160px, 96vw)",
    maxHeight: "92vh",
    display: "grid",
    gridTemplateRows: "auto minmax(0, 1fr) auto",
    background: "#ffffff",
    borderRadius: "1rem",
    boxShadow: "0 28px 80px rgba(15, 23, 42, 0.38)",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "1rem",
    padding: "1rem 1.25rem",
    borderBottom: "1px solid #e2e8f0",
    background: "#ffffff",
  },
  headerText: { minWidth: 0 },
  eyebrow: {
    marginBottom: "0.2rem",
    color: "#64748b",
    fontSize: "0.74rem",
    fontWeight: 900,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
  },
  title: { margin: 0, color: "#0f172a", fontSize: "1.45rem", lineHeight: 1.2 },
  contextLine: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.35rem 1rem",
    marginTop: "0.45rem",
    color: "#475569",
    fontSize: "0.86rem",
  },
  missingWarn: { color: "#b45309" },
  closeButton: {
    flex: "0 0 auto",
    border: "1px solid #cbd5e1",
    borderRadius: "0.55rem",
    background: "#ffffff",
    color: "#0f172a",
    padding: "0.48rem 0.75rem",
    font: "inherit",
    fontWeight: 800,
    cursor: "pointer",
  },
  body: {
    minHeight: 0,
    overflowY: "auto",
    padding: "0.85rem 1.25rem 1rem",
    background: "#f8fafc",
    display: "flex",
    flexDirection: "column",
    gap: "0.75rem",
  },
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.5rem 1rem",
    alignItems: "center",
    fontSize: "0.82rem",
    color: "#334155",
  },
  legendItem: { display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 600 },
  legendDot: {
    width: "1.2rem",
    height: "1.2rem",
    borderRadius: "999px",
    color: "#ffffff",
    fontSize: "0.68rem",
    fontWeight: 800,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  mapShell: {
    width: "100%",
    height: "min(62vh, 580px)",
    minHeight: "380px",
    border: "1px solid #cbd5e1",
    borderRadius: "0.85rem",
    overflow: "hidden",
    background: "#e2e8f0",
  },
  stateCard: {
    display: "grid",
    gap: "0.35rem",
    padding: "1rem",
    border: "1px solid #cbd5e1",
    borderRadius: "0.75rem",
    background: "#ffffff",
    color: "#334155",
  },
  errorCard: {
    display: "grid",
    gap: "0.35rem",
    padding: "0.85rem 1rem",
    border: "1px solid #fecaca",
    borderRadius: "0.75rem",
    background: "#fef2f2",
    color: "#991b1b",
  },
  selectedCard: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.75rem",
    padding: "0.75rem 1rem",
    border: "1px solid #bfdbfe",
    borderRadius: "0.75rem",
    background: "#ffffff",
  },
  selectedMain: { display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 },
  selectedTitleRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.45rem" },
  selectedMeter: { fontSize: "1rem", color: "#0f172a" },
  workTag: {
    padding: "0.12rem 0.45rem",
    borderRadius: "0.4rem",
    background: "#e2e8f0",
    color: "#0f172a",
    fontSize: "0.75rem",
    fontWeight: 800,
  },
  statusTag: {
    padding: "0.12rem 0.5rem",
    borderRadius: "999px",
    fontSize: "0.75rem",
    fontWeight: 800,
  },
  gpsTag: { fontSize: "0.75rem", color: "#64748b" },
  selectedMeta: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.35rem",
    fontSize: "0.84rem",
    color: "#475569",
  },
  openMeterButton: {
    border: "1px solid #93c5fd",
    borderRadius: "0.55rem",
    background: "#eff6ff",
    color: "#1d4ed8",
    padding: "0.45rem 0.8rem",
    font: "inherit",
    fontSize: "0.84rem",
    fontWeight: 800,
    cursor: "pointer",
  },
  hint: { margin: 0, fontSize: "0.82rem", color: "#64748b" },
  missingBox: {
    padding: "0.75rem 1rem",
    border: "1px solid #fde68a",
    borderRadius: "0.75rem",
    background: "#fffbeb",
    color: "#78350f",
    fontSize: "0.84rem",
  },
  missingList: { margin: "0.4rem 0 0", paddingLeft: "1.2rem", display: "grid", gap: "0.2rem" },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "1rem",
    padding: "0.8rem 1.25rem",
    borderTop: "1px solid #e2e8f0",
    background: "#ffffff",
  },
  sourceNote: { color: "#64748b", fontSize: "0.8rem" },
  doneButton: {
    flex: "0 0 auto",
    border: 0,
    borderRadius: "0.55rem",
    background: "#0f172a",
    color: "#ffffff",
    padding: "0.55rem 0.85rem",
    font: "inherit",
    fontWeight: 850,
    cursor: "pointer",
  },
};
