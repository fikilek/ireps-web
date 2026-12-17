import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

const attempts = "push_notification_verifications";
const lifetimeMs = 45_000;
const mobilePattern = /^27[1-9]\d{8}$/u;
const proofPattern = /^[0-9a-f]{32}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const installationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const tokenPattern = /^[\w:-]{20,4096}$/u;
const hash = value => createHash("sha256").update(value).digest("hex");

const unverified = () => new HttpsError("permission-denied", "This Android verification is invalid or has expired.");
const timedOut = () => new HttpsError("deadline-exceeded", "The phone did not respond. Open iREPS DEV on that phone and try again.");
const unavailable = () => new HttpsError("unavailable", "iREPS could not send a verification SMS. Try again.");

export function verificationRef(db, id) {
  return db.collection(attempts).doc(id);
}

function waitForReceipt(ref, codeHash, deadline) {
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
      if (snapshot.get("codeHash") !== codeHash) {
        finish(new HttpsError("aborted", "This device check ended. Try adding the device again."));
        return;
      }
      const status = snapshot.get("status");
      if (status === "VERIFIED") finish(null, snapshot);
      if (status === "NOTIFICATIONS_OFF") {
        finish(new HttpsError("failed-precondition", "iREPS notifications are turned off on this phone."));
      }
      if (status === "PUSH_UNAVAILABLE") {
        finish(new HttpsError("failed-precondition", "iREPS could not register this phone for Android push."));
      }
    }, () => finish(new HttpsError("unavailable", "iREPS could not check the phone's response. Try again.")));
  });
}

export async function requestAndroidVerification(db, id, sendSms) {
  if (!mobilePattern.test(id)) {
    throw new HttpsError("invalid-argument", "Enter a South African mobile number.");
  }
  const proof = randomBytes(16).toString("hex");
  const codeHash = hash(proof);
  const ref = verificationRef(db, id);
  const deadline = Date.now() + lifetimeMs;

  await db.runTransaction(async transaction => {
    const attempt = await transaction.get(ref);
    if ((attempt.get("expiresAt")?.toMillis() ?? 0) > Date.now()) {
      throw new HttpsError("already-exists", "This number is already being checked. Wait for the result before trying again.");
    }
    transaction.set(ref, {
      codeHash, expiresAt: Timestamp.fromMillis(deadline), status: "WAITING",
    });
  });

  try {
    const sent = await sendSms("+" + id, proof);
    if (sent.status === "FAILED") throw unavailable();
    return await waitForReceipt(ref, codeHash, deadline);
  } catch (error) {
    await db.runTransaction(async transaction => {
      const current = await transaction.get(ref);
      if (current.get("codeHash") === codeHash) transaction.delete(ref);
    });
    if (error instanceof HttpsError) throw error;
    throw unavailable();
  }
}

export async function acceptAndroidVerification(db, data) {
  const { mobileNumber, proof, installationId, deviceKey, token, pushStatus } = data ?? {};
  if (typeof mobileNumber !== "string" || typeof proof !== "string" || !proofPattern.test(proof)
    || !mobileNumber.startsWith("+") || !mobilePattern.test(mobileNumber.slice(1))) throw unverified();

  const status = pushStatus === "READY" ? "VERIFIED" : pushStatus;
  if (!["VERIFIED", "NOTIFICATIONS_OFF", "PUSH_UNAVAILABLE"].includes(status)) throw unverified();
  if (status === "VERIFIED" && (typeof installationId !== "string" || !installationPattern.test(installationId)
    || typeof deviceKey !== "string" || !digestPattern.test(deviceKey)
    || typeof token !== "string" || !tokenPattern.test(token))) throw unverified();

  const ref = verificationRef(db, mobileNumber.slice(1));
  const suppliedHash = Buffer.from(hash(proof), "hex");
  return db.runTransaction(async transaction => {
    const current = await transaction.get(ref);
    const expectedHash = current.get("codeHash");
    if (typeof expectedHash !== "string" || !digestPattern.test(expectedHash)
      || !timingSafeEqual(suppliedHash, Buffer.from(expectedHash, "hex"))
      || (current.get("expiresAt")?.toMillis() ?? 0) <= Date.now()) throw unverified();

    const saved = current.get("status");
    if (saved === status && (status !== "VERIFIED" || current.get("deviceKeyHash") === hash(deviceKey))) {
      return { verified: status === "VERIFIED" };
    }
    if (saved !== "WAITING") throw unverified();
    transaction.update(ref, status === "VERIFIED" ? {
      status, installationId, token, deviceKeyHash: hash(deviceKey), verifiedAt: FieldValue.serverTimestamp(),
    } : { status });
    return { verified: status === "VERIFIED" };
  });
}
