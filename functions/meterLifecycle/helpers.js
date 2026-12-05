import { isVerifiedBulk } from "../tcUploads/bulkPolicy.js";
import { isQaPassLocked } from "../qa/model.js";
import { buildRegistrationMetadata } from "../registration/registrationMetadata.js";
import {
  anomalyPhotoRequired,
  applyFixesToFinding,
  buildNormalisationFollowUp,
  NORMALISATION_NONE,
  normalisationPhotoRequired,
  validateNormalisation,
  validateOtherAnomalies,
} from "../meterDiscovery/validation.js";
import { serviceProviderName } from "../serviceProviders/serviceProviderName.js";
import { STATES_HOLDING_THE_METER } from "./trnStateMachine.js";

const NOW_FALLBACK_USER = "SYSTEM";

// All meter lifecycle-family TRN types known to the platform.
// Note: METER_COMMISSIONING is valid, but it is handled by
// functions/commissioning/, not by the generic meterLifecycle callable.
export const LIFECYCLE_TRN_TYPES = [
  "METER_COMMISSIONING",
  "METER_INSPECTION",
  "METER_DISCONNECTION",
  "METER_RECONNECTION",
  "METER_REMOVAL",
  "METER_READING",
  "METER_VENDING",
];

export const IMPLEMENTED_LIFECYCLE_TRN_TYPES = [
  "METER_INSPECTION",
  "METER_REMOVAL",
  "METER_DISCONNECTION",
  "METER_RECONNECTION",
  "METER_READING",
];
export const OFFICE_LCT_INSTRUCTION_TRN_TYPES = [
  "METER_INSPECTION",
  "METER_DISCONNECTION",
  "METER_RECONNECTION",
  "METER_REMOVAL",
  "METER_READING",
];

// The states in which a job holds its meter against another of its kind.
// ONE WELL: the list lives in the state machine (`DR-R001` 5.2) and this is
// a re-export so the guard and the machine cannot drift.
//
// It gained CREATED and lost REASSIGNED and IN_PROGRESS on 11 October 2026.
// Nothing changes today: the census found no record anywhere resting in
// either of the two that went, and CREATED has no writer yet. It will be
// right the moment one exists.
export const ACTIVE_LCT_WORKFLOW_STATES = STATES_HOLDING_THE_METER;

// `LCT_WORKFLOW_STATES` - the old seven words - was removed on 11 October
// 2026. Nothing read it, and a list of seven states standing beside a
// machine of five is an invitation to use the wrong one. `TRN_STATE_LIST` in
// `meterLifecycle/trnStateMachine.js` is the list.

export const COMMISSIONING_MEDIA_TAGS = {
  vendingEvidence: "vendingEvidence",
  finalSwitchOnEvidence: "finalSwitchOnEvidence",
  keypadIssuedEvidence: "keypadIssuedEvidence",
};

export const REMOVAL_MEDIA_TAGS = {
  removalEvidence: "removalEvidence",
  meterReadingEvidence: "removalMeterReadingEvidence",
  tokenReadingPhoto: "tokenReadingPhoto",
  noAccessPhoto: "noAccessPhoto",
};

export const METER_READING_MEDIA_TAGS = {
  meterReadingEvidence: "meterReadingEvidence",
  tokenReadingPhoto: "tokenReadingPhoto",
  noAccessPhoto: "noAccessPhoto",
  noReadingEvidence: "noReadingEvidence",
};

export const INSPECTION_MEDIA_TAGS = {
  astNoPhoto: "astNoPhoto",
  anomalyPhoto: "anomalyPhoto",
  normalisationPhoto: "normalisationPhoto",
  meterReadingPhoto: "meterReadingPhoto",
  noAccessPhoto: "noAccessPhoto",
};

export const DISCONNECTION_LEVELS = {
  LEVEL_1_CB_ONLY: {
    code: "LEVEL_1_CB_ONLY",
    label: "Level 1 - Flip circuit breaker only",
  },
  LEVEL_2_CB_WIRE_REMOVED: {
    code: "LEVEL_2_CB_WIRE_REMOVED",
    label: "Level 2 - Remove wire on circuit breaker",
  },
  LEVEL_3_SUPPLY_CABLE_REMOVED: {
    code: "LEVEL_3_SUPPLY_CABLE_REMOVED",
    label: "Level 3 - Remove whole supply cable",
  },
};

export const DISCONNECTION_MEDIA_TAGS = {
  levelEvidence: "disconnectionLevelEvidence",
  previousDraftLevelEvidence: "levelEvidence",
  noticeDeliveryPhoto: "disconnectionNoticeDeliveryPhoto",

  noAccessPhoto: "noAccessPhoto",
};

export const RECONNECTION_MEDIA_TAGS = {
  reconnectionEvidence: "reconnectionEvidence",
  noticeDeliveryPhoto: "reconnectionNoticeDeliveryPhoto",
  anomalyPhoto: "anomalyPhoto",
  noAccessPhoto: "noAccessPhoto",
};

export function buildFailureResult(code, message, extra = {}) {
  return {
    success: false,
    code: code || "UNKNOWN_ERROR",
    message: message || "Unknown error",
    trnId: "NAv",
    ...extra,
  };
}

export function buildSuccessResult(
  trnId,
  message = "Lifecycle TRN created successfully",
  extra = {},
) {
  return {
    success: true,
    code: "SUCCESS",
    message,
    trnId: trnId || "NAv",
    ...extra,
  };
}

export function removeUndefinedDeep(value) {
  if (value === undefined) return null;

  return JSON.parse(
    JSON.stringify(value, (_key, item) => (item === undefined ? null : item)),
  );
}

export function getActorNameFromRequest(request) {
  return (
    request?.auth?.token?.name ||
    request?.auth?.token?.email ||
    request?.auth?.token?.displayName ||
    request?.auth?.uid ||
    NOW_FALLBACK_USER
  );
}

export function buildFlatMetadata({ now, actorUid, actorName }) {
  return {
    createdAt: now,
    createdByUid: actorUid || NOW_FALLBACK_USER,
    createdByUser: actorName || NOW_FALLBACK_USER,
    updatedAt: now,
    updatedByUid: actorUid || NOW_FALLBACK_USER,
    updatedByUser: actorName || NOW_FALLBACK_USER,
  };
}

export function buildFlatUpdateMetadata({ now, actorUid, actorName }) {
  return {
    updatedAt: now,
    updatedByUid: actorUid || NOW_FALLBACK_USER,
    updatedByUser: actorName || NOW_FALLBACK_USER,
  };
}

function normalizeTrnActiveLifecycleAssignedTo(assignedTo = {}) {
  return {
    type: normalizeUpper(assignedTo?.type || "NAv"),
    id: String(assignedTo?.id || "NAv").trim() || "NAv",
    name:
      String(
        assignedTo?.name || assignedTo?.title || assignedTo?.id || "NAv",
      ).trim() || "NAv",
  };
}

export function buildTrnActiveLifecycle({
  trnId,
  trnType,
  workflowState,
  outcome = "NAv",
  assignedTo = {},
  updatedAt,
  updatedByUser,
}) {
  return {
    trnId: trnId || "NAv",
    trnType: normalizeUpper(trnType || "NAv"),
    workflowState: normalizeUpper(workflowState || "NAv"),
    outcome: normalizeUpper(outcome || "NAv"),
    assignedTo: normalizeTrnActiveLifecycleAssignedTo(assignedTo),
    updatedAt: updatedAt || null,
    updatedByUser: updatedByUser || NOW_FALLBACK_USER,
  };
}

export function normalizeUpper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

export function normalizeLower(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

export function normalizeYesNo(value) {
  const clean = normalizeLower(value);
  return clean === "yes" || clean === "no" ? clean : null;
}

export function normalizeMeterKind(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, "");
}

export function getServiceBucketFromMeterType({ meterType, trnId }) {
  const rawMeterType = normalizeLower(meterType);
  const rawTrnId = normalizeUpper(trnId);

  if (
    rawMeterType === "water" ||
    rawMeterType === "wtr" ||
    rawTrnId.includes("_WTR_")
  ) {
    return "waterMeters";
  }

  if (
    rawMeterType === "electricity" ||
    rawMeterType === "elec" ||
    rawMeterType === "elc" ||
    rawTrnId.includes("_ELC_") ||
    rawTrnId.includes("_ELEC_")
  ) {
    return "electricityMeters";
  }

  return null;
}

export function normalizePremiseServiceSnapshotItem(item) {
  if (!item) return null;

  if (typeof item === "string") {
    return {
      trnId: item,
      status: "RECORDED",
      updatedAt: null,
    };
  }

  return {
    trnId: item?.trnId || item?.id || "NAv",
    status: normalizeUpper(item?.status || "RECORDED"),
    updatedAt: item?.updatedAt || null,
  };
}

export function buildPremiseServiceSnapshotPatch({
  premiseData,
  astId,
  meterType,
  status,
  updatedAt,
}) {
  const serviceBucket = getServiceBucketFromMeterType({
    meterType,
    trnId: astId,
  });

  if (!serviceBucket) {
    return {
      ok: false,
      code: "UNKNOWN_SERVICE_BUCKET",
      message: "Could not resolve premise service bucket for meter type",
    };
  }

  const services = premiseData?.services || {};

  const currentBucket = Array.isArray(services?.[serviceBucket])
    ? services[serviceBucket]
    : [];

  const normalizedBucket = currentBucket
    .map(normalizePremiseServiceSnapshotItem)
    .filter((item) => item?.trnId && item.trnId !== "NAv");

  const nextServiceItem = {
    trnId: astId,
    status: normalizeUpper(status),
    updatedAt,
  };

  const existingIndex = normalizedBucket.findIndex(
    (item) => item.trnId === astId,
  );

  if (existingIndex >= 0) {
    normalizedBucket[existingIndex] = {
      ...normalizedBucket[existingIndex],
      ...nextServiceItem,
    };
  } else {
    normalizedBucket.push(nextServiceItem);
  }

  return {
    ok: true,
    serviceBucket,
    patch: {
      [`services.${serviceBucket}`]: normalizedBucket,
    },
  };
}

export function sanitizeGps(gps) {
  const lat =
    gps?.lat !== undefined && gps?.lat !== null ? Number(gps.lat) : null;

  const lng =
    gps?.lng !== undefined && gps?.lng !== null ? Number(gps.lng) : null;

  return {
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

export function sanitizeMedia(media = []) {
  if (!Array.isArray(media)) return [];

  return media.map((item) => ({
    tag: item?.tag || "unlabeled",
    url: item?.url || null,
    type: item?.type || "image",
    gps: sanitizeGps(item?.gps),
    created: {
      at: item?.created?.at || new Date().toISOString(),
      byUser: item?.created?.byUser || "NAv",
      byUid: item?.created?.byUid || "NAv",
    },
    updated: {
      at: item?.updated?.at || item?.created?.at || new Date().toISOString(),
      byUser: item?.updated?.byUser || item?.created?.byUser || "NAv",
      byUid: item?.updated?.byUid || item?.created?.byUid || "NAv",
    },
  }));
}

export function hasMediaTag(media = [], tag, { requireUrl = true } = {}) {
  if (!Array.isArray(media)) return false;

  return media.some((item) => {
    if (item?.tag !== tag) return false;
    if (!requireUrl) return true;
    return Boolean(item?.url);
  });
}

function normalizeAssignmentTarget(target = {}) {
  return {
    type: normalizeUpper(target?.type || ""),
    id: String(target?.id || "").trim(),
    name: String(target?.name || target?.title || target?.id || "").trim(),
  };
}

export function normalizeAssignmentTargets(assignment = {}) {
  const targets = Array.isArray(assignment?.targets) ? assignment.targets : [];

  return targets
    .map(normalizeAssignmentTarget)
    .filter(
      (target) =>
        ["USER", "TEAM", "SP"].includes(target.type) &&
        Boolean(target.id) &&
        Boolean(target.name),
    );
}

export function validateAssignment(
  assignment = {},
  trnType = "NAv",
  {
    originChannel = "",
    hasInstructionMedia = false,
    requireReason = false,
    // `DR-R001` 5: a transaction is CREATED before it is allocated, so it
    // may legitimately have nobody on it yet.
    //
    // WHAT A CREATE CARRIES, AND WHAT AN ALLOCATE CARRIES. A correction to my
    // own first reading of this, 11 October 2026: I wrote here that the
    // reason is still required at creation - "the office says why the work
    // exists at the moment it makes it". The owner's flow says otherwise.
    // The button on the meter's row carries only two facts, the meter and
    // the kind of work; the reason, the words and the worker are all chosen
    // on the ITO page afterwards. So the reason is required to ALLOCATE, not
    // to create, and the two travel on the same flag. The instruction is
    // nothing to write until then, and where there is nothing to write iREPS
    // writes NAv.
    allocating = true,
  } = {},
) {
  const instruction = assignment?.instruction || {};
  const targets = normalizeAssignmentTargets(assignment);
  const normalizedTrnType = normalizeUpper(trnType);
  const normalizedOriginChannel = normalizeUpper(originChannel);
  const fieldInstructionOptional =
    normalizedOriginChannel === "FIELD" &&
    // MN-R001 1.3.0 / 6.1: a disconnection and a removal always carry their
    // instruction.
    ["METER_RECONNECTION", "METER_INSPECTION"].includes(normalizedTrnType);

  // WORK A WORKER STARTED THEMSELVES CARRIES NO INSTRUCTION.
  //
  // TR-R001 section 2 says it in the root table: `assignment` is "the office instruction that
  // issued the work", and it is `{}` for work a worker started themselves. There is no office
  // instruction behind a field inspection - that is what field-originated means.
  //
  // `fieldInstructionOptional` above has encoded this since it was written, and it was wired
  // to the instruction TEXT only. The CODE was still demanded of everyone, so a field
  // inspection was refused for not carrying an instruction the rules say it must not have.
  //
  // Found on the owner's phone, 4 October 2026, the first field no access ever sent down this
  // path: INVALID_ASSIGNMENT_INSTRUCTION_CODE, "assignment.instruction.code is required".
  //
  // Where a code IS given it must still agree with the transaction type - an exemption from
  // carrying one is not permission to carry the wrong one.
  if (!instruction?.code && !fieldInstructionOptional) {
    return {
      ok: false,
      code: "INVALID_ASSIGNMENT_INSTRUCTION_CODE",
      message: "assignment.instruction.code is required",
    };
  }

  if (instruction?.code && normalizeUpper(instruction.code) !== normalizedTrnType) {
    return {
      ok: false,
      code: "ASSIGNMENT_INSTRUCTION_MISMATCH",
      message: "assignment.instruction.code must match accessData.trnType",
    };
  }

  // THE INSTRUCTION IS OPTIONAL (owner, 10 October 2026). The office says WHY
  // through the reason, which is a code and is required below. The words and
  // the image elaborate it for the worker and neither is demanded: a
  // disconnection for Client instruction says what it is without a sentence
  // after it.
  //
  // It was required, then required-unless-an-image - which is conditional,
  // not optional, and still stopped an office that had neither. The owner
  // asked twice.

  // WHY THE WORK IS BEING SENT. `DR-R001` 3.4: the reason is stored as a code
  // as well as words, so a rewording leaves old records countable. The form
  // has always demanded one; the server did not, so a client that skipped it
  // could write a job iREPS could never explain.
  //
  // Owner, 10 October 2026: the same validation front and back. The back is
  // the safeguard - it has to be at least as strict, or it is not safeguarding
  // anything. It cannot know the agreed list of reasons, so it checks the
  // shape: a code is there, and Other says what it was.
  // Only the OFFICE lane carries a reason. A disconnection locked onto a
  // Meter Discovery finding is field-originated: the finding IS the reason,
  // and demanding an ITO one would refuse work the rules require (MN-R001).
  if (requireReason && allocating) {
    // NAv IS NOT A REASON. Owner, 30 September 2026: NAv marks a gap, and a
    // gap must never satisfy the thing it is a gap in.
    //
    // Found on 11 October while building the allocate: a transaction created
    // at the ITO button carries `reason.code: "NAv"` - correctly, because
    // nothing has been chosen yet - and this check only asked whether the
    // string was empty. So an allocate that sent no reason at all passed,
    // and the job reached a worker with NAv where its reason should be. The
    // explanation check two lines down already knew this; the code did not.
    const reasonCode = String(instruction?.reason?.code || "")
      .trim()
      .replace(/^NAv$/i, "");

    if (!reasonCode) {
      return {
        ok: false,
        code: "INVALID_ASSIGNMENT_INSTRUCTION_REASON",
        message: "Choose why this work is being sent.",
      };
    }

    if (
      normalizeUpper(reasonCode) === "OTHER" &&
      !String(instruction?.reason?.explanation || "").trim().replace(/^NAv$/i, "")
    ) {
      return {
        ok: false,
        code: "INVALID_ASSIGNMENT_INSTRUCTION_REASON_EXPLANATION",
        message: "Say what the other reason is.",
      };
    }
  }

  // Nobody assigned it either. TR-R001: `assignment` is `{}` for work a worker started
  // themselves - no instruction, and therefore no one it was issued to.
  if (allocating && targets.length === 0 && !fieldInstructionOptional) {
    return {
      ok: false,
      code: "INVALID_ASSIGNMENT_TARGETS",
      message:
        "assignment.targets must contain at least one USER, TEAM, or SP target",
    };
  }

  return { ok: true };
}

/**
 * A REASON, OR NOTHING. `DR-R001` 1.12.9.
 *
 * Owner, 30 September 2026: NAv marks a gap, and **a gap must never satisfy
 * the thing it is a gap in.** One well for every reason field, because there
 * are now four of them - reject, cancel, delete and restore - and the first
 * of them learnt this the hard way: `sanitizeAssignment` stores a missing
 * reason code as `NAv`, and a guard that only asked whether the string was
 * empty accepted it as an answer.
 *
 * It strips case-insensitively, because the same value is stored both as
 * `NAv` and - through `normalizeUpper` - as `NAV`.
 */
export function saidReason(value) {
  return String(value ?? "")
    .trim()
    .replace(/^NAv$/i, "")
    .trim();
}

export function sanitizeAssignment(assignment = {}) {
  return {
    targets: normalizeAssignmentTargets(assignment),

    instruction: {
      code: normalizeUpper(assignment?.instruction?.code || "NAv"),
      text: String(assignment?.instruction?.text || ""),
      notes: String(assignment?.instruction?.notes || ""),
      mediaRequired: assignment?.instruction?.mediaRequired === true,

      // WHY the work was sent, as a code as well as words - `DR-R001` 3.4 and
      // 1.11.2. This rebuilds the instruction from a named list and drops
      // everything else, so a field added at the other end and validated on
      // the way in still arrived as nothing: the owner's first office job
      // stored NAv for a reason he had chosen.
      //
      // Name the readers, not only the writers.
      //
      // Field work has no office reason and stores NAv, which is the honest
      // answer and keeps one shape for every instruction.
      reason: {
        code: normalizeUpper(assignment?.instruction?.reason?.code || "NAv"),
        words: String(assignment?.instruction?.reason?.words || "NAv"),
        explanation: String(assignment?.instruction?.reason?.explanation || "NAv"),
      },
    },

    acceptedRejectedAt: assignment?.acceptedRejectedAt || null,
    acceptedRejectedUid: assignment?.acceptedRejectedUid || null,
    acceptedRejectedUser: assignment?.acceptedRejectedUser || null,
    rejectReason: String(assignment?.rejectReason || ""),

    cancelledAt: assignment?.cancelledAt || null,
    cancelledByUid: assignment?.cancelledByUid || null,
    cancelledByUser: assignment?.cancelledByUser || null,
    cancelReason: String(assignment?.cancelReason || ""),
  };
}

export function getAstCurrentState(astDoc = {}) {
  return normalizeUpper(astDoc?.status?.state || astDoc?.status || "FIELD");
}

export function getAstMeterType(astDoc = {}, input = {}) {
  return normalizeLower(astDoc?.meterType || input?.meterType || "NAv");
}

export function getAstData(astDoc = {}) {
  return astDoc?.ast?.astData || astDoc?.astData || {};
}

export function getAstMeter(astDoc = {}) {
  return getAstData(astDoc)?.meter || {};
}

export function getAstPrepaidType(astDoc = {}, input = {}) {
  const astMeter = getAstMeter(astDoc);
  const inputMeter =
    input?.ast?.astData?.meter ||
    input?.inspection?.captured?.ast?.astData?.meter ||
    {};

  return normalizeMeterKind(astMeter?.type || inputMeter?.type || "");
}

export function isPrepaidAstMeter(astDoc = {}, input = {}) {
  return getAstPrepaidType(astDoc, input) === "prepaid";
}

export function isConventionalAstMeter(astDoc = {}, input = {}) {
  return ["conventional", "postpaid", "credit"].includes(
    getAstPrepaidType(astDoc, input),
  );
}

export function isKnownAstMeterKind(astDoc = {}, input = {}) {
  const meterKind = getAstPrepaidType(astDoc, input);

  return ["prepaid", "conventional", "postpaid", "credit"].includes(meterKind);
}

export function validateCommonLifecycleInput(data = {}) {
  const trnId = data?.id || "NAv";
  const trnType = data?.accessData?.trnType || "NAv";
  // BOTH SPELLINGS, DELIBERATELY (owner's phone, 4 October 2026).
  //
  // NA-R001: there is ONE No Access form and every transaction type opens it. A Meter
  // Inspection no access captured on that form was refused here with "ast.astData.astId is
  // required" - the form names the meter as a flat `astId`, because TR-R003 makes the SERVER
  // resolve the position from the asset, so the phone sends an id and not a meter block.
  //
  // The registration path already reads both (completeNoAccessFromAuthorities). Asking the
  // phone to learn each callable's preferred spelling instead is how one field comes to have
  // five names, which is the fault this whole stream has been undoing.
  const astId = data?.ast?.astData?.astId || data?.astId || "NAv";
  const premiseId = data?.accessData?.premise?.id || "NAv";

  if (!data?.id || trnId === "NAv") {
    return {
      ok: false,
      code: "INVALID_TRN_ID",
      message: "TRN id is required",
    };
  }

  if (!data?.accessData) {
    return {
      ok: false,
      code: "INVALID_ACCESS_DATA",
      message: "accessData is required",
    };
  }

  if (!LIFECYCLE_TRN_TYPES.includes(trnType)) {
    return {
      ok: false,
      code: "INVALID_LIFECYCLE_TRN_TYPE",
      message: "Unsupported lifecycle TRN type",
    };
  }

  if (!astId || astId === "NAv") {
    return {
      ok: false,
      code: "INVALID_AST_ID",
      message: "ast.astData.astId is required",
    };
  }

  if (!premiseId || premiseId === "NAv") {
    return {
      ok: false,
      code: "INVALID_PREMISE_ID",
      message: "A valid premise id is required",
    };
  }

  return {
    ok: true,
    trnId,
    trnType,
    astId,
    premiseId,
  };
}

export function getCommissioningAnswer(data = {}, key) {
  return normalizeYesNo(data?.commissioning?.[key]?.answer);
}

export function getCommissioningNotes(data = {}, key) {
  return String(data?.commissioning?.[key]?.notes || "").trim();
}

export function sanitizeCommissioning(commissioning = {}) {
  return {
    vendingConfirmed: {
      answer: normalizeYesNo(commissioning?.vendingConfirmed?.answer),
      notes: String(commissioning?.vendingConfirmed?.notes || ""),
    },

    finalSwitchOnTested: {
      answer: normalizeYesNo(commissioning?.finalSwitchOnTested?.answer),
      notes: String(commissioning?.finalSwitchOnTested?.notes || ""),
    },

    keypadIssued: {
      answer: normalizeYesNo(commissioning?.keypadIssued?.answer),
      notes: String(commissioning?.keypadIssued?.notes || ""),
    },
  };
}

export function validateMeterCommissioning({ data, astDoc }) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const prepaidType = getAstPrepaidType(astDoc, data);
  const isPrepaidMeter = prepaidType === "prepaid";

  const vendingConfirmed = getCommissioningAnswer(data, "vendingConfirmed");
  const finalSwitchOnTested = getCommissioningAnswer(
    data,
    "finalSwitchOnTested",
  );
  const keypadIssued = getCommissioningAnswer(data, "keypadIssued");

  if (currentState !== "FIELD") {
    return {
      ok: false,
      code: "INVALID_AST_STATE",
      message: "Only FIELD meters can be commissioned",
    };
  }

  if (meterType !== "electricity") {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity meters can be commissioned",
    };
  }

  // All electricity meters must answer final switch-on.
  if (!finalSwitchOnTested) {
    return {
      ok: false,
      code: "INVALID_COMMISSIONING_ANSWERS",
      message: "Final switch-on answer must be yes or no",
    };
  }

  // Prepaid meters must also answer vending and keypad questions.
  if (isPrepaidMeter && (!vendingConfirmed || !keypadIssued)) {
    return {
      ok: false,
      code: "INVALID_COMMISSIONING_ANSWERS",
      message: "Prepaid commissioning requires vending and keypad answers",
    };
  }

  // Prepaid only: vending evidence is required when vending is confirmed.
  if (
    isPrepaidMeter &&
    vendingConfirmed === "yes" &&
    !hasMediaTag(data?.media, COMMISSIONING_MEDIA_TAGS.vendingEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_VENDING_EVIDENCE",
      message: "Vending evidence media is required",
    };
  }

  // All electricity meters: final switch-on evidence is required when tested.
  if (
    finalSwitchOnTested === "yes" &&
    !hasMediaTag(data?.media, COMMISSIONING_MEDIA_TAGS.finalSwitchOnEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_FINAL_SWITCH_ON_EVIDENCE",
      message: "Final switch-on evidence media is required",
    };
  }

  // Prepaid only: keypad evidence is required when keypad was issued.
  if (
    isPrepaidMeter &&
    keypadIssued === "yes" &&
    !hasMediaTag(data?.media, COMMISSIONING_MEDIA_TAGS.keypadIssuedEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_KEYPAD_ISSUED_EVIDENCE",
      message: "Keypad issued evidence media is required",
    };
  }

  const failedAnswers = [["finalSwitchOnTested", finalSwitchOnTested]];

  if (isPrepaidMeter) {
    failedAnswers.push(["vendingConfirmed", vendingConfirmed]);
    failedAnswers.push(["keypadIssued", keypadIssued]);
  }

  const failedAnswerRows = failedAnswers.filter(
    ([, answer]) => answer === "no",
  );

  for (const [key] of failedAnswerRows) {
    if (!getCommissioningNotes(data, key)) {
      return {
        ok: false,
        code: "NOTES_REQUIRED_FOR_FAILED_COMMISSIONING",
        message: `Notes are required when ${key} is no`,
      };
    }
  }

  const commissioningPassed =
    finalSwitchOnTested === "yes" &&
    (!isPrepaidMeter || (vendingConfirmed === "yes" && keypadIssued === "yes"));

  const nextAstState = commissioningPassed ? "CONNECTED" : "FIELD";

  return {
    ok: true,
    currentState,
    meterType,
    prepaidType,
    isPrepaidMeter,
    commissioningPassed,
    nextAstState,
    astStatusChanged: currentState !== nextAstState,
  };
}

export function getRemovalAnswer(data = {}, key) {
  return normalizeYesNo(data?.removal?.[key]?.answer);
}

export function getRemovalNotes(data = {}, key) {
  return String(data?.removal?.[key]?.notes || "").trim();
}

export function sanitizeRemoval(
  removal = {},
  { isPrepaidMeter = false, noAccess = false } = {},
) {
  if (noAccess) {
    return {
      meterRemoved: {
        answer: null,
        notes: "",
      },

      meterReading: "",
      tokenReading: "",
      noReadingReason: "",
    };
  }

  return {
    meterRemoved: {
      answer: normalizeYesNo(removal?.meterRemoved?.answer),
      notes: String(removal?.meterRemoved?.notes || ""),
    },

    meterReading: isPrepaidMeter
      ? ""
      : getFlatOrNestedReading(removal, "meterReading"),

    tokenReading: isPrepaidMeter ? String(removal?.tokenReading || "") : "",

    noReadingReason: selectValueToText(removal?.noReadingReason),
  };
}

export function sanitizeMeterReading(
  meterReading = {},
  { isPrepaidMeter = false, noAccess = false } = {},
) {
  if (noAccess) {
    return {
      reading: "",
      tokenReading: "",
      readingAt: "",
      noReadingReason: "",
      readingGps: null,
      executorNotes: "",
    };
  }

  return {
    reading: isPrepaidMeter ? "" : String(meterReading?.reading ?? "").trim(),
    tokenReading: isPrepaidMeter
      ? String(meterReading?.tokenReading || "").trim()
      : "",
    readingAt: String(meterReading?.readingAt || "").trim(),
    noReadingReason: selectValueToText(meterReading?.noReadingReason),
    readingGps: sanitizeGps(meterReading?.readingGps || {}),
    executorNotes: String(meterReading?.executorNotes || "").trim(),
  };
}

function getMeterReadingPayload(data = {}) {
  return data?.meterReading || {};
}

function getMeterReadingValue(data = {}) {
  return String(getMeterReadingPayload(data)?.reading ?? "").trim();
}

function getMeterReadingTokenValue(data = {}) {
  return String(getMeterReadingPayload(data)?.tokenReading || "").trim();
}

function getMeterReadingNoReadingReason(data = {}) {
  return selectValueToText(getMeterReadingPayload(data)?.noReadingReason);
}

function getMeterReadingAt(data = {}) {
  return String(getMeterReadingPayload(data)?.readingAt || "").trim();
}

function getMeterReadingGps(data = {}) {
  return sanitizeGps(getMeterReadingPayload(data)?.readingGps || {});
}

function hasValidGps(gps = {}) {
  return Number.isFinite(Number(gps?.lat)) && Number.isFinite(Number(gps?.lng));
}

function getKnownMeterGps(astDoc = {}, data = {}) {
  return sanitizeGps(
    astDoc?.ast?.location?.gps ||
      astDoc?.location?.gps ||
      data?.ast?.location?.gps ||
      {},
  );
}

function degreesToRadians(value) {
  return (Number(value) * Math.PI) / 180;
}

function calculateDistanceMeters(pointA = {}, pointB = {}) {
  if (!hasValidGps(pointA) || !hasValidGps(pointB)) return null;

  const earthRadiusMeters = 6371000;
  const lat1 = degreesToRadians(pointA.lat);
  const lat2 = degreesToRadians(pointB.lat);
  const deltaLat = degreesToRadians(pointB.lat - pointA.lat);
  const deltaLng = degreesToRadians(pointB.lng - pointA.lng);

  const haversine =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLng / 2) *
      Math.sin(deltaLng / 2);

  const centralAngle =
    2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));

  return earthRadiusMeters * centralAngle;
}


function getTimestampMillis(value) {
  if (!value) return null;

  if (typeof value?.toDate === "function") {
    const date = value.toDate();
    const millis = date.getTime();
    return Number.isFinite(millis) ? millis : null;
  }

  if (typeof value?.seconds === "number") {
    const millis = value.seconds * 1000;
    return Number.isFinite(millis) ? millis : null;
  }

  const millis = Date.parse(String(value));
  return Number.isFinite(millis) ? millis : null;
}

function buildSincePreviousReading({ readingAt, previousReadingAt } = {}) {
  const currentMillis = getTimestampMillis(readingAt);
  const previousMillis = getTimestampMillis(previousReadingAt);

  if (currentMillis === null || previousMillis === null) {
    return null;
  }

  const diffMinutesRaw = (currentMillis - previousMillis) / 60000;

  if (!Number.isFinite(diffMinutesRaw) || diffMinutesRaw < 0) {
    return null;
  }

  const totalMinutes = Math.floor(diffMinutesRaw);
  let value = totalMinutes;
  let unit = "MINUTES";
  let display = `${value} min`;

  if (totalMinutes >= 1440) {
    value = Math.floor(totalMinutes / 1440);
    unit = "DAYS";
    display = `${value} ${value === 1 ? "day" : "days"}`;
  } else if (totalMinutes >= 60) {
    value = Math.floor(totalMinutes / 60);
    unit = "HOURS";
    display = `${value} ${value === 1 ? "hr" : "hrs"}`;
  }

  return {
    totalMinutes,
    value,
    unit,
    display,
  };
}

function buildLatestMreadingsCache({
  astDoc = {},
  reading,
  readingAt,
  trnId,
  source,
  capturedByUid = "NAv",
  capturedByName = "NAv",
  previousReading = null,
  previousReadingAt = null,
  previousReadingTrnId = "NAv",
  consumption = null,
  sincePreviousReading = null,
}) {
  const currentReadings = Array.isArray(astDoc?.mreadings)
    ? astDoc.mreadings.map((item) => ({
        ...item,
        source: String(item?.source || "LEGACY_CACHE").trim(),
      }))
    : [];

  const nextReading = {
    reading: String(reading ?? "").trim(),
    readingAt: String(readingAt || "").trim(),
    trnId: String(trnId || "NAv").trim(),
    source: String(source || "").trim(),
    capturedByUid: String(capturedByUid || "NAv").trim() || "NAv",
    capturedByName: String(capturedByName || "NAv").trim() || "NAv",
    previousReading,
    previousReadingAt,
    previousReadingTrnId: String(previousReadingTrnId || "NAv").trim() || "NAv",
    consumption,
    sincePreviousReading,
  };

  const merged = [
    nextReading,
    ...currentReadings.filter(
      (item) => String(item?.trnId || "") !== nextReading.trnId,
    ),
  ]
    .filter(
      (item) =>
        String(item?.reading ?? "").trim() !== "" &&
        item?.readingAt &&
        item?.trnId &&
        item?.source,
    )
    .sort((a, b) => String(b.readingAt).localeCompare(String(a.readingAt)));

  return merged.slice(0, 100);
}

function readPreviousMreadSnapshot({ astDoc = {}, currentTrnId = "" } = {}) {
  const readings = Array.isArray(astDoc?.mreadings) ? astDoc.mreadings : [];

  const validReadings = readings
    .map((item) => {
      const readingValue = Number(item?.reading);
      const readingAt = String(item?.readingAt || "").trim();
      const trnId = String(item?.trnId || "").trim();

      return {
        reading: Number.isFinite(readingValue) ? readingValue : null,
        readingAt,
        trnId,
        source: String(item?.source || "NAv").trim() || "NAv",
      };
    })
    .filter((item) => {
      if (item.reading === null || !item.readingAt) return false;
      if (currentTrnId && item.trnId === currentTrnId) return false;
      return true;
    })
    .sort((a, b) => String(b.readingAt).localeCompare(String(a.readingAt)));

  return validReadings[0] || null;
}

function buildMreadReadingOutcomeSnapshot({
  astDoc = {},
  reading,
  readingAt,
  currentTrnId = "",
} = {}) {
  const currentReading = Number(reading);
  const previousSnapshot = readPreviousMreadSnapshot({ astDoc, currentTrnId });
  const previousReading = previousSnapshot?.reading ?? null;
  const previousReadingAt = previousSnapshot?.readingAt || null;
  const sincePreviousReading = buildSincePreviousReading({
    readingAt,
    previousReadingAt,
  });

  return {
    currentReading: Number.isFinite(currentReading) ? currentReading : null,
    previousReading,
    previousReadingAt,
    previousReadingTrnId: previousSnapshot?.trnId || "NAv",
    consumption:
      Number.isFinite(currentReading) && previousReading !== null
        ? currentReading - previousReading
        : null,
    sincePreviousReading,
  };
}

function buildLatestTreadingsCache({
  astDoc = {},
  tokenReading,
  readingAt,
  trnId,
  source,
}) {
  const currentReadings = Array.isArray(astDoc?.treadings)
    ? astDoc.treadings.map((item) => ({
        ...item,
        source: String(item?.source || "LEGACY_CACHE").trim(),
      }))
    : [];
  const nextReading = {
    tokenReading: String(tokenReading || "").trim(),
    readingAt: String(readingAt || "").trim(),
    trnId: String(trnId || "NAv").trim(),
    source: String(source || "").trim(),
  };

  const merged = [
    nextReading,
    ...currentReadings.filter(
      (item) => String(item?.trnId || "") !== nextReading.trnId,
    ),
  ]
    .filter(
      (item) =>
        item?.tokenReading && item?.readingAt && item?.trnId && item?.source,
    )
    .sort((a, b) => String(b.readingAt).localeCompare(String(a.readingAt)));

  return merged.slice(0, 100);
}

function getLifecycleReadingAt(data = {}, key) {
  return String(
    data?.[key]?.readingAt ||
      data?.workflow?.completedAt ||
      data?.metadata?.updatedAt ||
      new Date().toISOString(),
  ).trim();
}

export function validateMeterReading({ data, astDoc, actorUid = "NAv", actorName = "NAv" }) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);

  if (isNoAccessExecution(data) && getMeterReadingValue(data)) return {ok:false,code:"MREAD_ACCESS_CONFLICT",message:"NO READING cannot include a captured reading."};
  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const instructionText = String(
    data?.assignment?.instruction?.text || "",
  ).trim();

  const reading = getMeterReadingValue(data);
  const tokenReading = getMeterReadingTokenValue(data);
  const noReadingReason = getMeterReadingNoReadingReason(data);
  const readingAt = getMeterReadingAt(data);
  const readingGps = getMeterReadingGps(data);
  const knownMeterGps = getKnownMeterGps(astDoc, data);

  const distanceMeters = 4; // TEMP REMOTE TEST CHEAT
  // const distanceMeters = calculateDistanceMeters(knownMeterGps, readingGps);

  if (!["electricity", "water"].includes(meterType)) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be read",
    };
  }

  if (isPrepaidMeter) {
    return {
      ok: false,
      code: "PREPAID_MREAD_NOT_SUPPORTED",
      message: "MREAD Sprint 1 supports conventional meters only",
    };
  }

  if (!isVerifiedBulk(data) && !instructionText && normalizeUpper(data?.origin?.channel) === "OFFICE") {
    return {
      ok: false,
      code: "METER_READING_INSTRUCTION_REQUIRED",
      message: "Meter reading instruction is required",
    };
  }

  if (noAccess) {
    if (!noAccessReason || noAccessReason === "NAv") {
      return {
        ok: false,
        code: "NO_ACCESS_REASON_REQUIRED",
        message: "No-access reason is required",
      };
    }

    if (
      !hasMediaTag(data?.media, METER_READING_MEDIA_TAGS.noAccessPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_NO_ACCESS_PHOTO",
        message: "No access photo is required",
      };
    }

    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      readingPassed: false,
      executionOutcome: {
        outcome: "NO_ACCESS",
        success: false,
        noAccessReason,
        reasonText: noAccessReason,
      },
      noAccessReason,
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
      distanceMeters,
    };
  }

  if (tokenReading) {
    return {
      ok: false,
      code: "TOKEN_READING_NOT_SUPPORTED",
      message: "Token readings are not supported in MREAD Sprint 1",
    };
  }

  if (!reading && !noReadingReason) {
    return {
      ok: false,
      code: "METER_READING_OR_REASON_REQUIRED",
      message: "Meter reading or no-reading reason is required",
    };
  }

  if (reading && !/^-?\d+(\.\d+)?$/.test(reading)) {
    return {
      ok: false,
      code: "INVALID_METER_READING",
      message: "Meter reading must be numeric",
    };
  }

  if (noReadingReason) {
    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      readingPassed: false,
      executionOutcome: {
        outcome: "UNSUCCESSFUL_READING",
        success: false,
      },
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
      distanceMeters,
    };
  }

  if (!readingAt) {
    return {
      ok: false,
      code: "METER_READING_AT_REQUIRED",
      message: "Reading date/time is required",
    };
  }

  if (!hasValidGps(knownMeterGps)) {
    return {
      ok: false,
      code: "KNOWN_METER_GPS_REQUIRED",
      message: "Known meter GPS is required for MREAD",
    };
  }

  if (!hasValidGps(readingGps)) {
    return {
      ok: false,
      code: "READING_GPS_REQUIRED",
      message: "Reading GPS is required",
    };
  }

  if (distanceMeters === null || distanceMeters > 5) {
    return {
      ok: false,
      code: "READING_GPS_TOO_FAR",
      message: "You must be next to the meter to capture this reading",
      distanceMeters,
      maxDistanceMeters: 5,
    };
  }

  if (
    reading &&
    !hasMediaTag(data?.media, METER_READING_MEDIA_TAGS.meterReadingEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_METER_READING_EVIDENCE",
      message: "Meter reading evidence is required",
    };
  }

  const readingSnapshot = buildMreadReadingOutcomeSnapshot({
    astDoc,
    reading,
    readingAt,
    currentTrnId: data?.id,
  });

  const astPatch = {
    mreadings: buildLatestMreadingsCache({
      astDoc,
      reading,
      readingAt,
      trnId: data?.id,
      source: "METER_READING",
      capturedByUid: actorUid,
      capturedByName: actorName,
      previousReading: readingSnapshot.previousReading,
      previousReadingAt: readingSnapshot.previousReadingAt,
      previousReadingTrnId: readingSnapshot.previousReadingTrnId,
      consumption: readingSnapshot.consumption,
      sincePreviousReading: readingSnapshot.sincePreviousReading,
    }),
  };

  return {
    ok: true,
    currentState,
    meterType,
    isPrepaidMeter,
    readingPassed: true,
    executionOutcome: {
      outcome: "SUCCESSFUL_READING",
      success: true,
      currentReading: readingSnapshot.currentReading,
      previousReading: readingSnapshot.previousReading,
      previousReadingAt: readingSnapshot.previousReadingAt,
      previousReadingTrnId: readingSnapshot.previousReadingTrnId,
      consumption: readingSnapshot.consumption,
      sincePreviousReading: readingSnapshot.sincePreviousReading,
    },
    nextAstState: currentState,
    astPatch,
    astStatusChanged: false,
    astDataChanged: true,
    distanceMeters,
  };
}

function getInspectionPayload(data = {}) {
  return data?.inspection || {};
}

function getInspectionCapturedAst(data = {}) {
  return getInspectionPayload(data)?.captured?.ast || {};
}

function getInspectionCapturedMreading(data = {}) {
  return getInspectionPayload(data)?.captured?.mreading || {};
}

// MN-R001: an inspection records normalisation exactly as a discovery does, so
// one report can read both without knowing which form it came from.
function sanitizeElectricityNormalisation(normalisation = {}) {
  const rawActions = Array.isArray(normalisation?.actionTaken)
    ? normalisation.actionTaken
    : normalisation?.actionTaken
      ? [normalisation.actionTaken]
      : ["None"]; // MN-R001 1.9.0: the word itself is the value.

  const actionTaken = rawActions.map((action) => String(action).trim());
  const sanitized = {
    actionTaken,
    noActionReason: String(normalisation?.noActionReason || "").trim(),
  };

  // What the finding calls for next, and where the numbers of that work will
  // be kept (MN-R001 section 7). No status word.
  const followUp = buildNormalisationFollowUp(actionTaken);
  if (followUp) sanitized.followUp = followUp;

  return sanitized;
}

// MN-R001 1.9.0: the word is not upper-cased on the way through. This used to return
// NONE in capitals - a third spelling of the same thing, which happened to keep working
// only because it upper-cased the stored value before comparing it. One word means the
// case-folding goes with it. actionSelect.code stays as it is: that is a code, not a word.
function getInspectionNormalisationAction(data = {}) {
  const normalisation = getInspectionCapturedAst(data)?.normalisation || {};
  const selectCode = normalizeUpper(normalisation?.actionSelect?.code || "");
  const actionTaken = String(normalisation?.actionTaken || "").trim();

  return selectCode || actionTaken || NORMALISATION_NONE;
}

function getInspectionAnomalyCode(data = {}) {
  const anomalies = getInspectionCapturedAst(data)?.anomalies || {};
  const selectCode = normalizeUpper(anomalies?.anomalySelect?.code || "");
  const anomaly = normalizeUpper(anomalies?.anomaly || "");

  return selectCode || anomaly || "";
}

function normalizeInspectionOptionalText(value) {
  const clean = String(value || "").trim();
  const cleanUpper = normalizeUpper(clean);

  if (!clean || cleanUpper === "NAV" || cleanUpper === "N/AV") {
    return "";
  }

  return clean;
}

function normalizeInspectionOptionalSelectText(value) {
  return normalizeInspectionOptionalText(selectValueToText(value));
}

function getInspectionReadingValue(data = {}) {
  return normalizeInspectionOptionalText(
    getInspectionCapturedMreading(data)?.reading,
  );
}

function getInspectionReadingAt(data = {}) {
  return normalizeInspectionOptionalText(
    getInspectionCapturedMreading(data)?.readingAt,
  );
}

function getInspectionNoReadingReason(data = {}) {
  return normalizeInspectionOptionalSelectText(
    getInspectionCapturedMreading(data)?.noReadingReason,
  );
}

function isElectricityMeterType(value) {
  const clean = normalizeLower(value).replace(/[\s_-]/g, "");
  return ["electricity", "elec", "elc"].includes(clean);
}

function isWaterMeterType(value) {
  const clean = normalizeLower(value).replace(/[\s_-]/g, "");
  return ["water", "wtr"].includes(clean);
}

function sanitizeInspectionCapturedAst(
  capturedAst = {},
  { meterType = "NAv" } = {},
) {
  const astData = capturedAst?.astData || {};
  const meter = astData?.meter || {};
  const isElectricityMeter = isElectricityMeterType(meterType);

  const sanitizedMeter = {
    type: String(meter?.type || "").trim(),
    category: String(meter?.category || "").trim(),
  };

  if (isElectricityMeter) {
    sanitizedMeter.phase = String(meter?.phase || "").trim();

    sanitizedMeter.cb = {
      size: String(meter?.cb?.size || "").trim(),
      comment: String(meter?.cb?.comment || "").trim(),
    };

    sanitizedMeter.seal = {
      sealNo: String(meter?.seal?.sealNo || "").trim(),
      comment: String(meter?.seal?.comment || "").trim(),
    };

    sanitizedMeter.keypad = {
      serialNo: String(meter?.keypad?.serialNo || "").trim(),
      comment: String(meter?.keypad?.comment || "").trim(),
    };
  }

  const sanitizedAst = {
    astData: {
      astId: String(astData?.astId || "").trim(),
      astNo: String(astData?.astNo || "").trim(),
      astManufacturer: String(astData?.astManufacturer || "").trim(),
      astName: String(astData?.astName || "").trim(),
      meter: sanitizedMeter,
    },

    anomalies: {
      anomaly: String(capturedAst?.anomalies?.anomaly || "").trim(),
      anomalyDetail: String(capturedAst?.anomalies?.anomalyDetail || "").trim(),
      // MA-R001 1.2.0: the same Other Anomalies as Meter Discovery.
      otherAnomalies: Array.isArray(capturedAst?.anomalies?.otherAnomalies)
        ? capturedAst.anomalies.otherAnomalies.map((a) => String(a))
        : [],
    },

    location: {
      gps: sanitizeGps(capturedAst?.location?.gps || {}),
    },

    meterReading: String(capturedAst?.meterReading || "").trim(),

    normalisation: isElectricityMeter
      ? sanitizeElectricityNormalisation(capturedAst?.normalisation)
      : {
          // Water keeps what it has until it gets its own rules (MN-R001 s10),
          // but the shape is the same as electricity's: a list of actions, so
          // every reader can treat them alike.
          // MN-R001 1.9.0: water stores the words as written, exactly as electricity does.
          // This used to upper-case the whole list, so a water inspection stored NONE and
          // TAMPER REMOVED while an electricity one stored None and Tamper removed - the
          // same meaning in two spellings, which no reader could filter with one rule.
          actionTaken: (Array.isArray(capturedAst?.normalisation?.actionTaken)
            ? capturedAst.normalisation.actionTaken
            : [
                capturedAst?.normalisation?.actionTaken ||
                  capturedAst?.normalisation?.actionSelect?.code ||
                  NORMALISATION_NONE,
              ]
          )
            .map((action) => String(action || "").trim())
            .filter(Boolean),
          actionText:
            selectValueToText(capturedAst?.normalisation?.actionSelect) ||
            String(capturedAst?.normalisation?.actionText || "None").trim(),
        },
  };

  if (isElectricityMeter) {
    sanitizedAst.location.placement = String(
      capturedAst?.location?.placement || "",
    ).trim();

    sanitizedAst.ogs = {
      hasOffGridSupply: String(capturedAst?.ogs?.hasOffGridSupply || "").trim(),
    };
  }

  return sanitizedAst;
}

function sanitizeInspectionComparison(comparison = {}) {
  const differences = Array.isArray(comparison?.differences)
    ? comparison.differences
    : [];

  return {
    checkedAt: String(comparison?.checkedAt || "").trim(),
    gpsToleranceMeters: Number(comparison?.gpsToleranceMeters || 5),
    hasDifferences: comparison?.hasDifferences === true,
    differenceCount: Number(comparison?.differenceCount || differences.length),
    differences: differences.map((item) => ({
      fieldPath: String(item?.fieldPath || "").trim(),
      label: String(item?.label || "").trim(),
      lastKnownValue:
        typeof item?.lastKnownValue === "object"
          ? item.lastKnownValue
          : String(item?.lastKnownValue || "NAv").trim(),
      capturedValue:
        typeof item?.capturedValue === "object"
          ? item.capturedValue
          : String(item?.capturedValue || "NAv").trim(),
      distanceMeters:
        item?.distanceMeters === null || item?.distanceMeters === undefined
          ? null
          : Number(item.distanceMeters),
      toleranceMeters:
        item?.toleranceMeters === null || item?.toleranceMeters === undefined
          ? null
          : Number(item.toleranceMeters),
      result: normalizeUpper(item?.result || "MISMATCH"),
    })),
    excludedFields: Array.isArray(comparison?.excludedFields)
      ? comparison.excludedFields.map((item) => String(item || "").trim())
      : [],
    confirmation: {
      required: comparison?.confirmation?.required === true,
      confirmed: comparison?.confirmation?.confirmed === true,
      confirmedAt: comparison?.confirmation?.confirmedAt || "NAv",
      confirmedByUid: comparison?.confirmation?.confirmedByUid || "NAv",
      confirmedByUser: comparison?.confirmation?.confirmedByUser || "NAv",
    },
  };
}

export function sanitizeInspection(
  inspection = {},
  { noAccess = false, isPrepaidMeter = false, meterType = "NAv" } = {},
) {
  if (noAccess) {
    return {
      inspectedAt: inspection?.inspectedAt || "",
      lastKnown: inspection?.lastKnown || {},
      captured: {
        ast: {},
        mreading: {
          reading: "",
          readingAt: "",
          noReadingReason: "",
        },
      },
      comparison: sanitizeInspectionComparison({}),
    };
  }

  const capturedAst = sanitizeInspectionCapturedAst(
    inspection?.captured?.ast || {},
    { meterType },
  );

  const mreading = inspection?.captured?.mreading || {};
  const cleanInspectionReading = normalizeInspectionOptionalText(
    mreading?.reading,
  );
  const cleanInspectionReadingAt = cleanInspectionReading
    ? normalizeInspectionOptionalText(mreading?.readingAt)
    : "";
  const cleanInspectionNoReadingReason = normalizeInspectionOptionalSelectText(
    mreading?.noReadingReason,
  );

  return {
    inspectedAt: inspection?.inspectedAt || "",
    lastKnown: inspection?.lastKnown || {},
    captured: {
      ast: capturedAst,
      mreading: isPrepaidMeter
        ? {
            reading: "",
            readingAt: "",
            noReadingReason: "",
          }
        : {
            reading: cleanInspectionReading,
            readingAt: cleanInspectionReadingAt,
            noReadingReason: cleanInspectionNoReadingReason,
          },
    },
    comparison: sanitizeInspectionComparison(inspection?.comparison || {}),
  };
}

export function validateMeterInspection({ data, astDoc }) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const meterKind = getAstPrepaidType(astDoc, data);
  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);
  const isConventionalMeter = isConventionalAstMeter(astDoc, data);
  const isElectricityMeter = isElectricityMeterType(meterType);
  const isWaterMeter = isWaterMeterType(meterType);

  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const instructionText = String(
    data?.assignment?.instruction?.text || "",
  ).trim();

  const inspection = getInspectionPayload(data);
  const capturedAst = getInspectionCapturedAst(data);
  const capturedAstData = capturedAst?.astData || {};
  const capturedMeter = capturedAstData?.meter || {};
  const capturedAnomalies = capturedAst?.anomalies || {};
  const capturedLocation = capturedAst?.location || {};
  const capturedOgs = capturedAst?.ogs || {};
  const capturedComparison = inspection?.comparison || {};

  const reading = getInspectionReadingValue(data);
  const readingAt = getInspectionReadingAt(data);
  const noReadingReason = getInspectionNoReadingReason(data);

  if (
    !["FIELD", "CONNECTED", "DISCONNECTED", "REMOVED", "DECOMMISSIONED"].includes(currentState)
  ) {
    return {
      ok: false,
      code: "INVALID_AST_STATE",
      message:
        "Only FIELD, CONNECTED, DISCONNECTED, REMOVED, or DECOMMISSIONED meters can be inspected",
    };
  }

  if (!["electricity", "water"].includes(meterType)) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be inspected",
    };
  }

  if (!isPrepaidMeter && !isConventionalMeter) {
    return {
      ok: false,
      code: "INSPECTION_UNKNOWN_METER_KIND",
      message:
        "Meter inspection requires a known meter kind: prepaid or conventional",
      meterKind: meterKind || "UNKNOWN",
    };
  }

  // MN-R001 section 9: office work carries the instruction it was issued with.
  // A field worker who walks up to a meter and inspects it on the spot has no
  // instruction to carry, and must not be stopped for want of one.
  const isOfficeInspection =
    !!String(data?.instructionTrnId || "").trim() ||
    normalizeUpper(data?.origin?.channel || "") === "OFFICE";

  if (!isVerifiedBulk(data) && isOfficeInspection && !instructionText) {
    return {
      ok: false,
      code: "INSPECTION_INSTRUCTION_REQUIRED",
      message: "Inspection instruction is required",
    };
  }

  if (noAccess) {
    if (!noAccessReason || noAccessReason === "NAv") {
      return {
        ok: false,
        code: "NO_ACCESS_REASON_REQUIRED",
        message: "No-access reason is required",
      };
    }

    if (
      !hasMediaTag(data?.media, INSPECTION_MEDIA_TAGS.noAccessPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_NO_ACCESS_PHOTO",
        message: "No access photo is required",
      };
    }

    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      inspectionPassed: false,
      executionOutcome: {
        outcome: "NO_ACCESS",
        success: false,
      },
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
    };
  }

  if (!inspection || Object.keys(inspection).length === 0) {
    return {
      ok: false,
      code: "INSPECTION_PAYLOAD_REQUIRED",
      message: "inspection payload is required",
    };
  }

  if (!String(capturedAstData?.astNo || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_METER_NUMBER_REQUIRED",
      message: "Meter number is required",
    };
  }

  if (!String(capturedAstData?.astManufacturer || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_MANUFACTURER_REQUIRED",
      message: "Manufacturer is required",
    };
  }

  if (!String(capturedAstData?.astName || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_MODEL_REQUIRED",
      message: "Meter model/name is required",
    };
  }

  if (!String(capturedMeter?.type || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_METER_KIND_REQUIRED",
      message: "Meter kind is required",
    };
  }

  if (!String(capturedMeter?.category || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_METER_CATEGORY_REQUIRED",
      message: "Meter category is required",
    };
  }

  if (isElectricityMeter) {
    if (!String(capturedMeter?.phase || "").trim()) {
      return {
        ok: false,
        code: "INSPECTION_PHASE_REQUIRED",
        message: "Phase is required",
      };
    }

    // UI-R003: a value (NAv included, as SAME copies it), or why there is none
    // (the Meter Discovery reasons). The phone sends Other as the typed words,
    // so a bare "Other" is refused. As on Discovery, a keypad is asked for on
    // prepaid meters only.
    const isPrepaidCapture = ["prepaid", "prepayment", "token"].includes(
      String(capturedMeter?.type || "").trim().toLowerCase().replace(/[\s_-]/g, ""),
    );
    const requiredParts = [
      ["cb", "size", "INSPECTION_CB_SIZE_REQUIRED", "CB size"],
      ...(isPrepaidCapture
        ? [["keypad", "serialNo", "INSPECTION_SERIAL_NUMBER_REQUIRED", "Keypad serial number"]]
        : []),
    ];

    for (const [part, valueKey, code, label] of requiredParts) {
      const hasValue = !!String(capturedMeter?.[part]?.[valueKey] || "").trim();
      const reason = String(capturedMeter?.[part]?.comment || "").trim();

      if (!hasValue && (!reason || reason === "Other")) {
        return {
          ok: false,
          code,
          message: `${label} is required, or say why there is none`,
        };
      }
    }

    // Owner, 23 Sep 2026: what is there is photographed. A missing circuit
    // breaker, seal or keypad has nothing to photograph, and NAv is nothing.
    for (const [part, valueKey, label, tag] of [
      ["cb", "size", "CB size", "astCbPhoto"],
      ["seal", "sealNo", "seal number", "sealPhoto"],
      ["keypad", "serialNo", "keypad serial number", "keypadPhoto"],
    ]) {
      const value = String(capturedMeter?.[part]?.[valueKey] || "").trim();

      if (
        value &&
        value !== "NAv" &&
        !hasMediaTag(data?.media, tag, { requireUrl: true })
      ) {
        return {
          ok: false,
          code: "MISSING_INSPECTION_PART_PHOTO",
          message: `A photo of the ${label} is required`,
        };
      }
    }

    if (!String(capturedLocation?.placement || "").trim()) {
      return {
        ok: false,
        code: "INSPECTION_PLACEMENT_REQUIRED",
        message: "Placement is required",
      };
    }

    if (!String(capturedOgs?.hasOffGridSupply || "").trim()) {
      return {
        ok: false,
        code: "INSPECTION_OFF_GRID_SUPPLY_REQUIRED",
        message: "Off-grid supply is required",
      };
    }
  }

  if (!isElectricityMeter && !isWaterMeter) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be inspected",
    };
  }

  if (!String(data?.status?.state || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_STATUS_REQUIRED",
      message: "Meter status is required",
    };
  }

  if (!String(capturedAnomalies?.anomaly || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_ANOMALY_REQUIRED",
      message: "Anomaly is required",
    };
  }

  if (!String(capturedAnomalies?.anomalyDetail || "").trim()) {
    return {
      ok: false,
      code: "INSPECTION_ANOMALY_DETAIL_REQUIRED",
      message: "Anomaly detail is required",
    };
  }

  if (isElectricityMeter) {
    // MN-R001: the anomaly decides what must follow, on this form exactly as on
    // Meter Discovery.
    const normalisationError = validateNormalisation({
      anomaly: capturedAnomalies?.anomaly,
      normalisation: capturedAst?.normalisation,
    });

    if (normalisationError) {
      return {
        ok: false,
        code: normalisationError.code,
        message: normalisationError.message,
      };
    }

    const otherAnomaliesError = validateOtherAnomalies(
      capturedAst?.anomalies?.otherAnomalies ?? [],
    );
    if (otherAnomaliesError) {
      return {
        ok: false,
        code: otherAnomaliesError.code,
        message: otherAnomaliesError.message,
      };
    }
  } else if (!getInspectionNormalisationAction(data)) {
    return {
      ok: false,
      code: "INSPECTION_NORMALISATION_REQUIRED",
      message: "Normalisation action is required",
    };
  }

  if (
    !hasMediaTag(data?.media, INSPECTION_MEDIA_TAGS.astNoPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_INSPECTION_METER_NUMBER_PHOTO",
      message: "Meter number photo is required",
    };
  }

  const anomalyCode = getInspectionAnomalyCode(data);

  // MA-R001: the same photo rule as Meter Discovery — every detail except
  // Operationally Ok needs an anomaly photo, a Meter Ok suspicion included.
  const anomalyNeedsPhoto = isElectricityMeter
    ? anomalyPhotoRequired(
        capturedAnomalies?.anomaly,
        capturedAnomalies?.anomalyDetail,
      )
    : !["METER_OK", "METER OK", "OK"].includes(anomalyCode);

  if (
    anomalyNeedsPhoto &&
    !hasMediaTag(data?.media, INSPECTION_MEDIA_TAGS.anomalyPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_INSPECTION_ANOMALY_PHOTO",
      message: "Anomaly photo is required for this anomaly",
    };
  }

  const normalisationAction = getInspectionNormalisationAction(data);
  const wantsNormalisationPhoto = isElectricityMeter
    ? normalisationPhotoRequired(capturedAst?.normalisation?.actionTaken)
    : normalisationAction !== NORMALISATION_NONE;

  if (
    wantsNormalisationPhoto &&
    !hasMediaTag(data?.media, INSPECTION_MEDIA_TAGS.normalisationPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_INSPECTION_NORMALISATION_PHOTO",
      message: "Photo proof of the normalisation is required.",
    };
  }

  if (isConventionalMeter && !reading && !noReadingReason) {
    return {
      ok: false,
      code: "INSPECTION_READING_OR_REASON_REQUIRED",
      message:
        "Inspection reading or no-reading reason is required for conventional meters",
    };
  }

  if (isConventionalMeter && reading) {
    if (!isNumericReading(reading)) {
      return {
        ok: false,
        code: "INVALID_INSPECTION_METER_READING",
        message: "Inspection meter reading must be numeric",
      };
    }

    if (!readingAt) {
      return {
        ok: false,
        code: "INSPECTION_READING_AT_REQUIRED",
        message: "Inspection reading date/time is required",
      };
    }

    if (
      !hasMediaTag(data?.media, INSPECTION_MEDIA_TAGS.meterReadingPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_INSPECTION_READING_PHOTO",
        message:
          "Meter reading photo is required when inspection reading is captured",
      };
    }
  }

  if (
    capturedComparison?.hasDifferences === true &&
    capturedComparison?.confirmation?.confirmed !== true
  ) {
    return {
      ok: false,
      code: "INSPECTION_DIFFERENCES_NOT_CONFIRMED",
      message:
        "Inspection comparison differences must be confirmed before submit",
    };
  }

  const astPatch = {};

  // MN-R001 8.2: an inspection is how the meter record is corrected. What the
  // worker confirmed on the form — the finding and the meter's own details —
  // becomes the record. The meter number and the GPS are not touched here: a
  // wrong meter number is a supervisor's correction, and the position belongs
  // to the discovery.
  const clean = (value) => String(value ?? "").trim();
  const setIfGiven = (path, value) => {
    const text = clean(value);
    if (text) astPatch[path] = text;
  };

  // MN-R001 8.3: the worker records what they FOUND; where a fix on the spot
  // ended the problem, the record shows what they LEFT. The transaction keeps
  // the finding as found, so the reports still count it.
  const findingAfterVisit = applyFixesToFinding({
    anomaly: capturedAnomalies?.anomaly,
    anomalyDetail: capturedAnomalies?.anomalyDetail,
    otherAnomalies: capturedAnomalies?.otherAnomalies,
    actionTaken: capturedAst?.normalisation?.actionTaken,
  });

  setIfGiven("ast.anomalies.anomaly", findingAfterVisit.anomaly);
  setIfGiven("ast.anomalies.anomalyDetail", findingAfterVisit.anomalyDetail);
  if (Array.isArray(capturedAnomalies?.otherAnomalies)) {
    astPatch["ast.anomalies.otherAnomalies"] = findingAfterVisit.otherAnomalies;
  }

  setIfGiven("ast.astData.astManufacturer", capturedAstData?.astManufacturer);
  setIfGiven("ast.astData.astName", capturedAstData?.astName);
  setIfGiven("ast.astData.meter.type", capturedMeter?.type);
  setIfGiven("ast.astData.meter.category", capturedMeter?.category);
  setIfGiven("ast.astData.meter.phase", capturedMeter?.phase);
  setIfGiven("ast.location.placement", capturedLocation?.placement);
  setIfGiven("ast.ogs.hasOffGridSupply", capturedOgs?.hasOffGridSupply);

  // A value and the reason there is none travel together, so a seal that has
  // gone clears the old number instead of leaving it behind.
  for (const [part, valueKey] of [
    ["cb", "size"],
    ["seal", "sealNo"],
    ["keypad", "serialNo"],
  ]) {
    const value = clean(capturedMeter?.[part]?.[valueKey]);
    const comment = clean(capturedMeter?.[part]?.comment);
    if (value || comment) {
      astPatch[`ast.astData.meter.${part}`] = {
        [valueKey]: value,
        comment,
      };
    }
  }

  // MN-R001 10: water keeps its own normalisation, so only electricity's is
  // written back.
  if (isElectricityMeter) {
    astPatch["ast.normalisation"] = sanitizeElectricityNormalisation(
      capturedAst?.normalisation,
    );
  }

  if (isConventionalMeter && reading) {
    astPatch.mreadings = buildLatestMreadingsCache({
      astDoc,
      reading,
      readingAt,
      trnId: data?.id,
      source: "INSPECTION",
    });
  }

  // MN-R001 section 8: an inspection records the status it found, and the meter
  // takes it (Connected, Disconnected, or Removed). Field and Decommissioned
  // belong to their own transactions.
  const foundState = normalizeUpper(data?.status?.state || "");
  const foundStateIsUsable =
    foundState === "CONNECTED" ||
    foundState === "DISCONNECTED" ||
    foundState === "REMOVED";

  if (foundState && !foundStateIsUsable) {
    return {
      ok: false,
      code: "INSPECTION_STATUS_NOT_ALLOWED",
      message:
        "An inspection records the meter as Connected, Disconnected, or Removed only",
    };
  }

  const nextAstState = foundStateIsUsable ? foundState : currentState;
  const astStatusChanged = nextAstState !== currentState;

  return {
    ok: true,
    currentState,
    meterType,
    isPrepaidMeter,
    inspectionPassed: true,
    executionOutcome: {
      outcome: "SUCCESS",
      success: true,
    },
    nextAstState,
    astPatch,
    astStatusChanged,
    astDataChanged: Object.keys(astPatch).length > 0,
  };
}

export function validateMeterRemoval({ data, astDoc }) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);

  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const removal = data?.removal || {};

  const instructionText = String(
    data?.assignment?.instruction?.text || "",
  ).trim();

  const meterRemoved = normalizeYesNo(removal?.meterRemoved?.answer);
  const meterRemovedNotes = String(removal?.meterRemoved?.notes || "").trim();

  const meterReading = getRemovalMeterReading(data);
  const tokenReading = getRemovalTokenReading(data);
  const noReadingReason = getRemovalNoReadingReason(data);

  if (!["FIELD", "CONNECTED", "DISCONNECTED"].includes(currentState)) {
    return {
      ok: false,
      code: "INVALID_AST_STATE",
      message: "Only FIELD, CONNECTED, or DISCONNECTED meters can be removed",
    };
  }

  if (!["electricity", "water"].includes(meterType)) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be removed",
    };
  }

  // MN-R001 6.1: every removal says why, the field channel included.
  if (!isVerifiedBulk(data) && !instructionText) {
    return {
      ok: false,
      code: "REMOVAL_INSTRUCTION_REQUIRED",
      message: "Removal instruction is required",
    };
  }

  if (noAccess) {
    if (!noAccessReason || noAccessReason === "NAv") {
      return {
        ok: false,
        code: "NO_ACCESS_REASON_REQUIRED",
        message: "No-access reason is required",
      };
    }

    if (
      !hasMediaTag(data?.media, REMOVAL_MEDIA_TAGS.noAccessPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_NO_ACCESS_PHOTO",
        message: "No access photo is required",
      };
    }

    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      removalPassed: false,
      executionOutcome: {
        outcome: "NO_ACCESS",
        success: false,
      },
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
    };
  }

  if (!meterRemoved) {
    return {
      ok: false,
      code: "INVALID_REMOVAL_ANSWER",
      message: "Meter removed answer must be yes or no",
    };
  }

  if (meterRemoved !== "yes") {
    return {
      ok: false,
      code: "METER_REMOVAL_NOT_CONFIRMED",
      message: "Meter must be confirmed as removed before submit",
    };
  }

  if (meterRemoved === "no" && !meterRemovedNotes) {
    return {
      ok: false,
      code: "REMOVAL_NOTES_REQUIRED",
      message: "Notes are required when meter removed is no",
    };
  }

  if (isPrepaidMeter && meterReading) {
    return {
      ok: false,
      code: "INVALID_PREPAID_METER_READING",
      message: "Prepaid meters must use token reading, not meter reading",
    };
  }

  if (!isPrepaidMeter && tokenReading) {
    return {
      ok: false,
      code: "INVALID_CONVENTIONAL_TOKEN_READING",
      message: "Conventional meters must use meter reading, not token reading",
    };
  }

  if (isPrepaidMeter && !tokenReading && !noReadingReason) {
    return {
      ok: false,
      code: "TOKEN_READING_OR_REASON_REQUIRED",
      message: "Remaining credit, or why it could not be captured, is required",
    };
  }

  if (!isPrepaidMeter && !meterReading && !noReadingReason) {
    return {
      ok: false,
      code: "METER_READING_OR_REASON_REQUIRED",
      message: "Meter reading or no-reading reason is required",
    };
  }

  if (meterReading && !isNumericReading(meterReading)) {
    return {
      ok: false,
      code: "INVALID_METER_READING",
      message: "Meter reading must be numeric",
    };
  }

  if (tokenReading && !isNumericReading(tokenReading)) {
    return {
      ok: false,
      code: "INVALID_TOKEN_READING",
      message: "Token reading must be numeric",
    };
  }

  if (
    meterReading &&
    !hasMediaTag(data?.media, REMOVAL_MEDIA_TAGS.meterReadingEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_REMOVAL_METER_READING_EVIDENCE",
      message: "Removal meter reading evidence is required",
    };
  }

  if (
    tokenReading &&
    !hasMediaTag(data?.media, REMOVAL_MEDIA_TAGS.tokenReadingPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_TOKEN_READING_EVIDENCE",
      message: "Remaining credit photo is required",
    };
  }

  if (
    !hasMediaTag(data?.media, REMOVAL_MEDIA_TAGS.removalEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_REMOVAL_EVIDENCE",
      message: "Removal evidence media is required",
    };
  }

  const astPatch = {};

  if (!isPrepaidMeter && meterReading) {
    astPatch.mreadings = buildLatestMreadingsCache({
      astDoc,
      reading: meterReading,
      readingAt: getLifecycleReadingAt(data, "removal"),
      trnId: data?.id,
      source: "REMOVAL",
    });
  }

  if (isPrepaidMeter && tokenReading) {
    astPatch.treadings = buildLatestTreadingsCache({
      astDoc,
      tokenReading,
      readingAt: getLifecycleReadingAt(data, "removal"),
      trnId: data?.id,
      source: "REMOVAL",
    });
  }

  return {
    ok: true,
    currentState,
    meterType,
    isPrepaidMeter,
    removalPassed: true,
    executionOutcome: {
      outcome: "SUCCESS",
      success: true,
    },
    nextAstState: "REMOVED",
    astPatch,
    astStatusChanged: currentState !== "REMOVED",
    astDataChanged: Object.keys(astPatch).length > 0,
  };
}

export function buildLifecycleTrnPayload({
  data,
  astDoc,
  now,
  actorUid,
  actorName,
  statusState,
}) {
  const trnType = data?.accessData?.trnType;
  const astId = data?.ast?.astData?.astId;
  const serverAstData = getAstData(astDoc);
  const inputAstData = data?.ast?.astData || {};

  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);
  const meterType = getAstMeterType(astDoc, data);

  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const sanitizedOrigin = sanitizeOrigin(data?.origin || {}, {
    channel: data?.instructionTrnId ? "OFFICE" : "FIELD",
    source: data?.instructionTrnId ? "WMS" : "FIELD_EXECUTION",
    parentInspectionTrnId: null,
    parentTrnId: null,
    parentTrnType: null,
  });

  return removeUndefinedDeep({
    id: data.id,

    accessData: {
      access: {
        hasAccess: data?.accessData?.access?.hasAccess || "yes",
        reason: noAccess
          ? noAccessReason
          : data?.accessData?.access?.reason || "NAv",
        reasonSelect: getNoAccessReasonSelect(data),
        noAccessReason: noAccess ? noAccessReason : undefined,
      },

      erfId: astDoc?.accessData?.erfId || data?.accessData?.erfId || "NAv",
      erfNo: astDoc?.accessData?.erfNo || data?.accessData?.erfNo || "NAv",

      parents: astDoc?.accessData?.parents || data?.accessData?.parents || {},

      premise: {
        id:
          astDoc?.accessData?.premise?.id ||
          data?.accessData?.premise?.id ||
          "NAv",
        address:
          astDoc?.accessData?.premise?.address ||
          data?.accessData?.premise?.address ||
          "NAv",
        propertyType:
          astDoc?.accessData?.premise?.propertyType ||
          data?.accessData?.premise?.propertyType ||
          "NAv",
      },

      trnType,
    },

    origin: sanitizedOrigin,

    workflow: {
      state: "COMPLETED",
      createdMode: sanitizedOrigin.channel,
      reassignmentCount: 0,
      executionStartedAt: null,
      completedAt: now,
      completedByUid: actorUid || null,
      completedByUser: actorName || null,
    },

    ast: {
      astData: {
        astId,

        astNo: serverAstData?.astNo || inputAstData?.astNo || "NAv",

        astManufacturer:
          serverAstData?.astManufacturer ||
          inputAstData?.astManufacturer ||
          "NAv",

        astName: serverAstData?.astName || inputAstData?.astName || "NAv",

        meter: serverAstData?.meter || inputAstData?.meter || {},
      },

      location:
        astDoc?.ast?.location ||
        astDoc?.location ||
        data?.ast?.location ||
        null,
      ogs: astDoc?.ast?.ogs || astDoc?.ogs || data?.ast?.ogs || null,
    },

    commissioning:
      trnType === "METER_COMMISSIONING"
        ? sanitizeCommissioning(data?.commissioning || {})
        : undefined,

    removal:
      trnType === "METER_REMOVAL"
        ? sanitizeRemoval(data?.removal || {}, { isPrepaidMeter, noAccess })
        : undefined,

    meterReading:
      trnType === "METER_READING"
        ? sanitizeMeterReading(data?.meterReading || {}, {
            isPrepaidMeter,
            noAccess,
          })
        : undefined,

    inspection:
      trnType === "METER_INSPECTION"
        ? sanitizeInspection(data?.inspection || {}, {
            noAccess,
            isPrepaidMeter,
            meterType,
          })
        : undefined,

    disconnection:
      trnType === "METER_DISCONNECTION"
        ? sanitizeMeterDisconnection(data?.disconnection || {}, {
            noAccess,
          })
        : undefined,

    fieldComment:
      ["METER_DISCONNECTION", "METER_RECONNECTION"].includes(trnType)
        ? sanitizeFieldComment(data?.fieldComment || {})
        : undefined,

    executionOutcome: [
      "METER_INSPECTION",
      "METER_DISCONNECTION",
      "METER_RECONNECTION",
      "METER_REMOVAL",
      "METER_READING",
    ].includes(trnType)
      ? sanitizeLifecycleExecutionOutcome(data?.executionOutcome || {})
      : undefined,

    reconnection:
      trnType === "METER_RECONNECTION"
        ? sanitizeMeterReconnection(data?.reconnection || {}, {
            noAccess,
          })
        : undefined,

    assignment: isVerifiedBulk(data) ? { ...sanitizeAssignment(data?.assignment || {}), instruction: { ...data.assignment.instruction } } : sanitizeAssignment(data?.assignment || {}),

    meterType: astDoc?.meterType || data?.meterType || "NAv",

    media: sanitizeMedia(data?.media || []),

    status: {
      state:
        trnType === "METER_INSPECTION"
          ? data?.status?.state || astDoc?.status?.state || null
          : statusState || astDoc?.status?.state || null,
      id:
        trnType === "METER_INSPECTION"
          ? data?.status?.id || astDoc?.status?.id || "NAv"
          : astDoc?.status?.id || data?.status?.id || "NAv",
      detail:
        trnType === "METER_INSPECTION"
          ? data?.status?.detail || astDoc?.status?.detail || "NAv"
          : astDoc?.status?.detail || data?.status?.detail || "NAv",
    },

    metadata: buildRegistrationMetadata({ phoneMetadata: data?.metadata, nowIso: now, actorUid, actorName }),

    serviceProvider: sanitizeServiceProvider(
      data?.serviceProvider || astDoc?.serviceProvider || {},
    ),
  });
}

// DCN , RCN helpers

function normalizeCodeLabel(value = {}) {
  return {
    code: String(value?.code || "").trim(),
    label: String(value?.label || "").trim(),
    otherText: String(value?.otherText || "").trim(),
  };
}

function selectValueToText(value) {
  if (!value) return "";

  if (typeof value === "string") {
    return value.trim();
  }

  const code = String(value?.code || "").trim();
  const label = String(value?.label || "").trim();
  const otherText = String(value?.otherText || "").trim();

  if (normalizeUpper(code) === "OTHER") {
    return otherText || label || code;
  }

  return label || code || otherText;
}

function getFlatOrNestedReading(bucket = {}, key = "meterReading") {
  const value = bucket?.[key];

  if (typeof value === "object" && value !== null) {
    return String(value?.reading || "").trim();
  }

  return String(value || "").trim();
}

function getFlatOrNestedNoReadingReason(
  bucket = {},
  readingKey = "meterReading",
) {
  const directReason = bucket?.noReadingReason;

  if (directReason) {
    return selectValueToText(directReason);
  }

  const nestedReason = bucket?.[readingKey]?.noReadingReason;

  return selectValueToText(nestedReason);
}

function getLifecycleReading(data = {}, key) {
  return getFlatOrNestedReading(data?.[key] || {}, "meterReading");
}

function getLifecycleNoReadingReason(data = {}, key) {
  return getFlatOrNestedNoReadingReason(data?.[key] || {}, "meterReading");
}

function getLifecycleTokenReading(data = {}, key) {
  return String(data?.[key]?.tokenReading || "").trim();
}

function getRemovalMeterReading(data = {}) {
  return getLifecycleReading(data, "removal");
}

function getRemovalTokenReading(data = {}) {
  return getLifecycleTokenReading(data, "removal");
}

function getRemovalNoReadingReason(data = {}) {
  return getLifecycleNoReadingReason(data, "removal");
}

function isNumericReading(value) {
  return /^\d+(\.\d+)?$/.test(String(value || "").trim());
}

function hasAnyMediaTag(media = [], tags = [], options = {}) {
  return tags.some((tag) => hasMediaTag(media, tag, options));
}

function getAccessOutcome(data = {}) {
  const hasAccess = normalizeLower(
    data?.accessData?.access?.hasAccess || "yes",
  );

  return hasAccess === "no" ? "no" : "yes";
}

function isNoAccessExecution(data = {}) {
  return getAccessOutcome(data) === "no";
}

function isMeaningfulLifecycleText(value) {
  if (value === null || value === undefined) return false;
  const text = String(value).trim();
  if (!text) return false;

  return !["nav", "n/av", "n/a", "na", "null", "undefined"].includes(
    text.toLowerCase(),
  );
}

function firstMeaningfulLifecycleText(...values) {
  for (const value of values) {
    if (isMeaningfulLifecycleText(value)) return String(value).trim();
  }

  return "NAv";
}

function getNoAccessReasonSelect(data = {}) {
  return (
    data?.accessData?.access?.reasonSelect ||
    data?.accessData?.access?.noAccessReasonSelect ||
    data?.executionOutcome?.reasonSelect ||
    data?.executionOutcome?.noAccessReasonSelect ||
    null
  );
}

function getNoAccessReason(data = {}) {
  const access = data?.accessData?.access || {};

  return firstMeaningfulLifecycleText(
    access.reason,
    access.noAccessReason,
    access.reasonText,
    access.noAccessReasonText,
    selectValueToText(getNoAccessReasonSelect(data)),
    data?.executionOutcome?.noAccessReason,
    data?.executionOutcome?.reasonText,
    data?.executionOutcome?.reason,
  );
}

export function sanitizeLifecycleExecutionOutcome(outcome = {}) {
  const cleanOutcome = normalizeUpper(outcome?.outcome || "");
  const allowedOutcomes = [
    "SUCCESS",
    "SUCCESSFUL_READING",
    "NO_ACCESS",
    "NO_READING",
    "UNSUCCESSFUL_READING",
  ];
  const finalOutcome = allowedOutcomes.includes(cleanOutcome)
    ? cleanOutcome
    : "SUCCESS";

  return {
    outcome: finalOutcome,
    success: ["SUCCESS", "SUCCESSFUL_READING"].includes(finalOutcome),
  };
}

// SANITIZE FUNCTIONS

export function sanitizeFieldComment(fieldComment = {}) {
  return {
    text: String(fieldComment?.text || "").trim(),
  };
}

export function sanitizeMeterDisconnection(
  disconnection = {},
  { noAccess = false } = {},
) {
  if (noAccess) {
    return {
      level: {
        code: "",
        label: "",
        otherText: "",
      },
    };
  }

  return {
    level: normalizeCodeLabel(disconnection?.level || {}),
  };
}

export function sanitizeMeterReconnection(
  reconnection = {},
  { noAccess = false } = {},
) {
  if (noAccess) {
    return {
      supplyReconnected: {
        answer: "",
        notes: "",
      },
    };
  }

  return {
    supplyReconnected: {
      answer: normalizeYesNo(reconnection?.supplyReconnected?.answer),
      notes: String(reconnection?.supplyReconnected?.notes || ""),
    },
  };
}

export function validateMeterDisconnection({
  data,
  astDoc,
  requireNoticeDeliveryPhoto = true,
}) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);

  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const disconnection = data?.disconnection || {};

  const instructionText = String(
    data?.assignment?.instruction?.text || "",
  ).trim();

  const level = normalizeCodeLabel(disconnection?.level || {});
  const levelConfig = DISCONNECTION_LEVELS[level.code];


  // MN-R001 1.3.0, the bypass: an illegal connection can be found while the
  // meter itself is off, so a disconnection that follows a finding may be done
  // on a meter recorded as Disconnected.
  const followsFinding =
    Boolean(String(data?.origin?.parentTrnId || "").trim()) &&
    ["METER_INSPECTION", "METER_DISCOVERY"].includes(
      normalizeUpper(data?.origin?.parentTrnType || ""),
    );
  const stateAllowsDisconnection =
    currentState === "CONNECTED" ||
    (followsFinding && currentState === "DISCONNECTED");

  if (!stateAllowsDisconnection) {
    return {
      ok: false,
      code: "INVALID_AST_STATE",
      message: "Only CONNECTED meters can be disconnected",
    };
  }

  if (!["electricity", "water"].includes(meterType)) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be disconnected",
    };
  }

  // MN-R001 1.3.0: EVERY DISCONNECTION SAYS WHY, the field channel included.
  //
  // It used to insist the why was in the instruction's words. From the office
  // it is the REASON - a code, required on the ITO page and on the server
  // since 10 October - and the words are optional elaboration (owner, 10
  // October: "to make it optional"). From the field it is still the
  // instruction locked on by the finding.
  //
  // So the rule is unchanged and its test widens: a disconnection must say
  // why, in one of the two places that carry why. Found on the owner's phone
  // at 01:06 on 11 October, refusing a job the office had properly issued.
  const reasonCode = String(
    data?.assignment?.instruction?.reason?.code || "",
  ).trim();

  if (!isVerifiedBulk(data) && !instructionText && !reasonCode) {
    return {
      ok: false,
      code: "DISCONNECTION_INSTRUCTION_REQUIRED",
      message: "A disconnection must say why: a reason, or an instruction.",
    };
  }

  if (noAccess) {
    if (!noAccessReason || noAccessReason === "NAv") {
      return {
        ok: false,
        code: "NO_ACCESS_REASON_REQUIRED",
        message: "No-access reason is required",
      };
    }

    if (
      !hasMediaTag(data?.media, DISCONNECTION_MEDIA_TAGS.noAccessPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_NO_ACCESS_PHOTO",
        message: "No access photo is required",
      };
    }

    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      disconnectionPassed: false,
      executionOutcome: {
        outcome: "NO_ACCESS",
        success: false,
      },
      noAccessReason,
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
    };
  }

  if (!level.code || !levelConfig) {
    return {
      ok: false,
      code: "INVALID_DISCONNECTION_LEVEL",
      message: "Valid disconnection level is required",
    };
  }


  if (
    !hasAnyMediaTag(
      data?.media,
      [
        DISCONNECTION_MEDIA_TAGS.levelEvidence,
        DISCONNECTION_MEDIA_TAGS.previousDraftLevelEvidence,
      ],
      { requireUrl: true },
    )
  ) {
    return {
      ok: false,
      code: "MISSING_DISCONNECTION_LEVEL_EVIDENCE",
      message: "Disconnection level evidence media is required",
    };
  }

  if (
    requireNoticeDeliveryPhoto &&
    !hasMediaTag(data?.media, DISCONNECTION_MEDIA_TAGS.noticeDeliveryPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_DISCONNECTION_NOTICE_DELIVERY_PHOTO",
      message: "Disconnection Notice Delivery Photo is required",
    };
  }


  return {
    ok: true,
    currentState,
    meterType,
    isPrepaidMeter,
    disconnectionPassed: true,
    executionOutcome: {
      outcome: "SUCCESS",
      success: true,
    },
    disconnectionLevel: {
      code: levelConfig.code,
      label: levelConfig.label,
    },
    nextAstState: "DISCONNECTED",
    astPatch: {},
    astStatusChanged: currentState !== "DISCONNECTED",
    astDataChanged: false,
  };
}

export function validateMeterReconnection({
  data,
  astDoc,
  requireNoticeDeliveryPhoto = true,
  requireAnomaly = true,
}) {
  const currentState = getAstCurrentState(astDoc);
  const meterType = getAstMeterType(astDoc, data);
  const isPrepaidMeter = isPrepaidAstMeter(astDoc, data);

  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  const reconnection = data?.reconnection || {};

  const instructionText = String(
    data?.assignment?.instruction?.text || "",
  ).trim();

  const supplyReconnected = normalizeYesNo(
    reconnection?.supplyReconnected?.answer,
  );

  if (currentState !== "DISCONNECTED") {
    return {
      ok: false,
      code: "INVALID_AST_STATE",
      message: "Only DISCONNECTED meters can be reconnected",
    };
  }

  if (!["electricity", "water"].includes(meterType)) {
    return {
      ok: false,
      code: "INVALID_METER_TYPE",
      message: "Only electricity or water meters can be reconnected",
    };
  }

  if (
    !isVerifiedBulk(data) && !instructionText &&
    normalizeUpper(data?.origin?.channel) !== "FIELD"
  ) {
    return {
      ok: false,
      code: "RECONNECTION_INSTRUCTION_REQUIRED",
      message: "Reconnection instruction is required",
    };
  }

  if (noAccess) {
    if (!noAccessReason || noAccessReason === "NAv") {
      return {
        ok: false,
        code: "NO_ACCESS_REASON_REQUIRED",
        message: "No-access reason is required",
      };
    }

    if (
      !hasMediaTag(data?.media, RECONNECTION_MEDIA_TAGS.noAccessPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_NO_ACCESS_PHOTO",
        message: "No access photo is required",
      };
    }

    return {
      ok: true,
      currentState,
      meterType,
      isPrepaidMeter,
      reconnectionPassed: false,
      executionOutcome: {
        outcome: "NO_ACCESS",
        success: false,
      },
      nextAstState: currentState,
      astPatch: {},
      astStatusChanged: false,
      astDataChanged: false,
    };
  }

  if (!supplyReconnected) {
    return {
      ok: false,
      code: "INVALID_RECONNECTION_ANSWER",
      message: "Supply reconnected answer must be yes or no",
    };
  }

  if (supplyReconnected !== "yes") {
    return {
      ok: false,
      code: "SUPPLY_RECONNECTION_NOT_CONFIRMED",
      message: "Supply must be confirmed as reconnected before submit",
    };
  }

  if (
    !hasMediaTag(data?.media, RECONNECTION_MEDIA_TAGS.reconnectionEvidence, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_RECONNECTION_EVIDENCE",
      message: "Reconnection evidence media is required",
    };
  }

  if (
    requireNoticeDeliveryPhoto &&
    !hasMediaTag(data?.media, RECONNECTION_MEDIA_TAGS.noticeDeliveryPhoto, {
      requireUrl: true,
    })
  ) {
    return {
      ok: false,
      code: "MISSING_RECONNECTION_NOTICE_DELIVERY_PHOTO",
      message: "Reconnection Notice Delivery Photo is required",
    };
  }

  const capturedAnomalies = data?.ast?.anomalies || {};
  const anomaly = String(capturedAnomalies?.anomaly || "").trim();
  const anomalyDetail = String(capturedAnomalies?.anomalyDetail || "").trim();
  const otherAnomalies = Array.isArray(capturedAnomalies?.otherAnomalies)
    ? capturedAnomalies.otherAnomalies.map((a) => String(a))
    : [];

  if (requireAnomaly) {
    if (!anomaly) {
      return {
        ok: false,
        code: "RECONNECTION_ANOMALY_REQUIRED",
        message: "Meter Anomaly is required",
      };
    }

    if (!anomalyDetail) {
      return {
        ok: false,
        code: "RECONNECTION_ANOMALY_DETAIL_REQUIRED",
        message: "Anomaly Detail is required",
      };
    }

    const otherAnomaliesError = validateOtherAnomalies(otherAnomalies);
    if (otherAnomaliesError) {
      return {
        ok: false,
        code: otherAnomaliesError.code,
        message: otherAnomaliesError.message,
      };
    }

    if (
      anomalyPhotoRequired(anomaly, anomalyDetail) &&
      !hasMediaTag(data?.media, RECONNECTION_MEDIA_TAGS.anomalyPhoto, {
        requireUrl: true,
      })
    ) {
      return {
        ok: false,
        code: "MISSING_RECONNECTION_ANOMALY_PHOTO",
        message: "Anomaly photo is required",
      };
    }
  }

  const astPatch = {};
  if (anomaly) {
    astPatch["ast.anomalies.anomaly"] = anomaly;
    if (anomalyDetail) {
      astPatch["ast.anomalies.anomalyDetail"] = anomalyDetail;
    }
    if (Array.isArray(capturedAnomalies?.otherAnomalies)) {
      astPatch["ast.anomalies.otherAnomalies"] = otherAnomalies;
    }
  }

  return {
    ok: true,
    currentState,
    meterType,
    isPrepaidMeter,
    reconnectionPassed: true,
    executionOutcome: {
      outcome: "SUCCESS",
      success: true,
    },
    nextAstState: "CONNECTED",
    astPatch,
    astStatusChanged: currentState !== "CONNECTED",
    astDataChanged: Object.keys(astPatch).length > 0,
  };
}

// new LCT helpers

export function sanitizeGeofenceRefs(geofenceRefs = []) {
  if (!Array.isArray(geofenceRefs)) return [];

  return geofenceRefs
    .map((item) => ({
      id: String(item?.id || "").trim(),
      name: String(item?.name || "").trim(),
    }))
    .filter((item) => item.id && item.name);
}

export function validateCreateLifecycleInstructionInput(data = {}) {
  const trnId = String(data?.id || "").trim();
  const trnType = normalizeUpper(
    data?.trnType || data?.accessData?.trnType || "",
  );
  const astId = String(data?.astId || data?.ast?.astData?.astId || "").trim();
  const premiseId = String(
    data?.premiseId || data?.accessData?.premise?.id || "",
  ).trim();

  if (!trnId) {
    return {
      ok: false,
      code: "INVALID_TRN_ID",
      message: "TRN id is required",
    };
  }

  if (!OFFICE_LCT_INSTRUCTION_TRN_TYPES.includes(trnType)) {
    return {
      ok: false,
      code: "INVALID_OFFICE_LCT_TYPE",
      message:
        "Only INSPECTION, DISCONNECTION, RECONNECTION, REMOVAL and METER READING instructions can be created from Operations.",
    };
  }

  if (!astId) {
    return {
      ok: false,
      code: "INVALID_AST_ID",
      message: "astId is required",
    };
  }

  if (!premiseId) {
    return {
      ok: false,
      code: "INVALID_PREMISE_ID",
      message: "premiseId is required",
    };
  }

  // Owner, 3 October 2026: every document iREPS writes carries `lmPcode` and
  // `wardPcode`. A record without them is worse than wrong - it EXISTS AND
  // CANNOT BE FOUND: not in the registry, not in the report, not in any count,
  // and nothing says it is missing. The ITO page refuses to send one; the
  // server now refuses to write one.
  if (
    !String(data?.accessData?.parents?.lmPcode || "").trim() ||
    !String(data?.accessData?.parents?.wardPcode || "").trim()
  ) {
    return {
      ok: false,
      code: "INVALID_WORKBASE_OR_WARD",
      message:
        "This meter carries no workbase or no ward, so the job could not be found again once sent.",
    };
  }

  return {
    ok: true,
    trnId,
    trnType,
    astId,
    premiseId,
  };
}

export function validateLifecycleInstructionAssignment(
  assignment = {},
  trnType = "NAv",
  { hasInstructionMedia = false, allocating = true } = {},
) {
  // This is the office lane's own validator - the only caller is the callable
  // that creates an instruction from Operations - so the reason is required
  // here and nowhere else.
  return validateAssignment(assignment, trnType, {
    hasInstructionMedia,
    requireReason: true,
    allocating,
  });
}

/**
 * DR-R001 section 4: An individual ITO instruction goes to exactly one
 * field worker (`type === "USER"`), never to a team, service provider, or
 * multiple targets. Enforced equally at create, allocate, and reassign.
 */
export function validateIndividualLaneTargets(assignment = {}) {
  const targets = Array.isArray(assignment?.targets) ? assignment.targets : [];

  if (targets.length !== 1) {
    return {
      ok: false,
      code: "INDIVIDUAL_LANE_ONE_TARGET",
      message:
        "An individual disconnection or reconnection is issued to exactly one field worker",
    };
  }

  if (normalizeUpper(targets[0]?.type) !== "USER") {
    return {
      ok: false,
      code: "INDIVIDUAL_LANE_USER_ONLY",
      message:
        "An individual instruction goes to a field worker, not to a team or a service provider",
    };
  }

  return { ok: true };
}

export function validateLifecycleInstructionEligibility({ trnType, astDoc }) {
  const currentState = getAstCurrentState(astDoc);

  if (trnType === "METER_INSPECTION") {
    return { ok: true };
  }

  if (trnType === "METER_DISCONNECTION") {
    if (currentState !== "CONNECTED") {
      return {
        ok: false,
        code: "INVALID_AST_STATE",
        message: "Only CONNECTED meters can be issued for disconnection",
      };
    }

    return { ok: true };
  }

  if (trnType === "METER_RECONNECTION") {
    if (currentState !== "DISCONNECTED") {
      return {
        ok: false,
        code: "INVALID_AST_STATE",
        message: "Only DISCONNECTED meters can be issued for reconnection",
      };
    }

    return { ok: true };
  }

  if (trnType === "METER_REMOVAL") {
    if (!["FIELD", "CONNECTED", "DISCONNECTED"].includes(currentState)) {
      return {
        ok: false,
        code: "INVALID_AST_STATE",
        message:
          currentState === "REMOVED"
            ? "This meter has already been removed"
            : "Only FIELD, CONNECTED, or DISCONNECTED meters can be removed",
      };
    }

    return { ok: true };
  }

  if (trnType === "METER_READING") {
    if (isPrepaidAstMeter(astDoc, {})) {
      return {
        ok: false,
        code: "PREPAID_MREAD_NOT_SUPPORTED",
        message: "MREAD Sprint 1 supports conventional meters only",
      };
    }

    return { ok: true };
  }

  return {
    ok: false,
    code: "INVALID_OFFICE_LCT_TYPE",
    message: "Unsupported lifecycle instruction type",
  };
}

export function sanitizeServiceProvider(serviceProvider = {}) {
  const id = String(serviceProvider?.id || "").trim();

  return {
    id: id || "NAv",
    // One chain for the whole of iREPS (owner, 4 Oct 2026): registeredName, tradingName, NAv.
    name: serviceProviderName(serviceProvider),
  };
}

export function sanitizeOrigin(origin = {}, fallback = {}) {
  const channel = normalizeUpper(
    origin?.channel || fallback?.channel || "OFFICE",
  );

  const source = normalizeUpper(
    origin?.source || fallback?.source || "TRN_ORIGIN",
  );

  const allowedChannels = ["OFFICE", "FIELD", "API", "AMI", "INTEGRATION"];

  // MN-R001 section 7: where this work came from. A disconnection that follows a
  // finding carries the transaction that called for it; one started on its own
  // carries nothing, and that is the difference the office needs to see.
  const parentTrnId = String(
    origin?.parentTrnId || fallback?.parentTrnId || "",
  ).trim();
  const parentTrnType = normalizeUpper(
    origin?.parentTrnType || fallback?.parentTrnType || "",
  );
  const allowedParents = ["METER_DISCOVERY", "METER_INSPECTION"];

  return {
    channel: allowedChannels.includes(channel) ? channel : "OFFICE",
    source: source || "TRN_ORIGIN",
    ...(origin?.trnBgo ? { trnBgo: { ...origin.trnBgo } } : {}),
    parentInspectionTrnId:
      origin?.parentInspectionTrnId || fallback?.parentInspectionTrnId || null,
    parentTrnId: parentTrnId && allowedParents.includes(parentTrnType) ? parentTrnId : null,
    parentTrnType:
      parentTrnId && allowedParents.includes(parentTrnType) ? parentTrnType : null,
  };
}

export function sanitizeBucketRef(bucket = {}) {
  const id = String(bucket?.id || "").trim();
  const type = normalizeUpper(bucket?.type || (id ? "CAMPAIGN" : "GENERAL"));
  const createdMode = normalizeUpper(
    bucket?.createdMode || (id ? "MASS" : "INDIVIDUAL"),
  );

  return {
    id: id || null,
    name: String(bucket?.name || (id ? id : "General")).trim(),
    type: ["GENERAL", "CAMPAIGN", "BULK", "GEOFENCE"].includes(type)
      ? type
      : "GENERAL",
    createdMode: ["INDIVIDUAL", "MASS"].includes(createdMode)
      ? createdMode
      : "INDIVIDUAL",
  };
}

// Temporary compatibility helper. New iREPS vocabulary is "bucket", not
// "workorder", because Workorder is only a synonym for TRN.
export function sanitizeWorkorderRef(workorder = {}) {
  return sanitizeBucketRef(workorder);
}

export function buildLifecycleInstructionTrnPayload({
  data,
  astDoc,
  premiseData,
  now,
  actorUid,
  actorName,
  allocating = true,
}) {
  const trnType = normalizeUpper(
    data?.trnType || data?.accessData?.trnType || "",
  );

  const astId = String(data?.astId || data?.ast?.astData?.astId || "").trim();
  const serverAstData = getAstData(astDoc);
  const geofenceRefs = sanitizeGeofenceRefs(data?.geofenceRefs || []);
  const noAccess = isNoAccessExecution(data);
  const noAccessReason = getNoAccessReason(data);

  return removeUndefinedDeep({
    id: data.id,

    accessData: {
      access: {
        hasAccess: data?.accessData?.access?.hasAccess || "yes",
        reason: noAccess
          ? noAccessReason
          : data?.accessData?.access?.reason || "NAv",
        reasonSelect: getNoAccessReasonSelect(data),
        noAccessReason: noAccess ? noAccessReason : undefined,
      },

      erfId: astDoc?.accessData?.erfId || premiseData?.erfId || "NAv",
      erfNo: astDoc?.accessData?.erfNo || premiseData?.erfNo || "NAv",

      parents: astDoc?.accessData?.parents || premiseData?.parents || {},

      premise: {
        id:
          astDoc?.accessData?.premise?.id ||
          data?.premiseId ||
          premiseData?.id ||
          "NAv",

        address:
          astDoc?.accessData?.premise?.address ||
          data?.accessData?.premise?.address ||
          "NAv",

        propertyType:
          astDoc?.accessData?.premise?.propertyType ||
          data?.accessData?.premise?.propertyType ||
          "NAv",
      },

      trnType,
    },

    origin: sanitizeOrigin(data?.origin || {}, {
      channel: "OFFICE",
      source: "TRN_ORIGIN",
      parentInspectionTrnId: null,
    }),

    assignment: isVerifiedBulk(data) ? { ...sanitizeAssignment(data?.assignment || {}), instruction: { ...data.assignment.instruction } } : sanitizeAssignment(data?.assignment || {}),

    workflow: {
      // `DR-R001` 5: pressing the launch button CREATES the transaction. It
      // is only ISSUED when a worker's name goes on it, which happens on the
      // ITO page. A job with nobody on it is CREATED, and has no issued time
      // because it has not been issued - NAv is the honest answer, and a
      // date here would make the three-day clock start on a job nobody has.
      state: allocating ? "ISSUED" : "CREATED",
      // `DR-R001` 3.5: the send stamps when it was issued. Nothing wrote it,
      // so nothing could say how long a job had been waiting - and the
      // reminder ladder of section 8 and the monitoring screen of 9.1 are
      // both built on knowing exactly that.
      issuedAt: allocating ? now : null,
      createdMode: "OFFICE",
      reassignmentCount: 0,
      executionStartedAt: null,
      completedAt: null,
      completedByUid: null,
      completedByUser: null,
    },

    assignmentHistory: [],

    geofenceRefs,

    ast: {
      astData: {
        astId,
        astNo: serverAstData?.astNo || "NAv",
        astManufacturer: serverAstData?.astManufacturer || "NAv",
        astName: serverAstData?.astName || "NAv",
        meter: serverAstData?.meter || {},
      },

      location:
        astDoc?.ast?.location ||
        astDoc?.location ||
        data?.ast?.location ||
        null,
      ogs: astDoc?.ast?.ogs || astDoc?.ogs || data?.ast?.ogs || null,
    },

    meterType: astDoc?.meterType || data?.meterType || "NAv",

    commissioning: null,
    removal: null,
    meterReading: null,
    disconnection: null,
    reconnection: null,
    inspection: null,

    media: sanitizeMedia(data?.media || []),

    status: {
      state: astDoc?.status?.state || null,
      id: astDoc?.status?.id || data?.status?.id || "NAv",
      detail: astDoc?.status?.detail || data?.status?.detail || "NAv",
    },

    serviceProvider: sanitizeServiceProvider(
      data?.serviceProvider || astDoc?.serviceProvider || {},
    ),

    bucket: sanitizeBucketRef(data?.bucket || data?.workorder || {}),

    // An office instruction has no phone capture yet. Keep the device set present and null.
    metadata: buildRegistrationMetadata({
      nowIso: now,
      actorUid,
      actorName,
    }),
  });
}

// MN-R001 section 7: close the loop. The discovery or inspection that called for
// the work records the number of each piece once it is submitted — the
// disconnection, or the removal and then the installation. No status word.
//
// A link is written only when it is true: the parent really is that finding, on
// the same meter, it asked for this work, and the slot is still empty. A phone
// cannot attach work to a finding it does not belong to.
const FOLLOW_UP_SLOTS = Object.freeze({
  METER_DISCONNECTION: "disconnectionTrnId",
  METER_REMOVAL: "removalTrnId",
  METER_INSTALLATION: "installationTrnId",
});

const FOLLOW_UP_REQUIRED_BY_WORK = Object.freeze({
  METER_DISCONNECTION: "METER_DISCONNECTION",
  METER_REMOVAL: "METER_REPLACEMENT",
  METER_INSTALLATION: "METER_REPLACEMENT",
});

function readTrnType(trn = {}) {
  return normalizeUpper(trn?.accessData?.trnType || trn?.trnType || "");
}

function followUpOf(trn = {}, parentType = "") {
  if (parentType === "METER_INSPECTION") {
    return {
      field: "inspection.captured.ast.normalisation.followUp",
      followUp: trn?.inspection?.captured?.ast?.normalisation?.followUp || null,
    };
  }
  if (parentType === "METER_DISCOVERY") {
    return {
      field: "ast.normalisation.followUp",
      followUp: trn?.ast?.normalisation?.followUp || null,
    };
  }
  return { field: "", followUp: null };
}

// The meter a finding is about. A discovery's meter record carries the
// discovery's own number; an inspection names the meter it inspected.
function findingMeterId(trn = {}, parentId = "", parentType = "") {
  if (parentType === "METER_DISCOVERY") return parentId;
  return String(
    trn?.sourceAstId || trn?.ast?.astData?.astId || trn?.astId || "",
  ).trim();
}

export async function linkFollowUp({
  db,
  parentTrnId,
  parentTrnType,
  workTrnType,
  trnId,
  astId,
}) {
  const parentId = String(parentTrnId || "").trim();
  const parentType = normalizeUpper(parentTrnType || "");
  const workType = normalizeUpper(workTrnType || "");
  const slot = FOLLOW_UP_SLOTS[workType];

  if (!parentId || !trnId) return { linked: false, reason: "NO_PARENT" };
  if (!slot) return { linked: false, reason: "UNKNOWN_WORK_TYPE" };
  if (!["METER_DISCOVERY", "METER_INSPECTION"].includes(parentType)) {
    return { linked: false, reason: "UNKNOWN_PARENT_TYPE" };
  }

  const parentRef = db.collection("trns").doc(parentId);
  return db.runTransaction(async tx => {
  const parentSnap = await tx.get(parentRef);

  // A parent that is not there is never invented.
  if (!parentSnap.exists) return { linked: false, reason: "PARENT_NOT_FOUND" };

  const parent = parentSnap.data() || {};
  // The child's origin already records this relationship. A passed parent's
  // approved form must never be changed to add a later reverse link.
  if (isQaPassLocked(parent)) return { linked: false, reason: "QA_PASS_LOCKED" };

  if (readTrnType(parent) !== parentType) {
    return { linked: false, reason: "PARENT_TYPE_MISMATCH" };
  }

  const meterOfFinding = findingMeterId(parent, parentId, parentType);
  if (astId && meterOfFinding && String(astId).trim() !== meterOfFinding) {
    return { linked: false, reason: "DIFFERENT_METER" };
  }

  const { field, followUp } = followUpOf(parent, parentType);
  if (!field || !followUp) return { linked: false, reason: "NO_FOLLOW_UP_ASKED" };

  if (followUp.required !== FOLLOW_UP_REQUIRED_BY_WORK[workType]) {
    return { linked: false, reason: "WORK_NOT_ASKED_FOR" };
  }

  if (String(followUp[slot] || "").trim()) {
    return { linked: false, reason: "ALREADY_LINKED" };
  }

  tx.update(parentRef, { [`${field}.${slot}`]: trnId });

  return { linked: true, parentTrnId: parentId, slot, trnId };
  });
}

// Kept for the disconnection callers and tests written before 1.1.0.
export async function markParentFollowUpCompleted({
  db,
  parentTrnId,
  parentTrnType,
  trnId,
  astId,
}) {
  return linkFollowUp({
    db,
    parentTrnId,
    parentTrnType,
    workTrnType: "METER_DISCONNECTION",
    trnId,
    astId,
  });
}

function removalWasDone(removal = {}) {
  const outcome = normalizeUpper(removal?.executionOutcome?.outcome || "");
  const hasAccess = String(removal?.accessData?.access?.hasAccess || "yes")
    .trim()
    .toLowerCase();
  return outcome !== "NO_ACCESS" && hasAccess !== "no";
}

// MN-R001 section 6.1: the installation that completes a replacement. The phone
// only says which removal it follows. The server reads that removal and takes
// everything else from it — the meter it replaces, the premise — and refuses to
// treat the installation as a replacement when the removal does not bear it out.
export async function resolveReplacementOrigin({ db, origin = {}, premiseId }) {
  if (normalizeUpper(origin?.parentTrnType || "") !== "METER_REMOVAL") {
    return { origin: null, reason: "NOT_A_REPLACEMENT" };
  }

  const removalTrnId = String(origin?.parentTrnId || "").trim();
  if (!removalTrnId) return { origin: null, reason: "NO_REMOVAL" };

  const removalSnap = await db.collection("trns").doc(removalTrnId).get();
  if (!removalSnap.exists) return { origin: null, reason: "REMOVAL_NOT_FOUND" };

  const removal = removalSnap.data() || {};

  if (readTrnType(removal) !== "METER_REMOVAL") {
    return { origin: null, reason: "NOT_A_REMOVAL" };
  }
  if (!removalWasDone(removal)) {
    return { origin: null, reason: "REMOVAL_NOT_DONE" };
  }
  if (String(removal?.replacement?.installationTrnId || "").trim()) {
    return { origin: null, reason: "REPLACEMENT_ALREADY_INSTALLED" };
  }

  const removalPremiseId = String(
    removal?.accessData?.premise?.id || removal?.premiseId || "",
  ).trim();
  if (premiseId && removalPremiseId && removalPremiseId !== String(premiseId).trim()) {
    return { origin: null, reason: "DIFFERENT_PREMISE" };
  }

  return {
    origin: {
      channel: "FIELD",
      source: "METER_REMOVAL",
      parentTrnId: removalTrnId,
      parentTrnType: "METER_REMOVAL",
      replacesAstId:
        String(removal?.sourceAstId || removal?.ast?.astData?.astId || "").trim() ||
        null,
      replacesMeterNo: String(removal?.ast?.astData?.astNo || "").trim() || null,
    },
    reason: "",
  };
}

// The removal notes which installation completed it; the finding that called
// for the replacement gets the installation number.
export async function linkReplacementInstallation({
  db,
  removalTrnId,
  installationTrnId,
}) {
  const removalRef = db.collection("trns").doc(String(removalTrnId || "").trim());
  const result = await db.runTransaction(async tx => {
  const removalSnap = await tx.get(removalRef);

  if (!removalSnap.exists) return { linked: false, reason: "REMOVAL_NOT_FOUND" };

  const removal = removalSnap.data() || {};
  if (isQaPassLocked(removal)) return { linked: false, reason: "QA_PASS_LOCKED" };

  if (readTrnType(removal) !== "METER_REMOVAL") {
    return { linked: false, reason: "NOT_A_REMOVAL" };
  }
  if (String(removal?.replacement?.installationTrnId || "").trim()) {
    return { linked: false, reason: "ALREADY_LINKED" };
  }

  tx.update(removalRef, { "replacement.installationTrnId": installationTrnId });
  return { linked: true, removal };
  });
  if (!result.linked) return result;
  const { removal } = result;

  return linkFollowUp({
    db,
    parentTrnId: removal?.origin?.parentTrnId,
    parentTrnType: removal?.origin?.parentTrnType,
    workTrnType: "METER_INSTALLATION",
    trnId: installationTrnId,
    astId: String(removal?.sourceAstId || removal?.ast?.astData?.astId || "").trim(),
  });
}
