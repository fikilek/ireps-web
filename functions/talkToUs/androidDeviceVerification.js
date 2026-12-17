import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

const attempts = "push_notification_verifications";
const lifetimeMs = 45_000;
const mobilePattern = /^27[1-9]\d{8}$/u;
const proofPattern = /^[0-9a-f]{32}$/u;
const referencePattern = /^[0-9a-f]{48}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const installationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const tokenPattern = /^[\w:-]{20,4096}$/u;
const failedDeliveryStatuses = new Set(["UNDELIV", "EXPIRED", "BLIST", "CANCELLED", "NOROUTE"]);
const hash = value => createHash("sha256").update(value).digest("hex");

const unverified = () => new HttpsError("permission-denied", "This Android verification is invalid or has expired.");
const timedOut = () => new HttpsError("deadline-exceeded", "The carrier has not confirmed SMS delivery. Try again.");
const unavailable = () => new HttpsError("unavailable", "iREPS could not send a verification SMS. Try again.");

export function verificationRef(db, id) {
  return db.collection(attempts).doc(id);
}

function matchesHash(value, expected) {
  return typeof expected === "string" && digestPattern.test(expected)
    && timingSafeEqual(Buffer.from(hash(value), "hex"), Buffer.from(expected, "hex"));
}

function active(snapshot) {
  return (snapshot.get("expiresAt")?.toMillis() ?? 0) > Date.now();
}

function waitForDelivery(ref, referenceHash, deadline) {
  return new Promise((resolve, reject) => {
    let unsubscribe;
    const finish = (error, receipt) => {
      clearTimeout(timer);
      unsubscribe?.();
      if (error) reject(error);
      else resolve(receipt);
    };
    const timer = setTimeout(() => finish(timedOut()), Math.max(0, deadline - Date.now()));
    unsubscribe = ref.onSnapshot(snapshot => {
      if (snapshot.get("carrierReferenceHash") !== referenceHash) {
        finish(new HttpsError("aborted", "This SMS delivery check ended. Try adding the device again."));
        return;
      }
      const status = snapshot.get("carrierStatus");
      if (status === "DELIVRD") finish(null, snapshot);
      if (failedDeliveryStatuses.has(status)) {
        finish(new HttpsError("failed-precondition", "The carrier could not deliver the verification SMS to this number."));
      }
    }, () => finish(new HttpsError("unavailable", "iREPS could not check SMS delivery. Try again.")));
  });
}

export async function requestSmsDelivery(db, id, sendSms) {
  if (!mobilePattern.test(id)) throw new HttpsError("invalid-argument", "Enter a South African mobile number.");
  const proof = randomBytes(16).toString("hex");
  const reference = randomBytes(24).toString("hex");
  const referenceHash = hash(reference);
  const ref = verificationRef(db, id);
  const deadline = Date.now() + lifetimeMs;

  await db.runTransaction(async transaction => {
    const attempt = await transaction.get(ref);
    if (active(attempt)) {
      throw new HttpsError("already-exists", "This number is already being checked. Wait for the result before trying again.");
    }
    transaction.set(ref, {
      codeHash: hash(proof), carrierReferenceHash: referenceHash, carrierStatus: "WAITING",
      expiresAt: Timestamp.fromMillis(deadline), status: "WAITING",
    });
  });

  try {
    const sent = await sendSms("+" + id, proof, reference);
    if (sent.status === "FAILED") throw unavailable();
    if (sent.providerMessageId) {
      await db.runTransaction(async transaction => {
        const current = await transaction.get(ref);
        if (current.get("carrierReferenceHash") !== referenceHash || !active(current)) throw timedOut();
        const observedEvent = current.get("providerEventId");
        if (observedEvent && observedEvent !== sent.providerMessageId) throw unavailable();
        if (!observedEvent) transaction.update(ref, { providerEventId: sent.providerMessageId });
      });
    }
    return await waitForDelivery(ref, referenceHash, deadline);
  } catch (error) {
    await db.runTransaction(async transaction => {
      const current = await transaction.get(ref);
      if (current.get("carrierReferenceHash") === referenceHash) transaction.delete(ref);
    });
    if (error instanceof HttpsError) throw error;
    throw unavailable();
  }
}

export async function acceptCarrierDelivery(db, input) {
  const { phoneNumber, customerId, status, eventId } = input ?? {};
  const id = typeof phoneNumber === "string" ? phoneNumber.replace(/^\+/u, "") : "";
  const event = typeof eventId === "string" || Number.isSafeInteger(eventId) ? String(eventId) : "";
  if (!mobilePattern.test(id) || typeof customerId !== "string" || !referencePattern.test(customerId)
    || !/^[1-9]\d{0,23}$/u.test(event) || (status !== "DELIVRD" && !failedDeliveryStatuses.has(status))) return;

  const ref = verificationRef(db, id);
  await db.runTransaction(async transaction => {
    const current = await transaction.get(ref);
    if (!active(current) || current.get("carrierStatus") !== "WAITING"
      || !matchesHash(customerId, current.get("carrierReferenceHash"))) return;
    const expectedEvent = current.get("providerEventId");
    if (expectedEvent && expectedEvent !== event) return;
    transaction.update(ref, { carrierStatus: status, providerEventId: event });
  });
}

function requireProof(snapshot, proof) {
  if (!active(snapshot) || !matchesHash(proof, snapshot.get("codeHash"))) throw unverified();
}

export async function acceptAndroidVerification(db, data, messaging) {
  const { mobileNumber, proof, installationId, deviceKey, token, pushStatus } = data ?? {};
  if (typeof mobileNumber !== "string" || typeof proof !== "string" || !proofPattern.test(proof)
    || !mobileNumber.startsWith("+") || !mobilePattern.test(mobileNumber.slice(1))) throw unverified();
  const id = mobileNumber.slice(1);
  const ref = verificationRef(db, id);
  requireProof(await ref.get(), proof);
  if (pushStatus === "NOTIFICATIONS_OFF" || pushStatus === "PUSH_UNAVAILABLE") return { verified: false };
  if (pushStatus !== "READY" || typeof installationId !== "string" || !installationPattern.test(installationId)
    || typeof deviceKey !== "string" || !digestPattern.test(deviceKey)
    || typeof token !== "string" || !tokenPattern.test(token)) throw unverified();

  try {
    await messaging.send({ token, data: { type: "validateAndroidPush" } }, true);
  } catch {
    throw new HttpsError("failed-precondition", "iREPS could not verify this Android push address.");
  }

  const devices = db.collection("push_notification_devices");
  const bindings = db.collection("push_notification_device_bindings");
  const deviceKeyHash = hash(deviceKey);
  const binding = { installationId, token, deviceKeyHash };
  return db.runTransaction(async transaction => {
    const current = await transaction.get(ref);
    requireProof(current, proof);
    if (current.get("status") === "VERIFIED"
      && (current.get("installationId") !== installationId || current.get("deviceKeyHash") !== deviceKeyHash)) {
      throw unverified();
    }
    if (current.get("registered") === true) {
      const [row, savedBinding, related] = await Promise.all([
        transaction.get(devices.doc(id)), transaction.get(bindings.doc(id)),
        transaction.get(bindings.where("installationId", "==", installationId).limit(2)),
      ]);
      if (!row.exists || row.get("verificationMethod") !== "CARRIER_SMS"
        || related.docs.some(item => item.id !== id)
        || (savedBinding.exists && savedBinding.get("deviceKeyHash") !== deviceKeyHash)) throw unverified();
      transaction.set(bindings.doc(id), binding);
      transaction.delete(ref);
    } else {
      transaction.update(ref, { ...binding, status: "VERIFIED", verifiedAt: FieldValue.serverTimestamp() });
    }
    return { verified: true };
  });
}
