import { createHash, timingSafeEqual } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { defineJsonSecret, defineString } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { acceptAndroidVerification, acceptCarrierDelivery, requestSmsDelivery, verificationRef } from "./androidDeviceVerification.js";
import { submitDeviceVerificationSms } from "./smsPortal.js";
import { requireEnabledTalkToUsAuth, requireTalkToUsAccount } from "./accessSettings.js";

const root = "push_notification_devices";
const bindings = "push_notification_device_bindings";
const users = "push_notification_users";
const smsPortalCredentials = defineJsonSecret("TALK_TO_US_DEV_SMSPORTAL_CREDENTIALS");
const androidSmsHash = defineString("TALK_TO_US_DEV_ANDROID_SMS_HASH", { default: "" });
const deviceIdPattern = /^[1-9]\d{7,14}$/u;
const uidPattern = /^[^/\s]{1,128}$/u;
const installationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const tokenPattern = /^[\w:-]{20,4096}$/u;
const hex = /^[0-9a-f]{64}$/iu;
const invalidToken = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);
const uncertainSend = new Set(["messaging/server-unavailable", "messaging/internal-error", "messaging/unknown-error"]);
const now = () => FieldValue.serverTimestamp();
const hash = value => createHash("sha256").update(value).digest("hex");

const bad = text => new HttpsError("invalid-argument", text);
const missing = () => new HttpsError("not-found", "This phone is no longer registered.");
const denied = () => new HttpsError("permission-denied", "This phone could not be verified.");
const stale = () => new HttpsError("aborted", "These settings changed. Review the latest values and try again.");

function checkDev() {
  if (process.env.GCLOUD_PROJECT !== "ireps2") {
    throw new HttpsError("unavailable", "Push notification settings are available in DEV.");
  }
}

function matches(secret, digest) {
  return typeof secret === "string" && typeof digest === "string" && hex.test(digest)
    && timingSafeEqual(Buffer.from(hash(secret), "hex"), Buffer.from(digest, "hex"));
}

function parseMobile(value) {
  const normalized = typeof value === "string" ? value.trim().replace(/[\s()-]/gu, "") : "";
  const digits = normalized.startsWith("0") ? "27" + normalized.slice(1) : normalized.replace(/^\+/u, "");
  if (!deviceIdPattern.test(digits)) throw bad("Enter a mobile number with its country code.");
  return digits;
}

function refs(db, id) {
  if (typeof id !== "string" || !deviceIdPattern.test(id)) throw bad("Select a device.");
  return [db.collection(root).doc(id), db.collection(bindings).doc(id)];
}

async function requireSpu(db, auth, uid, reader) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in as SPU.");
  await requireTalkToUsAccount(db, uid, ["SPU"], reader);
  await requireEnabledTalkToUsAuth(auth, uid);
}

function changesFrom(payload, device) {
  const changes = payload.changes;
  const pattern = device ? deviceIdPattern : uidPattern;
  if (!Array.isArray(changes) || !changes.length || changes.length > 50
    || changes.some(row => !row || typeof row.id !== "string" || !pattern.test(row.id)
      || row.id === "." || row.id === ".." || /^__.*__$/u.test(row.id)
      || typeof row.on !== "boolean" || typeof row.previous !== "boolean")
    || new Set(changes.map(row => row.id)).size !== changes.length) {
    throw bad("Choose between 1 and 50 valid switch changes.");
  }
  return changes;
}

async function saveSwitches(db, transaction, uid, payload, device) {
  const changes = changesFrom(payload, device);
  const values = await Promise.all(changes.map(async row => {
    const ref = db.collection(device ? root : users).doc(row.id);
    const [target, policy] = device
      ? await transaction.get(ref).then(snapshot => [snapshot, snapshot])
      : await Promise.all([transaction.get(db.collection("users").doc(row.id)), transaction.get(ref)]);
    if (!target.exists || (device && target.get("pairingState") !== "PAIRED")) {
      throw new HttpsError("not-found", "A selected row is no longer available.");
    }
    const current = policy.get("talkToUs") === true;
    if (current !== row.previous && current !== row.on) throw stale();
    return { ref, on: row.on, current };
  }));
  for (const { ref, on, current } of values) {
    if (on !== current) transaction.set(ref, { talkToUs: on, updatedAt: now(), updatedByUid: uid }, { merge: true });
  }
  return { saved: true };
}

async function addVerifiedHandset(db, auth, uid, mobileNumber, sendSms) {
  await requireSpu(db, auth, uid, db);
  const id = parseMobile(mobileNumber);
  const [rowRef, bindingRef] = refs(db, id);
  const receiptRef = verificationRef(db, id);
  const existing = await rowRef.get();
  if (existing.get("pairingState") === "PAIRED") {
    throw new HttpsError("already-exists", "That mobile number is already listed.");
  }
  const receipt = await requestSmsDelivery(db, id, sendSms);
  return db.runTransaction(async transaction => {
    await requireSpu(db, auth, uid, transaction);
    const [currentRow, currentReceipt] = await Promise.all([transaction.get(rowRef), transaction.get(receiptRef)]);
    if (currentRow.get("pairingState") === "PAIRED") {
      throw new HttpsError("already-exists", "That mobile number is already listed.");
    }
    if (currentReceipt.get("carrierStatus") !== "DELIVRD"
      || currentReceipt.get("carrierReferenceHash") !== receipt.get("carrierReferenceHash")
      || (currentReceipt.get("expiresAt")?.toMillis() ?? 0) <= Date.now()) throw stale();

    const { installationId, token, deviceKeyHash, status } = currentReceipt.data();
    let canBind = false;
    if (status === "VERIFIED" && installationPattern.test(installationId ?? "")
      && tokenPattern.test(token ?? "") && hex.test(deviceKeyHash ?? "")) {
      const related = await transaction.get(db.collection(bindings).where("installationId", "==", installationId).limit(2));
      canBind = related.docs.every(binding => binding.id === id);
    }
    transaction.set(rowRef, {
      mobileNumber: "+" + id, talkToUs: false, pairingState: "PAIRED", verificationMethod: "CARRIER_SMS",
      createdAt: now(), updatedAt: now(), updatedByUid: uid,
    });
    if (canBind) {
      transaction.set(bindingRef, { installationId, token, deviceKeyHash });
      transaction.delete(receiptRef);
    } else {
      transaction.update(receiptRef, { registered: true, carrierReferenceHash: FieldValue.delete() });
    }
    return { added: true };
  });
}

export async function managePushDestinations(db, auth, uid, payload, sendSms) {
  if (!payload || typeof payload !== "object") throw bad("Choose an action.");
  const { action } = payload;
  if (action === "add") return addVerifiedHandset(db, auth, uid, payload.mobileNumber, sendSms);

  return db.runTransaction(async transaction => {
    await requireSpu(db, auth, uid, transaction);
    if (action === "users" || action === "devices") {
      return saveSwitches(db, transaction, uid, payload, action === "devices");
    }
    if (action !== "remove") throw bad("Choose an action.");
    const [rowRef, bindingRef] = refs(db, payload.id);
    if (!(await transaction.get(rowRef)).exists) throw missing();
    transaction.delete(rowRef);
    transaction.delete(bindingRef);
    transaction.delete(verificationRef(db, payload.id));
    return { removed: true };
  });
}

export async function managePushHandset(db, payload) {
  const { id, deviceKey, token } = payload ?? {};
  if (typeof token !== "string" || !tokenPattern.test(token)) throw bad("Android could not obtain a notification address.");
  if (typeof deviceKey !== "string" || !hex.test(deviceKey)) throw denied();
  const [rowRef, bindingRef] = refs(db, id);
  return db.runTransaction(async transaction => {
    const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
    if (row.get("pairingState") !== "PAIRED" || !binding.exists) {
      const pending = await transaction.get(verificationRef(db, id));
      if (pending.get("status") === "VERIFIED" && matches(deviceKey, pending.get("deviceKeyHash"))
        && pending.get("expiresAt").toMillis() > Date.now()) return { paired: false };
      throw new HttpsError("failed-precondition", "This phone is no longer registered.");
    }
    if (!matches(deviceKey, binding.get("deviceKeyHash"))) throw denied();
    if (binding.get("token") !== token) transaction.update(bindingRef, { token });
    return { paired: true };
  });
}

async function retireToken(db, id, token) {
  const [rowRef, bindingRef] = refs(db, id);
  await db.runTransaction(async transaction => {
    const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
    if (row.exists && binding.get("token") === token) {
      if (row.get("verificationMethod") !== "CARRIER_SMS") {
        transaction.update(rowRef, { pairingState: "PENDING", updatedAt: now() });
      }
      transaction.delete(bindingRef);
    }
  });
}

export async function deliverManagedTalkToUsPush(db, messaging, enquiryId) {
  let attempted = 0;
  let accepted = 0;
  let uncertain = false;
  const sent = new Set();
  try {
    const enabled = await db.collection(root).where("talkToUs", "==", true).get();
    for (let offset = 0; offset < enabled.size; offset += 250) {
      const candidates = enabled.docs.slice(offset, offset + 250);
      const byToken = await db.runTransaction(async transaction => {
        const current = await Promise.all(candidates.map(async candidate => {
          const [rowRef, bindingRef] = refs(db, candidate.id);
          const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
          const token = binding.get("token");
          return row.get("talkToUs") === true && row.get("pairingState") === "PAIRED"
            && typeof token === "string" && tokenPattern.test(token) ? { id: row.id, token } : null;
        }));
        const tokens = new Map();
        for (const device of current.filter(Boolean)) {
          if (sent.has(device.token)) continue;
          const ids = tokens.get(device.token) ?? [];
          ids.push(device.id);
          tokens.set(device.token, ids);
        }
        return tokens;
      }, { readOnly: true });
      const tokens = [...byToken.keys()];
      if (!tokens.length) continue;
      tokens.forEach(token => sent.add(token));
      attempted += tokens.length;
      const result = await messaging.sendEachForMulticast({
        tokens,
        android: { priority: "high" },
        data: { type: "talkToUsEnquiry", enquiryId },
      });
      accepted += result.successCount;
      uncertain ||= result.responses.some(response => uncertainSend.has(response.error?.code));
      await Promise.all(result.responses.flatMap((response, index) => {
        if (!invalidToken.has(response.error?.code)) return [];
        const token = tokens[index];
        return byToken.get(token).map(id => retireToken(db, id, token));
      }));
    }
  } catch {
    return attempted ? "UNCERTAIN" : "FAILED";
  }
  if (!attempted) return "SKIPPED";
  if (accepted === attempted) return "PROVIDER_ACCEPTED";
  return accepted || uncertain ? "UNCERTAIN" : "FAILED";
}

export const setSpuPushDestinations = onCall({
  maxInstances: 2, concurrency: 4, timeoutSeconds: 65, secrets: [smsPortalCredentials],
}, request => {
  checkDev();
  const sendSms = (number, proof, reference) =>
    submitDeviceVerificationSms(number, proof, androidSmsHash.value(), smsPortalCredentials.value(), reference);
  return managePushDestinations(getFirestore(), getAuth(), request.auth?.uid, request.data, sendSms);
});

export const pairSpuPushDevice = onCall({ maxInstances: 2, concurrency: 4 }, request => {
  checkDev();
  return managePushHandset(getFirestore(), request.data);
});

export const verifySpuPushDevice = onCall({ maxInstances: 2, concurrency: 8 }, request => {
  checkDev();
  return acceptAndroidVerification(getFirestore(), request.data, getMessaging());
});

export const receiveDevSmsDelivery = onRequest({ maxInstances: 2, concurrency: 8, timeoutSeconds: 20 }, async (req, res) => {
  if (process.env.GCLOUD_PROJECT !== "ireps2") {
    res.sendStatus(404);
    return;
  }
  if (req.method !== "POST") {
    res.sendStatus(405);
    return;
  }
  if (!req.is("application/json") || (req.rawBody?.length ?? 0) > 4096) {
    res.sendStatus(400);
    return;
  }
  await acceptCarrierDelivery(getFirestore(), req.body);
  res.sendStatus(204);
});
