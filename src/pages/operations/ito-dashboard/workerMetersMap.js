import { NAV } from "../dashboard/operationsSummary.js";

const STATUS_META = Object.freeze({
  ISSUED: { key: "issued", label: "Issued", color: "#2563eb", softBg: "#eff6ff", text: "#1d4ed8", badge: "I" },
  REASSIGNED: { key: "issued", label: "Issued", color: "#2563eb", softBg: "#eff6ff", text: "#1d4ed8", badge: "I" },
  ACCEPTED: { key: "accepted", label: "Accepted", color: "#d97706", softBg: "#fffbeb", text: "#b45309", badge: "A" },
  COMPLETED: { key: "completed", label: "Completed", color: "#16a34a", softBg: "#f0fdf4", text: "#15803d", badge: "C" },
  "QA PASS": { key: "qaPass", label: "QA PASS", color: "#0f766e", softBg: "#f0fdfa", text: "#0f766e", badge: "P" },
  "QA FAIL": { key: "qaFail", label: "QA FAIL", color: "#dc2626", softBg: "#fef2f2", text: "#b91c1c", badge: "F" },
});

export const WORKER_MAP_LEGEND = Object.freeze([
  STATUS_META.ISSUED,
  STATUS_META.ACCEPTED,
  STATUS_META.COMPLETED,
  STATUS_META["QA PASS"],
  STATUS_META["QA FAIL"],
]);

const upper = (value) => String(value ?? "").trim().toUpperCase();

export function statusMetaForJob(state) {
  return (
    STATUS_META[upper(state)] || {
      key: "other",
      label: String(state || NAV),
      color: "#475569",
      softBg: "#f1f5f9",
      text: "#334155",
      badge: "?",
    }
  );
}

export function isValidPoint(lat, lng) {
  const latNum = Number(lat);
  const lngNum = Number(lng);

  return (
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180 &&
    (latNum !== 0 || lngNum !== 0)
  );
}

function readPoint(candidates) {
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;

    const lat = candidate.lat ?? candidate.latitude;
    const lng = candidate.lng ?? candidate.longitude;

    if (isValidPoint(lat, lng)) {
      return { lat: Number(lat), lng: Number(lng) };
    }
  }

  return null;
}

export function readMeterLocation(meterDoc) {
  if (!meterDoc) return null;

  return readPoint([
    meterDoc?.ast?.location?.gps,
    meterDoc?.ast?.location,
    meterDoc?.location?.gps,
    meterDoc?.location,
    meterDoc?.gps,
  ]);
}

export function readPremiseLocation(premiseDoc) {
  if (!premiseDoc) return null;

  return readPoint([
    premiseDoc?.location?.gps,
    premiseDoc?.location,
    premiseDoc?.gps,
  ]);
}

export function readWorkerLivePoint(liveLocation) {
  const point = readPoint([liveLocation?.location, liveLocation]);
  return point;
}

/**
 * Resolve every job held by a worker into map-ready markers and unlocated jobs.
 * Never invents coordinates (`UI-R008`): jobs with neither meter GPS nor premise GPS
 * are returned in `missingGps` so the modal can report them honestly.
 */
export function resolveWorkerMapPoints({
  jobs = [],
  metersById = {},
  premisesById = {},
} = {}) {
  const located = [];
  const missingGps = [];
  const seenCoords = new Map();

  for (const job of Array.isArray(jobs) ? jobs : []) {
    const meterDoc = job?.astId ? metersById[job.astId] || null : null;
    const premiseDoc = job?.premiseId ? premisesById[job.premiseId] || null : null;
    const meterPoint = readMeterLocation(meterDoc);
    const premisePoint = readPremiseLocation(premiseDoc);
    const basePoint = meterPoint || premisePoint;
    const status = statusMetaForJob(job?.state);

    if (!basePoint) {
      missingGps.push({ ...job, status });
      continue;
    }

    const coordKey = `${basePoint.lat.toFixed(6)},${basePoint.lng.toFixed(6)}`;
    const overlapIndex = seenCoords.get(coordKey) || 0;
    seenCoords.set(coordKey, overlapIndex + 1);

    // Slight deterministic offset (~4m) only when multiple jobs share identical coordinates
    // so every marker remains clickable on the map.
    const angle = overlapIndex * (Math.PI / 3);
    const radius = overlapIndex === 0 ? 0 : 0.00004;

    located.push({
      ...job,
      status,
      gpsSource: meterPoint ? "Meter GPS" : "Premise GPS",
      lat: basePoint.lat + Math.sin(angle) * radius,
      lng: basePoint.lng + Math.cos(angle) * radius,
      exactLat: basePoint.lat,
      exactLng: basePoint.lng,
    });
  }

  return { located, missingGps };
}
