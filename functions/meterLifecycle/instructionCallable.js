import { onCall } from "../auth/operationalCallable.js";
import * as logger from "firebase-functions/logger";
import { getFirestore } from "firebase-admin/firestore";

import {
  ACTIVE_LCT_WORKFLOW_STATES,
  buildFailureResult,
  buildLifecycleInstructionTrnPayload,
  buildSuccessResult,
  buildTrnActiveLifecycle,
  getActorNameFromRequest,
  normalizeUpper,
  validateCreateLifecycleInstructionInput,
  validateIndividualLaneTargets,
  validateLifecycleInstructionAssignment,
  validateLifecycleInstructionEligibility,
} from "./helpers.js";
import { checkTargetsMayWork } from "./manageInstructionCallable.js";

export { validateIndividualLaneTargets };

// DR-R001 3.1: nothing is issued for a meter iREPS cannot account for.
import { checkMeterRegistration } from "./registrationGuard.js";

function readFirstString(...values) {
  for (const value of values) {
    const clean = String(value || "").trim();
    if (clean) return clean;
  }

  return "";
}

function extractRoleFromProfileOrToken({ profile = {}, token = {} }) {
  return normalizeUpper(
    readFirstString(
      token?.role,
      token?.userRole,
      token?.employmentRole,
      token?.employment_role,
      token?.irepsRole,
      profile?.role,
      profile?.userRole,
      profile?.employment?.role,
      profile?.employment?.position,
    ),
  );
}

function extractServiceProviderRelationship({ profile = {}, token = {} }) {
  return normalizeUpper(
    readFirstString(
      token?.serviceProviderRelationshipType,
      token?.relationshipType,
      token?.spRelationshipType,
      token?.employmentServiceProviderRelationshipType,
      profile?.employment?.serviceProvider?.relationshipType,
      profile?.employment?.serviceProvider?.clientRelationshipType,
      profile?.serviceProvider?.relationshipType,
    ),
  );
}

function extractServiceProviderClientType({ profile = {}, token = {} }) {
  return normalizeUpper(
    readFirstString(
      token?.serviceProviderClientType,
      token?.clientType,
      token?.spClientType,
      profile?.employment?.serviceProvider?.clientType,
      profile?.serviceProvider?.clientType,
    ),
  );
}

async function findActorProfile(db, uid) {
  const candidatePaths = [
    `users/${uid}`,
    `userProfiles/${uid}`,
    `profiles/${uid}`,
  ];

  for (const path of candidatePaths) {
    const snap = await db.doc(path).get();

    if (snap.exists) {
      return snap.data() || {};
    }
  }

  return {};
}

async function resolveCreateInstructionAuthority({ db, request }) {
  const uid = request?.auth?.uid;
  const token = request?.auth?.token || {};

  const profile = await findActorProfile(db, uid);

  const role = extractRoleFromProfileOrToken({
    profile,
    token,
  });

  const relationshipType = extractServiceProviderRelationship({
    profile,
    token,
  });

  const clientType = extractServiceProviderClientType({
    profile,
    token,
  });

  const isMnc =
    relationshipType === "MNC" ||
    clientType === "MNC" ||
    profile?.employment?.serviceProvider?.isMnc === true ||
    profile?.serviceProvider?.isMnc === true;

  // DR-R001 (1.1.0) section 4: only a Manager and a supervisor allocate or
  // issue work. The contractor's supervisors do this in the office all day, so
  // the supervisor is part of the rule and not an exception to it. A super
  // user and an administrator can see the work but do not send it out.
  const isMng = role === "MNG";
  const isSpv = role === "SPV";

  return {
    ok: isMng || isSpv,
    role: role || "UNKNOWN",
    relationshipType: relationshipType || "UNKNOWN",
    clientType: clientType || "UNKNOWN",
    isMnc,
  };
}

// DR-R001 section 4: office work in the individual lane goes to exactly one
// field worker. A team or a service provider is the bulk lane, which creates
// its work elsewhere.
// Re-exported above from ./helpers.js so existing callers keep the same import.

function buildUpdateMetadataPatch({ now, actorUid, actorName }) {
  return {
    "metadata.updatedAt": now,
    "metadata.updatedByUid": actorUid || "NAv",
    "metadata.updatedByUser": actorName || "NAv",
  };
}

function buildHistoryEvent({
  trnId,
  trnType,
  astId,
  event,
  workflowState,
  outcome = "NAv",
  actorUid,
  actorName,
  now,
  note = "",
}) {
  return {
    event,
    workflowState,
    outcome,
    trnId,
    trnType,
    astId,
    note,
    actor: {
      uid: actorUid || "NAv",
      name: actorName || "NAv",
    },
    metadata: {
      createdAt: now,
      createdByUid: actorUid || "NAv",
      createdByUser: actorName || "NAv",
      updatedAt: now,
      updatedByUid: actorUid || "NAv",
      updatedByUser: actorName || "NAv",
    },
  };
}

function buildNotificationRecord({
  trnId,
  trnType,
  workflowState,
  target,
  actorUid,
  actorName,
  now,
}) {
  const targetType = normalizeUpper(target?.type || "USER");
  const targetName = String(target?.name || target?.id || "NAv").trim();

  return {
    type: "MLCT_ISSUED",
    channelPreference: ["IN_APP", "EMAIL", "WHATSAPP"],

    recipient: {
      type: targetType || "USER",
      id: String(target?.id || "NAv").trim(),
      name: targetName || "NAv",
      email: String(target?.email || "").trim(),
      phone: String(target?.phone || "").trim(),
    },

    trn: {
      id: trnId,
      trnType,
      workflowState,
    },

    message: {
      title: "New lifecycle work issued",
      body:
        trnType === "METER_DISCONNECTION"
          ? "A meter disconnection work item has been assigned to you."
          : trnType === "METER_READING"
            ? "A meter reading work item has been assigned to you."
            : "A meter lifecycle work item has been assigned to you.",
    },

    delivery: {
      status: "PENDING",
      attempts: 0,
      lastAttemptAt: null,
      deliveredAt: null,
      error: "",
    },

    metadata: {
      createdAt: now,
      createdByUid: actorUid || "NAv",
      createdByUser: actorName || "NAv",
      updatedAt: now,
      updatedByUid: actorUid || "NAv",
      updatedByUser: actorName || "NAv",
    },
  };
}

export const onCreateMeterLifecycleInstructionCallable = onCall(
  async (request) => {
    try {
      const db = getFirestore();

      const data = request?.data || {};
      const authContext = request?.auth || null;

      logger.info("MLCT_INSTRUCTION_INCOMING_PAYLOAD", {
        trnId: data?.id || "NAv",
        trnType: data?.trnType || data?.accessData?.trnType || "NAv",
        mediaRequired: data?.assignment?.instruction?.mediaRequired === true,
        mediaIsArray: Array.isArray(data?.media),
        mediaCount: Array.isArray(data?.media) ? data.media.length : 0,
        mediaTags: Array.isArray(data?.media)
          ? data.media.map((item) => item?.tag || "NAv")
          : [],
        mediaUrls: Array.isArray(data?.media)
          ? data.media.map((item) => Boolean(item?.url))
          : [],
      });

      if (!authContext?.uid) {
        return buildFailureResult(
          "UNAUTHENTICATED",
          "Authentication is required",
        );
      }

      if (data?.origin?.trnBgo) return buildFailureResult("INVALID_BULK_ORIGIN", "Use the bulk creation workflow for bulk instructions.");
      const actorUid = authContext.uid;
      const actorName = getActorNameFromRequest(request);
      const now = new Date().toISOString();

      const authority = await resolveCreateInstructionAuthority({
        db,
        request,
      });

      if (!authority.ok) {
        return buildFailureResult(
          "UNAUTHORIZED_LCT_ORIGINATOR",
          "Only a Manager or a supervisor can issue this work",
          {
            actorRole: authority.role,
            actorRelationshipType: authority.relationshipType,
            actorClientType: authority.clientType,
          },
        );
      }

      const inputCheck = validateCreateLifecycleInstructionInput(data);

      if (!inputCheck.ok) {
        return buildFailureResult(inputCheck.code, inputCheck.message);
      }

      const { trnId, trnType, astId, premiseId } = inputCheck;

      logger.info("onCreateMeterLifecycleInstructionCallable -- START", {
        trnId,
        trnType,
        astId,
        premiseId,
        actorUid,
        actorRole: authority.role,
      });

      // An attached instruction image says what the work is just as words do
      // (DR-R001 3.4), so the check has to know whether one came with it.
      const instructionMediaAttached =
        Array.isArray(data?.media) &&
        data.media.some((item) => item?.tag === "instructionMedia");

      // `DR-R001` 5: the launch button creates a transaction with nobody on
      // it. A worker's name arrives later, on the ITO page, which allocates.
      // Both arrive here - with targets it is created and issued in one act,
      // which is how the Waiting view's "allocate from here" will work too.
      const allocating =
        Array.isArray(data?.assignment?.targets) && data.assignment.targets.length > 0;

      const assignmentCheck = validateLifecycleInstructionAssignment(
        data?.assignment || {},
        trnType,
        { hasInstructionMedia: instructionMediaAttached, allocating },
      );

      if (!assignmentCheck.ok) {
        return buildFailureResult(
          assignmentCheck.code,
          assignmentCheck.message,
          {
            trnId,
            trnType,
            astId,
          },
        );
      }

      const individualTargetCheck = allocating
        ? validateIndividualLaneTargets(data?.assignment || {})
        : { ok: true };

      if (!individualTargetCheck.ok) {
        return buildFailureResult(
          individualTargetCheck.code,
          individualTargetCheck.message,
          {
            trnId,
            trnType,
            astId,
          },
        );
      }

      if (allocating) {
        const lmPcode = String(
          data?.accessData?.parents?.lmPcode || data?.parents?.lmPcode || "",
        ).trim();

        const mayWork = await checkTargetsMayWork({
          db,
          targets: data?.assignment?.targets || [],
          lmPcodes: lmPcode ? [lmPcode] : [],
        });

        if (!mayWork.ok) {
          return buildFailureResult(mayWork.code, mayWork.message, {
            trnId,
            trnType,
            astId,
          });
        }
      }

      const instructionMediaRequired =
        data?.assignment?.instruction?.mediaRequired === true;

      const hasInstructionMedia =
        Array.isArray(data?.media) &&
        data.media.some(
          (item) =>
            item?.tag === "instructionMedia" &&
            Boolean(String(item?.url || "").trim()),
        );

      if (instructionMediaRequired && !hasInstructionMedia) {
        return buildFailureResult(
          "INSTRUCTION_MEDIA_REQUIRED",
          "Instruction media is required when assignment.instruction.mediaRequired is true",
          {
            trnId,
            trnType,
            astId,
          },
        );
      }

      // DR-R001 3.1: the meter and the registration that created it must both
      // be there and point at each other. The screen checks this before it
      // opens; this is the same check, so the screen cannot be gone round.
      const registrationCheck = await checkMeterRegistration({ db, astId });

      if (!registrationCheck.ok) {
        return buildFailureResult(
          registrationCheck.code,
          registrationCheck.message,
          {
            trnId,
            trnType,
            astId,
            checks: registrationCheck.checks,
          },
        );
      }

      const trnRef = db.collection("trns").doc(trnId);
      const astRef = db.collection("asts").doc(astId);
      const premiseRef = db.collection("premises").doc(premiseId);

      let responsePayload = null;

      await db.runTransaction(async (tx) => {
        const currentRegistration = await checkMeterRegistration({ db, astId, reader: tx });
        if (!currentRegistration.ok) { responsePayload = buildFailureResult(currentRegistration.code, currentRegistration.message); return; }
        const trnSnap = await tx.get(trnRef);
        const astSnap = await tx.get(astRef);
        const premiseSnap = await tx.get(premiseRef);

        const activeInstructionQuery = db
          .collection("trns")
          .where("ast.astData.astId", "==", astId)
          .where("accessData.trnType", "==", trnType)
          .where("workflow.state", "in", ACTIVE_LCT_WORKFLOW_STATES)
          .limit(1);

        const activeInstructionSnap = await tx.get(activeInstructionQuery);

        if (trnSnap.exists) {
          responsePayload = buildFailureResult(
            "TRN_ALREADY_EXISTS",
            "A TRN with this id already exists",
            {
              trnId,
              trnType,
              astId,
            },
          );

          return;
        }

        if (!astSnap.exists) {
          responsePayload = buildFailureResult(
            "AST_NOT_FOUND",
            "The referenced AST does not exist",
            {
              trnId,
              trnType,
              astId,
            },
          );

          return;
        }

        if (!premiseSnap.exists) {
          responsePayload = buildFailureResult(
            "PREMISE_NOT_FOUND",
            "The referenced premise does not exist",
            {
              trnId,
              trnType,
              astId,
              premiseId,
            },
          );

          return;
        }

        if (!activeInstructionSnap.empty) {
          const existingDoc = activeInstructionSnap.docs[0];
          const existingData = existingDoc.data() || {};

          responsePayload = buildFailureResult(
            "ACTIVE_LCT_ALREADY_EXISTS",
            "This meter already has an active lifecycle instruction of this type",
            {
              trnId,
              trnType,
              astId,
              existingTrnId: existingDoc.id,
              existingWorkflowState: existingData?.workflow?.state || "NAv",
            },
          );

          return;
        }

        const astDoc = astSnap.data() || {};
        const premiseData = premiseSnap.data() || {};

        const eligibilityCheck = validateLifecycleInstructionEligibility({
          trnType,
          astDoc,
        });

        if (!eligibilityCheck.ok) {
          responsePayload = buildFailureResult(
            eligibilityCheck.code,
            eligibilityCheck.message,
            {
              trnId,
              trnType,
              astId,
            },
          );

          return;
        }

        const cleanInstructionTrn = buildLifecycleInstructionTrnPayload({
          data,
          astDoc,
          premiseData,
          now,
          actorUid,
          actorName,
          allocating,
        });

        const targets = Array.isArray(cleanInstructionTrn?.assignment?.targets)
          ? cleanInstructionTrn.assignment.targets
          : [];

        const assignedTo = targets[0] || {};

        // THE STATE IS WHATEVER THE RECORD SAYS, in all four places below.
        //
        // A fault of mine from 11 October, found by survey the next morning:
        // the launch button writes `workflow.state: "CREATED"` on the
        // transaction and this file then hard-coded `"ISSUED"` into the
        // meter's marker, the history event and the response. So the records
        // the delete acts on were exactly the records whose marker said
        // something the transaction denied - and the registry row copies the
        // marker, so the launch button drew "!" (issued) for a job nobody
        // had. Three copies of one fact, one of them a lie (`DR-R001` 5.3).
        const workflowState = cleanInstructionTrn?.workflow?.state;

        tx.create(trnRef, cleanInstructionTrn);

        tx.update(astRef, {
          trnActiveLifecycle: buildTrnActiveLifecycle({
            trnId,
            trnType,
            workflowState,
            outcome: "NAv",
            assignedTo,
            updatedAt: now,
            updatedByUser: actorName,
          }),
          ...buildUpdateMetadataPatch({
            now,
            actorUid,
            actorName,
          }),
        });

        const historyRef = trnRef.collection("history").doc();

        tx.set(
          historyRef,
          buildHistoryEvent({
            trnId,
            trnType,
            astId,
            // The event is what happened; the state is where it landed.
            // Pressing the button CREATED it; sending from the ITO page in
            // one act also issued it.
            event: allocating ? "ISSUED" : "CREATED",
            workflowState,
            outcome: "NAv",
            actorUid,
            actorName,
            now,
            note: allocating
              ? "Lifecycle instruction issued"
              : "Lifecycle instruction created, waiting to be allocated",
          }),
        );

        for (const target of targets) {
          const notificationRef = db.collection("notifications").doc();

          tx.set(
            notificationRef,
            buildNotificationRecord({
              trnId,
              trnType,
              workflowState,
              target,
              actorUid,
              actorName,
              now,
            }),
          );
        }

        responsePayload = buildSuccessResult(
          trnId,
          allocating
            ? "Lifecycle instruction TRN created and issued successfully"
            : "Lifecycle instruction TRN created successfully",
          {
            trnType,
            astId,
            premiseId,
            workflowState,
          },
        );
      });

      return (
        responsePayload ||
        buildFailureResult(
          "UNKNOWN_ERROR",
          "Lifecycle instruction TRN was not created",
        )
      );
    } catch (error) {
      logger.error("onCreateMeterLifecycleInstructionCallable -- ERROR", {
        message: error?.message || String(error),
        stack: error?.stack || "NAv",
      });

      return buildFailureResult(
        "UNKNOWN_ERROR",
        error?.message || "Failed to create lifecycle instruction",
      );
    }
  },
);
