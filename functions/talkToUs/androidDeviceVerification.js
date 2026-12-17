import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

const attempts = "push_notification_verifications";
const lifetimeMs = 45_000;
const linkLifetimeMs = 24 * 60 * 60 * 1000;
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
      expiresAt: Timestamp.fromMillis(deadline),
      confirmationExpiresAt: Timestamp.fromMillis(Date.now() + linkLifetimeMs),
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
    transaction.update(ref, {
      carrierStatus: status, providerEventId: event, carrierReportedAt: FieldValue.serverTimestamp(),
    });
  });
}

function requireProof(snapshot, proof) {
  if ((snapshot.get("confirmationExpiresAt")?.toMillis() ?? 0) <= Date.now()
    || !matchesHash(proof, snapshot.get("codeHash"))) throw unverified();
}

function matchesBinding(snapshot, installationId, deviceKey, proof) {
  return snapshot.get("installationId") === installationId
    && matchesHash(deviceKey, snapshot.get("deviceKeyHash"))
    && matchesHash(proof, snapshot.get("proofHash"));
}

function waitForRegistration(ref, proof, deadline) {
  return new Promise((resolve, reject) => {
    let unsubscribe;
    const finish = error => {
      clearTimeout(timer);
      unsubscribe?.();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => finish(timedOut()), Math.max(0, deadline - Date.now()));
    unsubscribe = ref.onSnapshot(snapshot => {
      try {
        requireProof(snapshot, proof);
        if (failedDeliveryStatuses.has(snapshot.get("carrierStatus"))) {
          finish(new HttpsError("failed-precondition", "The carrier could not deliver the verification SMS."));
        } else if (snapshot.get("registered") === true && snapshot.get("carrierStatus") === "DELIVRD") {
          finish();
        }
      } catch (error) {
        finish(error);
      }
    }, () => finish(new HttpsError("unavailable", "iREPS could not check device registration. Try the link again.")));
  });
}

export async function acceptAndroidVerification(db, data, messaging) {
  const { mobileNumber, proof, installationId, deviceKey, token, confirmation } = data ?? {};
  if (confirmation !== "SMS_LINK" || typeof mobileNumber !== "string"
    || !mobileNumber.startsWith("+") || !mobilePattern.test(mobileNumber.slice(1))
    || typeof proof !== "string" || !proofPattern.test(proof)
    || typeof installationId !== "string" || !installationPattern.test(installationId)
    || typeof deviceKey !== "string" || !digestPattern.test(deviceKey)
    || typeof token !== "string" || !tokenPattern.test(token)) throw unverified();

  const id = mobileNumber.slice(1);
  const ref = verificationRef(db, id);
  const rowRef = db.collection("push_notification_devices").doc(id);
  const bindings = db.collection("push_notification_device_bindings");
  const bindingRef = bindings.doc(id);
  const [attempt, existing] = await Promise.all([ref.get(), bindingRef.get()]);
  if (matchesBinding(existing, installationId, deviceKey, proof)) return { verified: true };
  requireProof(attempt, proof);
  if (attempt.get("registered") !== true) {
    await waitForRegistration(ref, proof, (attempt.get("expiresAt")?.toMillis() ?? 0) + 2000);
  }

  try {
    await messaging.send({ token, data: { type: "validateAndroidPush" } }, true);
  } catch {
    throw new HttpsError("failed-precondition", "iREPS could not verify this Android push address.");
  }

  return db.runTransaction(async transaction => {
    const [current, row, savedBinding, related] = await Promise.all([
      transaction.get(ref), transaction.get(rowRef), transaction.get(bindingRef),
      transaction.get(bindings.where("installationId", "==", installationId).limit(2)),
    ]);
    if (matchesBinding(savedBinding, installationId, deviceKey, proof)) return { verified: true };
    requireProof(current, proof);
    if (current.get("registered") !== true || current.get("carrierStatus") !== "DELIVRD"
      || !row.exists || row.get("verificationMethod") !== "CARRIER_SMS"
      || row.get("pushConfirmedAt")
      || related.docs.some(item => item.id !== id)) throw unverified();
    transaction.set(bindingRef, {
      installationId, token, deviceKeyHash: hash(deviceKey), proofHash: hash(proof),
    });
    transaction.update(rowRef, { pushConfirmedAt: FieldValue.serverTimestamp() });
    transaction.delete(ref);
    return { verified: true };
  });
}
