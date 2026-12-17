import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireEnabledTalkToUsAuth, requireTalkToUsAccount } from "./accessSettings.js";

const root = "push_notification_devices";
const bindings = "push_notification_device_bindings";
const users = "push_notification_users";
const tenMinutes = 10 * 60 * 1000;
const deviceIdPattern = /^[1-9]\d{7,14}$/u;
const uidPattern = /^[^/\s]{1,128}$/u;
const installationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const tokenPattern = /^[\w:-]{20,4096}$/u;
const hex = /^[0-9a-f]{64}$/iu;
const invalidToken = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);
const uncertainSend = new Set(["messaging/server-unavailable", "messaging/internal-error", "messaging/unknown-error"]);
const now = () => FieldValue.serverTimestamp();
const expired = binding => (binding.get("expiresAt")?.toMillis() ?? 0) <= Date.now();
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
    if (!target.exists) throw new HttpsError("not-found", "A selected row is no longer available.");
    const current = policy.get("talkToUs") === true;
    if (current !== row.previous && current !== row.on) throw stale();
    return { ref, on: row.on, current };
  }));
  for (const { ref, on, current } of values) {
    if (on !== current) transaction.set(ref, { talkToUs: on, updatedAt: now(), updatedByUid: uid }, { merge: true });
  }
  return { saved: true };
}

export async function managePushDestinations(db, auth, uid, payload) {
  if (!payload || typeof payload !== "object") throw bad("Choose an action.");
  const action = payload.action;
  const code = action === "add" || action === "code" ? randomBytes(5).toString("hex").toUpperCase() : "";
  return db.runTransaction(async transaction => {
    await requireSpu(db, auth, uid, transaction);
    if (action === "users" || action === "devices") {
      return saveSwitches(db, transaction, uid, payload, action === "devices");
    }
    const id = action === "add" ? parseMobile(payload.mobileNumber) : payload.id;
    const [rowRef, bindingRef] = refs(db, id);
    const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
    const audit = { updatedAt: now(), updatedByUid: uid };
    if (action === "add") {
      if (row.exists || binding.exists) throw new HttpsError("already-exists", "That mobile number is already listed.");
      transaction.create(rowRef, { mobileNumber: "+" + id, talkToUs: false, pairingState: "PENDING", createdAt: now(), ...audit });
      transaction.create(bindingRef, { codeHash: hash(code), expiresAt: Timestamp.fromMillis(Date.now() + tenMinutes) });
      return { code };
    }
    if (!row.exists) throw missing();
    if (action === "remove") {
      transaction.delete(rowRef);
      transaction.delete(bindingRef);
      return { removed: true };
    }
    if (action === "code" && row.get("pairingState") !== "PAIRED") {
      transaction.update(rowRef, { pairingState: "PENDING", ...audit });
      transaction.set(bindingRef, { codeHash: hash(code), expiresAt: Timestamp.fromMillis(Date.now() + tenMinutes) });
      return { code };
    }
    if (action === "confirm") {
      if (row.get("pairingState") !== "CLAIMED" || expired(binding)
        || !matches(payload.confirmation, binding.get("confirmationHash"))) {
        throw denied();
      }
      transaction.update(rowRef, { pairingState: "PAIRED", ...audit });
      transaction.update(bindingRef, { expiresAt: FieldValue.delete(), confirmationHash: FieldValue.delete() });
      return { paired: true };
    }
    throw stale();
  });
}

export async function managePushHandset(db, payload) {
  const { code, id, deviceKey, token, installationId } = payload ?? {};
  if (typeof token !== "string" || !tokenPattern.test(token)) throw bad("Android could not obtain a notification address.");
  if (id !== undefined) {
    if (typeof deviceKey !== "string" || !hex.test(deviceKey)) throw denied();
    const [rowRef, bindingRef] = refs(db, id);
    return db.runTransaction(async transaction => {
      const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
      if (!row.exists || !binding.exists) throw new HttpsError("failed-precondition", "Register this phone again.");
      if (!matches(deviceKey, binding.get("deviceKeyHash"))) throw denied();
      if (row.get("pairingState") === "CLAIMED" && expired(binding)) {
        throw new HttpsError("failed-precondition", "The pairing code expired.");
      }
      if (binding.get("token") !== token) transaction.update(bindingRef, { token });
      return { paired: row.get("pairingState") === "PAIRED" };
    });
  }
  if (typeof code !== "string" || !/^[0-9A-F]{10}$/u.test(code)
    || typeof installationId !== "string" || !installationPattern.test(installationId)) throw bad("Enter the setup code from SPU.");
  const confirmation = String(randomInt(100000, 1000000));
  const credential = randomBytes(32).toString("hex");
  return db.runTransaction(async transaction => {
    const result = await transaction.get(db.collection(bindings).where("codeHash", "==", hash(code)).limit(2));
    if (result.size !== 1) throw denied();
    const binding = result.docs[0];
    const row = await transaction.get(db.collection(root).doc(binding.id));
    const prior = await transaction.get(db.collection(bindings).where("installationId", "==", installationId).limit(1));
    if (!prior.empty) throw new HttpsError("already-exists", "This phone is already paired with another device entry.");
    if (!row.exists || row.get("pairingState") !== "PENDING" || expired(binding)) {
      throw denied();
    }
    transaction.update(row.ref, { pairingState: "CLAIMED", updatedAt: now() });
    transaction.set(binding.ref, {
      token, installationId, deviceKeyHash: hash(credential),
      confirmationHash: hash(confirmation), expiresAt: Timestamp.fromMillis(Date.now() + tenMinutes),
    });
    return { id: row.id, deviceKey: credential, confirmation };
  });
}

async function retireToken(db, id, token) {
  const [rowRef, bindingRef] = refs(db, id);
  await db.runTransaction(async transaction => {
    const [row, binding] = await Promise.all([transaction.get(rowRef), transaction.get(bindingRef)]);
    if (row.exists && binding.get("token") === token) {
      transaction.update(rowRef, { pairingState: "PENDING", updatedAt: now() });
      transaction.set(bindingRef, {});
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

export const setSpuPushDestinations = onCall({ maxInstances: 2, concurrency: 4 }, request => {
  checkDev();
  return managePushDestinations(getFirestore(), getAuth(), request.auth?.uid, request.data);
});

export const pairSpuPushDevice = onCall({ maxInstances: 2, concurrency: 4 }, request => {
  checkDev();
  return managePushHandset(getFirestore(), request.data);
});
