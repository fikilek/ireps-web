import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  allowsTalkToUsPush, isActiveSmarsTalkToUsAccount, requireEnabledTalkToUsAuth, requireTalkToUsAccount,
  talkToUsAccessCollection, talkToUsAccessDoc, talkToUsPushDevicesCollection, talkToUsRoles,
} from "./accessSettings.js";
import { talkToUsProjects } from "./talkToUsProjects.js";

const installationIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const expiredTokenCodes = new Set([
  "messaging/invalid-registration-token", "messaging/registration-token-not-registered",
]);
const unconfirmedSendCodes = new Set(["messaging/server-unavailable", "messaging/internal-error", "messaging/unknown-error"]);
const devices = talkToUsPushDevicesCollection;

async function isEligible(db, uid, auth) {
  try {
    await Promise.all([
      requireTalkToUsAccount(db, uid), requireEnabledTalkToUsAuth(auth, uid),
    ]);
    return true;
  } catch (error) {
    if (error.code === "permission-denied") return false;
    throw error;
  }
}

async function adjustDeviceCount(db, transaction, uid, grant, delta) {
  if (!grant.exists) return;
  const count = grant.get("androidDeviceCount");
  const previous = Number.isSafeInteger(count) && count >= 0 && count + delta >= 0
    ? count : (await transaction.get(db.collection(devices).where("uid", "==", uid))).size;
  transaction.update(grant.ref, { androidDeviceCount: previous + delta });
}

export async function updatePushRegistration(db, auth, uid, { installationId, enabled, token } = {}) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  if (typeof installationId !== "string" || !installationIdPattern.test(installationId) ||
    typeof enabled !== "boolean" ||
    (enabled && (typeof token !== "string" || !/^[\w:-]{20,4096}$/u.test(token)))) {
    throw new HttpsError("invalid-argument", "Invalid Talk To Us push registration.");
  }
  if (enabled) await requireEnabledTalkToUsAuth(auth, uid);
  const ref = db.collection(devices).doc(installationId);
  const grantRef = talkToUsAccessDoc(db, uid);
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (current && current.uid !== uid) {
      throw new HttpsError("permission-denied", "This push registration belongs to another account.");
    }
    if (!enabled && !current) return;

    const grant = await transaction.get(grantRef);
    if (!enabled) {
      await adjustDeviceCount(db, transaction, uid, grant, -1);
      transaction.delete(ref);
      return;
    }
    await requireTalkToUsAccount(db, uid, talkToUsRoles, transaction);
    if (!allowsTalkToUsPush(grant.data())) {
      throw new HttpsError("permission-denied", "Your account cannot receive Talk To Us alerts.");
    }
    if (!current) await adjustDeviceCount(db, transaction, uid, grant, 1);
    transaction.set(ref, { uid, token, updatedAt: FieldValue.serverTimestamp() });
  });
  return { enabled };
}

async function pushDevices(db, auth) {
  const recipients = await db.collection(talkToUsAccessCollection).where("pushEnabled", "==", true).get();
  const installationsByUid = await Promise.all(recipients.docs.map(async grant => {
    const uid = grant.id;
    if (!allowsTalkToUsPush(grant.data()) || !await isEligible(db, uid, auth)) return [];
    const snapshot = await db.collection(devices).where("uid", "==", uid).get();
    return snapshot.docs;
  }));
  return installationsByUid.flat();
}

async function removeExpiredToken(db, installations, token) {
  await Promise.all(installations.map(installation => db.runTransaction(async transaction => {
    const current = (await transaction.get(installation.ref)).data();
    if (current?.token !== token) return;
    const grant = await transaction.get(talkToUsAccessDoc(db, current.uid));
    await adjustDeviceCount(db, transaction, current.uid, grant, -1);
    transaction.delete(installation.ref);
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
    let attempted = 0;
    let unconfirmed = false;
    for (let offset = 0; offset < tokens.length; offset += 500) {
      const candidates = tokens.slice(offset, offset + 500);
      const installations = candidates.flatMap(token => byToken.get(token));
      const grants = new Map(installations.map(device => [device.get("uid"), talkToUsAccessDoc(db, device.get("uid"))]));
      const accounts = new Map([...grants.keys()].map(uid => [uid, db.collection("users").doc(uid)]));
      const fresh = new Map((await db.getAll(...grants.values(), ...accounts.values(), ...installations.map(device => device.ref)))
        .map(snapshot => [snapshot.ref.path, snapshot.data()]));
      const batch = candidates.filter(token => byToken.get(token).some(device => {
        const registration = fresh.get(device.ref.path);
        const uid = device.get("uid");
        return registration?.uid === uid && registration.token === token
          && isActiveSmarsTalkToUsAccount(fresh.get(accounts.get(uid).path))
          && allowsTalkToUsPush(fresh.get(grants.get(uid).path));
      }));
      if (!batch.length) continue;
      attempted += batch.length;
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
    if (!attempted) status = "SKIPPED";
    else if (accepted === attempted) status = "PROVIDER_ACCEPTED";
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
