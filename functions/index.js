import "./runtimeOptions.js";
import { acceptedSubmission } from "./qa/submissionReceipt.js";
import { workflowState as canonicalWorkflowState } from "./qa/model.js";
import { validateMeterCreationPayload } from './meterInstallation/creationValidation.js';
import { reconcilePremiseNoAccess, isTransientReconciliationError } from "./noAccess/reconcile.js";
import { noAccessPremiseMetadata } from "./noAccess/premiseMetadata.js";
/* eslint-disable no-undef */

import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  onDocumentCreated,
  onDocumentDeleted,
  onDocumentUpdated,
} from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";

import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { requireActiveRoles, serviceProviderPatch, stampFieldSubmission } from "./auth/authority.js";
import {
  looksLikeEmail,
  mayChangeEmailOf,
  normaliseEmail,
} from "./auth/emailChange.js";

import {
  METER_VISIBILITY,
  SALES_LINK_SKIP_REASONS,
  AST_VISIBILITY_OUTCOMES,
  METER_VISIBILITY_SYSTEM_ACTOR,
  deriveMeterVisibility,
  planBlankSalesLink,
  applySalesLink,
  planAstVisibilitySync,
} from "./meterVisibility/helpers.js";
import { assertQaUnlocked } from "./qa/lock.js";

import { onTrnWritten } from "./reports/trnReports.js";
export {
  getTrnQaReview,
  saveTrnQaReview,
  getTrnQaAmendment,
  listTrnQaAmendments,
  saveTrnQaAmendment,
  markTrnQaNoticeRead,
  getPremiseQaReview,
  savePremiseQaReview,
  savePremiseCorrection,
} from "./qa/callables.js";
export { onQaEmailQueued, retryQaEmails } from "./qa/emailDelivery.js";
export { submitTalkToUsDev } from "./talkToUs/devIntake.js";
export { deliverTalkToUsDevAlert } from "./talkToUs/devDelivery.js";
export { deliverTalkToUsAcknowledgement } from "./talkToUs/acknowledgementDelivery.js";
export { deliverTalkToUsPush, setTalkToUsPushRegistration } from "./talkToUs/pushDelivery.js";
export { markTalkToUsDevAlertRead, openTalkToUsDevVoice } from "./talkToUs/devRead.js";
export { saveTalkToUsSettings } from "./talkToUs/accessSettings.js";

import { rebuildMeterRegistryRow } from "./registry/meterRegistryRowRebuild.js";
import { didSavedPremiseAddressChange } from "./registry/savedPremiseUnits.js";
import { newMeterCounts, readMeterCountsFingerprint } from "./registration/meterCounts.js";
import { rebuildMeterRegistryRowCallable } from "./registry/meterCallable.js";

import { rebuildPremiseRegistryRow } from "./registry/premiseRegistryRowRebuild.js";
import { rebuildPremiseMeterCounts } from "./registry/premiseMeterCountsRebuild.js";
import { rebuildPremiseRegistryRowCallable } from "./registry/premiseCallable.js";
import { computePremiseDigest, invalidatePremiseQaIfSubstantive } from "./qa/premiseQaReview.js";

import { rebuildErfPremiseCount } from "./registry/erfPremiseCountRebuild.js";
import { rebuildErfMeterCounts } from "./registry/erfMeterCountsRebuild.js";
import { rebuildErfTrnCount } from "./registry/erfTrnCountRebuild.js";

import { rebuildWardRegistryForLmCallable } from "./registry/wardCallable.js";
import { rebuildWardRegistryRow } from "./registry/wardBuilder.js";
import { startWardRegistrySyncCallable } from "./registry/wardSyncCallable.js";
import { onWardRegistryJobCreated } from "./registry/wardSyncTrigger.js";

import { rebuildWorkbaseRegistryRowCallable } from "./registry/workbaseCallable.js";
import { startWorkbaseRegistrySyncCallable } from "./registry/workbaseSyncCallable.js";
import { onWorkbaseRegistryJobCreated } from "./registry/workbaseSyncTrigger.js";

import { onCreateMeterCommissioningCallable } from "./commissioning/callable.js";
import { onMeterCommissioningTrnCreated } from "./commissioning/trigger.js";

import { createGeoFence, updateGeoFence } from "./geofences/callables.js";
import { onGeoFenceCreated } from "./geofences/triggers.js";

import {
  onUploadAndValidateTcCallable,
  onCreateTrnBgoWardBatchesCallable,
  onAllocateTrnBgoWardBatchesCallable,
} from "./tcUploads/callables.js";
import { onRefreshTcUploadGeofenceReadinessCallable } from "./tcUploads/refreshCallable.js";
import { onDeleteTcUploadCallable } from "./tcUploads/deleteCallable.js";
import {
  getActiveSameOperationLifecycle,
  getEligibilityResult,
} from "./tcUploads/helpers.js";
import {
  applyTcRowBgoReadiness,
  isTcRowUsedByBgo,
  normalizeTcGeoFenceRefs,
  refreshTcUploadSummariesForTcIds,
} from "./tcUploads/readiness.js";

import {
  createTeam,
  renameTeam,
  addTeamMember,
  removeTeamMember,
  deleteTeam,
} from "./teams/callables.js";

import {
  extractPremisePoint,
  extractAstPoint,
  doesEntityBelongToGeoFence,
  normalizeGeoFenceRefs,
} from "./geofences/helpers.js";

import { recomputeGeoFenceCounts } from "./geofences/membership.js";

import { onMeterLifecycleTrnCallable } from "./meterLifecycle/callables.js";
import { onCreateMeterLifecycleInstructionCallable } from "./meterLifecycle/instructionCallable.js";
import { onAcceptRejectLifecycleInstructionCallable } from "./meterLifecycle/acceptRejectCallable.js";
import { onManageLifecycleInstructionCallable } from "./meterLifecycle/manageInstructionCallable.js";
// `DR-R001` 5.6: the clock that returns work nobody answered.
import { onIssuedWorkExpires } from "./meterLifecycle/expireSilentWorkSchedule.js";
// DR-R001 section 5: the worker opens the form and the office sees him busy.
// DR-R001 3.1: the Meter Registry asks before it opens the window.
import { onCheckMeterRegistrationCallable } from "./meterLifecycle/checkRegistrationCallable.js";

import { onCreateBgoCallable } from "./bgo/callables.js";
import { onAllocateMdBgoBatchesTogetherCallable } from "./bgo/allocationCallable.js";
import { onUnallocateMdBgoBatchCallable } from "./bgo/unallocationCallable.js";
import { createOrLinkMdBgoPremise, resolveMdBgoPremiseContext } from "./bgo/mdBgoPremiseLink.js";
import { prepareMdBgoRegistration } from "./bgo/mdBgoRegistration.js";
import {
  onAcceptRejectBgoBatchCallable,
  onReverseBgoBatchAcceptanceCallable,
} from "./bgo/acceptanceCallable.js";
import { onDeleteUnacceptedBgoCallable } from "./bgo/deleteCallable.js";
import { onBgoChildTrnExecutionSummaryWritten } from "./bgo/executionSummaryTrigger.js";

import { onCreateTargetedBatchCallable } from "./targetedBatches/callables.js";
export { resolveSalesTargetedBatchCallable } from "./targetedBatches/sales-batch-resolution.js";
export { getFieldWorkSummaryCallable } from "./teams/fieldWorkSummaryCallable.js";
export { getBatchStatsCallable } from "./targetedBatches/batchStatsCallable.js";
// Targeted Batch rules TB-R060 (1.3.60): a supervisor or manager takes a meter out of a batch.
export { onTakeMeterOutOfBatchCallable } from "./targetedBatches/takeOutOfBatchCallable.js";
export { assessSalesTargetedBatchCallable, saveSalesTargetedBatchGeofenceCallable } from "./targetedBatches/sales-batch-geofence.js";
export { getElectricityPopulationCallable } from "./dashboard/electricityPopulation.js";
export { getSalesGovernedMonths } from "./salesGovernance/callable.js";
// Targeted Batch rules TB-R056 (1.3.52, 1.3.56): a batch row follows its Sales meter when the meter becomes VISIBLE.
// When a batch's allocation or acceptance changes, the rule runs again for its VISIBLE meters whose rows are still open.
export { onSalesMeterVisibleBatchRow, onTargetedBatchStateRowFollowsSales } from "./targetedBatches/rowFollowsSalesTrigger.js";
import { onDeleteTargetedBatchCallable } from "./targetedBatches/deleteCallable.js";
import { onAllocateTargetedBatchCallable, onAllocateTargetedBatchesTogetherCallable } from "./targetedBatches/allocationCallable.js";
import { onUnallocateTargetedBatchCallable } from "./targetedBatches/unallocateCallable.js";
import { onAcceptRejectTargetedBatchCallable } from "./targetedBatches/acceptanceCallable.js";
import { getTargetedBatchRowsCallable } from "./targetedBatches/getTargetedBatchRowsCallable.js";
import {
  classifyTargetedBatchPremiseRoute,
  completeTargetedBatchMeterDiscoveryInTransaction,
  createOrLinkTargetedBatchPremise,
  validateTargetedBatchMeterDiscoverySubmission,
} from "./targetedBatches/premiseLink.js";
// Targeted Batch rules TB-R059 (1.3.60): work on a meter in another team's allocated batch is refused.
import { checkBatchWork, profileServiceProviderId, recognisedBatchContext, recordErfOverride } from "./targetedBatches/batch-work-guard.js";
// No Access rules NA-R001 (1.0.0): one recorder, used by every transaction that can end in a no access.
import { formatPropertyType, formatStreetAddress } from "./premises/streetAddress.js";
// TR-R001: every transaction carries the same root, written where every path goes through it.
import { applyTrnRootShape, stripToDeclaredRoot } from "./transactions/trnShape.js";
import { serviceProviderName } from "./serviceProviders/serviceProviderName.js";
import {
  buildNoAccessLocation,
  buildNoAccessParentsFromErf,
  noAccessParentsAreMissing,
  normalizeNoAccessAccessData,
  readGpsPoint,
} from "./noAccess/recordNoAccess.js";
import { recordTargetedBatchNoAccessInTransaction } from "./targetedBatches/premiseLink.js";
import {
  plainReasonFor,
  recordCaptureFailure,
} from "./meterDiscovery/captureOutcome.js";
import { registerMeterInTransaction } from "./registration/registerMeter.js";
import { repairRegistration } from "./registration/repairRegistration.js";
import {
  recordRefusedSubmission,
  resolveRefusalsForMeter,
} from "./registration/refusedSubmissions.js";
import { buildRegistrationMetadata } from "./registration/registrationMetadata.js";
import { recordDifferentMeterAtErf } from "./targetedBatches/differentMeterAtErf.js";
import { recordReplacedMeter } from "./targetedBatches/replacedMeter.js";

import {
  onIrepsSelectOptionsCallable,
  onIrepsSelectLookupAdminCallable,
} from "./lookups/index.js";

import { onCreateAccountDataCallable } from "./dataCleansing/callables.js";
import { rebuildRegistryAccountsForPremise } from "./dataCleansing/helpers.js";
import {
  onFieldAccountDataWritten,
  onAccountMasterWritten,
} from "./dataCleansing/triggers.js";

import {
  rebuildRegistryMreadCallable,
  rebuildRegistryMreadRowCallable,
  listMreadStagingCycles,
  listMreadStagingSessions,
  listMreadStagingRows,
  generateMreadStaging,
} from "./registry/mread/index.js";

import {
  METER_MASTER_CLASSIFICATIONS,
  MeterMasterConflictError,
  normalizeMeterNo,
  buildCanonicalFieldOnlyMeterMaster,
  validateExistingMeterMaster,
  classifyOperationalAstChange,
  buildOperationalAstUpdate,
  buildBackEndSalesLinkFields,
  buildBackEndSalesLinkUpdate,
} from "./meterMaster/helpers.js";
import {
  SALES_ALL_METERS_OUTCOMES,
  SalesAllMetersConflictError,
  buildSalesAllMetersOperationalMetadataPatch,
  classifySalesAllMetersSync,
} from "./salesAllMeters/helpers.js";

import { submitFwrLocationCallable } from "./fwr-monitoring/submitFwrLocationCallable.js";
import { updateFwrMonitoringStatusCallable } from "./fwr-monitoring/updateFwrMonitoringStatusCallable.js";

import { submitInformalErfCallable } from "./informal-erfs/submitInformalErfCallable.js";

import { updateUserCallable } from "./users/index.js";
import { generateGeneralMonthlyReportCallable } from "./reports/generalMonthlyReport.js";
import {
  finalizeGeneratedReportCallable,
  prepareGeneratedReportCallable,
} from "./reportPlatform/persistenceCallables.js";
import {
  deleteGeneratedReportCallable,
  getGeneratedReportDownloadCallable,
  listGeneratedReportsCallable,
} from "./reportPlatform/generatedReportsCallables.js";
import {
  onGeneratedReportsRetentionCleanup,
} from "./reportPlatform/retentionCleanupSchedule.js";
import {
  getQuickTrnMediaCallable,
} from "./reportPlatform/trnMediaCallables.js";
import {
  sendGeneratedReportEmailCallable,
} from "./reportPlatform/emailDeliveryCallable.js";

import { projectMeterDiscoveryAstMedia } from "./meterDiscovery/astMedia.js";
import {
  buildNormalisationFollowUp,
  validateMeterDiscoveryPayload,
} from "./meterDiscovery/validation.js";
import {
  linkReplacementInstallation,
  resolveReplacementOrigin,
} from "./meterLifecycle/helpers.js";

initializeApp();
const auth = getAuth();
const db = getFirestore();

export {
  rebuildWardRegistryForLmCallable,
  startWardRegistrySyncCallable,
  onWardRegistryJobCreated,
  rebuildWorkbaseRegistryRowCallable,
  startWorkbaseRegistrySyncCallable,
  onWorkbaseRegistryJobCreated,
  rebuildPremiseRegistryRowCallable,
  rebuildMeterRegistryRowCallable,
  onTrnWritten,
  createTeam,
  renameTeam,
  addTeamMember,
  removeTeamMember,
  deleteTeam,
  createGeoFence,
  updateGeoFence,
  onGeoFenceCreated,
  onMeterLifecycleTrnCallable,
  onCreateMeterLifecycleInstructionCallable,
  onAcceptRejectLifecycleInstructionCallable,
  onManageLifecycleInstructionCallable,
  onIssuedWorkExpires,
  onCheckMeterRegistrationCallable,
  onCreateMeterCommissioningCallable,
  onMeterCommissioningTrnCreated,
  onIrepsSelectOptionsCallable,
  onIrepsSelectLookupAdminCallable,
  onUploadAndValidateTcCallable,
  onCreateTrnBgoWardBatchesCallable,
  onAllocateTrnBgoWardBatchesCallable,
  onRefreshTcUploadGeofenceReadinessCallable,
  onDeleteTcUploadCallable,
  onCreateBgoCallable,
  onAllocateMdBgoBatchesTogetherCallable,
  onUnallocateMdBgoBatchCallable,
  onAcceptRejectBgoBatchCallable,
  onReverseBgoBatchAcceptanceCallable,
  onDeleteUnacceptedBgoCallable,
  onBgoChildTrnExecutionSummaryWritten,
  onCreateTargetedBatchCallable,
  onDeleteTargetedBatchCallable,
  onAllocateTargetedBatchCallable,
  onAllocateTargetedBatchesTogetherCallable,
  onUnallocateTargetedBatchCallable,
  onAcceptRejectTargetedBatchCallable,
  getTargetedBatchRowsCallable,
  onCreateAccountDataCallable,
  onFieldAccountDataWritten,
  onAccountMasterWritten,
  rebuildRegistryMreadCallable,
  rebuildRegistryMreadRowCallable,
  listMreadStagingCycles,
  listMreadStagingSessions,
  listMreadStagingRows,
  generateMreadStaging,
  submitFwrLocationCallable,
  updateFwrMonitoringStatusCallable,
  submitInformalErfCallable,
  updateUserCallable,
  generateGeneralMonthlyReportCallable,
  prepareGeneratedReportCallable,
  finalizeGeneratedReportCallable,
  listGeneratedReportsCallable,
  getGeneratedReportDownloadCallable,
  deleteGeneratedReportCallable,
  onGeneratedReportsRetentionCleanup,
  getQuickTrnMediaCallable,
  sendGeneratedReportEmailCallable,
};

function buildPremiseUpdateMetadata(agentUid = "SYSTEM", agentName = "SYSTEM") {
  const serverTimestamp = new Date().toISOString();

  return {
    updatedAt: serverTimestamp,
    updatedByUid: agentUid,
    updatedByUser: agentName,
  };
}

/* ------------------------------------------------
     1. PREMISE UPDATE HELPERS
  ------------------------------------------------ */

function getServiceBucketFromMeterType({ meterType, trnId }) {
  const rawMeterType = String(meterType || "").toLowerCase();
  const rawTrnId = String(trnId || "").toUpperCase();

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

function normalizePremiseServiceSnapshotItem(item) {
  if (!item) return null;

  // Temporary compatibility for old string arrays:
  // ["TRN_..."] -> [{ trnId, status, updatedAt }]
  if (typeof item === "string") {
    return {
      trnId: item,
      status: "RECORDED",
      updatedAt: null,
    };
  }

  return {
    trnId: item?.trnId || item?.id || "NAv",
    status: String(item?.status || "RECORDED").toUpperCase(),
    updatedAt: item?.updatedAt || null,
  };
}

function getMeterStatusState(astData = {}) {
  return String(
    astData?.status?.state || astData?.status || "FIELD",
  ).toUpperCase();
}

async function syncPremiseServiceSnapshotFromMeter({ astId, astData }) {
  const premiseId = astData?.accessData?.premise?.id || null;
  const meterType = astData?.meterType || null;
  const serviceBucket = getServiceBucketFromMeterType({
    meterType,
    trnId: astId,
  });

  if (!premiseId || premiseId === "NAv") {
    logger.warn("syncPremiseServiceSnapshotFromMeter -- missing premiseId", {
      astId,
      meterType,
    });
    return null;
  }

  if (!serviceBucket) {
    logger.warn(
      "syncPremiseServiceSnapshotFromMeter -- unknown service bucket",
      {
        astId,
        meterType,
      },
    );
    return null;
  }

  const metadata = astData?.metadata || {};
  const updatedAt = metadata?.updatedAt || new Date().toISOString();
  const updatedByUid =
    metadata?.updatedByUid || metadata?.createdByUid || "SYSTEM";
  const updatedByUser =
    metadata?.updatedByUser || metadata?.createdByUser || "SYSTEM";

  const nextStatus = getMeterStatusState(astData);
  const shouldRemoveFromPremiseServices = nextStatus === "REMOVED";

  const nextServiceItem = {
    trnId: astId,
    status: nextStatus,
    updatedAt,
  };

  const premiseRef = db.collection("premises").doc(premiseId);

  await db.runTransaction(async (tx) => {
    const premiseSnap = await tx.get(premiseRef);

    if (!premiseSnap.exists) {
      logger.warn("syncPremiseServiceSnapshotFromMeter -- premise not found", {
        astId,
        premiseId,
      });
      return;
    }

    const premiseData = premiseSnap.data() || {};
    const services = premiseData?.services || {};

    const currentBucket = Array.isArray(services?.[serviceBucket])
      ? services[serviceBucket]
      : [];

    const normalizedBucket = currentBucket
      .map(normalizePremiseServiceSnapshotItem)
      .filter((item) => item?.trnId && item.trnId !== "NAv");

    const nextBucket = normalizedBucket.filter((item) => item.trnId !== astId);

    if (!shouldRemoveFromPremiseServices) {
      nextBucket.push(nextServiceItem);
    }

    tx.update(premiseRef, {
      [`services.${serviceBucket}`]: nextBucket,
      "metadata.updatedAt": updatedAt,
      "metadata.updatedByUid": updatedByUid,
      "metadata.updatedByUser": updatedByUser,
    });
  });

  logger.info("syncPremiseServiceSnapshotFromMeter -- SUCCESS", {
    premiseId,
    astId,
    serviceBucket,
    status: nextServiceItem.status,
    removedFromPremiseServices: shouldRemoveFromPremiseServices,
  });

  return {
    premiseId,
    astId,
    serviceBucket,
    status: nextServiceItem.status,
    removedFromPremiseServices: shouldRemoveFromPremiseServices,
  };
}

function getPremiseIdFromAstData(astData = {}) {
  return astData?.accessData?.premise?.id || "NAv";
}

function isValidPremiseId(value) {
  return Boolean(value && value !== "NAv");
}

function getPremiseWardScope(premiseData = {}) {
  return {
    lmPcode: premiseData?.parents?.lmPcode || null,
    wardPcode: premiseData?.parents?.wardPcode || null,
  };
}

function isValidWardScope(scope = {}) {
  return Boolean(
    scope?.lmPcode &&
    scope.lmPcode !== "NAv" &&
    scope?.wardPcode &&
    scope.wardPcode !== "NAv",
  );
}

function getWardScopeKey(scope = {}) {
  return `${scope?.lmPcode || "NAv"}__${scope?.wardPcode || "NAv"}`;
}

async function rebuildAffectedWardRegistryRows({
  scopes = [],
  reason = "WARD_REGISTRY_REFRESH",
  entityId = "NAv",
} = {}) {
  const uniqueScopes = [];
  const seenKeys = new Set();

  for (const scope of scopes) {
    if (!isValidWardScope(scope)) continue;

    const key = getWardScopeKey(scope);

    if (seenKeys.has(key)) continue;

    seenKeys.add(key);
    uniqueScopes.push(scope);
  }

  for (const scope of uniqueScopes) {
    await rebuildWardRegistryRow({
      lmPcode: scope.lmPcode,
      wardPcode: scope.wardPcode,
      reason,
    });

    logger.info("rebuildAffectedWardRegistryRows -- refreshed", {
      entityId,
      reason,
      lmPcode: scope.lmPcode,
      wardPcode: scope.wardPcode,
    });
  }

  return { refreshedRows: uniqueScopes.length };
}

async function rebuildAccountRegistryForPremiseIfExists({
  premiseId,
  latestFieldAccountDataId = "NAv",
} = {}) {
  if (!isValidPremiseId(premiseId)) {
    logger.warn(
      "rebuildAccountRegistryForPremiseIfExists -- missing premiseId",
      {
        premiseId: premiseId || "NAv",
      },
    );
    return null;
  }

  const registryRef = db.collection("registry_accounts").doc(premiseId);
  const registrySnap = await registryRef.get();

  if (!registrySnap.exists) {
    logger.info(
      "rebuildAccountRegistryForPremiseIfExists -- no registry_accounts row yet",
      { premiseId },
    );
    return null;
  }

  const registryData = registrySnap.data() || {};
  const resolvedLatestFieldAccountDataId =
    latestFieldAccountDataId && latestFieldAccountDataId !== "NAv"
      ? latestFieldAccountDataId
      : registryData?.refs?.latestFieldAccountDataId || "NAv";

  return rebuildRegistryAccountsForPremise({
    premiseId,
    latestFieldAccountDataId: resolvedLatestFieldAccountDataId,
  });
}

async function rebuildAccountRegistryForMeterIfExists({ astId, astData } = {}) {
  const premiseId = getPremiseIdFromAstData(astData);

  logger.info("rebuildAccountRegistryForMeterIfExists -- START", {
    astId,
    premiseId,
  });

  return rebuildAccountRegistryForPremiseIfExists({ premiseId });
}

/* ------------------------------------------------
     
  ------------------------------------------------ */

export const createServiceProvider = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["SPU", "ADM"]);
  console.log(" ");
  console.log("createServiceProvider ---- START");

  const { auth, data } = request;

  /* ------------------------------------------------
     1. AUTH & ROLE CHECK
     ------------------------------------------------ */
  if (!auth) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }

  const role = auth.token.role;

  if (!["SPU", "ADM"].includes(role)) {
    throw new HttpsError(
      "permission-denied",
      "Only SPU or ADM may create Service Providers",
    );
  }

  const actorUid = auth.uid;
  const actorName =
    auth.token?.name ||
    auth.token?.email ||
    auth.token?.displayName ||
    actorUid ||
    "SYSTEM";

  /* ------------------------------------------------
     2. NORMALIZE INPUT
     ------------------------------------------------ */
  const profile = data.profile;
  const classification = "MNC"; // 🔒 enforced by backend
  const parentMncId = data.ownership?.parentMncId ?? null;
  const assignedWorkbases = data.workbases?.assigned ?? [];
  const lifecycle = data.status?.lifecycle ?? "DRAFT";

  console.log("createServiceProvider ---- normalized input", {
    profile,
    classification,
    parentMncId,
    assignedWorkbases,
    lifecycle,
  });

  /* ------------------------------------------------
     3. VALIDATION
     ------------------------------------------------ */
  if (!profile?.name) {
    throw new HttpsError(
      "invalid-argument",
      "Service Provider name is required",
    );
  }

  if (!Array.isArray(assignedWorkbases) || assignedWorkbases.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      "At least one workbase must be assigned",
    );
  }

  /* ------------------------------------------------
     4. CREATE DOCUMENT
     ------------------------------------------------ */
  const ref = db.collection("serviceProviders").doc();
  const now = FieldValue.serverTimestamp();

  await ref.set({
    profile: {
      name: profile.name,
      classification, // always MNC here
    },

    ownership: {
      parentMncId, // null for MNC
    },

    workbases: {
      assigned: assignedWorkbases,
    },

    status: {
      lifecycle, // DRAFT
    },

    offices: [], // added later by MNG

    metadata: {
      createdAt: now,
      createdByUid: actorUid,
      createdByUser: actorName,
      updatedAt: now,
      updatedByUid: actorUid,
      updatedByUser: actorName,
    },
  });

  console.log("createServiceProvider ---- CREATED", ref.id);

  return {
    spId: ref.id,
    lifecycle,
  };
});

export const updateServiceProvider = onCall(async (request) => {
  const verifiedActor = await requireActiveRoles(db, request.auth?.uid, ["SPU", "ADM", "MNG", "SPV"]);
  console.log(" ");
  console.log(" ");
  console.log("updateServiceProvider ---- START");
  console.log("updateServiceProvider ---- START");

  const { data, auth } = request;

  console.log("updateServiceProvider ---- data", data);
  console.log("updateServiceProvider ---- auth", auth);

  /* -------------------------------------------
     1. AUTH CHECK
     ------------------------------------------- */
  if (!auth) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }

  const { spId, patch } = data;

  if (!spId || !patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new HttpsError("invalid-argument", "spId and patch are required");
  }

  const role = auth.token.role;
  const callerSpId = auth.token.spId || null;

  const actorUid = auth.uid;
  const actorName =
    auth.token?.name ||
    auth.token?.email ||
    auth.token?.displayName ||
    actorUid ||
    "SYSTEM";

  /* -------------------------------------------
     2. LOAD SERVICE PROVIDER
     ------------------------------------------- */
  const ref = db.doc(`serviceProviders/${spId}`);
  const snap = await ref.get();

  if (!snap.exists) {
    throw new HttpsError("not-found", "Service Provider not found");
  }

  const existingData = snap.data() || {};
  const existingMetadata = existingData?.metadata || {};

  /* -------------------------------------------
     3. PERMISSION RULES
     ------------------------------------------- */

  // Managers may only edit their own SP
  if (role === "MNG" && callerSpId !== spId) {
    throw new HttpsError(
      "permission-denied",
      "Managers may only edit their own Service Provider",
    );
  }

  // Contract-level fields are Smars-only
  if (
    role === "MNG" &&
    (patch.workbases || patch.ownership || patch.profile?.classification)
  ) {
    throw new HttpsError(
      "permission-denied",
      "Managers may not edit contract-level fields",
    );
  }

  /* -------------------------------------------
     4. SANITIZE PATCH
     ------------------------------------------- */
  const safePatch = serviceProviderPatch(verifiedActor, spId, patch);

  // Backend owns metadata. Client must not write old or new metadata shapes.
  delete safePatch["meta"];
  delete safePatch.metadata;

  /* -------------------------------------------
     5. VALIDATION
     ------------------------------------------- */
  if (safePatch.offices) {
    validateOffices(safePatch.offices);
    safePatch.offices = normalizeHeadOffice(safePatch.offices);
  }

  /* -------------------------------------------
     6. APPLY UPDATE
     ------------------------------------------- */
  const now = FieldValue.serverTimestamp();

  safePatch.metadata = {
    createdAt: existingMetadata?.createdAt || now,
    createdByUid: existingMetadata?.createdByUid || actorUid,
    createdByUser: existingMetadata?.createdByUser || actorName,
    updatedAt: now,
    updatedByUid: actorUid,
    updatedByUser: actorName,
  };

  await ref.update(safePatch);

  return { ok: true };
});

export const createAdminUser = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["SPU"]);
  console.log("createAdminUser ---- START");
  console.log("createAdminUser ---- request", request);

  const { auth: caller, data } = request;
  console.log("createAdminUser ---- caller", caller);
  console.log("createAdminUser ---- data", data);

  if (!caller) {
    throw new HttpsError("unauthenticated", "Authentication required");
  }

  // 🔒 SPU only
  if (caller.token.role !== "SPU") {
    throw new HttpsError("permission-denied", "SPU only");
  }

  const { email, name, surname } = data;

  if (!email || !name || !surname) {
    throw new HttpsError("invalid-argument", "Missing required fields");
  }

  const now = Timestamp.now();
  const actorName =
    caller.token?.name ||
    caller.token?.email ||
    caller.displayName ||
    caller.uid ||
    "SYSTEM";

  // 1️⃣ Create Auth user
  const userRecord = await auth.createUser({
    email,
    displayName: `${name} ${surname}`,
  });

  // 2️⃣ Set custom claim
  await auth.setCustomUserClaims(userRecord.uid, {
    role: "ADM",
    organization: "Smars",
  });

  // 3️⃣ Create Firestore user doc (NO workbase yet)
  await db.doc(`users/${userRecord.uid}`).set({
    auth: {
      uid: userRecord.uid,
      email,
    },

    role: "ADM",
    organization: "Smars",

    access: {
      scope: "GLOBAL",
      activeWorkbase: null,
    },

    onboarding: {
      status: "PENDING",
    },

    profile: {
      name,
      surname,
    },

    metadata: {
      createdAt: now,
      createdByUid: caller.uid,
      createdByUser: actorName,
      updatedAt: now,
      updatedByUid: caller.uid,
      updatedByUser: actorName,
    },
  });

  console.log("createAdminUser ---- SUCCESS", userRecord.uid);

  return { uid: userRecord.uid };
});

export const onPremiseCreated = onDocumentCreated(
  "premises/{premiseId}",
  async (event) => {
    const startedAtMs = Date.now();

    const logTime = (label, extra = {}) => {
      const elapsedSeconds = ((Date.now() - startedAtMs) / 1000).toFixed(2);

      logger.info(`⏱️ onPremiseCreated -- ${label}`, {
        elapsedSeconds,
        ...extra,
      });
    };

    logTime("START");

    const db = getFirestore();

    const snap = event.data;
    if (!snap?.exists) {
      logTime("no snapshot");
      return null;
    }

    const data = snap.data() || {};
    const premiseId = event.params.premiseId;

    const erfId = data?.erfId || null;
    const metadata = data?.metadata || {};

    const lmPcode = data?.parents?.lmPcode || null;
    const wardPcode = data?.parents?.wardPcode || null;

    const auditUid =
      metadata?.updatedByUid || metadata?.createdByUid || "unknown_uid";

    const auditUser =
      metadata?.updatedByUser || metadata?.createdByUser || "Unknown Agent";

    logger.info("onPremiseCreated -- context", {
      premiseId,
      erfId,
      lmPcode,
      wardPcode,
      auditUid,
      auditUser,
    });

    try {
      /* ------------------------------------------------
         1. REBUILD PREMISE REGISTRY ROW
         ------------------------------------------------ */
      const premiseRegistryStartedAtMs = Date.now();

      await rebuildPremiseRegistryRow(premiseId);

      logger.info("⏱️ onPremiseCreated -- rebuild premise registry row", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - premiseRegistryStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
      });

      await safeRun(
        "onPremiseCreated ward registry refresh",
        premiseId,
        async () => {
          await rebuildAffectedWardRegistryRows({
            scopes: [getPremiseWardScope(data)],
            reason: "PREMISE_CREATED",
            entityId: premiseId,
          });
        },
      );

      /* ------------------------------------------------
         2. KEEP EXISTING ERF BUBBLING BEHAVIOR
         ------------------------------------------------ */
      if (erfId) {
        const erfBubbleStartedAtMs = Date.now();

        const erfRef = db.collection("ireps_erfs").doc(erfId);

        await erfRef.update({
          premises: FieldValue.arrayUnion(premiseId),
          "metadata.updatedAt": new Date().toISOString(),
          "metadata.updatedByUid": auditUid,
          "metadata.updatedByUser": auditUser,
        });

        logger.info("⏱️ onPremiseCreated -- ERF premise array update", {
          premiseId,
          erfId,
          elapsedSeconds: ((Date.now() - erfBubbleStartedAtMs) / 1000).toFixed(
            2,
          ),
          totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        });

        const erfPremiseCountStartedAtMs = Date.now();

        await rebuildErfPremiseCount(erfId);

        logger.info("⏱️ onPremiseCreated -- rebuild ERF premise count", {
          premiseId,
          erfId,
          elapsedSeconds: (
            (Date.now() - erfPremiseCountStartedAtMs) /
            1000
          ).toFixed(2),
          totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        });
      } else {
        logTime("no erfId, skipping ERF bubbling", { premiseId });
      }

      /* ------------------------------------------------
         3. RESOLVE GEOFENCE MEMBERSHIP FOR THIS PREMISE
         ------------------------------------------------ */
      if (!lmPcode || !wardPcode) {
        logTime("no lm/ward scope, skipping geofence sync", { premiseId });
        return null;
      }

      const premisePointStartedAtMs = Date.now();
      const premisePoint = extractPremisePoint(data);

      logger.info("⏱️ onPremiseCreated -- extract premise point", {
        premiseId,
        elapsedSeconds: ((Date.now() - premisePointStartedAtMs) / 1000).toFixed(
          2,
        ),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        hasPoint: Boolean(premisePoint),
      });

      if (!premisePoint) {
        logTime("no valid premise point, skipping geofence sync", {
          premiseId,
        });
        return null;
      }

      const geoFenceQueryStartedAtMs = Date.now();

      const geoFenceSnapshot = await db
        .collection("geo_fences")
        .where("parents.lmPcode", "==", lmPcode)
        .where("parents.wardPcode", "==", wardPcode)
        .where("status", "==", "ACTIVE")
        .get();

      logger.info("⏱️ onPremiseCreated -- geofence query", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - geoFenceQueryStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        candidateCount: geoFenceSnapshot.size,
      });

      const geofenceMatchStartedAtMs = Date.now();
      const matchedGeoFences = [];

      for (const geoFenceDoc of geoFenceSnapshot.docs) {
        const geoFence = geoFenceDoc.data() || {};
        const bbox = geoFence?.geometry?.bbox || null;
        const polygonPoints = geoFence?.geometry?.points || [];

        const belongs = doesEntityBelongToGeoFence({
          point: premisePoint,
          bbox,
          polygonPoints,
        });

        if (!belongs) continue;

        matchedGeoFences.push({
          id: geoFenceDoc.id,
          name: geoFence?.name || geoFence?.description || geoFenceDoc.id,
        });
      }

      logger.info("⏱️ onPremiseCreated -- geofence match loop", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - geofenceMatchStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        matchedCount: matchedGeoFences.length,
      });

      const nextGeoFenceRefs = normalizeGeoFenceRefs(matchedGeoFences);

      const premiseGeofenceUpdateStartedAtMs = Date.now();

      await snap.ref.update({
        geofenceRefs: nextGeoFenceRefs,
        "metadata.updatedAt": new Date().toISOString(),
        "metadata.updatedByUid": auditUid || "Unknown Uid",
        "metadata.updatedByUser": auditUser || "Unknown Agent",
      });

      logger.info("⏱️ onPremiseCreated -- premise geofence refs update", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - premiseGeofenceUpdateStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        geofenceRefsCount: nextGeoFenceRefs.length,
      });

      /* ------------------------------------------------
         4. RECOMPUTE COUNTS FOR MATCHED GEOFENCES
         ------------------------------------------------ */
      const allGeofenceCountsStartedAtMs = Date.now();

      for (const geoFenceRef of nextGeoFenceRefs) {
        const geoFenceId = geoFenceRef.id;
        const singleGeofenceStartedAtMs = Date.now();

        const counts = await recomputeGeoFenceCounts({
          db,
          geoFenceId,
          lmPcode,
          wardPcode,
        });

        await db
          .collection("geo_fences")
          .doc(geoFenceId)
          .update({
            counts,
            "metadata.updatedAt": new Date().toISOString(),
            "metadata.updatedByUid": auditUid || "Unknown Uid",
            "metadata.updatedByUser": auditUser || "Unknown Agent",
          });

        logger.info("⏱️ onPremiseCreated -- single geofence counts update", {
          premiseId,
          geoFenceId,
          elapsedSeconds: (
            (Date.now() - singleGeofenceStartedAtMs) /
            1000
          ).toFixed(2),
          totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        });
      }

      logger.info("⏱️ onPremiseCreated -- all geofence counts done", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - allGeofenceCountsStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        geofenceCount: nextGeoFenceRefs.length,
      });

      logTime("SUCCESS END", { premiseId });

      return null;
    } catch (error) {
      logTime("ERROR END", {
        premiseId,
        message: error?.message || String(error),
      });

      logger.error("onPremiseCreated -- ERROR", {
        premiseId,
        message: error?.message || String(error),
        stack: error?.stack || "NAv",
      });

      return null;
    }
  },
);

export const onPremiseUpdated = onDocumentUpdated(
  "premises/{premiseId}",
  async (event) => {
    const dataAfter = event.data.after.data() || {};
    const dataBefore = event.data.before.data() || {};
    const premiseId = event.params.premiseId;
    const erfId = dataAfter.erfId;
    const metadata = dataAfter.metadata || {};

    // only pulse if meaningful premise timestamp changed
    if (dataAfter?.metadata?.updatedAt === dataBefore?.metadata?.updatedAt) {
      return null;
    }

    try {
      await rebuildPremiseRegistryRow(premiseId);

      if (dataBefore?.qa?.status === "QA_PASS" || dataBefore?.qa?.status === "QA_FAIL") {
        await invalidatePremiseQaIfSubstantive(
          db,
          dataBefore,
          dataAfter,
          premiseId,
          metadata?.updatedByUid || "SYSTEM",
          metadata?.updatedByUser || "System",
        );
      }

      await safeRun(
        "onPremiseUpdated ward registry refresh",
        premiseId,
        async () => {
          await rebuildAffectedWardRegistryRows({
            scopes: [
              getPremiseWardScope(dataBefore),
              getPremiseWardScope(dataAfter),
            ],
            reason: "PREMISE_UPDATED",
            entityId: premiseId,
          });
        },
      );

      if (!erfId) return null;

      const erfRef = db.collection("ireps_erfs").doc(erfId);

      await erfRef.update({
        "metadata.updatedAt": new Date().toISOString(),
        "metadata.updatedByUid": metadata?.updatedByUid || "Unknown Uid",
        "metadata.updatedByUser": metadata?.updatedByUser || "Unknown Agent",
      });

      return null;
    } catch (error) {
      logger.error("onPremiseUpdated ---- ERROR", {
        premiseId,
        message: error?.message || String(error),
      });
      return null;
    }
  },
);

function buildFailureResult(code, message, extra = null) {
  return {
    success: false,
    code: code || "UNKNOWN_ERROR",
    message: message || "Unknown error",
    trnId: "NAv",
    // RG-R001 1.1.0 section 4: the sentence the worker reads. Our own message stays beside it, for us.
    ...(extra || {}),
  };
}

function buildBaselineSincePreviousReading() {
  return {
    display: "0",
    totalMinutes: 0,
    unit: "MINUTES",
    value: 0,
  };
}

function normalizeCreationReadings({ data = {}, trnId, now }) {
  const ast = { ...(data?.ast || {}) };
  const meterSubtype = ast?.astData?.meter?.type;
  const legacyMeterReading = String(ast?.meterReading || "").trim();
  const legacyTokenReading = String(ast?.tokenReading || "").trim();

  delete ast.meterReading;
  delete ast.tokenReading;

  const submittedMreading = data?.mreadings?.[0] || {};
  const submittedTreading = data?.treadings?.[0] || {};
  const reading = String(
    submittedMreading?.reading || legacyMeterReading,
  ).trim();
  const tokenReading = String(
    submittedTreading?.tokenReading || legacyTokenReading,
  ).trim();

  return {
    ast,
    mreadings:
      meterSubtype === "conventional" && reading
        ? [
            {
              reading,
              readingAt: String(submittedMreading?.readingAt || now),
              trnId,
              source: "AST_CREATION",
              sincePreviousReading: buildBaselineSincePreviousReading(),
            },
          ]
        : [],
    treadings:
      meterSubtype === "prepaid" && tokenReading
        ? [
            {
              tokenReading,
              readingAt: String(submittedTreading?.readingAt || now),
              trnId,
              source: "AST_CREATION",
            },
          ]
        : [],
  };
}

function buildFlatRootMetadataFromSource({
  sourceMetadata = {},
  fallbackUid = "SYSTEM",
  fallbackUser = "SYSTEM",
  fallbackAt = null,
} = {}) {
  const now = fallbackAt || new Date().toISOString();

  const createdAt = sourceMetadata?.createdAt || now;
  const createdByUid = sourceMetadata?.createdByUid || fallbackUid;
  const createdByUser = sourceMetadata?.createdByUser || fallbackUser;

  const updatedAt = sourceMetadata?.updatedAt || createdAt;
  const updatedByUid = sourceMetadata?.updatedByUid || createdByUid;
  const updatedByUser = sourceMetadata?.updatedByUser || createdByUser;

  return {
    createdAt,
    createdByUid,
    createdByUser,
    updatedAt,
    updatedByUid,
    updatedByUser,
  };
}

function deriveMasterVisibility(masterData) {
  const astId = masterData?.refs?.asts?.id || null;
  const salesId = masterData?.refs?.sales?.id || null;
  return astId && salesId ? "VISIBLE" : "INVISIBLE";
}

async function syncSalesAllMetersFromMaster({
  tx,
  normalizedMeterNo,
  masterData,
  salesSnap,
  sourceWriter,
}) {
  const salesRef = db.collection("sales-all-meters").doc(normalizedMeterNo);
  const salesId = masterData?.refs?.sales?.id || null;
  const visibility = deriveMasterVisibility(masterData);

  const masterValidation = validateExistingMeterMaster({
    masterId: normalizedMeterNo,
    existing: masterData,
    incomingLmPcode: masterData?.lmPcode,
    incomingMeterType: masterData?.meterType,
    sourceWriter,
  });

  if (
    masterValidation.classification === METER_MASTER_CLASSIFICATIONS.CONFLICT
  ) {
    throw new MeterMasterConflictError(masterValidation.conflict);
  }

  if (salesSnap.exists) {
    const salesData = salesSnap.data() || {};
    const decision = classifySalesAllMetersSync({
      meterId: normalizedMeterNo,
      existing: salesData,
      targetExists: true,
      desiredVisibility: visibility,
      sourceWriter,
    });
    if (decision.outcome === SALES_ALL_METERS_OUTCOMES.CONFLICT) {
      throw new SalesAllMetersConflictError(decision);
    }
    if (decision.outcome === SALES_ALL_METERS_OUTCOMES.UPDATED) {
      const actorUid =
        masterData?.metadata?.updatedByUid ||
        masterData?.metadata?.createdByUid ||
        "SYSTEM";
      const actorUser =
        masterData?.metadata?.updatedByUser ||
        masterData?.metadata?.createdByUser ||
        sourceWriter;
      const metadataPatch = buildSalesAllMetersOperationalMetadataPatch({
        existing: salesData,
        operationTimestamp: Timestamp.now(),
        actorUid,
        actorUser,
      });
      tx.update(salesRef, { ...decision.patch, ...metadataPatch });
    }
    return decision;
  } else if (salesId) {
    logger.warn(
      "syncSalesAllMetersFromMaster ---- sales link exists but sales-all-meters doc missing",
      {
        normalizedMeterNo,
        salesId,
      },
    );
  }

  return {
    valid: true,
    outcome: SALES_ALL_METERS_OUTCOMES.TARGET_MISSING,
    code: "TARGET_MISSING",
    meterId: normalizedMeterNo,
    patch: null,
  };
}

// MV-R001 section 3: bring the field record's copy in line with the meter master. The
// field record's update rebuilds its Meter Registry row through onMeterUpdated.
async function syncAstVisibilityFromMaster({ normalizedMeterNo, sourceWriter }) {
  const masterRef = db.collection("meter_master").doc(normalizedMeterNo);

  const result = await db.runTransaction(async (tx) => {
    const masterSnap = await tx.get(masterRef);
    if (!masterSnap.exists) return { outcome: "MASTER_MISSING" };

    const masterData = masterSnap.data() || {};
    const astId = String(masterData?.refs?.asts?.id ?? "").trim();
    if (!astId) return { outcome: "NO_FIELD_LINK" };

    const astRef = db.collection("asts").doc(astId);
    const astSnap = await tx.get(astRef);
    const plan = planAstVisibilitySync({
      masterId: normalizedMeterNo,
      astData: astSnap.exists ? astSnap.data() || {} : null,
      desiredVisibility: deriveMasterVisibility(masterData),
      isoNow: new Date().toISOString(),
      timestampNow: Timestamp.now(),
    });

    if (plan.outcome === AST_VISIBILITY_OUTCOMES.UPDATED) {
      tx.update(astRef, plan.patch);
    }
    return { outcome: plan.outcome, astId };
  });

  if (
    result.outcome === AST_VISIBILITY_OUTCOMES.AST_MISSING ||
    result.outcome === AST_VISIBILITY_OUTCOMES.AST_MASTER_MISMATCH
  ) {
    logger.warn("syncAstVisibilityFromMaster ---- field record not updated", {
      normalizedMeterNo,
      sourceWriter,
      ...result,
    });
  }
  return result;
}

export const onMeterDiscoveryCreated = onDocumentCreated(
  "trns/{trnId}",
  async (event) => {
    logger.log("onMeterDiscoveryCreated ---- START");

    const trnId = event.params.trnId;
    const snap = event.data;
    if (!snap) return null;

    const trnData = snap.data() || {};
    const { accessData, ast, meterType } = trnData;

    if (accessData?.trnType !== "METER_DISCOVERY") return null;
    if (accessData?.access?.hasAccess !== "yes") return null;

    // RG-R001 section 9: one creator. A transaction written under the rule already carries its meter,
    // written in the same commit, so this step stands down. It stays for transactions written before
    // the rule and for repairs, which are the only work left for it.
    if (trnData?.derived?.astId) {
      logger.log(
        "onMeterDiscoveryCreated ---- the meter came with the transaction (RG-R001). Standing down.",
        { trnId },
      );
      return null;
    }
    if (!ast) {
      await recordCaptureFailure({ db, trnId, code: "MISSING_METER_DETAILS" });
      return null;
    }

    const rawMeterNo = ast?.astData?.astNo || "";
    let normalizedMeterNo = "";
    try {
      normalizedMeterNo = normalizeMeterNo(rawMeterNo);
    } catch {
      logger.warn("onMeterDiscoveryCreated ---- missing meter number", {
        trnId,
      });
      await recordCaptureFailure({ db, trnId, code: "MISSING_METER_NUMBER" });
      return null;
    }

    const premiseId = accessData?.premise?.id || null;
    const erfId = accessData?.erfId || null;
    const lmPcode = accessData?.parents?.lmPcode || null;

    if (!premiseId) {
      logger.warn("onMeterDiscoveryCreated ---- missing premiseId", {
        trnId,
      });
      await recordCaptureFailure({ db, trnId, code: "MISSING_PREMISE" });
      return null;
    }

    const premiseRef = db.collection("premises").doc(premiseId);
    const premiseSnap = await premiseRef.get();

    if (!premiseSnap.exists) {
      logger.error("onMeterDiscoveryCreated ---- premise missing", {
        trnId,
        premiseId,
      });
      await recordCaptureFailure({ db, trnId, code: "PREMISE_NOT_FOUND", details: { premiseId } });
      return null;
    }

    const sourceMetadata = buildFlatRootMetadataFromSource({
      sourceMetadata: trnData?.metadata || {},
      fallbackUid: "SYSTEM",
      fallbackUser: "SYSTEM",
    });

    const {
      createdAt,
      createdByUid,
      createdByUser,
      updatedAt,
      updatedByUid,
      updatedByUser,
    } = sourceMetadata;

    const agentUid = updatedByUid;
    const agentName = updatedByUser;
    const validationError = validateMeterDiscoveryPayload({
      data: trnData,
    });

    if (validationError) {
      logger.error("onMeterDiscoveryCreated ---- invalid payload", {
        trnId,
        code: validationError.code,
        message: validationError.message,
      });
      await recordCaptureFailure({ db, trnId, code: "INVALID_PAYLOAD", message: validationError.message, details: { code: validationError.code } });
      return null;
    }

    const creationData = normalizeCreationReadings({
      data: trnData,
      trnId,
      now: createdAt,
    });

    const astId = trnId;
    const astRef = db.collection("asts").doc(astId);
    const masterRef = db.collection("meter_master").doc(normalizedMeterNo);
    const salesRef = db.collection("sales-all-meters").doc(normalizedMeterNo);
    const trnRef = db.collection("trns").doc(trnId);
    const erfRef = erfId ? db.collection("ireps_erfs").doc(erfId) : null;

    if (meterType !== "water" && meterType !== "electricity") {
      logger.warn("onMeterDiscoveryCreated ---- invalid meterType", {
        trnId,
        meterType,
      });
      await recordCaptureFailure({ db, trnId, code: "INVALID_METER_TYPE", details: { meterType } });
      return null;
    }

    try {
      const syncResult = await db.runTransaction(async (tx) => {
        const currentTrn = await tx.get(trnRef);
        assertQaUnlocked(currentTrn.data());
        const astSnap = await tx.get(astRef);
        const masterSnap = await tx.get(masterRef);
        const salesSnap = await tx.get(salesRef);

        const targetedBatchCompletion =
          await completeTargetedBatchMeterDiscoveryInTransaction({
            transaction: tx,
            db,
            trnData,
            astId,
            normalizedMeterNo,
            now: Timestamp.now(),
          });

        const masterBefore = masterSnap.exists ? masterSnap.data() : null;
        const masterDecision = classifyOperationalAstChange({
          masterId: normalizedMeterNo,
          existing: masterBefore,
          incomingAstId: astId,
          incomingLmPcode: lmPcode,
          incomingMeterType: meterType,
          sourceWriter: "onMeterDiscoveryCreated",
        });

        if (
          masterDecision.classification ===
          METER_MASTER_CLASSIFICATIONS.CONFLICT
        ) {
          logger.error("onMeterDiscoveryCreated ---- Meter Master conflict", {
            ...masterDecision.conflict,
            existingValues: undefined,
          });
          throw new MeterMasterConflictError(masterDecision.conflict);
        }

        const masterOperationTimestamp = Timestamp.now();
        const canonicalFieldOnlyMaster =
          masterDecision.classification ===
          METER_MASTER_CLASSIFICATIONS.CREATE_FIELD_ONLY
            ? buildCanonicalFieldOnlyMeterMaster({
                lmPcode,
                meterNoRaw: rawMeterNo,
                meterType,
                astId,
                actorUid: agentUid,
                actorUser: agentName,
                operationTimestamp: masterOperationTimestamp,
              })
            : null;

        const serviceProvider = trnData?.serviceProvider || {
          id: "NAv",
          name: "NAv",
        };

        const nextMasterData = masterSnap.exists
          ? {
              ...masterBefore,
              refs: {
                ...(masterBefore?.refs || {}),
                asts: {
                  ...(masterBefore?.refs?.asts || {}),
                  id: astId,
                },
              },
              metadata: {
                ...(masterBefore?.metadata || {}),
                updatedAt: masterOperationTimestamp,
                updatedByUid: agentUid,
                updatedByUser: agentName,
              },
            }
          : canonicalFieldOnlyMaster;

        const visibility = deriveMasterVisibility(nextMasterData);

        const statusPayload = trnData?.status || null;

        const astPayload = {
          ...creationData.ast,
          astData: {
            ...(creationData.ast?.astData || {}),
            astId,
          },
        };

        // 1. CREATE AST, or preserve the existing idempotent AST.
        if (!astSnap.exists) {
          tx.create(astRef, {
            accessData,
            ast: astPayload,
            // asts.md 10.1: zero is a fact, absent is a defect.
            counts: newMeterCounts(),
            ...(creationData.mreadings.length
              ? { mreadings: creationData.mreadings }
              : {}),
            ...(creationData.treadings.length
              ? { treadings: creationData.treadings }
              : {}),
            media: projectMeterDiscoveryAstMedia(trnData.media || []),
            meterType,
            trnId,
            master: {
              id: normalizedMeterNo,
              visibility,
            },
            metadata: {
              createdAt,
              createdByUid,
              createdByUser,
              updatedAt,
              updatedByUid: agentUid,
              updatedByUser: agentName,
            },
            status: statusPayload,
            serviceProvider,
          });
        }

        // 2. UPSERT MASTER
        if (
          masterDecision.classification ===
          METER_MASTER_CLASSIFICATIONS.CREATE_FIELD_ONLY
        ) {
          tx.create(masterRef, canonicalFieldOnlyMaster);
        } else if (
          masterDecision.classification ===
          METER_MASTER_CLASSIFICATIONS.UPDATE_AST_LINK
        ) {
          tx.update(
            masterRef,
            buildOperationalAstUpdate({
              astId,
              actorUid: agentUid,
              actorUser: agentName,
              operationTimestamp: masterOperationTimestamp,
            }),
          );
        }

        // 2.5 SYNC SALES-ALL-METERS FROM MASTER TRUTH
        const salesSyncResult = await syncSalesAllMetersFromMaster({
          tx,
          normalizedMeterNo,
          masterData: nextMasterData,
          salesSnap,
          sourceWriter: "onMeterDiscoveryCreated",
        });

        // 3. UPDATE PREMISE
        const premiseMetadataPatch = buildPremiseUpdateMetadata(
          agentUid,
          agentName,
        );

        tx.update(premiseRef, {
          "occupancy.status": "Accessed",
          "metadata.updatedAt": premiseMetadataPatch.updatedAt,
          "metadata.updatedByUid": premiseMetadataPatch.updatedByUid,
          "metadata.updatedByUser": premiseMetadataPatch.updatedByUser,
        });

        // 4. MARK TRN AS DERIVED
        tx.set(
          trnRef,
          {
            derived: {
              astId,
              master: {
                id: normalizedMeterNo,
                visibility,
              },
              ...(targetedBatchCompletion?.applied
                ? {
                    targetedBatch: {
                      tbId: targetedBatchCompletion.tbId,
                      rowId: targetedBatchCompletion.rowId,
                      salesDocId: targetedBatchCompletion.salesDocId,
                      premiseId: targetedBatchCompletion.premiseId,
                      meterId: targetedBatchCompletion.meterId,
                      trnId: targetedBatchCompletion.trnId,
                      meterMatch: targetedBatchCompletion.meterMatch,
                      batchCompleted:
                        targetedBatchCompletion.batchCompleted,
                    },
                  }
                : {}),
              processedAt: updatedAt,
            },
          },
          { merge: true },
        );

        // 5. BUBBLE TO ERF
        if (erfRef) {
          tx.update(erfRef, {
            "metadata.updatedAt": updatedAt,
            "metadata.updatedByUid": agentUid,
            "metadata.updatedByUser": agentName,
          });
        }

        return salesSyncResult;
      });

      // ✅ Rebuild ONLY ERF meter counts AFTER transaction succeeds
      if (erfId && erfId !== "NAv") {
        await rebuildErfMeterCounts(erfId);
        await rebuildErfTrnCount(erfId);
      }

      if (premiseId && premiseId !== "NAv") {
        await rebuildPremiseMeterCounts(premiseId);
        await rebuildPremiseRegistryRow(premiseId);
      }

      logger.log("onMeterDiscoveryCreated ---- SUCCESS", {
        trnId,
        astId,
        normalizedMeterNo,
        salesAllMetersOutcome: syncResult.outcome,
        targetedBatchLinked:
          Boolean(trnData?.targetedBatchContext),
      });

      return { success: true, salesAllMeters: syncResult };
    } catch (error) {
      if (error instanceof MeterMasterConflictError ||
          error instanceof SalesAllMetersConflictError) {
        const governed = error.conflict;
        logger.error("onMeterDiscoveryCreated ---- governed conflict", {
          conflictCode: governed.conflictCode || governed.code,
          meterId: governed.masterId || governed.meterId,
          documentPath: governed.documentPath,
          conflictingPaths: governed.conflictingPaths,
          evidence: governed.evidence,
          sourceWriter: governed.sourceWriter,
          message: governed.message,
        });
        await recordCaptureFailure({
          db,
          trnId,
          code: governed.conflictCode || governed.code || "METER_MASTER_CONFLICT",
          message: governed.message,
        });

        return { success: false, outcome: "CONFLICT", conflict: governed };
      }
      logger.error("onMeterDiscoveryCreated ---- FATAL ERROR:", error);

      // f01: this trigger does not retry, so the capture is dead. It says why before it goes.
      await recordCaptureFailure({
        db,
        trnId,
        code: error?.irepsCode || error?.code || "UNKNOWN",
        message: error?.message,
      });

      throw error;
    }
  },
);

async function reconcileNoAccessChange(before, after, trnId) {
  const relevant = [before, after].filter((trn) => trn?.accessData?.access?.hasAccess === "no");
  if (!relevant.length) return;
  const premiseIds = [...new Set(relevant.map((trn) => trn.accessData?.premise?.id).filter((id) => id && id !== "NAv"))];
  const failureRef = db.doc(`noAccessReconciliationFailures/${trnId}`);
  try {
    const results = [];
    for (const id of premiseIds) results.push(await reconcilePremiseNoAccess(db, id));
    const erfIds = [...new Set(relevant.map((trn) => trn.accessData?.erfId).filter((id) => id && id !== "NAv"))];
    for (const id of erfIds) await rebuildErfTrnCount(id);
    if (!premiseIds.length || results.some((r) => r.code === "PREMISE_MISSING")) {
      await failureRef.set({ code: "PREMISE_MISSING", trnId, premiseIds, updatedAt: new Date().toISOString(), retryable: false });
      logger.error("No Access history needs office correction", { trnId, premiseIds });
    } else await failureRef.delete();
  } catch (error) {
    const retryable = isTransientReconciliationError(error);
    await failureRef.set({ code: String(error.code || "UNKNOWN"), message: error.message || "Reconciliation failed", trnId, premiseIds, retryable, updatedAt: new Date().toISOString() });
    logger.error("No Access history reconciliation failed", { trnId, retryable, message: error.message });
    if (retryable || !error.code) throw error;
  }
}

export const onNoAccessRecorded = onDocumentCreated({ document: "trns/{trnId}", retry: true },
  (event) => reconcileNoAccessChange(null, event.data?.data(), event.params.trnId));
export const onNoAccessUpdated = onDocumentUpdated({ document: "trns/{trnId}", retry: true },
  (event) => reconcileNoAccessChange(event.data?.before?.data(), event.data?.after?.data(), event.params.trnId));
export const onNoAccessDeleted = onDocumentDeleted({ document: "trns/{trnId}", retry: true },
  (event) => reconcileNoAccessChange(event.data?.data(), null, event.params.trnId));

function normalizeName(value) {
  const str = String(value || "")
    .trim()
    .toLowerCase();
  if (!str) return "NAv";

  return str.charAt(0).toUpperCase() + str.slice(1);
}

function normalizeWorkbases(workbases = []) {
  const seenIds = new Set();

  return (Array.isArray(workbases) ? workbases : [])
    .map((item) => ({
      id: String(item?.id || "").trim(),
      name: String(item?.name || "").trim() || "NAv",
    }))
    .filter((item) => {
      if (!item.id || seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function getServiceProviderLmClients(serviceProvider) {
  const clients = Array.isArray(serviceProvider?.clients)
    ? serviceProvider.clients
    : [];

  return clients.filter(
    (client) =>
      client?.clientType === "LM" &&
      client?.relationshipType === "MNC" &&
      client?.id &&
      client?.name,
  );
}

function getServiceProviderParentSpClient(serviceProvider) {
  const clients = Array.isArray(serviceProvider?.clients)
    ? serviceProvider.clients
    : [];

  return (
    clients.find(
      (client) =>
        client?.clientType === "SP" &&
        client?.relationshipType === "SUBC" &&
        client?.id,
    ) || null
  );
}

function resolveServiceProviderWorkbases(
  serviceProviderId,
  allServiceProviders = [],
  visitedIds = new Set(),
) {
  if (!serviceProviderId) return [];

  if (visitedIds.has(serviceProviderId)) {
    logger.warn(
      "resolveServiceProviderWorkbases -- circular relationship detected",
      { serviceProviderId },
    );
    return [];
  }

  visitedIds.add(serviceProviderId);

  const serviceProvider = allServiceProviders.find(
    (item) => item?.id === serviceProviderId,
  );

  if (!serviceProvider) return [];

  const lmClients = getServiceProviderLmClients(serviceProvider);

  if (lmClients.length > 0) {
    return normalizeWorkbases(
      lmClients.map((client) => ({
        id: client.id,
        name: client.name,
      })),
    );
  }

  const parentSpClient = getServiceProviderParentSpClient(serviceProvider);

  if (!parentSpClient?.id) {
    return [];
  }

  return resolveServiceProviderWorkbases(
    parentSpClient.id,
    allServiceProviders,
    visitedIds,
  );
}

function getDirectSubcChildren(parentSpId, allServiceProviders = []) {
  return allServiceProviders.filter((serviceProvider) => {
    const parentSpClient = getServiceProviderParentSpClient(serviceProvider);
    return parentSpClient?.id === parentSpId;
  });
}

function collectMngTreeServiceProviderIds(
  rootSpId,
  allServiceProviders = [],
  visitedIds = new Set(),
) {
  if (!rootSpId) return [];
  if (visitedIds.has(rootSpId)) return [];

  visitedIds.add(rootSpId);

  const childProviders = getDirectSubcChildren(rootSpId, allServiceProviders);

  const childIds = childProviders.flatMap((childProvider) =>
    collectMngTreeServiceProviderIds(
      childProvider.id,
      allServiceProviders,
      visitedIds,
    ),
  );

  return [rootSpId, ...childIds];
}

export const inviteManagerUser = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["SPU", "ADM"]);
  const { auth: caller, data } = request;

  // 1. AUTH GUARD
  if (!caller) {
    throw new HttpsError(
      "unauthenticated",
      "Mission denied: Authentication required.",
    );
  }

  const { email, name, surname, mnc } = data || {};

  // 2. BASIC INPUT VALIDATION
  if (!email || !name || !surname || !mnc?.id || !mnc?.name) {
    throw new HttpsError(
      "invalid-argument",
      "Email, name, surname and MNC are required.",
    );
  }

  const cleanEmail = String(email).toLowerCase().trim();
  const cleanName = normalizeName(name);
  const cleanSurname = normalizeName(surname);
  const displayName = `${cleanName} ${cleanSurname}`;

  try {
    // 3. LOAD CALLER USER DOC
    const callerSnap = await db.collection("users").doc(caller.uid).get();

    if (!callerSnap.exists) {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Caller profile not found.",
      );
    }

    const callerData = callerSnap.data() || {};
    const callerRole = String(callerData?.employment?.role || "").trim();

    // 4. ONLY SPU / ADM MAY CREATE MNG
    if (callerRole !== "SPU" && callerRole !== "ADM") {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Only SPU or ADM may create a manager.",
      );
    }

    // 5. LOAD SELECTED SERVICE PROVIDER
    const spRef = db.collection("serviceProviders").doc(mnc.id);
    const spSnap = await spRef.get();

    if (!spSnap.exists) {
      throw new HttpsError(
        "not-found",
        "Selected service provider was not found.",
      );
    }

    const spData = spSnap.data() || {};
    const spStatus = String(spData?.status || "").toUpperCase();
    const spClients = Array.isArray(spData?.clients) ? spData.clients : [];

    // 6. VALIDATE SP
    if (spStatus !== "ACTIVE") {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider is not active.",
      );
    }

    if (spClients.length === 0) {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider has no clients.",
      );
    }

    // 7. DERIVE LM WORKBASES FROM SP CLIENTS
    const seenLmIds = new Set();

    const inheritedWorkbases = spClients
      .filter(
        (client) => client?.clientType === "LM" && client?.id && client?.name,
      )
      .map((client) => ({
        id: String(client.id).trim(),
        name: String(client.name).trim(),
      }))
      .filter((client) => {
        if (!client.id || seenLmIds.has(client.id)) return false;
        seenLmIds.add(client.id);
        return true;
      });

    if (inheritedWorkbases.length === 0) {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider has no LM clients to inherit as workbases.",
      );
    }

    // 8. PREVENT DUPLICATE AUTH USER
    try {
      await auth.getUserByEmail(cleanEmail);
      throw new HttpsError(
        "already-exists",
        "A user with this email already exists.",
      );
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (err?.code !== "auth/user-not-found") {
        throw new HttpsError("internal", err.message);
      }
    }

    // 9. CREATE AUTH USER
    const tempPassword = "password";
    console.log("inviteManagerUser --tempPassword", tempPassword);

    const userRecord = await auth.createUser({
      email: cleanEmail,
      password: tempPassword,
      displayName,
    });
    console.log("inviteManagerUser --userRecord", userRecord);

    const now = new Date().toISOString();
    const creatorName =
      caller.token?.name ||
      caller.displayName ||
      callerData?.profile?.displayName ||
      "System";

    // 10. CREATE USER DOC
    await db
      .collection("users")
      .doc(userRecord.uid)
      .set({
        uid: userRecord.uid,

        profile: {
          email: cleanEmail,
          name: cleanName,
          surname: cleanSurname,
          displayName,
        },

        contact: {
          cell: "NAv",
        },

        employment: {
          role: "MNG",
          serviceProvider: {
            id: mnc.id,
            name: mnc.name,
          },
        },

        access: {
          workbases: inheritedWorkbases,
          activeWorkbase: null,
        },

        accountStatus: "ACTIVE",

        onboarding: {
          status: "PENDING",
          mustChangePassword: true,
        },

        metadata: {
          createdAt: now,
          createdByUid: caller.uid,
          createdByUser: creatorName,
          updatedAt: now,
          updatedByUid: caller.uid,
          updatedByUser: creatorName,
        },
      });

    logger.log(
      `SUCCESS: Manager [${userRecord.uid}] created under SP [${mnc.id}] with ${inheritedWorkbases.length} inherited workbases.`,
    );

    return {
      success: true,
      uid: userRecord.uid,
      message: "Manager created successfully.",
    };
  } catch (error) {
    logger.error("inviteManagerUser Error:", error);

    if (error instanceof HttpsError) {
      throw error;
    }

    throw new HttpsError(
      "internal",
      error.message || "Could not create manager.",
    );
  }
});

export const inviteSupervisorUser = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["MNG"]);
  const { auth: caller, data } = request;

  // 1. AUTH GUARD
  if (!caller) {
    throw new HttpsError(
      "unauthenticated",
      "Mission denied: Authentication required.",
    );
  }

  const { email, name, surname, serviceProvider } = data || {};

  // 2. BASIC INPUT VALIDATION
  if (
    !email ||
    !name ||
    !surname ||
    !serviceProvider?.id ||
    !serviceProvider?.name
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Email, name, surname and service provider are required.",
    );
  }

  const cleanEmail = String(email).toLowerCase().trim();
  const cleanName = normalizeName(name);
  const cleanSurname = normalizeName(surname);
  const displayName = `${cleanName} ${cleanSurname}`;

  try {
    // 3. LOAD CALLER USER DOC
    const callerSnap = await db.collection("users").doc(caller.uid).get();

    if (!callerSnap.exists) {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Caller profile not found.",
      );
    }

    const callerData = callerSnap.data() || {};
    const callerRole = String(callerData?.employment?.role || "").trim();
    const callerServiceProvider = callerData?.employment?.serviceProvider || {};
    const callerServiceProviderId = String(
      callerServiceProvider?.id || "",
    ).trim();

    // 4. ONLY MNG MAY CREATE SPV
    if (callerRole !== "MNG") {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Only MNG may create a supervisor.",
      );
    }

    if (!callerServiceProviderId) {
      throw new HttpsError(
        "failed-precondition",
        "Caller is not linked to a valid service provider.",
      );
    }

    // 5. LOAD ALL SERVICE PROVIDERS
    const spSnapshot = await db.collection("serviceProviders").get();
    const allServiceProviders = spSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    // 6. LOAD SELECTED SERVICE PROVIDER
    const selectedServiceProvider = allServiceProviders.find(
      (item) => item?.id === serviceProvider.id,
    );

    if (!selectedServiceProvider) {
      throw new HttpsError(
        "not-found",
        "Selected service provider was not found.",
      );
    }

    const selectedSpStatus = String(
      selectedServiceProvider?.status || "",
    ).toUpperCase();

    if (selectedSpStatus !== "ACTIVE") {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider is not active.",
      );
    }

    // 7. VALIDATE SELECTED PROVIDER IS WITHIN THE MNG TREE
    const allowedServiceProviderIds = collectMngTreeServiceProviderIds(
      callerServiceProviderId,
      allServiceProviders,
    );

    if (!allowedServiceProviderIds.includes(selectedServiceProvider.id)) {
      throw new HttpsError(
        "permission-denied",
        "Selected service provider is outside the manager structure.",
      );
    }

    // 8. RESOLVE INHERITED WORKBASES
    const inheritedWorkbases = resolveServiceProviderWorkbases(
      selectedServiceProvider.id,
      allServiceProviders,
    );

    if (inheritedWorkbases.length === 0) {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider has no inherited workbases to assign.",
      );
    }

    // 9. PREVENT DUPLICATE AUTH USER
    try {
      await auth.getUserByEmail(cleanEmail);
      throw new HttpsError(
        "already-exists",
        "A user with this email already exists.",
      );
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (err?.code !== "auth/user-not-found") {
        throw new HttpsError("internal", err.message);
      }
    }

    // 10. CREATE AUTH USER
    const tempPassword = "password";
    console.log("inviteSupervisorUser --tempPassword", tempPassword);

    const userRecord = await auth.createUser({
      email: cleanEmail,
      password: tempPassword,
      displayName,
    });
    console.log("inviteSupervisorUser --userRecord", userRecord);

    const now = new Date().toISOString();
    const creatorName =
      caller.token?.name ||
      caller.displayName ||
      callerData?.profile?.displayName ||
      "System";

    // 11. CREATE USER DOC
    await db
      .collection("users")
      .doc(userRecord.uid)
      .set({
        uid: userRecord.uid,

        profile: {
          email: cleanEmail,
          name: cleanName,
          surname: cleanSurname,
          displayName,
        },

        contact: {
          cell: "NAv",
        },

        employment: {
          role: "SPV",
          serviceProvider: {
            id: selectedServiceProvider.id,
            name:
              String(
                selectedServiceProvider?.profile?.tradingName || "",
              ).trim() ||
              String(serviceProvider?.name || "").trim() ||
              "NAv",
          },
        },

        access: {
          workbases: inheritedWorkbases,
          activeWorkbase: null,
        },

        accountStatus: "ACTIVE",

        onboarding: {
          status: "PENDING",
          mustChangePassword: true,
        },

        metadata: {
          createdAt: now,
          createdByUid: caller.uid,
          createdByUser: creatorName,
          updatedAt: now,
          updatedByUid: caller.uid,
          updatedByUser: creatorName,
        },
      });

    logger.log(
      `SUCCESS: Supervisor [${userRecord.uid}] created under SP [${selectedServiceProvider.id}] with ${inheritedWorkbases.length} inherited workbases.`,
    );

    return {
      success: true,
      uid: userRecord.uid,
      message: "Supervisor created successfully.",
    };
  } catch (error) {
    logger.error("inviteSupervisorUser Error:", error);

    if (error instanceof HttpsError) {
      throw error;
    }

    throw new HttpsError(
      "internal",
      error.message || "Could not create supervisor.",
    );
  }
});

export const inviteAdminUser = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["SPU"]);
  const { auth: caller, data } = request;

  if (!caller) {
    throw new HttpsError("unauthenticated", "Mission denied.");
  }

  const { email, name, surname } = data;

  try {
    // 🛰️ 1. SCOUT THE REGISTRY: Fetch all available LMs
    const lmsSnapshot = await db.collection("lms").get();
    const allWorkbases = lmsSnapshot.docs
      .map((doc) => ({
        id: doc.id,
        name: doc.data().name || doc.id,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // 🔑 2. AUTH PROVISIONING
    const tempPassword = "password";
    const userRecord = await auth.createUser({
      email,
      password: tempPassword,
      displayName: `${name} ${surname}`,
    });

    // 🏛️ 3. FIRESTORE PROVISIONING (The Global ADM Schema)
    await db
      .collection("users")
      .doc(userRecord.uid)
      .set({
        uid: userRecord.uid,
        profile: {
          email,
          name,
          surname,
          displayName: `${name} ${surname}`,
        },
        employment: {
          role: "ADM",
          level: 1,
          serviceProvider: { id: "smarsId", name: "Smars" },
        },
        access: {
          // 🎯 TARGET ACHIEVED: ADM now holds the entire list of LMs
          workbases: allWorkbases,
          // 🎯 Rule 3: Set a sensible default (e.g., Knysna or the first in list)
          activeWorkbase: allWorkbases[0] || null,
        },
        onboarding: {
          status: "AWAITING_INITIAL_SIGNUP",
        },
        metadata: {
          createdAt: new Date().toISOString(),
          createdByUser: caller.token?.name || "SPU Admin",
          createdByUid: caller.uid,
          updatedAt: new Date().toISOString(),
          updatedByUser: caller.token?.name || "SPU Admin",
          updatedByUid: caller.uid,
        },
        accountStatus: "ACTIVE",
      });

    logger.log(
      `SUCCESS: Global Administrator [${userRecord.uid}] created with ${allWorkbases.length} workbases.`,
    );

    return {
      success: true,
      uid: userRecord.uid,
      count: allWorkbases.length,
      message: "Global Administrator appointed with full jurisdiction.",
    };
  } catch (error) {
    logger.error("Appointment Error:", error);
    throw new HttpsError("internal", error.message);
  }
});

export const onMeterMasterUpdated = onDocumentUpdated(
  "meter_master/{meterNo}",
  async (event) => {
    logger.log("onMeterMasterUpdated ---- START");

    const normalizedMeterNo = event.params.meterNo;
    const before = event.data.before.data() || {};
    const after = event.data.after.data() || {};

    const beforeAstId = before?.refs?.asts?.id || null;
    const beforeSalesId = before?.refs?.sales?.id || null;
    const afterAstId = after?.refs?.asts?.id || null;
    const afterSalesId = after?.refs?.sales?.id || null;

    const beforeVisibility = deriveMasterVisibility(before);
    const afterVisibility = deriveMasterVisibility(after);

    const refsChanged =
      beforeAstId !== afterAstId || beforeSalesId !== afterSalesId;

    const visibilityChanged = beforeVisibility !== afterVisibility;

    if (!refsChanged && !visibilityChanged) {
      logger.log("onMeterMasterUpdated ---- no relevant bridge change", {
        normalizedMeterNo,
      });
      return null;
    }

    try {
      const syncResult = await db.runTransaction(async (tx) => {
        const masterRef = db.collection("meter_master").doc(normalizedMeterNo);
        const salesRef = db
          .collection("sales-all-meters")
          .doc(normalizedMeterNo);
        const masterSnap = await tx.get(masterRef);
        const salesSnap = await tx.get(salesRef);

        if (!masterSnap.exists) {
          throw new Error(
            `Meter Master disappeared during synchronization: ${normalizedMeterNo}`,
          );
        }

        return syncSalesAllMetersFromMaster({
          tx,
          normalizedMeterNo,
          masterData: masterSnap.data(),
          salesSnap,
          sourceWriter: "onMeterMasterUpdated",
        });
      });

      logger.log("onMeterMasterUpdated ---- SUCCESS", {
        normalizedMeterNo,
        visibility: afterVisibility,
        salesAllMetersOutcome: syncResult.outcome,
      });

      return { success: true, salesAllMeters: syncResult };
    } catch (error) {
      if (error instanceof MeterMasterConflictError ||
          error instanceof SalesAllMetersConflictError) {
        const governed = error.conflict;
        logger.error("onMeterMasterUpdated ---- governed conflict", {
          conflictCode: governed.conflictCode || governed.code,
          meterId: governed.masterId || governed.meterId,
          documentPath: governed.documentPath,
          conflictingPaths: governed.conflictingPaths,
          evidence: governed.evidence,
          sourceWriter: governed.sourceWriter,
          message: governed.message,
        });
        return { success: false, outcome: "CONFLICT", conflict: governed };
      }

      logger.error("onMeterMasterUpdated ---- FATAL ERROR:", error);
      throw error;
    }
  },
);

export const onSalesAllMetersCreated = onDocumentCreated(
  "sales-all-meters/{meterId}",
  async (event) => {
    const meterId = event.params.meterId;
    const salesData = event.data?.data() || {};
    const sourceWriter = "onSalesAllMetersCreated";
    const masterRef = db.collection("meter_master").doc(meterId);

    try {
      const linkResult = await db.runTransaction(async (tx) => {
        const masterSnap = await tx.get(masterRef);
        if (!masterSnap.exists) return { outcome: "NO_METER_MASTER" };

        const masterData = masterSnap.data() || {};
        const validation = validateExistingMeterMaster({
          masterId: meterId,
          existing: masterData,
          incomingLmPcode: masterData?.lmPcode,
          incomingMeterType: masterData?.meterType,
          sourceWriter,
        });
        if (validation.classification === METER_MASTER_CLASSIFICATIONS.CONFLICT) {
          throw new MeterMasterConflictError(validation.conflict);
        }

        // Not found in the field: a Sales-only meter stays Invisible and needs no work here.
        if (!String(masterData?.refs?.asts?.id ?? "").trim()) {
          return { outcome: "NO_FIELD_LINK" };
        }

        const plan = planBlankSalesLink({
          masterId: meterId,
          master: masterData,
          salesExists: true,
          salesData,
          masterLmPcode: masterData.lmPcode,
          masterMeterType: masterData.meterType,
        });
        if (!plan.link) return { outcome: plan.reason };

        tx.update(
          masterRef,
          buildBackEndSalesLinkUpdate({
            salesLink: plan.link,
            actorUid: METER_VISIBILITY_SYSTEM_ACTOR.uid,
            actorUser: METER_VISIBILITY_SYSTEM_ACTOR.user,
            operationTimestamp: Timestamp.now(),
          }),
        );
        return { outcome: "SALES_LINK_SET" };
      });

      if (linkResult.outcome !== SALES_LINK_SKIP_REASONS.LINK_ALREADY_SET) {
        if (
          linkResult.outcome !== "SALES_LINK_SET" &&
          linkResult.outcome !== "NO_METER_MASTER" &&
          linkResult.outcome !== "NO_FIELD_LINK"
        ) {
          logger.warn("onSalesAllMetersCreated ---- Sales link not set", {
            meterId,
            reason: linkResult.outcome,
          });
        }
        return { success: true, ...linkResult };
      }

      const salesSyncResult = await db.runTransaction(async (tx) => {
        const salesRef = db.collection("sales-all-meters").doc(meterId);
        const masterSnap = await tx.get(masterRef);
        const salesSnap = await tx.get(salesRef);
        if (!masterSnap.exists) return { outcome: "NO_METER_MASTER" };
        return syncSalesAllMetersFromMaster({
          tx,
          normalizedMeterNo: meterId,
          masterData: masterSnap.data(),
          salesSnap,
          sourceWriter,
          reportConflict: true,
        });
      });
      const astSyncResult = await syncAstVisibilityFromMaster({
        normalizedMeterNo: meterId,
        sourceWriter,
      });

      logger.log("onSalesAllMetersCreated ---- copies checked", {
        meterId,
        salesAllMetersOutcome: salesSyncResult.outcome,
        astOutcome: astSyncResult.outcome,
      });
      return { success: true, sales: salesSyncResult, ast: astSyncResult };
    } catch (error) {
      if (error instanceof MeterMasterConflictError) {
        logger.error("onSalesAllMetersCreated ---- governed conflict", {
          meterId,
          conflictCode: error.conflict?.conflictCode,
          message: error.conflict?.message,
        });
        return { success: false, outcome: "CONFLICT" };
      }
      logger.error("onSalesAllMetersCreated ---- FATAL ERROR:", error);
      throw error;
    }
  },
);

// AU-R001 2: a person signing up is not signed in yet, so they may not read the service provider
// records. This hands out only what the signup picker needs: the active providers, id and trading
// name, nothing else.
export const listSignupServiceProviders = onCall(async () => {
  try {
    const snapshot = await db.collection("serviceProviders").get();

    const serviceProviders = snapshot.docs
      .map((doc) => {
        const data = doc.data() || {};

        return {
          id: doc.id,
          name: String(data?.profile?.tradingName || "").trim(),
          status: String(data?.status || "").toUpperCase(),
        };
      })
      .filter((sp) => sp.status === "ACTIVE" && sp.name)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));

    logger.log("listSignupServiceProviders ---- served", {
      count: serviceProviders.length,
    });

    return { serviceProviders };
  } catch (error) {
    logger.error("listSignupServiceProviders Error:", error);

    throw new HttpsError(
      "internal",
      "Could not load the service providers.",
    );
  }
});

export const signupFieldWorker = onCall(async (request) => {
  const { data } = request;

  const { email, password, name, surname, serviceProvider } = data || {};

  // 1. BASIC INPUT VALIDATION
  if (
    !email ||
    !password ||
    !name ||
    !surname ||
    !serviceProvider?.id ||
    !serviceProvider?.name
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Email, password, name, surname and service provider are required.",
    );
  }

  const cleanEmail = String(email).toLowerCase().trim();
  const cleanPassword = String(password || "").trim();
  const cleanName = normalizeName(name);
  const cleanSurname = normalizeName(surname);
  const displayName = `${cleanName} ${cleanSurname}`;

  if (cleanPassword.length < 6) {
    throw new HttpsError(
      "invalid-argument",
      "Password must be at least 6 characters.",
    );
  }

  try {
    // 2. LOAD ALL SERVICE PROVIDERS
    const spSnapshot = await db.collection("serviceProviders").get();
    const allServiceProviders = spSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    // 3. LOAD SELECTED SERVICE PROVIDER
    const selectedServiceProvider = allServiceProviders.find(
      (item) => item?.id === serviceProvider.id,
    );

    if (!selectedServiceProvider) {
      throw new HttpsError(
        "not-found",
        "Selected service provider was not found.",
      );
    }

    const selectedSpStatus = String(
      selectedServiceProvider?.status || "",
    ).toUpperCase();

    if (selectedSpStatus !== "ACTIVE") {
      throw new HttpsError(
        "failed-precondition",
        "Selected service provider is not active.",
      );
    }

    // 4. RESOLVE RESPONSIBLE MNG
    const usersSnapshot = await db.collection("users").get();
    const allUsers = usersSnapshot.docs.map((doc) => ({
      uid: doc.id,
      ...doc.data(),
    }));

    let responsibleMng = null;

    for (const candidate of allUsers) {
      const candidateRole = String(candidate?.employment?.role || "").trim();
      const candidateSpId = String(
        candidate?.employment?.serviceProvider?.id || "",
      ).trim();

      if (candidateRole !== "MNG" || !candidateSpId) continue;

      const candidateTreeIds = collectMngTreeServiceProviderIds(
        candidateSpId,
        allServiceProviders,
        new Set(),
      );

      if (candidateTreeIds.includes(selectedServiceProvider.id)) {
        responsibleMng = candidate;
        break;
      }
    }

    if (!responsibleMng) {
      throw new HttpsError(
        "failed-precondition",
        "No responsible manager was found for the selected service provider.",
      );
    }

    // 5. PREVENT DUPLICATE AUTH USER
    try {
      await auth.getUserByEmail(cleanEmail);
      throw new HttpsError(
        "already-exists",
        "A user with this email already exists.",
      );
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (err?.code !== "auth/user-not-found") {
        throw new HttpsError("internal", err.message);
      }
    }

    // 6. CREATE AUTH USER
    const userRecord = await auth.createUser({
      email: cleanEmail,
      password: cleanPassword,
      displayName,
    });

    console.log("signupFieldWorker ----userRecord", userRecord);

    const now = new Date().toISOString();

    // 7. CREATE PENDING FWR USER DOC (STANDARD USER SHAPE)
    await db
      .collection("users")
      .doc(userRecord.uid)
      .set({
        uid: userRecord.uid,

        profile: {
          email: cleanEmail,
          name: cleanName,
          surname: cleanSurname,
          displayName,
        },

        contact: {
          cell: "NAv",
        },

        employment: {
          role: "FWR",
          serviceProvider: {
            id: selectedServiceProvider.id,
            name:
              String(
                selectedServiceProvider?.profile?.tradingName || "",
              ).trim() ||
              String(serviceProvider?.name || "").trim() ||
              "NAv",
          },
        },

        access: {
          workbases: [],
          activeWorkbase: null,
        },

        accountStatus: "PENDING",

        onboarding: {
          mustChangePassword: false,
          status: "AWAITING-MNG-CONFIRMATION",
        },

        metadata: {
          createdAt: now,
          createdByUid: userRecord.uid,
          createdByUser: displayName,
          updatedAt: now,
          updatedByUid: userRecord.uid,
          updatedByUser: displayName,
        },
      });

    logger.log("signupFieldWorker ---- responsibleMng", {
      uid: responsibleMng?.uid || "NAv",
      email: responsibleMng?.profile?.email || "NAv",
      displayName: responsibleMng?.profile?.displayName || "NAv",
      selectedServiceProviderId: selectedServiceProvider.id,
    });

    // 8. EMAIL PLACEHOLDER
    // TODO: send email to responsibleMng.profile.email
    // telling them there is a pending FWR awaiting authorization

    logger.log(
      `SUCCESS: Field Worker [${userRecord.uid}] signed up under SP [${selectedServiceProvider.id}] and is awaiting MNG confirmation.`,
    );

    return {
      success: true,
      uid: userRecord.uid,
      message: "Signup submitted successfully. Awaiting manager authorization.",
    };
  } catch (error) {
    logger.error("signupFieldWorker Error:", error);

    if (error instanceof HttpsError) {
      throw error;
    }

    throw new HttpsError(
      "internal",
      error.message || "Could not complete field worker signup.",
    );
  }
});

// AU-R001 11.2: the office changes somebody else's sign-in email at once. The sign-in email and the
// iREPS record change together, and nothing else about the person does.
export const changeUserEmail = onCall(async (request) => {
  const { auth: caller, data } = request;

  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in first.");
  }

  const targetUid = String(data?.uid || "").trim();
  const newEmail = normaliseEmail(data?.email);

  if (!targetUid) {
    throw new HttpsError("invalid-argument", "Choose the person first.");
  }

  if (!looksLikeEmail(newEmail)) {
    throw new HttpsError(
      "invalid-argument",
      "That does not look like an email address.",
    );
  }

  const [callerSnap, targetSnap] = await Promise.all([
    db.collection("users").doc(caller.uid).get(),
    db.collection("users").doc(targetUid).get(),
  ]);

  if (!targetSnap.exists) {
    throw new HttpsError("not-found", "That person was not found.");
  }

  const callerData = callerSnap.exists ? callerSnap.data() || {} : {};
  const targetData = targetSnap.data() || {};

  // A stopped account changes nobody's email.
  if (String(callerData?.accountStatus || "").toUpperCase() === "DISABLED") {
    throw new HttpsError(
      "permission-denied",
      "You may only change the email of people you manage.",
    );
  }

  let managerServiceProviderIds = [];

  if (String(callerData?.employment?.role || "").trim() === "MNG") {
    const callerServiceProviderId = String(
      callerData?.employment?.serviceProvider?.id || "",
    ).trim();

    if (callerServiceProviderId) {
      const spSnapshot = await db.collection("serviceProviders").get();
      const allServiceProviders = spSnapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

      managerServiceProviderIds = collectMngTreeServiceProviderIds(
        callerServiceProviderId,
        allServiceProviders,
        new Set(),
      );
    }
  }

  const permission = mayChangeEmailOf({
    callerUid: caller.uid,
    caller: callerData,
    targetUid,
    target: targetData,
    managerServiceProviderIds,
  });

  if (!permission.allowed) {
    throw new HttpsError(
      "permission-denied",
      permission.reason === "own"
        ? "Change your own email from Account Settings."
        : "You may only change the email of people you manage.",
    );
  }

  const targetAuth = await auth.getUser(targetUid);
  const oldEmail = normaliseEmail(targetAuth.email);

  if (oldEmail === newEmail) {
    throw new HttpsError(
      "failed-precondition",
      "That is already their sign-in email.",
    );
  }

  try {
    const holder = await auth.getUserByEmail(newEmail);

    if (holder.uid !== targetUid) {
      throw new HttpsError(
        "already-exists",
        "Another iREPS account uses that email.",
      );
    }
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error?.code !== "auth/user-not-found") {
      throw new HttpsError("internal", error.message);
    }
  }

  // The sign-in first: if it is refused, the record is left as it was and still agrees with it.
  try {
    await auth.updateUser(targetUid, { email: newEmail });
  } catch (error) {
    if (error?.code === "auth/email-already-exists") {
      throw new HttpsError(
        "already-exists",
        "Another iREPS account uses that email.",
      );
    }

    if (error?.code === "auth/invalid-email") {
      throw new HttpsError(
        "invalid-argument",
        "That does not look like an email address.",
      );
    }

    logger.error("changeUserEmail ---- sign-in email not changed", {
      targetUid,
      code: error?.code,
    });
    throw new HttpsError(
      "internal",
      "The sign-in email was not changed. Try again.",
    );
  }

  const callerName =
    String(callerData?.profile?.displayName || "").trim() ||
    caller.token?.email ||
    caller.uid;
  const now = new Date().toISOString();

  // From here the sign-in email HAS changed, so nothing below may report the change as failed.
  // AU-R001 11.2: a lasting record of who changed whose email, from what to what.
  const recordFields = {
    "profile.email": newEmail,
    "metadata.updatedAt": now,
    "metadata.updatedByUid": caller.uid,
    "metadata.updatedByUser": callerName,
  };

  let recordFollowed = false;

  for (let attempt = 0; attempt < 2 && !recordFollowed; attempt += 1) {
    try {
      await db.collection("users").doc(targetUid).update(recordFields);
      recordFollowed = true;
    } catch (error) {
      logger.error("changeUserEmail ---- record did not follow", {
        targetUid,
        attempt,
        code: error?.code,
      });
    }
  }

  try {
    await db
      .collection("users")
      .doc(targetUid)
      .collection("emailChanges")
      .add({
        how: "OFFICE",
        oldSignInEmail: oldEmail,
        newSignInEmail: newEmail,
        recordEmailBefore: normaliseEmail(targetData?.profile?.email),
        byUid: caller.uid,
        byUser: callerName,
        at: now,
        recordFollowed,
      });
  } catch (error) {
    logger.error("changeUserEmail ---- change not recorded", {
      targetUid,
      code: error?.code,
    });
  }

  logger.log("changeUserEmail ---- changed", {
    targetUid,
    byUid: caller.uid,
    recordFollowed,
  });

  // If the record did not follow, it catches up the next time the person opens the phone app
  // (syncSignInEmail), because the sign-in email is the truth.
  return { uid: targetUid, oldEmail, newEmail, recordFollowed };
});

// AU-R001 11: when the sign-in email and the record differ, the sign-in email is the truth. The
// phone asks; the back end reads the sign-in email itself, so nobody can write another one in.
export const syncSignInEmail = onCall(async (request) => {
  const { auth: caller } = request;

  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in first.");
  }

  const signInEmail = normaliseEmail((await auth.getUser(caller.uid)).email);

  if (!signInEmail) {
    return { email: null, changed: false };
  }

  const userRef = db.collection("users").doc(caller.uid);
  const userSnap = await userRef.get();

  if (!userSnap.exists) {
    return { email: signInEmail, changed: false };
  }

  const record = userSnap.data() || {};
  const recordEmail = normaliseEmail(record?.profile?.email);

  if (recordEmail === signInEmail) {
    return { email: signInEmail, changed: false };
  }

  const now = new Date().toISOString();
  const byUser = String(record?.profile?.displayName || "").trim() || signInEmail;

  await userRef.update({
    "profile.email": signInEmail,
    "metadata.updatedAt": now,
    "metadata.updatedByUid": caller.uid,
    "metadata.updatedByUser": byUser,
  });

  // The address the record held is kept, not lost: somebody may have typed their correct email into
  // the old Account Settings while their sign-in still had the wrong one.
  try {
    await userRef.collection("emailChanges").add({
      how: "SYNC",
      oldSignInEmail: signInEmail,
      newSignInEmail: signInEmail,
      recordEmailBefore: recordEmail,
      byUid: caller.uid,
      byUser,
      at: now,
      recordFollowed: true,
    });
  } catch (error) {
    logger.error("syncSignInEmail ---- change not recorded", {
      uid: caller.uid,
      code: error?.code,
    });
  }

  logger.log("syncSignInEmail ---- record follows the sign-in email", {
    uid: caller.uid,
  });

  return { email: signInEmail, changed: true };
});

export const authorizeFieldWorker = onCall(async (request) => {
  await requireActiveRoles(db, request.auth?.uid, ["MNG"]);
  const { auth: caller, data } = request;

  // 1. AUTH GUARD
  if (!caller) {
    throw new HttpsError(
      "unauthenticated",
      "Mission denied: Authentication required.",
    );
  }

  const { uid } = data || {};

  if (!uid) {
    throw new HttpsError("invalid-argument", "Field worker uid is required.");
  }

  try {
    // 2. LOAD CALLER USER DOC
    const callerSnap = await db.collection("users").doc(caller.uid).get();

    if (!callerSnap.exists) {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Caller profile not found.",
      );
    }

    const callerData = callerSnap.data() || {};
    const callerRole = String(callerData?.employment?.role || "").trim();
    const callerServiceProviderId = String(
      callerData?.employment?.serviceProvider?.id || "",
    ).trim();

    // 3. ONLY MNG MAY AUTHORIZE FWR
    if (callerRole !== "MNG") {
      throw new HttpsError(
        "permission-denied",
        "Mission denied: Only MNG may authorize field workers.",
      );
    }

    if (!callerServiceProviderId) {
      throw new HttpsError(
        "failed-precondition",
        "Caller is not linked to a valid service provider.",
      );
    }

    // 4. LOAD TARGET USER
    const recruitRef = db.collection("users").doc(uid);
    const recruitSnap = await recruitRef.get();

    if (!recruitSnap.exists) {
      throw new HttpsError("not-found", "Field worker was not found.");
    }

    const recruit = recruitSnap.data() || {};
    const recruitRole = String(recruit?.employment?.role || "").trim();
    const recruitAccountStatus = String(recruit?.accountStatus || "").trim();
    const recruitOnboardingStatus = String(
      recruit?.onboarding?.status || "",
    ).trim();
    const recruitServiceProviderId = String(
      recruit?.employment?.serviceProvider?.id || "",
    ).trim();

    if (recruitRole !== "FWR") {
      throw new HttpsError(
        "failed-precondition",
        "Selected user is not a field worker.",
      );
    }

    if (!recruitServiceProviderId) {
      throw new HttpsError(
        "failed-precondition",
        "Field worker is not linked to a valid service provider.",
      );
    }

    if (
      recruitAccountStatus !== "PENDING" &&
      recruitOnboardingStatus !== "AWAITING-MNG-CONFIRMATION"
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Field worker is not awaiting manager confirmation.",
      );
    }

    // 5. LOAD ALL SERVICE PROVIDERS
    const spSnapshot = await db.collection("serviceProviders").get();
    const allServiceProviders = spSnapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    // 6. CONFIRM RECRUIT'S SP IS INSIDE CALLER MNG TREE
    const allowedServiceProviderIds = collectMngTreeServiceProviderIds(
      callerServiceProviderId,
      allServiceProviders,
      new Set(),
    );

    if (!allowedServiceProviderIds.includes(recruitServiceProviderId)) {
      throw new HttpsError(
        "permission-denied",
        "This field worker is outside the manager structure.",
      );
    }

    // 7. RESOLVE INHERITED WORKBASES
    const resolvedWorkbases = resolveServiceProviderWorkbases(
      recruitServiceProviderId,
      allServiceProviders,
      new Set(),
    );

    if (resolvedWorkbases.length === 0) {
      throw new HttpsError(
        "failed-precondition",
        "No inherited workbases were resolved for this field worker.",
      );
    }

    const now = new Date().toISOString();
    const approverName =
      callerData?.profile?.displayName || caller.token?.name || "System";

    // 8. AUTHORIZE FIELD WORKER
    await recruitRef.update({
      accountStatus: "ACTIVE",
      "access.workbases": resolvedWorkbases,
      "access.activeWorkbase": null,
      "onboarding.status": "WORKBASE_REQUIRED",
      "metadata.updatedAt": now,
      "metadata.updatedByUid": caller.uid,
      "metadata.updatedByUser": approverName,
    });

    logger.log(
      `SUCCESS: Field Worker [${uid}] authorized by MNG [${caller.uid}] with ${resolvedWorkbases.length} workbases.`,
    );

    return {
      success: true,
      uid,
      message: "Field worker authorized successfully.",
    };
  } catch (error) {
    logger.error("authorizeFieldWorker Error:", error);

    if (error instanceof HttpsError) {
      throw error;
    }

    throw new HttpsError(
      "internal",
      error.message || "Could not authorize field worker.",
    );
  }
});

const buildSuccessResult = (trnId, message = "TRN created successfully") => ({
  success: true,
  code: "SUCCESS",
  message,
  trnId: trnId || "NAv",
});

// RG-R001 section 8: the office repairs a transaction whose meter was never made. Never a field
// worker, never the phone. A dry run is the default: it says what it would write and writes nothing.
const REPAIR_ROLES = new Set(["MNG", "ADM", "SPU"]);

/**
 * TB-R059 / TB-R062 (1.3.91) — THE FRONT GATE.
 *
 * The owner, 3 October 2026: "The field worker that is doing the work should never be allowed
 * to even open the form if the work is not theirs… the user must not waste his or her time
 * submitting work that's going to be refused. Why don't you tell the user up front?"
 *
 * He proved the cost himself on ERF 5212: he picked a reason, took a photograph and set an
 * appointment, twice, and only learned at submit that the ERF belonged to Simo Team.
 *
 * TWO GATES, AND THIS IS THE FIRST. It is a courtesy to the worker's time and nothing more -
 * it can be stale, offline or skipped, and the submit path checks again regardless. Nothing
 * here decides whether work is written; only the back gate does that.
 *
 * ONE WELL. It calls checkBatchWork - the SAME function the submit path calls - so the two
 * gates cannot drift. A second implementation of this rule is how the front would start saying
 * yes where the back says no, which is worse than having no front gate at all.
 */
export const checkBatchWorkCallable = onCall(async (request) => {
  const caller = request.auth;

  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in first.");
  }

  const erfId = String(request.data?.erfId || "").trim();
  const premiseId = String(request.data?.premiseId || "").trim();
  const meterNo = String(request.data?.meterNo || "").trim();

  if (!erfId && !premiseId && !meterNo) {
    throw new HttpsError(
      "invalid-argument",
      "An ERF, a premise or a meter is needed to check whose batch this work is in.",
    );
  }

  const decision = await checkBatchWork({
    db,
    uid: caller.uid,
    erfId,
    premiseId,
    meterNo,
    log: logger,
  });

  return {
    allowed: decision?.allowed === true,
    code: decision?.code || "NAv",
    // The server's own sentence, which the phone shows word for word. The worker is never
    // shown a code, and the phone never writes its own version of this.
    message: decision?.message || "NAv",
  };
});

export const repairRegistrationCallable = onCall(async (request) => {
  const caller = request.auth;

  if (!caller) {
    throw new HttpsError("unauthenticated", "Sign in first.");
  }

  const userSnap = await db.collection("users").doc(caller.uid).get();
  const userData = userSnap.exists ? userSnap.data() || {} : {};
  const role = String(userData?.employment?.role || userData?.role || "")
    .trim()
    .toUpperCase();

  if (!REPAIR_ROLES.has(role)) {
    throw new HttpsError(
      "permission-denied",
      "Only a manager, an administrator or the platform owner may repair a registration.",
    );
  }

  const trnId = String(request?.data?.trnId || "").trim();
  const dryRun = request?.data?.dryRun !== false;
  const reason = String(request?.data?.reason || "").trim();

  const actorName =
    caller.token?.name ||
    caller.token?.email ||
    userData?.names?.fullName ||
    caller.uid;

  try {
    const outcome = await repairRegistration({
      db,
      Timestamp,
      trnId,
      actorUid: caller.uid,
      actorName,
      reason,
      dryRun,
      deps: { ...REGISTRATION_DEPS, registerMeterInTransaction, normalizeMeterNo, validateMeterDiscoveryPayload },
    });

    // The counts and the flat registry rows are rebuilt from the meter, outside the repair, exactly as
    // they are for a fresh registration — and they never change its answer (RG-R001 section 3).
    if (outcome?.repaired) {
      try {
        const premiseId = outcome?.premiseId || null;
        const erfId = outcome?.erfId || null;

        if (erfId && erfId !== "NAv") {
          await rebuildErfMeterCounts(erfId);
          await rebuildErfTrnCount(erfId);
        }

        if (premiseId && premiseId !== "NAv") {
          await rebuildPremiseRegistryRow(premiseId);
        }
      } catch (afterError) {
        logger.error("repairRegistrationCallable --after the repair", {
          trnId,
          message: afterError?.message || String(afterError),
        });
      }
    }

    return outcome;
  } catch (error) {
    logger.error("repairRegistrationCallable --error", {
      trnId,
      message: error?.message,
      code: error?.irepsCode || error?.code,
    });

    return {
      success: false,
      repaired: false,
      dryRun,
      trnId: trnId || "NAv",
      code: error?.irepsCode || error?.code || "REPAIR_FAILED",
      message: error?.message || "The repair could not be completed.",
    };
  }
});

// RG-R001 section 9: one creator. registerMeter.js writes every registration, and its collaborators
// are handed to it rather than imported, because half of them still live in this file.
export const REGISTRATION_DEPS = {
  classifyOperationalAstChange,
  METER_MASTER_CLASSIFICATIONS,
  MeterMasterConflictError,
  buildCanonicalFieldOnlyMeterMaster,
  buildOperationalAstUpdate,
  deriveMasterVisibility,
  syncSalesAllMetersFromMaster,
  completeTargetedBatchMeterDiscoveryInTransaction,
  normalizeCreationReadings,
  projectMeterDiscoveryAstMedia,
  buildPremiseUpdateMetadata,
  getServiceBucketFromMeterType,
  normalizePremiseServiceSnapshotItem,
  logger,
};

/**
 * TR-R003 (0.6.0) — the position on a no access, resolved in ONE place.
 *
 * The owner, 3 October: "the AST location GPS must always be the asset location. The fallback
 * is the premise location, where the asset location doesn't exist."
 *
 * The phone no longer sends one. A worker who could not touch the meter is standing at a gate,
 * not at the meter, so their fix was never the asset's position. The server has both
 * authorities in front of it and reads them, the same way it already reads the ERF for the
 * municipality and the ward.
 *
 * WHY IT IS A FUNCTION AND NOT TWO COPIES. Meter Discovery and Meter Installation each have
 * their own no access branch, and on 3 October a fix written into one of them did not reach
 * the other - the same way the reason came to have five field names and the access card five
 * private copies. One door, called from both.
 *
 * Mutates the payload in place: sets ast.location, and removes the retired root `location`
 * and the astId that was only ever asked so the asset could be looked up.
 */
async function completeNoAccessFromAuthorities(payload, { actorUid } = {}) {
  const isFilled = (value) => value !== undefined && value !== null && String(value).trim() !== "";

  // Where the meter is named. The No Access screen sends `astId`, but a transaction that
  // already carries its meter names it at `ast.astData.astId` - NOT `ast.astData.id`, which
  // does not exist anywhere. Asking only for one of these returns nothing on the other path
  // and the position then falls back to the premise silently, which under TR-R003 means "this
  // meter has no position of its own, go and look at it". Writing that onto a meter whose
  // position is sitting in `asts` manufactures a defect signal that looks exactly like a
  // finding. Both spellings are read, deliberately.
  const astId = String(
    payload?.astId || payload?.ast?.astData?.astId || "",
  ).trim();
  let assetLocation = null;

  if (astId) {
    const astSnap = await db.collection("asts").doc(astId).get();
    // Measured on DEV, 3 Oct: all 192 assets keep their position at ast.location, none without.
    if (astSnap.exists) assetLocation = astSnap.data()?.ast?.location || null;
  }

  // The premise is read EVERY time now, not only when the position falls back to it: it is
  // also the authority for the address, and the phone's copy of that can be stale or absent.
  // On 3 October two correct no accesses showed NAv in the TRN Registry's Address column while
  // 478 of 493 other transactions showed their street - the premise had the address all along.
  const premiseId = String(payload?.accessData?.premise?.id || "").trim();
  let premise = null;

  if (premiseId) {
    const prmSnap = await db.collection("premises").doc(premiseId).get();
    if (prmSnap.exists) premise = prmSnap.data();
  }

  // Measured on DEV, 3 Oct: all 264 premises carry geometry.centroid, none without. With
  // NA-R044 making a premise a prerequisite, the fallback always reaches.
  const premiseGeometry = readGpsPoint(assetLocation) ? null : premise?.geometry || null;

  // WHOSE WORK IT IS (owner's record, 3 Oct 2026). TR-R001 declares `serviceProvider`, and 447
  // of 447 transactions WITH access carry it - the Discovery form sends it. The No Access
  // screen did not, so only 31 of 56 no accesses had one and none of the new ones did: a visit
  // nobody could be credited for, and a month of no access work that cannot be counted per
  // service provider.
  //
  // It is read from the WORKER'S OWN RECORD rather than asked of the phone, the same way the
  // municipality comes from the ERF and the address from the premise. The batch guard already
  // resolves it this way for every submission, so this is the same answer from the same place.
  if (!isFilled(payload?.serviceProvider?.id) && actorUid) {
    const userSnap = await db.collection("users").doc(actorUid).get();

    if (userSnap.exists) {
      const profile = userSnap.data() || {};
      const spId = profileServiceProviderId(profile);

      if (spId) {
        const spSnap = await db.collection("serviceProviders").doc(spId).get();
        // A service provider document has no top-level `name` - the names live under
        // `profile`. Reading one that does not exist is how every no access came to be stamped
        // "NAv" beside a correctly resolved id (owner, 4 Oct, reading his own ERF 3619 record).
        payload.serviceProvider = {
          id: spId,
          name: serviceProviderName(spSnap.exists ? spSnap.data() : null),
        };
      }
    }
  }

  // NA-R030: the premise, written as every other transaction writes it - the address and the
  // property type as WORDS, from the authority rather than from whatever the phone had.
  if (premise && payload?.accessData?.premise) {
    const address = formatStreetAddress(premise.address);
    const propertyType = formatPropertyType(premise.propertyType);

    if (address) payload.accessData.premise.address = address;
    if (propertyType) payload.accessData.premise.propertyType = propertyType;
  }

  payload.ast = {
    ...(payload.ast && typeof payload.ast === "object" ? payload.ast : {}),
    location: buildNoAccessLocation({ assetLocation, premiseGeometry }),
  };

  delete payload.location;
  delete payload.astId;

  return payload;
}

export const onMeterDiscoveryCallable = onCall(async (request) => {
  const fieldActor = await requireActiveRoles(db, request.auth?.uid, ["FWR", "SPV", "MNG", "ADM", "SPU"]);
  try {
    const data = request?.data || {};
    const caller = request.auth;

    if (!caller) {
      throw new HttpsError("unauthenticated", "User must be signed in.");
    }

    const nowIso = new Date().toISOString();
    const actorName =
      caller.token?.name ||
      caller.token?.email ||
      caller.displayName ||
      caller.uid ||
      "SYSTEM";

    // RG-R001 section 7: a refusal writes nothing to `trns` — under section 1 there is no transaction
    // to write on — so the reason goes to the office's own list, and the sentence a person reads goes
    // back to the phone beside our own message. Recording a refusal never blocks the answer.
    const refuse = async (code, message, details = null) => {
      await recordRefusedSubmission({
        db,
        trnId: data?.id,
        code,
        message,
        data,
        actorUid: caller.uid,
        actorName,
        now: nowIso,
        details,
      });

      return buildFailureResult(code, message, {
        plain: plainReasonFor({ code, message }),
      });
    };

    const trnId = data?.id || "NAv";
    const meterType = data?.meterType || "NAv";
    const hasAccess = data?.accessData?.access?.hasAccess || "no";
    const meterNoRaw = data?.ast?.astData?.astNo || "";
    let meterNoNormalized = "";
    try {
      meterNoNormalized = normalizeMeterNo(meterNoRaw);
    } catch {
      if (hasAccess === "yes") {
        return refuse(
          "INVALID_METER_NUMBER",
          "Meter number must contain a non-whitespace value",
        );
      }
    }

    logger.info("onMeterDiscoveryCallable --start", {
      trnId,
      meterType,
      hasAccess,
      meterNoRaw,
      meterNoNormalized,
    });

    const validationError = validateMeterDiscoveryPayload({
      data,
    });

    // RG-R001 1.1.0 sections 6 and 7: these are the refusals the rule was written for — a premise with
    // no ERF, a user with no service provider, an app too old for what it sent. They used to return the
    // validator's own object, so the worker read "accessData.erfId is required" and the office learnt
    // nothing at all (independent review, 2026-09-28).
    if (validationError) {
      return refuse(validationError.code, validationError.message);
    }

    // ------------------------------------------------------------
    // 0. PREMISE EXISTENCE GATEKEEPER
    // Meter discovery must point to a real saved premise
    // ------------------------------------------------------------
    const premiseId = data?.accessData?.premise?.id || "";

    if (!premiseId || premiseId === "NAv") {
      logger.warn("onMeterDiscoveryCallable --invalid premise id", {
        trnId,
        premiseId,
      });

      return refuse(
        "INVALID_PREMISE_ID",
        "A valid saved premise id is required before meter discovery can be submitted",
      );
    }

    const premiseRef = db.collection("premises").doc(premiseId);
    const premiseSnap = await premiseRef.get();

    if (!premiseSnap.exists) {
      logger.warn("onMeterDiscoveryCallable --premise not found", {
        trnId,
        premiseId,
      });

      return refuse(
        "PREMISE_NOT_FOUND",
        "Parent premise does not exist in premises collection",
      );
    }

    const trnRef = db.collection("trns").doc(data.id);
    const trnSnap = await trnRef.get();

    // RG-R001 section 5: one submission keeps one TRN ID for its whole life, so the phone asking again
    // after a lost answer is normal. But a repeat is a success ONLY when the meter exists too. The
    // transaction existing on its own proves nothing, and reading it as success is exactly how a phone
    // that timed out walked away from a meter that was never made.
    if (trnSnap.exists) {
      const registeredAstSnap =
        hasAccess === "yes" ? await db.collection("asts").doc(data.id).get() : null;
      const registered = hasAccess !== "yes" || registeredAstSnap?.exists;

      logger.info("onMeterDiscoveryCallable --trn already exists", {
        trnId: data.id,
        registered,
      });

      // NA-R005 (one shape, 7 October 2026): before this id is called a success, it must be
      // the SAME capture. A repeat of the same visit after a lost answer is normal and is
      // answered as done. A DIFFERENT visit arriving under the same id is not a repeat — it is
      // a collision, and treating it as success writes nothing while telling the worker his
      // visit was saved. The lifecycle No Access writer has always compared; this path did not,
      // and the three random characters in the old id shape were the only thing making the
      // collision improbable. They are gone, so the comparison has to be real.
      const existingTrn = trnSnap.data() || {};
      const sameCapture = await acceptedSubmission({ get: ref => ref.get() }, db, data.id, existingTrn, data, caller.uid);

      if (!sameCapture) {
        logger.warn("onMeterDiscoveryCallable --different work under an existing TRN id", {
          trnId: data.id,
        });

        return refuse(
          "TRN_ALREADY_EXISTS",
          "This transaction number already records a different visit. Save this work again so it gets its own number.",
        );
      }

      if (registered) {
        return buildSuccessResult(
          data.id,
          "TRN already exists and is treated as successful",
          { idempotent: true, workflowState: canonicalWorkflowState(existingTrn) },
        );
      }

      // An older transaction with no meter behind it. Not a success, and not something to submit
      // again: it is repaired under its own id by the office (RG-R001 section 8).
      return refuse(
        "REGISTRATION_INCOMPLETE",
        "This work reached iREPS before but its meter was never created. The office must repair it.",
      );
    }

    // Targeted Batch rules TB-R059 (1.3.60): while a meter sits in an allocated batch, only that team or
    // service provider may work on it. Checked before anything is written, whether the phone came through
    // the batch or straight to the meter. A No Access discovery carries no meter number, so the batch it
    // declares names the Sales meter.
    //
    // Rules TB-R062 (1.3.65): and the ERF this discovery is happening on belongs to the team the batch on
    // it is allocated to, whatever meter number is typed — which is the hole this closes. The one gate is a
    // meter reported as illegally connected: it goes through, and the use is recorded once the TRN is saved.
    const batchWorkCheck = await checkBatchWork({
      db,
      meterNo: meterNoNormalized || data?.targetedBatchContext?.salesDocId || "",
      uid: caller.uid,
      erfId: data?.accessData?.erfId || "",
      premiseId,
      anomaly: data,
      log: logger,
    });

    if (!batchWorkCheck.allowed) {
      return refuse(batchWorkCheck.code, batchWorkCheck.message);
    }

    const targetedBatchValidation =
      await validateTargetedBatchMeterDiscoverySubmission({
        db,
        request,
        data,
      });

    // ------------------------------------------------------------
    // 1. MASTER DUPLICATE GATEKEEPER
    // Only check duplicate for real meter discovery with access
    // ------------------------------------------------------------
    if (hasAccess === "yes" && meterNoNormalized) {
      const masterRef = db.collection("meter_master").doc(meterNoNormalized);
      const masterSnap = await masterRef.get();

      logger.info("onMeterDiscoveryCallable --master check", {
        trnId,
        meterNoNormalized,
        masterExists: masterSnap.exists,
      });

      if (masterSnap.exists) {
        const masterData = masterSnap.data() || {};
        const masterDecision = classifyOperationalAstChange({
          masterId: meterNoNormalized,
          existing: masterData,
          incomingAstId: trnId,
          incomingLmPcode: data?.accessData?.parents?.lmPcode,
          incomingMeterType: meterType,
          sourceWriter: "onMeterDiscoveryCallable",
        });

        if (
          masterDecision.classification ===
          METER_MASTER_CLASSIFICATIONS.CONFLICT
        ) {
          logger.warn("onMeterDiscoveryCallable --master conflict", {
            conflictCode: masterDecision.conflict.conflictCode,
            masterId: masterDecision.conflict.masterId,
            documentPath: masterDecision.conflict.documentPath,
            conflictingPaths: masterDecision.conflict.conflictingPaths,
            sourceWriter: masterDecision.conflict.sourceWriter,
            message: masterDecision.conflict.message,
          });

          return refuse(
            masterDecision.conflict.conflictCode,
            masterDecision.conflict.message,
          );
        }
      }
    }

    // ------------------------------------------------------------
    // 2. CREATE / UPSERT TRN
    // This callable is the gatekeeper before TRN creation
    // ------------------------------------------------------------

    const safePayload = JSON.parse(
      JSON.stringify(data, (key, value) =>
        value === undefined ? null : value,
      ),
    );

    delete safePayload.metadata;
    stampFieldSubmission(safePayload, fieldActor, { uid: caller.uid, name: actorName, at: nowIso });

    // No Access rules NA-R001 (1.0.0): the SERVER owns the shape of a no access, not the form
    // that happened to send it.
    //
    // Five field names held the reason between them and three encodings held "Other", because
    // each form wrote it its own way. Normalising here means every no access reaches `trns` in
    // one shape whatever built it — which is the whole point of one No Access form, enforced
    // where it cannot be forgotten.
    //
    // NA-R031.2: access.reason always carries the display words. The General Monthly Report
    // reads it first, and the Meter Reading registry's chain reaches it, so both survive the
    // old names being retired only because this is filled every time.
    if (hasAccess === "no") {
      safePayload.accessData = normalizeNoAccessAccessData(safePayload?.accessData, {
        actor: { uid: caller.uid, name: actorName },
        metadata: data.metadata,
      });

      // NA-R043: the municipality and ward are read from the ERF, which is the authority for
      // where a property is, rather than taken from whatever the phone had cached. The No
      // Access screen therefore does not assemble them, and the screens that open it cannot
      // assemble them two different ways.
      //
      // GMR-R027 indexes the monthly report on accessData.parents.lmPcode, so a no access that
      // reached trns without it would be invisible to the report - a record that exists and
      // cannot be counted.
      if (noAccessParentsAreMissing(safePayload?.accessData?.parents)) {
        const erfSnap = await db
          .collection("ireps_erfs")
          .doc(safePayload.accessData.erfId)
          .get();

        if (erfSnap.exists) {
          safePayload.accessData.parents = buildNoAccessParentsFromErf(erfSnap.data());
        } else {
          logger.warn("onMeterDiscoveryCallable --no access ERF not found", {
            trnId: data.id,
            erfId: safePayload.accessData.erfId,
          });
        }
      }

      await completeNoAccessFromAuthorities(safePayload, { actorUid: caller.uid });
    }

    if (targetedBatchValidation?.isTargetedBatch) {
      safePayload.targetedBatchContext =
        targetedBatchValidation.targetedBatchContext;
    } else {
      // GMR-R038 (1.6.0): the worker did not come from the batch row, but the premise belongs to a batch
      // and the guard has just recognised which one. The work carries that batch, so it is not counted
      // as done outside any batch and the row is not left blind to the meter found on it.
      const recognised = recognisedBatchContext({
        decision: batchWorkCheck,
        erfId: data?.accessData?.erfId || "",
        premiseId,
      });

      if (recognised) safePayload.targetedBatchContext = recognised;
    }

    const now = nowIso;

    // TR-R001 (0.6.0): the agreed root, on the way out. The backfill repaired 493 records on
    // 3 October and the very next capture arrived without it - no trnType at the root and none
    // of the five root objects - because the data had been repaired and the writer had not.
    // NA-R080: writers first, then data. This is the writer's half.
    applyTrnRootShape(safePayload);

    const finalPayload = {
      ...safePayload,
      // RG-R001 1.1.0 section 2: both times are kept. createdOnDevice is when the worker finished the
      // form, createdOnServer is now. Field work is counted by the device time, so a submission that
      // waited days on a phone belongs to the day it was done.
      metadata: buildRegistrationMetadata({
        phoneMetadata: data?.metadata,
        actorUid: caller.uid,
        actorName,
        nowIso,
      }),
    };

    // MN-R001 section 7: the worker said this meter must be disconnected. The
    // disconnection is its own transaction, so until it arrives this discovery
    // carries the work as outstanding and the office can see it.
    const normalisationFollowUp = buildNormalisationFollowUp(
      finalPayload?.ast?.normalisation?.actionTaken,
    );
    if (normalisationFollowUp) {
      finalPayload.ast.normalisation.followUp = normalisationFollowUp;
    }

    // RG-R001 sections 1 and 2: the transaction, the meter, the meter master's field link and the
    // premise's own list of meters go in together, in ONE Firestore transaction, or not at all. Until
    // this rule the transaction was written here and the meter was made afterwards by a trigger, so a
    // transaction could stand with no meter behind it and the phone still said MISSION SUCCESS.
    let registration = null;

    if (hasAccess === "yes") {
      try {
        registration = await db.runTransaction(async (tx) => {
          // A retried attempt must retain the submitted anchor, not an aborted row ID.
          const attemptPayload = { ...finalPayload };
          const liveTrnSnap = await tx.get(trnRef);
          if (liveTrnSnap.exists) {
            if (!await acceptedSubmission(tx, db, data.id, liveTrnSnap.data(), data, caller.uid)) throw new HttpsError("failed-precondition", "Existing submission could not be verified; retain the queued capture for recovery.");
            return { alreadyExists: true };
          }

          const result = await registerMeterInTransaction({
            tx,
            db,
            Timestamp,
            trnData: attemptPayload,
            trnId: data.id,
            rawMeterNo: meterNoRaw,
            normalizedMeterNo: meterNoNormalized,
            meterType,
            lmPcode: data?.accessData?.parents?.lmPcode || null,
            premiseId,
            erfId: data?.accessData?.erfId || "",
            metadata: finalPayload.metadata,
            deps: REGISTRATION_DEPS,
          });

          // The transaction itself, in the same commit, already carrying what came of it.
          tx.create(trnRef, { ...stripToDeclaredRoot(attemptPayload, { actor: { uid: caller.uid, name: actorName } }), derived: result.derived });

          return result;
        });
      } catch (error) {
        // Nothing was written: the whole commit is gone. So the worker is told to submit again, and
        // the office gets the reason — never a transaction with no meter behind it.
        const governed = error?.conflict || null;
        const code =
          governed?.conflictCode ||
          governed?.code ||
          error?.irepsCode ||
          error?.code ||
          "REGISTRATION_FAILED";
        const message =
          governed?.message ||
          error?.message ||
          "The meter could not be registered, so nothing was saved.";

        logger.error("onMeterDiscoveryCallable --registration refused", {
          trnId: data.id,
          code,
          message,
        });

        return refuse(code, message);
      }

      if (registration?.alreadyExists) {
        return buildSuccessResult(
          data.id,
          "TRN already exists and is treated as successful",
        );
      }
    } else {
      // No Access: the transaction is the whole record and there is no meter to make. RG-R001 s.1.
      //
      // No Access rules NA-R003 (1.2.0): when the work came from a batch row, the row, the Sales
      // record and the batch move in the SAME commit as the transaction. That bookkeeping used to
      // live in a separate No Access screen and its own callable, which is what made a no access
      // from a batch row a different kind of thing from a no access anywhere else. It is the same
      // thing now, so it is written here, once, with the record.
      //
      // The reads come FIRST and the writes after, because Firestore allows no read once a
      // transaction has written. So: look for the transaction, let the batch half take its reads
      // and make its updates, and create the transaction last. If the batch half refuses - the
      // meter is already found, the row is not open - nothing is written at all, which is the
      // behaviour the deleted callable had.
      try {
        await db.runTransaction(async (tx) => {
          const attemptPayload = { ...finalPayload };
          const existing = await tx.get(trnRef);

          if (existing.exists) {
            if (!await acceptedSubmission(tx, db, data.id, existing.data(), data, caller.uid)) throw new HttpsError("failed-precondition", "Existing submission could not be verified; retain the queued capture for recovery.");
            // Two senders can reach here with the same work - the background one and the worker
            // tapping Sync. The second must not be told its saved work was refused (RG-R001 s.5),
            // and the batch must not count one visit twice.
            logger.info("onMeterDiscoveryCallable --no access trn already there", {
              trnId: data.id,
            });
            return;
          }

          const premiseRef = db.doc(`premises/${attemptPayload.accessData.premise.id}`);
          const premiseSnapshot = await tx.get(premiseRef);
          const mdBgoVisit = await prepareMdBgoRegistration({ tx, db, trnData: attemptPayload,
            actorUid: caller.uid, actorName, now: nowIso, noAccess: true });
          await recordTargetedBatchNoAccessInTransaction({
            transaction: tx,
            db,
            trnData: attemptPayload,
            actor: { uid: caller.uid, name: actorName },
          });
          mdBgoVisit.apply();

          // TR-R001: the agreed root and nothing else. A no access was reaching trns with
          // capturedAt, sourceModule, executionOutcome, geofenceRefs and more hanging off the
          // root, none of them declared. The batch it came from moves into `origin`, which is
          // the declared home for "where the work came from and what it followed".
          tx.create(trnRef, stripToDeclaredRoot(attemptPayload, { actor: { uid: caller.uid, name: actorName } }));
          tx.update(premiseRef, { noAccessTrnIds: FieldValue.arrayUnion(data.id), ...noAccessPremiseMetadata(attemptPayload.metadata, premiseSnapshot.data()?.metadata) });
        });
      } catch (error) {
        if (error?.code !== 6 && error?.code !== "already-exists") throw error;

        logger.info("onMeterDiscoveryCallable --no access trn already there", {
          trnId: data.id,
        });
      }
    }

    // ------------------------------------------------------------
    // THE WORK IS SAVED. Nothing below may change that answer.
    //
    // Everything from here is rebuilt or recorded from what has just been committed, so it sits
    // outside the transaction and is safe to run again (RG-R001 section 3). It is also all fallible:
    // a registry row that a background step has not created yet, an ERF that has moved on. Before
    // this guard those failures fell into the callable's own catch, which told the worker nothing was
    // saved and had the phone delete the photographs of a meter that exists — the very fault this
    // rule was written to end, with the polarity reversed (independent review, 2026-09-28).
    // ------------------------------------------------------------
    try {
      if (hasAccess === "yes") {
        const registeredErfId = data?.accessData?.erfId || "";

        if (registeredErfId && registeredErfId !== "NAv") {
          await rebuildErfMeterCounts(registeredErfId);
          await rebuildErfTrnCount(registeredErfId);
        }

        if (premiseId && premiseId !== "NAv") {
          // The registry row first: it creates the document the counts then update, and it rebuilds
          // the counts itself, so this is one pass rather than two.
          await rebuildPremiseRegistryRow(premiseId);
        }
      }

      // Targeted Batch rules TB-R062 (1.3.65): the illegally-connected gate was used on another team's
      // ERF. Recorded once the work itself is saved, one document per use, so the office can list it and
      // count it per worker and per team. The find stays an ordinary normal-path find: the batch's row
      // is untouched.
      await recordErfOverride({
        db,
        decision: batchWorkCheck,
        trnId: data.id,
        trnType: data?.accessData?.trnType || "METER_DISCOVERY",
        now,
        log: logger,
      });

      // Targeted Batch rules TB-R063 (1.3.66): a different meter at the ERF completes the Sales meter.
      // The discovery is written, so the server now checks whether a Sales meter was expected at this
      // ERF under another number. If it was, that meter has been replaced: it is recorded as such,
      // reads Completed and its batch row closes, so nobody is sent back and it is never batched again.
      await recordDifferentMeterAtErf({
        db,
        Timestamp,
        FieldValue,
        meterNo: meterNoNormalized,
        erfId: data?.accessData?.erfId || "",
        premiseId,
        trnId: data.id,
        trnType: data?.accessData?.trnType || "METER_DISCOVERY",
        astId: data.id,
        uid: caller.uid,
        foundAt: now,
        // The row the worker opened, so only its own Sales meter can be settled.
        targetedBatchContext: data?.targetedBatchContext || null,
        log: logger,
      });

      // RG-R001 1.3.0 section 7: the work landed, so whatever it put right is marked resolved. A worker
      // who was refused starts a NEW attempt with its own TRN ID, so the open record is found by the
      // meter number, not by the id. It is never deleted: the attempts beneath it are the only place
      // iREPS can show that this worker was refused, and how many times.
      await resolveRefusalsForMeter({
        db,
        meterNo: data?.ast?.astData?.astNo || "",
        standingTrnId: data.id,
        byUid: caller.uid,
        byUser: caller?.token?.name || caller.uid,
        now,
      });
    } catch (afterError) {
      // The office needs to know a count or a record is behind. The worker does not: their work is in.
      logger.error("onMeterDiscoveryCallable --after the work was saved", {
        trnId: data.id,
        message: afterError?.message || String(afterError),
        code: afterError?.code,
      });
    }

    logger.info("onMeterDiscoveryCallable --trn saved", {
      trnId: data.id,
      astId: hasAccess === "yes" ? data.id : "NAv",
      meterNoNormalized,
      meterType,
      hasAccess,
      salesAllMeters: registration?.salesSync?.outcome || "NAv",
    });

    return buildSuccessResult(data.id);
  } catch (error) {
    logger.error("onMeterDiscoveryCallable --error", {
      message: error?.message,
      stack: error?.stack,
    });

    const code = error?.irepsCode || error?.code || "UNKNOWN_ERROR";
    const message =
      error?.message || "Failed to submit meter discovery transaction";

    // RG-R001 section 7. `refuse` belongs to the try block, so this does the same job by hand.
    await recordRefusedSubmission({
      db,
      trnId: request?.data?.id,
      code,
      message,
      data: request?.data || {},
      actorUid: request?.auth?.uid,
      actorName: request?.auth?.token?.name || request?.auth?.uid,
    });

    return buildFailureResult(code, message, {
      plain: plainReasonFor({ code, message }),
    });
  }
});

function getAstScope(astData = {}) {
  return {
    lmPcode: astData?.accessData?.parents?.lmPcode || null,
    wardPcode: astData?.accessData?.parents?.wardPcode || null,
  };
}

function getAstAuditContext(astData = {}) {
  const metadata = astData?.metadata || {};

  return {
    auditUid: metadata?.updatedByUid || metadata?.createdByUid || "SYSTEM",
    auditUser: metadata?.updatedByUser || metadata?.createdByUser || "SYSTEM",
  };
}

function normalizeAstGeoFenceRefs(refs = []) {
  return normalizeGeoFenceRefs(Array.isArray(refs) ? refs : []);
}

function geoFenceRefsSignature(refs = []) {
  return normalizeAstGeoFenceRefs(refs)
    .map((ref) => `${ref.id}:${ref.name || ""}`)
    .sort()
    .join("|");
}

function geoFenceRefsSame(left = [], right = []) {
  return geoFenceRefsSignature(left) === geoFenceRefsSignature(right);
}

function getGeoFenceRefIds(refs = []) {
  return [
    ...new Set(
      normalizeAstGeoFenceRefs(refs)
        .map((ref) => ref?.id || null)
        .filter((id) => id && id !== "NAv"),
    ),
  ];
}

function unionGeoFenceRefIds(...refLists) {
  return [
    ...new Set(refLists.flatMap((refs) => getGeoFenceRefIds(refs || []))),
  ];
}

function getAstPointSignature(astData = {}) {
  const point = extractAstPoint(astData);

  if (!point) return "NO_POINT";

  const lat = Number(point.lat);
  const lng = Number(point.lng);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return "NO_POINT";
  }

  return `${lat.toFixed(8)},${lng.toFixed(8)}`;
}

function getAstSpatialSignature(astData = {}) {
  const { lmPcode, wardPcode } = getAstScope(astData);

  return [
    lmPcode || "NO_LM",
    wardPcode || "NO_WARD",
    getAstPointSignature(astData),
  ].join("|");
}

function didAstSpatialContextChange(before = {}, after = {}) {
  return getAstSpatialSignature(before) !== getAstSpatialSignature(after);
}

async function safeRun(label, entityId, fn) {
  try {
    return await fn();
  } catch (error) {
    logger.error(`${label} -- ERROR`, {
      entityId,
      message: error?.message || String(error),
      stack: error?.stack || "NAv",
    });

    return null;
  }
}

async function resolveAstGeoFenceRefs({ db, astId, astData }) {
  const { lmPcode, wardPcode } = getAstScope(astData);
  const astPoint = extractAstPoint(astData);

  if (!lmPcode || !wardPcode) {
    logger.warn("resolveAstGeoFenceRefs -- missing LM/Ward", {
      astId,
      lmPcode,
      wardPcode,
    });

    return [];
  }

  if (!astPoint) {
    logger.warn("resolveAstGeoFenceRefs -- missing AST point", {
      astId,
    });

    return [];
  }

  const geoFenceSnapshot = await db
    .collection("geo_fences")
    .where("parents.lmPcode", "==", lmPcode)
    .where("parents.wardPcode", "==", wardPcode)
    .where("status", "==", "ACTIVE")
    .get();

  const matchedGeoFences = [];

  for (const geoFenceDoc of geoFenceSnapshot.docs) {
    const geoFence = geoFenceDoc.data() || {};
    const bbox = geoFence?.geometry?.bbox || null;
    const polygonPoints = geoFence?.geometry?.points || [];

    if (!bbox || polygonPoints.length < 3) continue;

    const belongs = doesEntityBelongToGeoFence({
      point: astPoint,
      bbox,
      polygonPoints,
    });

    if (!belongs) continue;

    matchedGeoFences.push({
      id: geoFenceDoc.id,
      name: geoFence?.name || geoFence?.description || geoFenceDoc.id,
    });
  }

  return normalizeGeoFenceRefs(matchedGeoFences);
}

async function recomputeGeoFenceCountsForIds({
  db,
  geoFenceIds = [],
  auditUid = "SYSTEM",
  auditUser = "SYSTEM",
}) {
  const uniqueGeoFenceIds = [...new Set((geoFenceIds || []).filter(Boolean))];

  for (const geoFenceId of uniqueGeoFenceIds) {
    const geoFenceRef = db.collection("geo_fences").doc(geoFenceId);
    const geoFenceSnap = await geoFenceRef.get();

    if (!geoFenceSnap.exists) {
      logger.warn("recomputeGeoFenceCountsForIds -- geofence missing", {
        geoFenceId,
      });
      continue;
    }

    const geoFence = geoFenceSnap.data() || {};
    if (geoFence.status !== "ACTIVE") continue;
    const lmPcode = geoFence?.parents?.lmPcode || null;
    const wardPcode = geoFence?.parents?.wardPcode || null;

    if (!lmPcode || !wardPcode) {
      logger.warn("recomputeGeoFenceCountsForIds -- missing scope", {
        geoFenceId,
        lmPcode,
        wardPcode,
      });
      continue;
    }

    const counts = await recomputeGeoFenceCounts({
      db,
      geoFenceId,
      lmPcode,
      wardPcode,
    });

    await geoFenceRef.update({
      counts,
      "metadata.updatedAt": new Date().toISOString(),
      "metadata.updatedByUid": auditUid,
      "metadata.updatedByUser": auditUser,
    });

    logger.info("recomputeGeoFenceCountsForIds -- updated", {
      geoFenceId,
      counts,
    });
  }
}

async function syncAstGeoFenceMembership({
  snap,
  astId,
  astData,
  previousGeoFenceRefs = null,
}) {
  const db = getFirestore();

  const { auditUid, auditUser } = getAstAuditContext(astData);

  const currentGeoFenceRefs = normalizeAstGeoFenceRefs(
    Array.isArray(previousGeoFenceRefs)
      ? previousGeoFenceRefs
      : astData?.geofenceRefs,
  );

  const nextGeoFenceRefs = await resolveAstGeoFenceRefs({
    db,
    astId,
    astData,
  });

  const affectedGeoFenceIds = unionGeoFenceRefIds(
    currentGeoFenceRefs,
    nextGeoFenceRefs,
  );

  if (!geoFenceRefsSame(currentGeoFenceRefs, nextGeoFenceRefs)) {
    await snap.ref.update({
      geofenceRefs: nextGeoFenceRefs,
      "metadata.updatedAt": new Date().toISOString(),
      "metadata.updatedByUid": auditUid,
      "metadata.updatedByUser": auditUser,
    });

    logger.info("syncAstGeoFenceMembership -- AST membership updated", {
      astId,
      geofenceRefs: nextGeoFenceRefs,
    });
  } else {
    logger.info("syncAstGeoFenceMembership -- AST membership unchanged", {
      astId,
      geofenceRefs: nextGeoFenceRefs,
    });
  }

  await recomputeGeoFenceCountsForIds({
    db,
    geoFenceIds: affectedGeoFenceIds,
    auditUid,
    auditUser,
  });

  return {
    geofenceRefs: nextGeoFenceRefs,
    affectedGeoFenceIds,
  };
}

/* ------------------------------------------------
   TC ROW UPDATE AFTER METER GEOFENCE CHANGED
   ------------------------------------------------ */

const TC_TRUTH_SYSTEM_UID = "SYSTEM";
const TC_TRUTH_SYSTEM_USER = "Meter Truth TC Readiness Update";

function normalizeTcText(value) {
  return String(value || "").trim();
}

function normalizeTcUpper(value) {
  return normalizeTcText(value).toUpperCase();
}

function hasMeaningfulTcValue(value) {
  const normalizedValue = normalizeTcUpper(value);

  return (
    normalizedValue !== "" &&
    normalizedValue !== "NAV" &&
    normalizedValue !== "N/A" &&
    normalizedValue !== "NA" &&
    normalizedValue !== "NULL" &&
    normalizedValue !== "UNDEFINED"
  );
}

function getTcIdFromRow(rowData = {}) {
  return (
    rowData?.tcId ||
    rowData?.upload?.tcId ||
    rowData?.upload?.id ||
    rowData?.tcUploadId ||
    "NAv"
  );
}

function getTcRowTrnType(rowData = {}) {
  return normalizeTcUpper(
    rowData?.backend?.trnType ||
      rowData?.upload?.trnType ||
      rowData?.trnType ||
      "",
  );
}

function getTcBackendErrorsAfterEligibility({
  rowData = {},
  eligibility = {},
}) {
  const currentErrors = Array.isArray(rowData?.backend?.errors)
    ? rowData.backend.errors
    : [];

  const nonEligibilityErrors = currentErrors.filter((error) => {
    const text = normalizeTcUpper(error);

    if (!text) return false;

    return !(
      text.includes("CANNOT BE SELECTED FOR METER_") ||
      (text.includes("METER IS ") && text.includes("CANNOT BE SELECTED")) ||
      text.includes("METER STATUS COULD NOT BE RESOLVED") ||
      text.includes("NOT ELIGIBLE FOR THE SELECTED OPERATION")
    );
  });

  if (!eligibility?.eligible && eligibility?.message) {
    nonEligibilityErrors.push(eligibility.message);
  }

  return nonEligibilityErrors;
}

function getAstMeterNo(astData = {}) {
  return normalizeMeterNo(
    astData?.ast?.astData?.astNo ||
      astData?.astData?.astNo ||
      astData?.master?.id ||
      astData?.meterNo ||
      "",
  );
}

function getAstMeterTypeForTc(astData = {}) {
  return (
    astData?.meterType ||
    astData?.ast?.meterType ||
    astData?.ast?.astData?.meterType ||
    astData?.astData?.meterType ||
    "NAv"
  );
}

function addTcAstLinkQuerySpec(querySpecs, field, value) {
  if (!hasMeaningfulTcValue(value)) return;

  const key = `${field}:${value}`;

  if (querySpecs.some((item) => item.key === key)) return;

  querySpecs.push({ key, field, value });
}

async function findInFlightTcRowsForAstId({ db, astId }) {
  const querySpecs = [];

  addTcAstLinkQuerySpec(querySpecs, "ast.id", astId);
  addTcAstLinkQuerySpec(querySpecs, "ast.astId", astId);
  addTcAstLinkQuerySpec(querySpecs, "ast.trnId", astId);
  addTcAstLinkQuerySpec(querySpecs, "backend.astId", astId);
  addTcAstLinkQuerySpec(querySpecs, "backend.matchedAstId", astId);
  addTcAstLinkQuerySpec(querySpecs, "matchedAstId", astId);

  const rowDocMap = new Map();

  for (const spec of querySpecs) {
    try {
      const snapshot = await db
        .collection("tc_rows")
        .where(spec.field, "==", spec.value)
        .limit(1000)
        .get();

      logger.info("findInFlightTcRowsForAstId -- query", {
        astId,
        field: spec.field,
        value: spec.value,
        count: snapshot.size,
      });

      snapshot.docs.forEach((doc) => {
        const rowData = doc.data() || {};

        if (isTcRowUsedByBgo(rowData)) return;

        rowDocMap.set(doc.id, doc);
      });
    } catch (error) {
      logger.warn("findInFlightTcRowsForAstId -- query skipped", {
        astId,
        field: spec.field,
        value: spec.value,
        message: error?.message || String(error),
      });
    }
  }

  const rows = Array.from(rowDocMap.values());

  logger.info("findInFlightTcRowsForAstId -- candidates", {
    astId,
    candidateRows: rows.length,
  });

  return rows;
}

function resolveTcMeterTruthChangeReason({
  statusChanged = false,
  geofenceRefsChanged = false,
  activeLifecycleChanged = false,
  meterTypeChanged = false,
  astNoChanged = false,
} = {}) {
  const reasons = [];

  if (statusChanged) reasons.push("METER_STATUS_CHANGED");
  if (geofenceRefsChanged) reasons.push("METER_GEOFENCE_CHANGED");
  if (activeLifecycleChanged) reasons.push("METER_ACTIVE_LIFECYCLE_CHANGED");
  if (meterTypeChanged) reasons.push("METER_TYPE_CHANGED");
  if (astNoChanged) reasons.push("METER_NUMBER_CHANGED");

  return reasons.length ? reasons.join("+") : "METER_TRUTH_CHANGED";
}

async function updateTcRowsAfterMeterTruthChanged({
  astId,
  beforeStatus = "NAv",
  afterStatus = "NAv",
  afterAstData = {},
  changeReason = "METER_TRUTH_CHANGED",
}) {
  const db = getFirestore();
  const now = new Date().toISOString();
  const nextGeoFenceRefs = normalizeTcGeoFenceRefs(
    afterAstData?.geofenceRefs || [],
  );
  const afterAstNo = getAstMeterNo(afterAstData);
  const afterMeterType = getAstMeterTypeForTc(afterAstData);

  logger.info("updateTcRowsAfterMeterTruthChanged -- START", {
    astId,
    beforeStatus,
    afterStatus,
    changeReason,
    geofenceRefsCount: nextGeoFenceRefs.length,
  });

  const candidateRows = await findInFlightTcRowsForAstId({ db, astId });

  if (candidateRows.length === 0) {
    logger.info("updateTcRowsAfterMeterTruthChanged -- no in-flight rows", {
      astId,
      beforeStatus,
      afterStatus,
      changeReason,
    });

    return {
      updatedRows: 0,
      affectedTcIds: [],
    };
  }

  const affectedTcIds = new Set();
  let batch = db.batch();
  let operationCount = 0;
  let updatedRows = 0;
  let skippedRows = 0;

  for (const rowDoc of candidateRows) {
    const rowData = rowDoc.data() || {};
    const tcId = getTcIdFromRow(rowData);

    if (rowData?.backend?.matched !== true) {
      skippedRows += 1;

      logger.info("updateTcRowsAfterMeterTruthChanged -- row skipped", {
        astId,
        tcRowId: rowDoc.id,
        tcId,
        reason: "ROW_NOT_MATCHED",
        changeReason,
      });

      continue;
    }

    const trnType = getTcRowTrnType(rowData);

    if (!hasMeaningfulTcValue(trnType)) {
      skippedRows += 1;

      logger.warn("updateTcRowsAfterMeterTruthChanged -- row missing trnType", {
        astId,
        tcRowId: rowDoc.id,
        tcId,
        changeReason,
      });

      continue;
    }

    const eligibility = getEligibilityResult({
      trnType,
      astData: afterAstData,
    });

    const activeLifecycle = getActiveSameOperationLifecycle({
      trnType,
      astData: afterAstData,
    });

    const nextBackend = {
      ...(rowData?.backend || {}),
      eligible: eligibility.eligible === true,
      notEligible: eligibility.eligible !== true,
      eligibilityCode: eligibility.code || null,
      eligibilityMessage: eligibility.message || null,
      alreadyHasActiveSameOperationTrn: Boolean(activeLifecycle),
      activeLifecycle,
      errors: getTcBackendErrorsAfterEligibility({ rowData, eligibility }),
      trnType,
    };

    const nextAstSummary = {
      ...(rowData?.ast || {}),
      id: astId,
      astId,
      astNo: afterAstNo,
      meterNo: afterAstNo,
      meterType: afterMeterType,
      statusState: afterStatus,
      geofenceRefs: nextGeoFenceRefs,
    };

    const nextRowForEvaluation = {
      ...rowData,
      ast: nextAstSummary,
      geofenceRefs: nextGeoFenceRefs,
      backend: nextBackend,
    };

    const beforeReady = rowData?.bgo?.ready === true;
    const beforeReadinessState = rowData?.bgo?.readinessState || "NAv";
    const beforeRowStatus = rowData?.ast?.statusState || "NAv";

    // IMPORTANT:
    // Do not manually set bgo.ready in multiple places.
    // Always run the official BGO readiness resolver so TC rows have one truth:
    // BGO READY or BGO NOT READY with a reason.
    const evaluatedRow = applyTcRowBgoReadiness({
      row: nextRowForEvaluation,
      geofenceRefs: nextGeoFenceRefs,
      now,
      updatedByUid: TC_TRUTH_SYSTEM_UID,
      updatedByUser: TC_TRUTH_SYSTEM_USER,
    });

    const patch = {
      geofenceRefs: evaluatedRow.geofenceRefs,
      ast: evaluatedRow.ast,
      backend: {
        ...(evaluatedRow?.backend || {}),
        refreshedFromAstAt: now,
        refreshReason: changeReason,
        statusRefresh: {
          beforeStatus,
          afterStatus,
        },
        meterTruthRefresh: {
          astNo: afterAstNo,
          meterType: afterMeterType,
          geofenceRefsCount: nextGeoFenceRefs.length,
          activeLifecycleChanged: changeReason.includes("ACTIVE_LIFECYCLE"),
        },
      },
      bgo: evaluatedRow.bgo,
      "metadata.updatedAt": now,
      "metadata.updatedByUid": TC_TRUTH_SYSTEM_UID,
      "metadata.updatedByUser": TC_TRUTH_SYSTEM_USER,
    };

    batch.update(rowDoc.ref, patch);
    operationCount += 1;
    updatedRows += 1;

    if (hasMeaningfulTcValue(tcId)) {
      affectedTcIds.add(tcId);
    }

    logger.info("updateTcRowsAfterMeterTruthChanged -- ROW_UPDATE", {
      astId,
      tcRowId: rowDoc.id,
      tcId,
      trnType,
      changeReason,
      beforeRowStatus,
      afterRowStatus: afterStatus,
      beforeReady,
      afterReady: evaluatedRow?.bgo?.ready === true,
      beforeReadinessState,
      afterReadinessState: evaluatedRow?.bgo?.readinessState || "NAv",
      eligibilityCode: eligibility.code || "NAv",
      eligibilityMessage: eligibility.message || "NAv",
      activeLifecycle: activeLifecycle || null,
      reasonCodes: evaluatedRow?.backend?.reasonCodes || [],
    });

    if (operationCount === 450) {
      await batch.commit();
      logger.info("updateTcRowsAfterMeterTruthChanged -- batch commit", {
        astId,
        operationCount,
      });
      batch = db.batch();
      operationCount = 0;
    }
  }

  if (operationCount > 0) {
    await batch.commit();
    logger.info("updateTcRowsAfterMeterTruthChanged -- final batch commit", {
      astId,
      operationCount,
    });
  }

  const tcUploadRefresh = await refreshTcUploadSummariesForTcIds({
    db,
    tcIds: Array.from(affectedTcIds),
    now,
    updatedByUid: TC_TRUTH_SYSTEM_UID,
    updatedByUser: TC_TRUTH_SYSTEM_USER,
  });

  logger.info("updateTcRowsAfterMeterTruthChanged -- upload summary refresh", {
    astId,
    ...tcUploadRefresh,
  });

  logger.info("updateTcRowsAfterMeterTruthChanged -- END", {
    astId,
    candidateRows: candidateRows.length,
    updatedRows,
    skippedRows,
    affectedTcIds: Array.from(affectedTcIds),
  });

  return {
    updatedRows,
    skippedRows,
    affectedTcIds: Array.from(affectedTcIds),
  };
}

export const onMeterCreated = onDocumentCreated(
  "asts/{astId}",
  async (event) => {
    const astId = event.params.astId;
    const snap = event.data;

    if (!snap?.exists) {
      console.log("onMeterCreated ---- no snapshot", { astId });
      return null;
    }

    const data = snap.data() || {};

    console.log("onMeterCreated ---- START", { astId });

    await safeRun("onMeterCreated geofence sync", astId, async () => {
      await syncAstGeoFenceMembership({
        snap,
        astId,
        astData: data,
        previousGeoFenceRefs: data?.geofenceRefs || [],
      });
    });

    await safeRun(
      "onMeterCreated premise service snapshot sync",
      astId,
      async () => {
        await syncPremiseServiceSnapshotFromMeter({
          astId,
          astData: data,
        });
      },
    );

    await safeRun("onMeterCreated meter registry rebuild", astId, async () => {
      await rebuildMeterRegistryRow(astId);
    });

    await safeRun(
      "onMeterCreated account registry rebuild",
      astId,
      async () => {
        await rebuildAccountRegistryForMeterIfExists({
          astId,
          astData: data,
        });
      },
    );

    await safeRun("onMeterCreated ward registry refresh", astId, async () => {
      await rebuildAffectedWardRegistryRows({
        scopes: [getAstScope(data)],
        reason: "METER_CREATED",
        entityId: astId,
      });
    });

    console.log("onMeterCreated ---- END", { astId });

    return null;
  },
);

export const onMeterUpdated = onDocumentUpdated(
  "asts/{astId}",
  async (event) => {
    const dataAfter = event.data.after.data() || {};
    const dataBefore = event.data.before.data() || {};
    const astId = event.params.astId;

    const beforeUpdatedAt = dataBefore?.metadata?.updatedAt || null;
    const afterUpdatedAt = dataAfter?.metadata?.updatedAt || null;

    const beforeStatus = getMeterStatusState(dataBefore);
    const afterStatus = getMeterStatusState(dataAfter);

    const beforeMeterType = getAstMeterTypeForTc(dataBefore);
    const afterMeterType = getAstMeterTypeForTc(dataAfter);

    const beforeAstNo = getAstMeterNo(dataBefore);
    const afterAstNo = getAstMeterNo(dataAfter);

    const beforePremiseId = getPremiseIdFromAstData(dataBefore);
    const afterPremiseId = getPremiseIdFromAstData(dataAfter);
    const premiseChanged = beforePremiseId !== afterPremiseId;
    const premiseAddressChanged = didSavedPremiseAddressChange(dataBefore, dataAfter);

    const beforeActiveLifecycleSignature = JSON.stringify(
      dataBefore?.trnActiveLifecycle || {},
    );
    const afterActiveLifecycleSignature = JSON.stringify(
      dataAfter?.trnActiveLifecycle || {},
    );

    const updatedAtChanged = beforeUpdatedAt !== afterUpdatedAt;
    const statusChanged = beforeStatus !== afterStatus;
    const spatialChanged = didAstSpatialContextChange(dataBefore, dataAfter);
    const meterTypeChanged = beforeMeterType !== afterMeterType;
    const astNoChanged = beforeAstNo !== afterAstNo;
    const activeLifecycleChanged =
      beforeActiveLifecycleSignature !== afterActiveLifecycleSignature;

    const geofenceRefsChanged = !geoFenceRefsSame(
      dataBefore?.geofenceRefs || [],
      dataAfter?.geofenceRefs || [],
    );

    // UI-R008: the registry row is a copy, and a copy that is not rebuilt makes
    // a screen that is on stream show an old number anyway. On 7 October a No
    // Access raised counts.noAccess and changed nothing else on the meter, so
    // every test below was false, this returned here, and the Meter Registry
    // went on showing 3 while the meter held 4.
    //
    // Deciding from a hand-written list of fields is the fault itself: anything
    // added to the meter is invisible to this until somebody remembers to add it
    // here too. The counts are named now; the next field added needs the same.
    const countsChanged =
      readMeterCountsFingerprint(dataBefore) !==
      readMeterCountsFingerprint(dataAfter);

    if (
      !updatedAtChanged &&
      !statusChanged &&
      !spatialChanged &&
      !geofenceRefsChanged &&
      !meterTypeChanged &&
      !astNoChanged &&
      !premiseChanged &&
      !premiseAddressChanged &&
      !activeLifecycleChanged &&
      !countsChanged
    ) {
      return null;
    }

    console.log("onMeterUpdated ---- START", {
      astId,
      beforeStatus,
      afterStatus,
      updatedAtChanged,
      statusChanged,
      spatialChanged,
      geofenceRefsChanged,
      meterTypeChanged,
      astNoChanged,
      premiseChanged,
      premiseAddressChanged,
      beforePremiseId,
      afterPremiseId,
      activeLifecycleChanged,
      countsChanged,
    });

    await safeRun("onMeterUpdated geofence maintenance", astId, async () => {
      if (spatialChanged) {
        await syncAstGeoFenceMembership({
          snap: event.data.after,
          astId,
          astData: dataAfter,
          previousGeoFenceRefs: dataBefore?.geofenceRefs || [],
        });

        return;
      }

      if (statusChanged || geofenceRefsChanged) {
        const db = getFirestore();
        const { auditUid, auditUser } = getAstAuditContext(dataAfter);

        const affectedGeoFenceIds = unionGeoFenceRefIds(
          dataBefore?.geofenceRefs || [],
          dataAfter?.geofenceRefs || [],
        );

        await recomputeGeoFenceCountsForIds({
          db,
          geoFenceIds: affectedGeoFenceIds,
          auditUid,
          auditUser,
        });
      }
    });

    await safeRun("onMeterUpdated meter registry rebuild", astId, async () => {
      await rebuildMeterRegistryRow(astId);
    });

    if (statusChanged || premiseChanged) {
      await safeRun(
        "onMeterUpdated premise service snapshot sync",
        astId,
        async () => {
          await syncPremiseServiceSnapshotFromMeter({
            astId,
            astData: dataAfter,
          });
        },
      );
    }

    const accountRegistryImpactChanged =
      statusChanged || meterTypeChanged || astNoChanged || premiseChanged;

    if (accountRegistryImpactChanged) {
      await safeRun(
        "onMeterUpdated account registry rebuild",
        astId,
        async () => {
          const affectedPremiseIds = [
            ...new Set(
              [beforePremiseId, afterPremiseId].filter(isValidPremiseId),
            ),
          ];

          for (const premiseId of affectedPremiseIds) {
            await rebuildAccountRegistryForPremiseIfExists({ premiseId });
          }
        },
      );
    }

    const tcReadinessImpactChanged =
      statusChanged ||
      geofenceRefsChanged ||
      activeLifecycleChanged ||
      meterTypeChanged ||
      astNoChanged;

    if (tcReadinessImpactChanged) {
      await safeRun(
        "onMeterUpdated TC rows after meter truth changed",
        astId,
        async () => {
          await updateTcRowsAfterMeterTruthChanged({
            astId,
            beforeStatus,
            afterStatus,
            afterAstData: dataAfter,
            changeReason: resolveTcMeterTruthChangeReason({
              statusChanged,
              geofenceRefsChanged,
              activeLifecycleChanged,
              meterTypeChanged,
              astNoChanged,
            }),
          });
        },
      );
    }

    const wardRegistryImpactChanged =
      statusChanged || spatialChanged || meterTypeChanged || premiseChanged;

    if (wardRegistryImpactChanged) {
      await safeRun("onMeterUpdated ward registry refresh", astId, async () => {
        await rebuildAffectedWardRegistryRows({
          scopes: [getAstScope(dataBefore), getAstScope(dataAfter)],
          reason: "METER_UPDATED",
          entityId: astId,
        });
      });
    }

    console.log("onMeterUpdated ---- END", { astId });

    return null;
  },
);

/* =====================================================
   HELPERS
   ===================================================== */

function normalizeClients(clients = []) {
  return Array.isArray(clients) ? clients : [];
}

function didClientsChange(beforeClients = [], afterClients = []) {
  return JSON.stringify(beforeClients) !== JSON.stringify(afterClients);
}

function isSubcontractorServiceProvider(serviceProvider = {}) {
  const clients = normalizeClients(serviceProvider?.clients);

  return clients.some(
    (client) =>
      client?.clientType === "SP" && client?.relationshipType === "SUBC",
  );
}

function deriveInheritedWorkbasesFromMncClients(clients = []) {
  const seenLmIds = new Set();

  return normalizeClients(clients)
    .filter((client) => {
      return client?.clientType === "LM" && client?.id && client?.name;
    })
    .map((client) => ({
      id: String(client.id).trim(),
      name: String(client.name).trim(),
    }))
    .filter((workbase) => {
      if (!workbase.id || seenLmIds.has(workbase.id)) return false;
      seenLmIds.add(workbase.id);
      return true;
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

async function findAffectedUsersInMncSphere(allowedSpIds = []) {
  const uniqueSpIds = [...new Set((allowedSpIds || []).filter(Boolean))];

  if (uniqueSpIds.length === 0) return [];

  const allUserDocs = [];

  for (const spId of uniqueSpIds) {
    const usersSnap = await db
      .collection("users")
      .where("employment.serviceProvider.id", "==", spId)
      .get();

    usersSnap.docs.forEach((doc) => {
      allUserDocs.push(doc);
    });
  }

  const seenUserIds = new Set();

  return allUserDocs.filter((userDoc) => {
    if (!userDoc?.id || seenUserIds.has(userDoc.id)) return false;
    seenUserIds.add(userDoc.id);
    return true;
  });
}

function isUserRoleEligibleForInheritedWorkbaseUpdate(userData = {}) {
  const role = userData?.employment?.role || "NAv";
  return role === "MNG" || role === "SPV" || role === "FWR";
}

function resolveNextActiveWorkbase(
  currentActiveWorkbase,
  inheritedWorkbases = [],
) {
  const activeWorkbaseStillValid = (inheritedWorkbases || []).some(
    (workbase) => workbase.id === currentActiveWorkbase?.id,
  );

  return activeWorkbaseStillValid ? currentActiveWorkbase : null;
}

async function updateInheritedUserWorkbases(
  userDocs = [],
  inheritedWorkbases = [],
) {
  const now = new Date().toISOString();
  const systemUpdaterUid = "SYSTEM";
  const systemUpdaterUser = "SP Workbase Sync";

  let batch = db.batch();
  let operationCount = 0;
  let updatedUsersCount = 0;

  for (const userDoc of userDocs) {
    const userData = userDoc.data() || {};

    if (!isUserRoleEligibleForInheritedWorkbaseUpdate(userData)) {
      logger.log(
        `updateInheritedUserWorkbases -- SKIP: user [${userDoc.id}] role not eligible.`,
        {
          role: userData?.employment?.role || "NAv",
        },
      );
      continue;
    }

    const currentActiveWorkbase = userData?.access?.activeWorkbase || null;
    const nextActiveWorkbase = resolveNextActiveWorkbase(
      currentActiveWorkbase,
      inheritedWorkbases,
    );

    const patch = {
      "access.workbases": inheritedWorkbases,
      "access.activeWorkbase": nextActiveWorkbase,
      "metadata.updatedAt": now,
      "metadata.updatedByUid": systemUpdaterUid,
      "metadata.updatedByUser": systemUpdaterUser,
    };

    batch.update(userDoc.ref, patch);
    operationCount += 1;
    updatedUsersCount += 1;

    logger.log(
      `updateInheritedUserWorkbases -- PATCHING USER [${userDoc.id}]`,
      {
        role: userData?.employment?.role || "NAv",
        serviceProviderId: userData?.employment?.serviceProvider?.id || "NAv",
        activeWorkbaseBefore: currentActiveWorkbase || null,
        activeWorkbaseAfter: nextActiveWorkbase,
        inheritedWorkbasesCount: inheritedWorkbases.length,
      },
    );

    if (operationCount === 450) {
      await batch.commit();
      logger.log(
        `updateInheritedUserWorkbases -- committed batch of ${operationCount} updates.`,
      );
      batch = db.batch();
      operationCount = 0;
    }
  }

  if (operationCount > 0) {
    await batch.commit();
    logger.log(
      `updateInheritedUserWorkbases -- committed final batch of ${operationCount} updates.`,
    );
  }

  return updatedUsersCount;
}

/* =====================================================
   TRIGGER
   ===================================================== */

export const onServiceProviderUpdated = onDocumentUpdated(
  "serviceProviders/{spId}",
  async (event) => {
    const spId = event.params.spId;

    try {
      const beforeSnap = event.data?.before;
      const afterSnap = event.data?.after;

      if (!afterSnap?.exists) {
        logger.log(
          `onServiceProviderUpdated -- SKIP: service provider [${spId}] no longer exists.`,
        );
        return;
      }

      const beforeData = beforeSnap?.data() || {};
      const afterData = afterSnap?.data() || {};

      const beforeClients = normalizeClients(beforeData?.clients);
      const afterClients = normalizeClients(afterData?.clients);

      // 1. EXIT EARLY IF CLIENTS DID NOT CHANGE
      if (!didClientsChange(beforeClients, afterClients)) {
        logger.log(
          `onServiceProviderUpdated -- SKIP: clients unchanged for SP [${spId}].`,
        );
        return;
      }

      // 2. ONLY MNC SPs DRIVE INHERITED WORKBASES
      const updatedSpIsSubc = isSubcontractorServiceProvider(afterData);

      if (updatedSpIsSubc) {
        logger.log(
          `onServiceProviderUpdated -- SKIP: SP [${spId}] is a SUBC. Workbase inheritance remains MNC-driven.`,
        );
        return;
      }

      // 3. DERIVE MNC WORKBASES FROM UPDATED LM CLIENTS
      const inheritedWorkbases =
        deriveInheritedWorkbasesFromMncClients(afterClients);

      logger.log(
        `onServiceProviderUpdated -- derived ${inheritedWorkbases.length} inherited workbases for MNC SP [${spId}].`,
        inheritedWorkbases,
      );

      // 4. LOAD ALL SERVICE PROVIDERS
      const serviceProvidersSnap = await db
        .collection("serviceProviders")
        .get();

      const allServiceProviders = serviceProvidersSnap.docs.map((doc) => ({
        id: doc.id,
        ...(doc.data() || {}),
      }));

      // 5. BUILD FULL MNC SPHERE USING EXISTING TREE LOGIC
      const allowedSpIds = collectMngTreeServiceProviderIds(
        spId,
        allServiceProviders,
        new Set(),
      );

      const subcSpIds = allowedSpIds.filter((id) => id !== spId);

      logger.log(
        `onServiceProviderUpdated -- found ${subcSpIds.length} SUBC SPs under MNC [${spId}].`,
        subcSpIds,
      );

      logger.log(
        `onServiceProviderUpdated -- allowed SP sphere for MNC [${spId}] has ${allowedSpIds.length} SPs.`,
        allowedSpIds,
      );

      // 6. FIND AFFECTED USERS IN MNC SPHERE
      const affectedUserDocs = await findAffectedUsersInMncSphere(allowedSpIds);

      if (affectedUserDocs.length === 0) {
        logger.log(
          `onServiceProviderUpdated -- SKIP: no users found in MNC sphere for SP [${spId}].`,
        );
        return;
      }

      logger.log(
        `onServiceProviderUpdated -- found ${affectedUserDocs.length} users in MNC sphere for SP [${spId}].`,
      );

      // 7. UPDATE INHERITED WORKBASES FOR MNG / SPV / FWR
      const updatedUsersCount = await updateInheritedUserWorkbases(
        affectedUserDocs,
        inheritedWorkbases,
      );

      logger.log(
        `SUCCESS: onServiceProviderUpdated updated ${updatedUsersCount} users for MNC SP [${spId}].`,
      );
    } catch (error) {
      logger.error(`onServiceProviderUpdated ERROR for SP [${spId}]`, error);
      throw error;
    }
  },
);

/* =====================================================
   CREATING A PREMISE - CALLABLE
   ===================================================== */

const buildPremiseFailureResult = (code, message, premiseId = "NAv") => ({
  success: false,
  code: code || "UNKNOWN_ERROR",
  message: message || "Unknown error",
  premiseId,
});

const buildPremiseSuccessResult = (
  premiseId,
  message = "Premise created successfully",
  extra = {},
) => ({
  success: true,
  code: "SUCCESS",
  message,
  premiseId: premiseId || "NAv",
  ...extra,
});

/* ------------------------------------------------
   NORMALIZERS
   ------------------------------------------------ */

function normalizePremiseText(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

/* ------------------------------------------------
   REQUIRED FIELD CHECK
   ------------------------------------------------ */

function hasRequiredPremiseFields(premise = {}) {
  return !!(
    premise?.id &&
    premise?.erfId &&
    premise?.erfNo &&
    premise?.address?.strNo &&
    premise?.address?.strName &&
    premise?.address?.strType &&
    premise?.propertyType?.type &&
    premise?.parents?.lmPcode &&
    premise?.parents?.wardPcode
  );
}

/* ------------------------------------------------
   DUPLICATE MATCH (FINAL RULE)
   ------------------------------------------------ */

function premisesMatchAsDuplicate(a = {}, b = {}) {
  return (
    normalizePremiseText(a?.erfId) === normalizePremiseText(b?.erfId) &&
    normalizePremiseText(a?.erfNo) === normalizePremiseText(b?.erfNo) &&
    normalizePremiseText(a?.address?.strNo) ===
      normalizePremiseText(b?.address?.strNo) &&
    normalizePremiseText(a?.address?.strName) ===
      normalizePremiseText(b?.address?.strName) &&
    normalizePremiseText(a?.address?.strType) ===
      normalizePremiseText(b?.address?.strType) &&
    normalizePremiseText(a?.propertyType?.type) ===
      normalizePremiseText(b?.propertyType?.type) &&
    normalizePremiseText(a?.propertyType?.name) ===
      normalizePremiseText(b?.propertyType?.name) &&
    normalizePremiseText(a?.propertyType?.unitNo) ===
      normalizePremiseText(b?.propertyType?.unitNo) &&
    normalizePremiseText(a?.parents?.lmPcode) ===
      normalizePremiseText(b?.parents?.lmPcode) &&
    normalizePremiseText(a?.parents?.wardPcode) ===
      normalizePremiseText(b?.parents?.wardPcode)
  );
}

/* =====================================================
   CALLABLE
   ===================================================== */

export const onPremiseCreateCallable = onCall(async (request) => {
  const startedAtMs = Date.now();

  const logTime = (label, extra = {}) => {
    const elapsedSeconds = ((Date.now() - startedAtMs) / 1000).toFixed(2);

    logger.info(`⏱️ onPremiseCreateCallable -- ${label}`, {
      elapsedSeconds,
      ...extra,
    });
  };

  try {
    logTime("START");

    const caller = request?.auth || null;
    const data = request?.data || {};
    let hasMdBgoContext = Object.prototype.hasOwnProperty.call(data, "mdBgoContext");
    let mdBgoContext = data?.mdBgoContext || null;

    const premiseId = data?.id || "NAv";
    const hasTargetedBatchContext = Object.prototype.hasOwnProperty.call(
      data,
      "targetedBatchContext",
    );
    const targetedBatchRoute = classifyTargetedBatchPremiseRoute({
      hasTargetedBatchContext,
      targetedBatchContext: data?.targetedBatchContext,
    });
    const isTargetedBatchPremise =
      targetedBatchRoute.selectedBranch === "TARGETED_BATCH";

    logger.info("onPremiseCreateCallable --start", {
      premiseId,
      erfId: data?.erfId || "NAv",
      erfNo: data?.erfNo || "NAv",
      propertyType: data?.propertyType?.type || "NAv",
    });

    logTime("request parsed", { premiseId });

    /* ------------------------------------------------
       1. AUTH GUARD
       ------------------------------------------------ */
    if (!caller) {
      logTime("FAILED auth guard", { premiseId });
      throw new HttpsError("unauthenticated", "Authentication required");
    }

    logTime("auth guard passed", { premiseId, uid: caller.uid });

    logger.info("onPremiseCreateCallable -- branch selected", {
      hasTargetedBatchContext:
        targetedBatchRoute.hasTargetedBatchContext,
      sourceModule: targetedBatchRoute.sourceModule,
      tbId: targetedBatchRoute.tbId,
      rowId: targetedBatchRoute.rowId,
      salesDocId: targetedBatchRoute.salesDocId,
      erfId: targetedBatchRoute.erfId,
      selectedBranch: targetedBatchRoute.selectedBranch,
    });

    if (targetedBatchRoute.selectedBranch === "REJECTED_CONTEXT") {
      logTime("REJECTED targeted batch context", {
        premiseId,
        missing: targetedBatchRoute.missing,
      });

      return buildPremiseFailureResult(
        targetedBatchRoute.code,
        "Targeted Batch context is invalid or incomplete",
      );
    }

    /* ------------------------------------------------
       2. BASIC VALIDATION
       ------------------------------------------------ */
    if (!hasRequiredPremiseFields(data)) {
      logTime("FAILED validation", { premiseId });

      return buildPremiseFailureResult(
        "INVALID_PREMISE_PAYLOAD",
        "Required premise fields are missing",
      );
    }

    logTime("validation passed", { premiseId });

    const premiseRef = db.collection("premises").doc(premiseId);

    const idCheckStartedAtMs = Date.now();
    const premiseSnap = await premiseRef.get();

    if (!hasMdBgoContext && !isTargetedBatchPremise) {
      mdBgoContext = await resolveMdBgoPremiseContext({ db,
        premisePayload: premiseSnap.exists ? { ...premiseSnap.data(), id: premiseId } : data,
        actorUid: caller.uid, authToken: caller.token || {},
      });
      hasMdBgoContext = Boolean(mdBgoContext);
    }

    logger.info("⏱️ onPremiseCreateCallable -- premise id check", {
      premiseId,
      elapsedSeconds: ((Date.now() - idCheckStartedAtMs) / 1000).toFixed(2),
      totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
      exists: premiseSnap.exists,
    });

    /* ------------------------------------------------
       3. IDEMPOTENCY (BY ID)
       ------------------------------------------------ */
    if (premiseSnap.exists && !isTargetedBatchPremise && !hasMdBgoContext) {
      logTime("already exists", { premiseId });

      return buildPremiseSuccessResult(
        premiseId,
        "Premise already exists and is treated as successful",
      );
    }

    /* ------------------------------------------------
       4. DUPLICATE GUARD (FINAL RULE)
       ------------------------------------------------ */
    if (!premiseSnap.exists) {
      const duplicateQueryStartedAtMs = Date.now();

      const possibleDuplicateSnap = await db
        .collection("premises")
        .where("erfId", "==", data.erfId)
        .where("parents.lmPcode", "==", data.parents.lmPcode)
        .where("parents.wardPcode", "==", data.parents.wardPcode)
        .get();

      logger.info("⏱️ onPremiseCreateCallable -- duplicate query", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - duplicateQueryStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        candidateCount: possibleDuplicateSnap.size,
      });

      const duplicateMatchStartedAtMs = Date.now();

      const existingDuplicateDoc = possibleDuplicateSnap.docs.find((doc) => {
        const existingPremise = doc.data() || {};
        return premisesMatchAsDuplicate(existingPremise, data);
      });

      logger.info("⏱️ onPremiseCreateCallable -- duplicate comparison", {
        premiseId,
        elapsedSeconds: (
          (Date.now() - duplicateMatchStartedAtMs) /
          1000
        ).toFixed(2),
        totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
        duplicateFound: Boolean(existingDuplicateDoc),
        existingPremiseId: existingDuplicateDoc?.id || "NAv",
      });

      if (existingDuplicateDoc) {
        logger.warn("onPremiseCreateCallable --duplicate blocked", {
          premiseId,
          existingPremiseId: existingDuplicateDoc.id,
          erfId: data?.erfId || "NAv",
          erfNo: data?.erfNo || "NAv",
        });

        logTime("DUPLICATE END", {
          premiseId,
          existingPremiseId: existingDuplicateDoc.id,
        });

        return buildPremiseFailureResult(
          "DUPLICATE_PREMISE",
          "A premise with the same ERF, address and property type already exists",
          existingDuplicateDoc.id,
        );
      }
    }

    /* ------------------------------------------------
       5. NORMALIZE PAYLOAD
       ------------------------------------------------ */
    const normalizeStartedAtMs = Date.now();

    const now = new Date().toISOString();

    const safePayload = JSON.parse(
      JSON.stringify(data, (key, value) =>
        value === undefined ? null : value,
      ),
    );

    delete safePayload.metadata;
    delete safePayload.mdBgoContext;

    // TB-R067 (1.3.73) 6: the premise this row is being moved off, when the worker is putting a wrong join
    // right. It travels beside the premise and is never written onto one.
    const targetedBatchReplacesPremiseId = String(
      safePayload?.targetedBatchReplacesPremiseId || "",
    ).trim();
    delete safePayload.targetedBatchReplacesPremiseId;

    const actorName =
      caller.token?.name ||
      caller.token?.email ||
      caller.displayName ||
      caller.uid ||
      "SYSTEM";

    const finalPayload = {
      ...safePayload,
      metadata: {
        createdAt: now,
        createdByUid: caller.uid,
        createdByUser: actorName,
        updatedAt: now,
        updatedByUid: caller.uid,
        updatedByUser: actorName,
      },
      noAccessTrnIds: Array.isArray(safePayload?.noAccessTrnIds)
        ? safePayload.noAccessTrnIds
        : [],
    };

    if (!isTargetedBatchPremise) {
      const sourceVersion = computePremiseDigest(finalPayload);
      finalPayload.qa = {
        status: "QA_PENDING", reviewId: null, sourceVersion,
        reasonCode: null, reasonLabel: null, comment: null,
        reviewedAt: null, reviewedByUid: null, reviewedByUser: null,
        resubmissionCount: 0, lastSubmittedAt: now,
        lastSubmittedByUid: caller.uid, lastSubmittedByUser: actorName, ruleVersion: 1,
      };
    }

    logger.info("⏱️ onPremiseCreateCallable -- payload normalized", {
      premiseId,
      elapsedSeconds: ((Date.now() - normalizeStartedAtMs) / 1000).toFixed(2),
      totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
      mediaCount: Array.isArray(finalPayload?.media)
        ? finalPayload.media.length
        : 0,
      noAccessTrnIdsCount: Array.isArray(finalPayload?.noAccessTrnIds)
        ? finalPayload.noAccessTrnIds.length
        : 0,
    });

    /* ------------------------------------------------
       6. CREATE PREMISE
       ------------------------------------------------ */
    const firestoreSetStartedAtMs = Date.now();
    let targetedBatchLink = null;

    if (hasMdBgoContext) {
      const historyRef = premiseRef.collection("qaHistory").doc(`SUBMIT_${premiseId}`);
      targetedBatchLink = await createOrLinkMdBgoPremise({
        db,
        premiseRef,
        premisePayload: premiseSnap.exists ? premiseSnap.data() : finalPayload,
        mdBgoContext,
        historyRef,
        actorUid: caller.uid,
        actorName,
        authToken: caller.token || {},
      });
    } else if (isTargetedBatchPremise) {
      targetedBatchLink = await createOrLinkTargetedBatchPremise({
        db,
        premiseRef,
        premisePayload: finalPayload,
        actorUid: caller.uid,
        actorName,
        authToken: caller.token || {},
        replacesPremiseId: targetedBatchReplacesPremiseId,
      });
    } else {
      const sourceVersion = finalPayload.qa.sourceVersion;
      const historyRef = premiseRef.collection("qaHistory").doc(`SUBMIT_${premiseId}`);
      const batch = db.batch();
      batch.set(premiseRef, finalPayload);
      batch.create(historyRef, {
        eventId: `SUBMIT_${premiseId}`, premiseId, action: "PREMISE_SUBMITTED",
        previousStatus: null, newStatus: "QA_PENDING", sourceVersion,
        reasonCode: null, reasonLabel: null, comment: null,
        actorUid: caller.uid, actorName, actorRole: "FWR", timestamp: now,
        requestId: premiseId, lmPcode: finalPayload.parents?.lmPcode || null,
        wardPcode: finalPayload.parents?.wardPcode || null,
      });
      await batch.commit();
    }

    logger.info("⏱️ onPremiseCreateCallable -- premise set complete", {
      premiseId,
      elapsedSeconds: ((Date.now() - firestoreSetStartedAtMs) / 1000).toFixed(
        2,
      ),
      totalElapsedSeconds: ((Date.now() - startedAtMs) / 1000).toFixed(2),
      targetedBatchLinked: Boolean(targetedBatchLink?.linked),
      alreadyLinked: Boolean(targetedBatchLink?.alreadyLinked),
    });

    logger.info("onPremiseCreateCallable --created", {
      premiseId,
      erfId: finalPayload?.erfId || "NAv",
      erfNo: finalPayload?.erfNo || "NAv",
      targetedBatchLink,
    });

    logTime("SUCCESS END", { premiseId });

    return buildPremiseSuccessResult(
      premiseId,
      hasMdBgoContext
        ? targetedBatchLink?.alreadyLinked
          ? "Premise and MD BGO row linkage already exist"
          : "Premise created and linked to the MD BGO row"
        : targetedBatchLink?.alreadyLinked
          ? "Premise and Targeted Batch linkage already exist"
          : "Premise created successfully",
      targetedBatchLink
        ? hasMdBgoContext
          ? { mdBgoLink: targetedBatchLink }
          : { targetedBatchLink }
        : {},
    );
  } catch (error) {
    logTime("ERROR END", {
      message: error?.message || String(error),
    });

    logger.error("onPremiseCreateCallable --error", {
      message: error?.message || String(error),
      stack: error?.stack || "NAv",
    });

    return buildPremiseFailureResult(
      error?.irepsCode || "UNKNOWN_ERROR",
      error?.message || "Failed to create premise",
    );
  }
});

export const onMeterInstallationCallable = onCall(async (request) => {
  const fieldActor = await requireActiveRoles(db, request.auth?.uid, ["FWR", "SPV", "MNG", "ADM", "SPU"]);
  try {
    const db = getFirestore();
    const data = request?.data || {};
    const caller = request.auth;

    if (!caller) {
      throw new HttpsError("unauthenticated", "User must be signed in.");
    }

    const trnId = data?.id || "NAv";
    const meterType = data?.meterType || "NAv";
    const accessData = data?.accessData || {};
    const hasAccess = accessData?.access?.hasAccess || "no";
    const astPayload = data?.ast || null;

    const meterNoRaw = astPayload?.astData?.astNo || "";
    let meterNoNormalized = "";
    try {
      meterNoNormalized = normalizeMeterNo(meterNoRaw);
    } catch {
      if (hasAccess === "yes") {
        return {
          success: false,
          code: "INVALID_METER_NUMBER",
          message: "Meter number must contain a non-whitespace value",
          trnId,
          astId: "NAv",
        };
      }
    }

    const validationError = validateMeterCreationPayload({
      data,
      expectedTrnType: "METER_INSTALLATION",
      expectedTrnPrefix: "TRN_MINST_",
      allowedStatuses: [],
    });
    if (validationError) return validationError;

    const premiseId = accessData?.premise?.id || "NAv";

    if (!premiseId || premiseId === "NAv") {
      return {
        success: false,
        code: "INVALID_PREMISE_ID",
        message:
          "A valid saved premise id is required before meter installation can be submitted",
      };
    }

    const premiseRef = db.collection("premises").doc(premiseId);
    const premiseSnap = await premiseRef.get();

    if (!premiseSnap.exists) {
      return {
        success: false,
        code: "PREMISE_NOT_FOUND",
        message: "Parent premise does not exist in premises collection",
      };
    }

    // Targeted Batch rules TB-R059 (1.3.60): a meter in another team's allocated batch is refused here too,
    // before the installation transaction writes anything. Rules TB-R062 (1.3.65): so is any meter number
    // installed on an ERF that belongs to another team's allocated batch, unless it is reported as
    // illegally connected, and that use is recorded with the work.
    const batchWorkCheck = await checkBatchWork({
      db,
      meterNo: meterNoNormalized || data?.targetedBatchContext?.salesDocId || "",
      uid: caller.uid,
      erfId: accessData?.erfId || "",
      premiseId,
      anomaly: data,
      log: logger,
    });

    if (!batchWorkCheck.allowed) {
      return {
        success: false,
        code: batchWorkCheck.code,
        message: batchWorkCheck.message,
        trnId,
        astId: "NAv",
      };
    }

    const trnRef = db.collection("trns").doc(trnId);

    if (hasAccess === "yes") {
      const existingAstSnap = await db
        .collection("asts")
        .where("master.id", "==", meterNoNormalized)
        .limit(1)
        .get();

      if (
        !existingAstSnap.empty &&
        existingAstSnap.docs[0].id !== trnId
      ) {
        return {
          success: false,
          code: "DUPLICATE_METER",
          message: "Meter already exists in AST collection",
          trnId,
          astId: existingAstSnap.docs[0].id,
        };
      }
    }

    const now = new Date().toISOString();

    const safePayload = JSON.parse(
      JSON.stringify(data, (key, value) =>
        value === undefined ? null : value,
      ),
    );

    delete safePayload.metadata;

    // GMR-R038 (1.6.0): an installation on a premise that belongs to a batch carries that batch, the
    // same as a discovery. What the worker sent still wins; this only fills the gap.
    if (!safePayload.targetedBatchContext) {
      const recognised = recognisedBatchContext({
        decision: batchWorkCheck,
        erfId: data?.accessData?.erfId || "",
        premiseId,
      });

      if (recognised) safePayload.targetedBatchContext = recognised;
    }

    const actorName =
      caller.token?.name ||
      caller.token?.email ||
      caller.displayName ||
      caller.uid ||
      "SYSTEM";

    // Use the same device/server metadata contract as Discovery and lifecycle work.
    // An offline visit keeps its capture time when it eventually reaches the server.
    const metadata = buildRegistrationMetadata({
      phoneMetadata: data.metadata,
      actorUid: caller.uid,
      actorName,
      nowIso: now,
    });
    stampFieldSubmission(safePayload, fieldActor, { uid: caller.uid, name: actorName, at: now });

    // No Access rules NA-R001 (1.0.0): one shape, whichever form sent it. Meter Installation
    // used to write accessData.access.reason alone, Meter Discovery the same, and the five
    // lifecycle forms a reasonSelect beside it — so the same field reached `trns` three ways.
    // The server settles it here, as it does on Meter Discovery.
    const finalAccessData =
      hasAccess === "no"
        ? normalizeNoAccessAccessData(safePayload?.accessData, {
            actor: { uid: caller.uid, name: actorName },
            metadata: data.metadata,
          })
        : safePayload?.accessData || {};

    if (hasAccess === "no") {
      // TR-R003: the same door Meter Discovery uses. This branch wrote `ast: null`, so a no
      // access installation carried no position at all - and root `location`, if the phone had
      // sent one, went straight through in the spread below.
      const positioned = applyTrnRootShape(
        await completeNoAccessFromAuthorities(
          { ...safePayload, accessData: finalAccessData },
          { actorUid: caller.uid },
        ),
      );

      await db.runTransaction(async (tx) => {
        const previous = await tx.get(trnRef);
        if (previous.exists) {
          if (!await acceptedSubmission(tx, db, trnId, previous.data(), data, caller.uid)) throw new HttpsError("failed-precondition", "Existing submission could not be verified; retain the queued capture for recovery.");
          return;
        }
        const premiseRef = db.doc(`premises/${finalAccessData.premise.id}`);
        const premiseSnapshot = await tx.get(premiseRef);
        tx.create(trnRef, stripToDeclaredRoot({ ...positioned, meterType: "NA", metadata }, { actor: { uid: caller.uid, name: actorName } }));
        tx.update(premiseRef, { noAccessTrnIds: FieldValue.arrayUnion(trnId), ...noAccessPremiseMetadata(metadata, premiseSnapshot.data()?.metadata) });
      });

      return {
        success: true,
        code: "NO_ACCESS_RECORDED",
        message: "No access installation TRN recorded successfully",
        trnId,
        astId: "NAv",
      };
    }

    const finalMeterStatus = {
      state: "FIELD",
      id: finalAccessData?.parents?.lmPcode || "NAv",
      detail: finalAccessData?.parents?.lmPcode || "NAv",
    };

    const creationData = normalizeCreationReadings({
      data: safePayload,
      trnId,
      now,
    });

    const finalAstPayload = {
      ...creationData.ast,
      astData: {
        ...(creationData.ast?.astData || {}),
        astId: trnId,
      },
    };

    // MN-R001 section 6.1: an installation that completes a replacement names
    // the removal it follows. The server reads that removal and takes the meter
    // it replaces from it. When the removal does not bear the replacement out,
    // the installation is kept as an ordinary new installation and the reason is
    // logged; the worker's installation is never refused for it.
    const replacement = await resolveReplacementOrigin({
      db,
      origin: safePayload?.origin,
      premiseId: data?.accessData?.premise?.id,
    });
    const replacementOrigin = replacement.origin;
    if (!replacementOrigin && replacement.reason !== "NOT_A_REPLACEMENT") {
      logger.warn("onMeterInstallationCallable --not treated as a replacement", {
        trnId,
        removalTrnId: safePayload?.origin?.parentTrnId || "NAv",
        reason: replacement.reason,
      });
    }

    const trnDoc = {
      ...safePayload,
      accessData: finalAccessData,
      ast: finalAstPayload,
      meterType,
      metadata,
      origin: replacementOrigin || {
        channel: "FIELD",
        source: "NEW_INSTALLATION",
      },
    };

    const serviceProvider = safePayload?.serviceProvider || {
      id: "NAv",
      name: "NAv",
    };

    const astDoc = {
      accessData: finalAccessData,
      ast: finalAstPayload,
      // asts.md 10.1: zero is a fact, absent is a defect.
      counts: newMeterCounts(),
      ...(creationData.mreadings.length
        ? { mreadings: creationData.mreadings }
        : {}),
      ...(creationData.treadings.length
        ? { treadings: creationData.treadings }
        : {}),

      // The visibility is derived inside the transaction, where the meter master has been read.
      master: {
        id: meterNoNormalized,
      },

      media: safePayload?.media || [],
      metadata,
      meterType,
      trnId,
      status: finalMeterStatus,
      serviceProvider,
      ...(replacementOrigin
        ? {
            replaces: {
              astId: replacementOrigin.replacesAstId,
              meterNo: replacementOrigin.replacesMeterNo,
              removalTrnId: replacementOrigin.parentTrnId,
            },
          }
        : {}),
    };

    // TR-R001: the agreed root on the installation path too. This branch builds its own
    // document rather than passing finalPayload through, so a fix to the other one does not
    // reach it - the same trap that left Meter Installation writing `ast: null` earlier today.
    applyTrnRootShape(trnDoc);

    const astRef = db.collection("asts").doc(trnId);
    const masterRef = db.collection("meter_master").doc(meterNoNormalized);

    const erfId = finalAccessData?.erfId || "NAv";
    const erfRef =
      erfId && erfId !== "NAv" ? db.collection("ireps_erfs").doc(erfId) : null;

    const serviceMeterBucket = getServiceBucketFromMeterType({
      meterType,
      trnId,
    });

    if (!serviceMeterBucket) {
      return {
        success: false,
        code: "INVALID_SERVICE_BUCKET",
        message:
          "Could not resolve premise service bucket for meter installation",
        trnId,
        astId: "NAv",
      };
    }

    const nextServiceItem = {
      trnId,
      status: finalMeterStatus.state,
      updatedAt: now,
    };

    const transactionResult = await db.runTransaction(async (tx) => {
      const [liveTrnSnap, liveAstSnap, liveMasterSnap, livePremiseSnap] =
        await Promise.all([
          tx.get(trnRef),
          tx.get(astRef),
          tx.get(masterRef),
          tx.get(premiseRef),
        ]);

      if (liveTrnSnap.exists) {
        if (!liveAstSnap.exists || !await acceptedSubmission(tx, db, trnId, liveTrnSnap.data(), data, caller.uid)) throw new HttpsError("failed-precondition", "Existing submission could not be verified; retain the queued capture for recovery.");
        return { alreadyExists: true };
      }

      if (!livePremiseSnap.exists) {
        throw new HttpsError(
          "failed-precondition",
          "Parent premise no longer exists",
        );
      }

      const masterBefore = liveMasterSnap.exists
        ? liveMasterSnap.data() || {}
        : null;
      const masterDecision = classifyOperationalAstChange({
        masterId: meterNoNormalized,
        existing: masterBefore,
        incomingAstId: trnId,
        incomingLmPcode: finalAccessData?.parents?.lmPcode,
        incomingMeterType: meterType,
        sourceWriter: "onMeterInstallationCallable",
      });

      if (
        masterDecision.classification ===
        METER_MASTER_CLASSIFICATIONS.CONFLICT
      ) {
        throw new MeterMasterConflictError(masterDecision.conflict);
      }

      const masterOperationTimestamp = Timestamp.now();
      const canonicalFieldOnlyMaster =
        masterDecision.classification ===
        METER_MASTER_CLASSIFICATIONS.CREATE_FIELD_ONLY
          ? buildCanonicalFieldOnlyMeterMaster({
              lmPcode: finalAccessData?.parents?.lmPcode,
              meterNoRaw,
              meterType,
              astId: trnId,
              actorUid: caller.uid,
              actorUser: actorName,
              operationTimestamp: masterOperationTimestamp,
            })
          : null;

      // MV-R001, and RG-R001 1.1.0 section 2: visibility is derived from the meter master's two links,
      // never assumed. Installation used to stamp every meter VISIBLE, so a meter Sales had never
      // heard of read as matched (owner, 2026-09-28).
      const nextMasterData =
        canonicalFieldOnlyMaster || {
          ...(masterBefore || {}),
          refs: {
            ...(masterBefore?.refs || {}),
            asts: { ...(masterBefore?.refs?.asts || {}), id: trnId },
          },
        };
      const visibility = deriveMasterVisibility(nextMasterData);

      if (canonicalFieldOnlyMaster) {
        tx.create(masterRef, canonicalFieldOnlyMaster);
      } else if (
        masterDecision.classification ===
        METER_MASTER_CLASSIFICATIONS.UPDATE_AST_LINK
      ) {
        tx.update(
          masterRef,
          buildOperationalAstUpdate({
            astId: trnId,
            actorUid: caller.uid,
            actorUser: actorName,
            operationTimestamp: masterOperationTimestamp,
          }),
        );
      }

      if (liveAstSnap.exists && liveAstSnap.id !== trnId) {
        throw new HttpsError(
          "already-exists",
          "Meter already exists in AST collection",
        );
      }

      const premiseServices = livePremiseSnap.data()?.services || {};
      const currentServiceItems = Array.isArray(
        premiseServices?.[serviceMeterBucket],
      )
        ? premiseServices[serviceMeterBucket]
        : [];
      const nextServiceItems = currentServiceItems
        .map(normalizePremiseServiceSnapshotItem)
        .filter((item) => item?.trnId && item.trnId !== "NAv");
      const existingServiceIndex = nextServiceItems.findIndex(
        (item) => item.trnId === trnId,
      );

      if (existingServiceIndex >= 0) {
        nextServiceItems[existingServiceIndex] = {
          ...nextServiceItems[existingServiceIndex],
          ...nextServiceItem,
        };
      } else {
        nextServiceItems.push(nextServiceItem);
      }

      tx.create(trnRef, trnDoc);
      tx.create(astRef, {
        ...astDoc,
        master: { id: meterNoNormalized, visibility },
      });
      tx.update(premiseRef, {
        [`services.${serviceMeterBucket}`]: nextServiceItems,
        "metadata.updatedAt": now,
        "metadata.updatedByUid": metadata.updatedByUid,
        "metadata.updatedByUser": metadata.updatedByUser,
      });

      if (erfRef) {
        tx.update(erfRef, {
          "metadata.updatedAt": now,
          "metadata.updatedByUid": metadata.updatedByUid,
          "metadata.updatedByUser": metadata.updatedByUser,
        });
      }

      return { alreadyExists: false };
    });

    if (transactionResult?.alreadyExists) {
      return {
        success: true,
        code: "TRN_ALREADY_EXISTS",
        message: "TRN already exists and is treated as successful",
        trnId,
        astId: trnId,
      };
    }

    // Targeted Batch rules TB-R062 (1.3.65): the illegally-connected gate was used on another team's ERF,
    // and the installation went through. One document per use, recorded after the work is written.
    await recordErfOverride({
      db,
      decision: batchWorkCheck,
      trnId,
      trnType: accessData?.trnType || "METER_INSTALLATION",
      now,
      log: logger,
    });

    // Targeted Batch rules TB-R063 (1.3.66): a meter installed at an ERF where a different Sales meter was
    // expected replaces that meter, so it reads Completed and its batch row closes. Never fails the
    // submission: the installation is already written.
    await recordDifferentMeterAtErf({
      db,
      Timestamp,
      FieldValue,
      meterNo: meterNoNormalized,
      erfId: accessData?.erfId || "",
      premiseId,
      trnId,
      trnType: accessData?.trnType || "METER_INSTALLATION",
      astId: trnId,
      uid: caller.uid,
      foundAt: now,
      targetedBatchContext: data?.targetedBatchContext || null,
      log: logger,
    });

    // Targeted Batch rule TB-R066 (1.3.71): the meter this one replaces may be
    // on a batch row. The row and the Sales record's field work now point at
    // the new meter, so My Work Orders opens what is actually there and shows
    // the number found under the number the batch was sent for. Never fails
    // the submission: the installation is already written.
    if (replacementOrigin?.replacesAstId) {
      await recordReplacedMeter({
        db,
        replacedAstId: replacementOrigin.replacesAstId,
        replacedMeterNo: replacementOrigin.replacesMeterNo || "",
        newAstId: trnId,
        newMeterNo: meterNoNormalized,
        installationTrnId: trnId,
        at: now,
        log: logger,
      });
    }

    // The finding that called for the replacement now has its installation.
    // Never fails the installation: it is saved, and a link that cannot be made
    // is logged for the office.
    if (replacementOrigin?.parentTrnId) {
      try {
        await linkReplacementInstallation({
          db,
          removalTrnId: replacementOrigin.parentTrnId,
          installationTrnId: trnId,
        });
      } catch (linkError) {
        logger.error("onMeterInstallationCallable --replacement not linked", {
          trnId,
          removalTrnId: replacementOrigin.parentTrnId,
          message: linkError?.message || String(linkError),
        });
      }
    }

    return {
      success: true,
      code: "METER_INSTALLATION_CREATED",
      message: "Meter installation created successfully",
      trnId,
      astId: trnId,
      meterNo: meterNoNormalized,
    };
  } catch (error) {
    console.error("onMeterInstallationCallable --error", {
      message: error?.message || String(error),
      stack: error?.stack || "NAv",
    });

    if (error instanceof MeterMasterConflictError) {
      logger.warn("onMeterInstallationCallable --Meter Master conflict", {
        conflictCode: error.conflict.conflictCode,
        masterId: error.conflict.masterId,
        documentPath: error.conflict.documentPath,
        conflictingPaths: error.conflict.conflictingPaths,
        sourceWriter: error.conflict.sourceWriter,
        message: error.conflict.message,
      });
      return {
        success: false,
        code: error.conflict.conflictCode,
        message: error.conflict.message,
        trnId: "NAv",
        astId: "NAv",
      };
    }

    if (error instanceof HttpsError) {
      throw error;
    }

    // A REFUSAL IS NOT AN INTERNAL ERROR (owner, 3 Oct 2026: "any refusal must carry a proper
    // reason, and that reason must be shown to the user").
    //
    // Every refusal this callable raises - NO_ACCESS_ERF_REQUIRED, NO_ACCESS_PREMISE_REQUIRED,
    // NO_ACCESS_REASON_INVALID, NO_ACCESS_LOCATION_UNRESOLVED and the rest - was wrapped as
    // "internal" here, and two things followed. The code was destroyed, so the worker was shown
    // "Something went wrong" for a refusal the server had explained. And "internal" is not in
    // the phone's list of thrown refusals, so the item stayed PENDING and was **retried for
    // ever** - work the office had rejected, going round the queue until the phone was wiped.
    //
    // The Meter Discovery callable has carried the code through since 1.3.0. This one did not,
    // which is the same split that let Installation write `ast: null` while Discovery did not.
    if (error?.irepsCode || error?.conflict) {
      const refusal = error?.conflict || {};
      throw new HttpsError(
        "failed-precondition",
        refusal?.message || error?.message || "The work was refused.",
        {
          code: refusal?.conflictCode || refusal?.code || error.irepsCode,
          message: refusal?.message || error?.message || "The work was refused.",
        },
      );
    }

    throw new HttpsError(
      "internal",
      error?.message || "Failed to submit meter installation transaction",
    );
  }
});

export { onWardSourceCountsWritten, onErfWardCountsWritten, onPremiseWardCountsWritten, onMeterWardCountsWritten, onTrnWardCountsWritten, recoverWardCounts } from "./registry/wardCountTriggers.js";

export { onValidateTrnBgoStage1Callable } from './tcUploads/stage1Callable.js';

export { onPrepareTrnBgoSourceCallable, onPreviewTrnBgoEligibilityCallable, readTrnBgoSource } from "./tcUploads/stage2Callables.js";
