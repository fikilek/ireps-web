import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  allowsTalkToUsPush, countTalkToUsPushDevices, isActiveSmarsTalkToUsAccount, requireEnabledTalkToUsAuth,
  requireTalkToUsAccount, talkToUsAccessDoc, talkToUsPushDevicesCollection, talkToUsRoles,
} from "./accessSettings.js";
import { talkToUsProjects, talkToUsPushEnabledForProject } from "./talkToUsProjects.js";
import { deliverManagedTalkToUsPush } from "./spuPushDestinations.js";
import { usesManagedTalkToUsPush } from "./talkToUsProjects.js";

const installationIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const deviceKeyPattern = /^[a-f0-9]{64}$/u;
const tokenPattern = /^[\w:-]{20,4096}$/u;
const deviceVersion = 2;
const expiredTokenCodes = new Set([
  "messaging/invalid-registration-token", "messaging/registration-token-not-registered",
]);
const unconfirmedSendCodes = new Set(["messaging/server-unavailable", "messaging/internal-error", "messaging/unknown-error"]);
const devices = talkToUsPushDevicesCollection;

function invalidRegistration() {
  return new HttpsError("invalid-argument", "Invalid Talk To Us push registration.");
}

function registrationDenied() {
  return new HttpsError("permission-denied", "This Talk To Us push registration cannot be changed.");
}

function hashDeviceKey(deviceKey) {
  return createHash("sha256").update(deviceKey, "hex").digest();
}

function matchesDeviceKey(deviceKey, expectedHash) {
  return typeof expectedHash === "string" && deviceKeyPattern.test(expectedHash)
    && timingSafeEqual(hashDeviceKey(deviceKey), Buffer.from(expectedHash, "hex"));
}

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
    ? count : await countTalkToUsPushDevices(db, transaction, uid);
  transaction.update(grant.ref, { androidDeviceCount: previous + delta });
}

async function requirePushGrant(db, uid, transaction) {
  await requireTalkToUsAccount(db, uid, talkToUsRoles, transaction);
  const grant = await transaction.get(talkToUsAccessDoc(db, uid));
  if (!allowsTalkToUsPush(grant.data())) {
    throw new HttpsError("permission-denied", "Your account cannot register a phone for Talk To Us alerts.");
  }
  return grant;
}

async function updateLegacyRegistration(db, auth, uid, { installationId, enabled, token }) {
  if (enabled) await requireEnabledTalkToUsAuth(auth, uid);
  const ref = db.collection(devices).doc(installationId);
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (current?.version === deviceVersion && current.enrolledByUid === uid && !enabled) {
      // A legacy client may have lost the successful upgrade reply. Let its
      // sign-out finish without altering the new device consent.
      return;
    }
    if (current && (current.version !== undefined || current.uid !== uid)) throw registrationDenied();
    if (!enabled && !current) return;

    const grant = await transaction.get(talkToUsAccessDoc(db, uid));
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

async function updateDeviceRegistration(db, auth, uid, { installationId, enabled, token, deviceKey }) {
  const ref = db.collection(devices).doc(installationId);
  const credential = deviceKey === undefined ? randomBytes(32).toString("hex") : null;
  if (credential && !uid) throw new HttpsError("unauthenticated", "Sign in to register this phone.");
  if (credential) await requireEnabledTalkToUsAuth(auth, uid);

  return db.runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (!enabled && !current) return { enabled: false };

    if (deviceKey !== undefined) {
      if (!current) throw new HttpsError("failed-precondition", "Sign in to register this phone again.");
      if (current.version !== deviceVersion || !matchesDeviceKey(deviceKey, current.deviceKeyHash)) {
        throw registrationDenied();
      }
      if (enabled) {
        transaction.update(ref, { token, updatedAt: FieldValue.serverTimestamp() });
      } else {
        const sponsor = current.enrolledByUid;
        const grant = await transaction.get(talkToUsAccessDoc(db, sponsor));
        await adjustDeviceCount(db, transaction, sponsor, grant, -1);
        transaction.delete(ref);
      }
      return { enabled };
    }

    if (current && (current.version === deviceVersion ? current.enrolledByUid !== uid
      : current.version !== undefined || current.uid !== uid)) throw registrationDenied();
    const grant = await requirePushGrant(db, uid, transaction);
    if (!current) await adjustDeviceCount(db, transaction, uid, grant, 1);
    transaction.set(ref, {
      version: deviceVersion,
      enrolledByUid: uid,
      deviceKeyHash: hashDeviceKey(credential).toString("hex"),
      token,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { enabled: true, deviceKey: credential };
  });
}

export async function updatePushRegistration(db, auth, uid, payload, project = process.env.GCLOUD_PROJECT) {
  const { version, installationId, enabled, token, deviceKey } = payload ?? {};
  if (version === undefined && !uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  if (typeof installationId !== "string" || !installationIdPattern.test(installationId) ||
    typeof enabled !== "boolean" || (enabled && (typeof token !== "string" || !tokenPattern.test(token)))) {
    throw invalidRegistration();
  }
  if (version === undefined) {
    if (deviceKey !== undefined) throw invalidRegistration();
    return updateLegacyRegistration(db, auth, uid, { installationId, enabled, token });
  }
  if (version !== deviceVersion || Object.keys(payload).some(key =>
    !["version", "installationId", "enabled", "token", "deviceKey"].includes(key))
    || ((deviceKey !== undefined || !enabled) && (typeof deviceKey !== "string" || !deviceKeyPattern.test(deviceKey)))) {
    throw invalidRegistration();
  }
  if (!talkToUsPushEnabledForProject(project)) {
    throw new HttpsError("unavailable", "Talk To Us device enrollment is not available in this environment.");
  }
  return updateDeviceRegistration(db, auth, uid, { installationId, enabled, token, deviceKey });
}

async function legacyPushDevices(db, auth) {
  const snapshot = await db.collection(devices).where("uid", ">", "").get();
  const legacy = snapshot.docs.filter(device =>
    device.get("version") === undefined && typeof device.get("uid") === "string");
  const candidates = new Set(legacy.map(device => device.get("uid")));
  const eligible = new Set(await Promise.all([...candidates].map(async uid => {
    const grant = await talkToUsAccessDoc(db, uid).get();
    if (allowsTalkToUsPush(grant.data()) && await isEligible(db, uid, auth)) return uid;
    return null;
  })));
  return legacy.filter(device => eligible.has(device.get("uid")));
}

async function pushDevices(db, auth, project) {
  const [legacy, enrolled] = await Promise.all([
    legacyPushDevices(db, auth),
    talkToUsPushEnabledForProject(project) ? db.collection(devices).where("version", "==", deviceVersion).get() : null,
  ]);
  return [...legacy, ...(enrolled?.docs ?? [])];
}

function sameTokenRegistration(current, original, token) {
  if (!current || current.token !== token || current.version !== original.version) return false;
  if (original.version === deviceVersion) {
    return typeof current.deviceKeyHash === "string" && deviceKeyPattern.test(current.deviceKeyHash)
      && current.deviceKeyHash === original.deviceKeyHash;
  }
  return current.uid === original.uid;
}

async function removeExpiredToken(db, installations, token) {
  await Promise.all(installations.map(installation => db.runTransaction(async transaction => {
    const current = (await transaction.get(installation.ref)).data();
    if (!sameTokenRegistration(current, installation.data(), token)) return;
    const uid = current.version === deviceVersion ? current.enrolledByUid : current.uid;
    const grant = await transaction.get(talkToUsAccessDoc(db, uid));
    await adjustDeviceCount(db, transaction, uid, grant, -1);
    transaction.delete(installation.ref);
  })));
}

async function selectCurrentPushTokens(db, candidates, byToken) {
  const registrations = candidates.flatMap(token => byToken.get(token));
  const legacy = registrations.filter(device => device.get("version") === undefined);
  const grants = new Map(legacy.map(device => [device.get("uid"), talkToUsAccessDoc(db, device.get("uid"))]));
  const accounts = new Map([...grants.keys()].map(uid => [uid, db.collection("users").doc(uid)]));
  const snapshots = await db.getAll(...grants.values(), ...accounts.values(), ...registrations.map(device => device.ref));
  const fresh = new Map(snapshots.map(snapshot => [snapshot.ref.path, snapshot.data()]));
  const deviceTokens = [];
  const legacyTokens = [];

  for (const token of candidates) {
    const installations = byToken.get(token);
    const enrolled = installations.filter(device => device.get("version") === deviceVersion);
    if (enrolled.length) {
      // A v2 token never falls back to an automatic banner from an older record.
      if (enrolled.some(device => sameTokenRegistration(fresh.get(device.ref.path), device.data(), token))) {
        deviceTokens.push(token);
      }
    } else if (installations.some(device => {
      const uid = device.get("uid");
      return sameTokenRegistration(fresh.get(device.ref.path), device.data(), token)
        && isActiveSmarsTalkToUsAccount(fresh.get(accounts.get(uid).path))
        && allowsTalkToUsPush(fresh.get(grants.get(uid).path));
    })) {
      legacyTokens.push(token);
    }
  }
  return { deviceTokens, legacyTokens };
}

export async function dispatchTalkToUsPush(db, auth, messaging, jobRef, project = process.env.GCLOUD_PROJECT) {
  const enquiryId = await db.runTransaction(async transaction => {
    const job = (await transaction.get(jobRef)).data();
    if (job?.status !== "PENDING" || job.enquiryId !== jobRef.id || !/^[a-z0-9]{20}$/iu.test(job.enquiryId)) {
      return null;
    }
    transaction.update(jobRef, { status: "SENDING", startedAt: FieldValue.serverTimestamp() });
    return job.enquiryId;
  });
  if (!enquiryId) return;

  if (usesManagedTalkToUsPush(project)) {
    const status = await deliverManagedTalkToUsPush(db, messaging, enquiryId);
    await jobRef.update({ status, completedAt: FieldValue.serverTimestamp() });
    return;
  }

  let status = "FAILED";
  let sendStarted = false;
  try {
    const installations = await pushDevices(db, auth, project);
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
      const { deviceTokens, legacyTokens } = await selectCurrentPushTokens(db, candidates, byToken);
      for (const [batch, android] of [
        [deviceTokens, { priority: "high" }],
        [legacyTokens, {
          priority: "high",
          notification: { title: "New Talk To Us enquiry", channelId: "talk-to-us", visibility: "private", tag: enquiryId },
        }],
      ]) {
        if (!batch.length) continue;
        attempted += batch.length;
        sendStarted = true;
        const result = await messaging.sendEachForMulticast({
          tokens: batch,
          android,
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
  const project = process.env.GCLOUD_PROJECT;
  if (!Object.hasOwn(talkToUsProjects, project)) {
    throw new HttpsError("unavailable", "Talk To Us is unavailable.");
  }
  return updatePushRegistration(getFirestore(), getAuth(), request.auth?.uid, request.data ?? {}, project);
});

export const deliverTalkToUsPush = onDocumentCreated({
  document: "talk_to_us_push_outbox/{id}", maxInstances: 2, concurrency: 4, retry: true,
}, event => {
  const project = process.env.GCLOUD_PROJECT;
  if (!event.data || !Object.hasOwn(talkToUsProjects, project)) return;
  return dispatchTalkToUsPush(getFirestore(), getAuth(), getMessaging(), event.data.ref, project);
});
