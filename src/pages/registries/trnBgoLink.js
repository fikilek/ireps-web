function clean(value) {
  const text = String(value ?? "").trim();
  return text && text.toUpperCase() !== "NAV" ? text : "";
}

function normalizeTargetType(type) {
  return clean(type).toUpperCase() || "USER";
}

export function resolveTrnBgoLink(row = {}) {
  const batchId = clean(row.bgoBatchId) || clean(row.batchId) || clean(row.tcId);
  if (!batchId) return null;

  const explicitKind = clean(row.bgoKind).toUpperCase();
  const channel = clean(row.originChannel).toUpperCase();
  const isMdBgo =
    explicitKind === "MD_BGO" ||
    channel === "MD_BGO" ||
    /^(MD_BGO_|BMD_)/i.test(batchId);
  const rowId = clean(row.bgoRowId) || clean(row.tcRowId);
  const path = isMdBgo ? "/operations/md-bgo-rows" : "/operations/trn-bgo-rows";
  const params = new URLSearchParams({ batchId });
  if (rowId) params.set("bgoRowId", rowId);

  return {
    kind: isMdBgo ? "MD_BGO" : "TRN_BGO",
    kindLabel: isMdBgo ? "MD BGO" : "TRN BGO",
    batchId,
    rowId,
    href: `${path}?${params.toString()}`,
  };
}

export function resolveTrnItoLink(row = {}) {
  // A TRN cannot belong to both BGO (bulk) and ITO (individual) lanes.
  if (resolveTrnBgoLink(row)) return null;

  const channel = clean(row.originChannel).toUpperCase();
  if (channel !== "OFFICE") return null;

  const trnId = clean(row.trnId || row.id);
  if (!trnId) return null;

  const targets = Array.isArray(row.assignmentTargets) ? row.assignmentTargets : [];
  const userTarget = targets.find(
    (target) => normalizeTargetType(target?.type || target?.targetType) === "USER" && clean(target?.id || target?.uid),
  );

  const workerUid =
    clean(userTarget?.id || userTarget?.uid) ||
    (Array.isArray(row.assignedUserIds) ? clean(row.assignedUserIds[0]) : "");
  if (!workerUid) return null;

  const workerName =
    clean(userTarget?.name || userTarget?.displayName || userTarget?.label) ||
    clean(row.createdForName) ||
    workerUid;

  const wardPcode = clean(row.wardPcode);
  const params = new URLSearchParams({
    workerUid,
    workerName,
    trnId,
  });
  if (wardPcode) params.set("wardPcode", wardPcode);

  return {
    lane: "ITO",
    kind: "ITO",
    kindLabel: "ITO",
    label: trnId,
    workerUid,
    workerName,
    wardPcode,
    trnId,
    href: `/operations/ito?${params.toString()}`,
  };
}

export const TRN_ORIGIN_OPTIONS = [
  { value: "ITO", label: "ITO" },
  { value: "TRN_BGO", label: "TRN BGO" },
  { value: "MD_BGO", label: "MD BGO" },
  { value: "FIELD", label: "Field" },
];

export function resolveTrnOrigin(row = {}) {
  const bgo = resolveTrnBgoLink(row);
  if (bgo) {
    return bgo.kind === "MD_BGO"
      ? { code: "MD_BGO", label: "MD BGO" }
      : { code: "TRN_BGO", label: "TRN BGO" };
  }

  const channel = clean(row.originChannel).toUpperCase();
  if (channel === "MD_BGO" || channel === "BMD") {
    return { code: "MD_BGO", label: "MD BGO" };
  }
  if (channel === "TRN_BGO" || channel === "BGO_TRN") {
    return { code: "TRN_BGO", label: "TRN BGO" };
  }
  if (channel === "OFFICE") return { code: "ITO", label: "ITO" };
  if (channel === "FIELD") return { code: "FIELD", label: "Field" };
  return { code: "NAv", label: "NAv" };
}

export function resolveTrnOriginLink(row = {}) {
  const bgo = resolveTrnBgoLink(row);
  if (bgo) {
    return {
      lane: "BGO",
      label: bgo.batchId,
      ...bgo,
    };
  }
  return resolveTrnItoLink(row);
}
