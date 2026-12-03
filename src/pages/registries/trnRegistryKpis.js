import { isSubmittedRegistryTrn } from "../../utils/trnQa.js";
import { resolveTrnOrigin } from "./trnBgoLink.js";

export const KPI_SCOPES = {
  ALL: "A",
  UNSUBMITTED: "B",
  SUBMITTED: "C",
};

const MAX_REASON_CHIPS = 6;
const NAV_PLACEHOLDERS = new Set(["", "NAV", "N/AV", "N/A", "-"]);

function upperText(value) {
  return String(value ?? "").trim().toUpperCase();
}

export function getTrnWorkflowState(row) {
  return upperText(row?.workflowState || row?.workflow?.state);
}

export function getTrnAccessCode(row) {
  const code = upperText(row?.hasAccess ?? row?.accessData?.access?.hasAccess);
  if (code === "YES") return "YES";
  if (code === "NO") return "NO";
  return "OTHER";
}

export function getTrnUtilityCode(row) {
  const meterType = upperText(row?.meterType);
  if (meterType === "ELECTRICITY") return "ELECTRICITY";
  if (meterType === "WATER") return "WATER";
  return "UNKNOWN";
}

export function getTrnOriginBucket(row, resolveOriginCode) {
  const code = upperText(
    resolveOriginCode ? resolveOriginCode(row) : resolveTrnOrigin(row)?.code,
  );
  if (code === "TRN_BGO" || code === "MD_BGO" || code === "BGO") return "BGO";
  if (code === "ITO") return "ITO";
  if (code === "FIELD") return "FIELD";
  return "OTHER";
}

export function normalizeNoAccessReason(row) {
  const raw = String(row?.accessReason ?? "").trim();
  if (NAV_PLACEHOLDERS.has(raw.toUpperCase())) return "Unspecified / NAv";
  return raw;
}

function defaultQaLifecycleStatus(row) {
  if (getTrnAccessCode(row) === "NO") return "NOT_ELIGIBLE";
  const state = getTrnWorkflowState(row);
  return ["COMPLETED", "QA PASS", "QA FAIL"].includes(state) ? state : "NOT_ELIGIBLE";
}

export function formatPct(part, whole) {
  if (!whole) return "0%";
  const pct = (part / whole) * 100;
  return pct >= 10 || pct === 0 || Number.isInteger(pct)
    ? `${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%`
    : `${pct.toFixed(1)}%`;
}

export function summariseTrnRegistryKpis(
  trnRows = [],
  { qaLifecycleStatus = defaultQaLifecycleStatus, resolveOriginCode } = {},
) {
  const rows = Array.isArray(trnRows) ? trnRows : [];
  const total = rows.length;

  const bStates = { CREATED: 0, ISSUED: 0, ACCEPTED: 0, OTHER: 0 };
  const cAccess = { D: 0, E: 0, OTHER: 0 };
  const cUtility = { ELECTRICITY: 0, WATER: 0, UNKNOWN: 0 };
  const dQa = { COMPLETED: 0, "QA PASS": 0, "QA FAIL": 0, OTHER: 0 };
  const dOrigin = { BGO: 0, ITO: 0, FIELD: 0, OTHER: 0 };
  const reasonMap = new Map();

  let unsubmittedCount = 0;
  let submittedCount = 0;

  for (const row of rows) {
    if (!isSubmittedRegistryTrn(row)) {
      unsubmittedCount += 1;
      const state = getTrnWorkflowState(row);
      if (state === "CREATED" || state === "ISSUED" || state === "ACCEPTED") {
        bStates[state] += 1;
      } else {
        bStates.OTHER += 1;
      }
      continue;
    }

    submittedCount += 1;
    const utility = getTrnUtilityCode(row);
    cUtility[utility] += 1;

    const access = getTrnAccessCode(row);
    if (access === "YES") {
      cAccess.D += 1;

      const qa = qaLifecycleStatus(row);
      if (qa === "COMPLETED" || qa === "QA PASS" || qa === "QA FAIL") {
        dQa[qa] += 1;
      } else {
        dQa.OTHER += 1;
      }

      const origin = getTrnOriginBucket(row, resolveOriginCode);
      dOrigin[origin] += 1;
    } else if (access === "NO") {
      cAccess.E += 1;
      const reason = normalizeNoAccessReason(row);
      reasonMap.set(reason, (reasonMap.get(reason) || 0) + 1);
    } else {
      cAccess.OTHER += 1;
    }
  }

  const sortedReasons = Array.from(reasonMap.entries())
    .map(([label, count]) => ({ key: label, label, count, groupedKeys: null }))
    .sort((a, b) => {
      if (a.label === "Unspecified / NAv") return 1;
      if (b.label === "Unspecified / NAv") return -1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

  let reasons = sortedReasons;
  if (sortedReasons.length > MAX_REASON_CHIPS) {
    const head = sortedReasons.slice(0, MAX_REASON_CHIPS - 1);
    const tail = sortedReasons.slice(MAX_REASON_CHIPS - 1);
    const tailCount = tail.reduce((sum, item) => sum + item.count, 0);
    reasons = [
      ...head,
      {
        key: "__OTHER_REASONS__",
        label: "Other Reasons",
        count: tailCount,
        groupedKeys: tail.map((item) => item.key),
      },
    ];
  }

  return {
    total,
    unsubmitted: {
      count: unsubmittedCount,
      states: bStates,
    },
    submitted: {
      count: submittedCount,
      access: cAccess,
      utility: cUtility,
    },
    access: {
      count: cAccess.D,
      qa: dQa,
      origin: dOrigin,
    },
    noAccess: {
      count: cAccess.E,
      reasons,
    },
  };
}

export function getTrnRegistryScopeRows(trnRows = [], scope = KPI_SCOPES.SUBMITTED, requestedTrnId = "") {
  const rows = Array.isArray(trnRows) ? trnRows : [];
  if (scope === KPI_SCOPES.ALL) return rows;
  if (scope === KPI_SCOPES.UNSUBMITTED) {
    return rows.filter((row) => !isSubmittedRegistryTrn(row));
  }
  return rows.filter(
    (row) => isSubmittedRegistryTrn(row) || (requestedTrnId && row?.trnId === requestedTrnId),
  );
}

export function matchesTrnKpiFilter(
  row,
  kpiFilter,
  { qaLifecycleStatus = defaultQaLifecycleStatus, resolveOriginCode } = {},
) {
  if (!kpiFilter) return true;

  switch (kpiFilter.kind) {
    case "unsubmittedState": {
      if (isSubmittedRegistryTrn(row)) return false;
      const state = getTrnWorkflowState(row);
      if (kpiFilter.value === "OTHER") {
        return state !== "CREATED" && state !== "ISSUED" && state !== "ACCEPTED";
      }
      return state === kpiFilter.value;
    }
    case "subScope": {
      if (!isSubmittedRegistryTrn(row)) return false;
      const access = getTrnAccessCode(row);
      if (kpiFilter.value === "D") return access === "YES";
      if (kpiFilter.value === "E") return access === "NO";
      return access === "OTHER";
    }
    case "utility": {
      if (!isSubmittedRegistryTrn(row)) return false;
      return getTrnUtilityCode(row) === kpiFilter.value;
    }
    case "qa": {
      if (!isSubmittedRegistryTrn(row) || getTrnAccessCode(row) !== "YES") return false;
      const qa = qaLifecycleStatus(row);
      if (kpiFilter.value === "OTHER") {
        return qa !== "COMPLETED" && qa !== "QA PASS" && qa !== "QA FAIL";
      }
      return qa === kpiFilter.value;
    }
    case "origin": {
      if (!isSubmittedRegistryTrn(row) || getTrnAccessCode(row) !== "YES") return false;
      return getTrnOriginBucket(row, resolveOriginCode) === kpiFilter.value;
    }
    case "naReason": {
      if (!isSubmittedRegistryTrn(row) || getTrnAccessCode(row) !== "NO") return false;
      const reason = normalizeNoAccessReason(row);
      if (Array.isArray(kpiFilter.groupedKeys)) {
        return kpiFilter.groupedKeys.includes(reason);
      }
      return reason === kpiFilter.value;
    }
    default:
      return true;
  }
}
