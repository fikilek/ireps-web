import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireActiveRoles } from "../auth/authority.js";
import { talkToUsProjects } from "./talkToUsProjects.js";

const installationIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const expiredTokenCodes = new Set([
  "messaging/invalid-registration-token", "messaging/registration-token-not-registered",
]);
const unconfirmedSendCodes = new Set(["messaging/server-unavailable", "messaging/internal-error", "messaging/unknown-error"]);
const devices = "talk_to_us_push_devices";

function inAppRecipients(db) {
  return db.collection("talk_to_us_alert_recipients").where("enabled", "==", true);
}

function recipientUid(record) {
  return record.channel === "inApp" && typeof record.destination === "string" && record.destination
    ? record.destination : null;
}

async function isEligible(db, uid, auth) {
  try {
    const [actor, account] = await Promise.all([
      requireActiveRoles(db, uid, ["SPU", "ADM"]), auth.getUser(uid),
    ]);
    return actor.employment?.serviceProvider?.id === "smarsId" && !account.disabled;
  } catch (error) {
    if (["permission-denied", "auth/user-not-found"].includes(error.code)) return false;
    throw error;
  }
}

export async function updatePushRegistration(db, auth, uid, { installationId, enabled, token } = {}) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  if (typeof installationId !== "string" || !installationIdPattern.test(installationId) ||
    typeof enabled !== "boolean" ||
    (enabled && (typeof token !== "string" || !/^[\w:-]{20,4096}$/u.test(token)))) {
    throw new HttpsError("invalid-argument", "Invalid Talk To Us push registration.");
  }
  if (enabled && !await isEligible(db, uid, auth)) {
    throw new HttpsError("permission-denied", "Your account cannot receive Talk To Us alerts.");
  }
  const ref = db.collection(devices).doc(installationId);
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (current && current.uid !== uid) {
      throw new HttpsError("permission-denied", "This push registration belongs to another account.");
    }
    if (!enabled) {
      if (current) transaction.delete(ref);
      return;
    }
    const eligibleRecipients = await transaction.get(inAppRecipients(db));
    if (!eligibleRecipients.docs.some(doc => recipientUid(doc.data()) === uid)) {
      throw new HttpsError("permission-denied", "Your account cannot receive Talk To Us alerts.");
    }
    transaction.set(ref, { uid, token, updatedAt: FieldValue.serverTimestamp() });
  });
  return { enabled };
}

async function pushDevices(db, auth) {
  const recipients = await inAppRecipients(db).get();
  const uids = new Set(recipients.docs.map(doc => recipientUid(doc.data())).filter(Boolean));
  const installationsByUid = await Promise.all([...uids].map(async uid => {
    if (!await isEligible(db, uid, auth)) return [];
    const snapshot = await db.collection(devices).where("uid", "==", uid).get();
    return snapshot.docs;
  }));
  return installationsByUid.flat();
}

async function removeExpiredToken(db, installations, token) {
  await Promise.all(installations.map(installation => db.runTransaction(async transaction => {
    const current = (await transaction.get(installation.ref)).data();
    if (current?.token === token) transaction.delete(installation.ref);
  })));
}

export async function dispatchTalkToUsPush(db, auth, messaging, jobRef) {
  const enquiryId = await db.runTransaction(async transaction => {
    const job = (await transaction.get(jobRef)).data();
    if (job?.status !== "PENDING" || job.enquiryId !== jobRef.id || !/^[a-z0-9]{20}$/iu.test(job.enquiryId)) {
      return null;
    }
    transaction.update(jobRef, { status: "SENDING", startedAt: FieldValue.serverTimestamp() });
    return job.enquiryId;
  });
  if (!enquiryId) return;

  let status = "FAILED";
  let sendStarted = false;
  try {
    const installations = await pushDevices(db, auth);
    const byToken = new Map();
    for (const installation of installations) {
      const { token } = installation.data();
      if (typeof token !== "string" || !token) continue;
      if (!byToken.has(token)) byToken.set(token, []);
      byToken.get(token).push(installation);
    }

    const tokens = [...byToken.keys()];
    let accepted = 0;
    let unconfirmed = false;
    for (let offset = 0; offset < tokens.length; offset += 500) {
      const batch = tokens.slice(offset, offset + 500);
      sendStarted = true;
      const result = await messaging.sendEachForMulticast({
        tokens: batch,
        android: {
          priority: "high",
          notification: {
            title: "New Talk To Us enquiry", channelId: "talk-to-us",
            visibility: "private", tag: enquiryId,
          },
        },
        data: { type: "talkToUsEnquiry", enquiryId },
      });
      accepted += result.successCount;
      unconfirmed ||= result.responses.some(response => unconfirmedSendCodes.has(response.error?.code));
      await Promise.all(result.responses.map(async (response, index) => {
        if (!expiredTokenCodes.has(response.error?.code)) return;
        const token = batch[index];
        await removeExpiredToken(db, byToken.get(token), token);
      }));
    }
    if (!tokens.length) status = "SKIPPED";
    else if (accepted === tokens.length) status = "PROVIDER_ACCEPTED";
    else if (accepted > 0 || unconfirmed) status = "UNCERTAIN";
  } catch {
    status = sendStarted ? "UNCERTAIN" : "FAILED";
  }
  await jobRef.update({ status, completedAt: FieldValue.serverTimestamp() });
}

export const setTalkToUsPushRegistration = onCall({ maxInstances: 2, concurrency: 4 }, request => {
  if (!Object.hasOwn(talkToUsProjects, process.env.GCLOUD_PROJECT)) {
    throw new HttpsError("unavailable", "Talk To Us is unavailable.");
  }
  return updatePushRegistration(getFirestore(), getAuth(), request.auth?.uid, request.data ?? {});
});

export const deliverTalkToUsPush = onDocumentCreated({
  document: "talk_to_us_push_outbox/{id}", maxInstances: 2, concurrency: 4, retry: true,
}, event => {
  if (!event.data || !Object.hasOwn(talkToUsProjects, process.env.GCLOUD_PROJECT)) return;
  return dispatchTalkToUsPush(getFirestore(), getAuth(), getMessaging(), event.data.ref);
});
