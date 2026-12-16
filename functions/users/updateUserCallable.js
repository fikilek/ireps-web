import { HttpsError } from "firebase-functions/v2/https";
import { onCall } from "../auth/operationalCallable.js";
import * as logger from "firebase-functions/logger";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { assertManagedUser } from "../auth/authority.js";
import { requireEnabledTalkToUsAuth, talkToUsAccessDoc, talkToUsPushDevicesCollection } from "../talkToUs/accessSettings.js";

import {
  assertNotSelfRoleChange,
  assertRoleActuallyChanges,
  assertRoleHierarchy,
  assertValidRole,
  buildRoleUpdateFields,
  getUserDisplayName,
  getUserRole,
  normalizeUid,
  requiresTeamMembershipCheck,
} from "./helpers.js";

async function getUserSnapshotOrThrow(db, uid, label) {
  const userRef = db.collection("users").doc(uid);
  const userSnap = await userRef.get();

  if (!userSnap.exists) {
    throw new HttpsError("not-found", `${label} user was not found.`);
  }

  return { userRef, userSnap, userData: userSnap.data() || {} };
}

async function assertTargetMayLeaveOperationalRole(db, targetUid, newRole, transaction) {
  if (!requiresTeamMembershipCheck(newRole)) return;

  const teams = db
    .collection("teams")
    .where("scope.memberUserIds", "array-contains", targetUid)
    .limit(1);
  const teamSnap = await (transaction ? transaction.get(teams) : teams.get());

  if (!teamSnap.empty) {
    throw new HttpsError(
      "failed-precondition",
      "User is currently assigned to an operational team. Remove the user from the team before assigning this role.",
    );
  }
}

function assertOfficeRoleTransition(actor, target, previousRole, newRole) {
  if (target.accountStatus === "PENDING" && ["ADM", "SALES"].includes(previousRole)) {
    throw new HttpsError("failed-precondition", "The account must complete first sign-in before its role can change.");
  }
  if (previousRole !== "SALES" && newRole !== "SALES" && newRole !== "ADM") return;
  if (actor.employment?.role !== "SPU" || actor.employment?.serviceProvider?.id !== "smarsId") {
    throw new HttpsError("permission-denied", "Only an active SMARS SPU may change this role.");
  }
  if (newRole === "SALES" && (target.accountStatus !== "ACTIVE" || target.employment?.serviceProvider?.id !== "smarsId")) {
    throw new HttpsError("failed-precondition", "Assign Sales to an active SMARS account.");
  }
}

function toCallableError(error) {
  if (error instanceof HttpsError) return error;

  return new HttpsError(
    "internal",
    "Could not update the user role.",
  );
}

export const updateUserCallable = onCall(async (request) => {
  const actorUid = normalizeUid(request.auth?.uid);

  if (!actorUid) {
    throw new HttpsError("unauthenticated", "Authentication is required.");
  }

  const targetUid = normalizeUid(request.data?.userUid);
  const newRole = assertValidRole(request.data?.newRole, "New role");

  if (!targetUid) {
    throw new HttpsError("invalid-argument", "Target user uid is required.");
  }

  assertNotSelfRoleChange(actorUid, targetUid);

  const db = getFirestore();
  const auth = getAuth();

  const actor = await getUserSnapshotOrThrow(db, actorUid, "Actor");
  const target = await getUserSnapshotOrThrow(db, targetUid, "Target");

  const actorRole = getUserRole(actor.userData);
  const previousRole = getUserRole(target.userData);
  const providers = (await db.collection("serviceProviders").get()).docs.map(doc => ({ ...doc.data(), id: doc.id }));
  assertManagedUser(actor.userData, target.userData, providers);

  assertRoleHierarchy({
    actorRole,
    targetRole: previousRole,
    newRole,
  });

  assertRoleActuallyChanges(previousRole, newRole);
  assertOfficeRoleTransition(actor.userData, target.userData, previousRole, newRole);
  const salesRoleChanges = [previousRole, newRole].includes("SALES");
  if (salesRoleChanges || newRole === "ADM") await requireEnabledTalkToUsAuth(auth, actorUid);

  await assertTargetMayLeaveOperationalRole(db, targetUid, newRole);

  let authUser;

  try {
    authUser = await auth.getUser(targetUid);
  } catch (error) {
    logger.error("updateUserCallable -- target Firebase Auth user missing", {
      actorUid,
      targetUid,
      error,
    });

    throw new HttpsError(
      "failed-precondition",
      "Target user does not have a matching Firebase Auth account.",
    );
  }

  if (newRole === "SALES" && authUser.disabled) {
    throw new HttpsError("failed-precondition", "Assign Sales to an enabled sign-in account.");
  }
  const previousClaims = { ...(authUser.customClaims || {}) };
  const nextClaims = {
    ...previousClaims,
    role: newRole,
  };

  const now = new Date().toISOString();
  const actorName = getUserDisplayName(actor.userData);
  const updateFields = buildRoleUpdateFields({
    targetUserDoc: target.userData,
    newRole,
    actorUid,
    actorName,
    now,
  });

  let authClaimsUpdated = false;

  try {
    await auth.setCustomUserClaims(targetUid, nextClaims);
    authClaimsUpdated = true;

    await db.runTransaction(async tx => {
      const [freshActor, freshTarget, freshProviders] = await Promise.all([
        tx.get(actor.userRef), tx.get(target.userRef), tx.get(db.collection("serviceProviders")),
      ]);
      assertManagedUser(freshActor.data() || {}, freshTarget.data() || {}, freshProviders.docs.map(doc => ({ ...doc.data(), id: doc.id })));
      assertRoleHierarchy({ actorRole: getUserRole(freshActor.data()), targetRole: getUserRole(freshTarget.data()), newRole });
      if (getUserRole(freshTarget.data()) !== previousRole) throw new HttpsError("aborted", "This person's role changed. Refresh and try again.");
      assertOfficeRoleTransition(freshActor.data(), freshTarget.data(), previousRole, newRole);
      if (salesRoleChanges) {
        await assertTargetMayLeaveOperationalRole(db, targetUid, newRole, tx);
        const ref = talkToUsAccessDoc(db, targetUid);
        const grant = (await tx.get(ref)).data();
        const deviceCount = grant?.androidDeviceCount ?? (await tx.get(
          db.collection(talkToUsPushDevicesCollection).where("uid", "==", targetUid),
        )).size;
        tx.set(ref, {
          accessEnabled: false,
          pushEnabled: false,
          androidDeviceCount: deviceCount,
          updatedAt: FieldValue.serverTimestamp(),
          updatedByUid: actorUid,
        });
      }
      tx.update(target.userRef, updateFields);
    });
  } catch (error) {
    if (authClaimsUpdated) {
      try {
        await auth.setCustomUserClaims(targetUid, previousClaims);
      } catch (rollbackError) {
        logger.error(
          "updateUserCallable -- CRITICAL Auth rollback failure",
          {
            actorUid,
            targetUid,
            previousRole,
            newRole,
            error,
            rollbackError,
          },
        );

        throw new HttpsError(
          "internal",
          "Role update failed and Firebase Auth rollback also failed. Administrator investigation is required.",
        );
      }
    }

    logger.error("updateUserCallable -- role update failed", {
      actorUid,
      targetUid,
      previousRole,
      newRole,
      error,
    });

    throw toCallableError(error);
  }

  logger.info("updateUserCallable -- SUCCESS", {
    actorUid,
    actorRole,
    targetUid,
    previousRole,
    newRole,
  });

  return {
    success: true,
    userUid: targetUid,
    previousRole,
    newRole,
    message: "User role updated successfully.",
  };
});
