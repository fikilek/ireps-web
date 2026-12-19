import assert from "node:assert/strict";
import test from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { acceptCarrierDelivery } from "../talkToUs/androidDeviceVerification.js";
import { submitDeviceVerificationSms } from "../talkToUs/smsPortal.js";
import { managePushDestinations } from "../talkToUs/spuPushDestinations.js";

const host = process.env.FIRESTORE_EMULATOR_HOST;

test("SMSPortal opt-out blocks registration and invalidates a late delivery", { skip: !host, timeout: 25000 }, async t => {
  assert.match(host, /^127[.]0[.]0[.]1:[0-9]+$/u);
  const app = initializeApp({ projectId: "demo-ireps-sms-optout" }, "opt-out");
  const db = getFirestore(app);
  t.after(async () => {
    await db.terminate();
    await deleteApp(app);
  });
  const id = "27820009235";
  const uid = "opt-out-spu";
  await db.collection("users").doc(uid).set({
    accountStatus: "ACTIVE", employment: { role: "SPU", serviceProvider: { id: "smarsId" } },
  });
  const auth = { getUser: async () => ({ disabled: false }) };
  const credentials = { clientId: "stub", apiSecret: "stub" };
  let report;
  const send = (number, proof, customerId) => submitDeviceVerificationSms(number, proof, credentials, customerId,
    async (_, options) => {
      assert.equal(JSON.parse(options.body).SendOptions.CheckOptOuts, true);
      report = { phoneNumber: id, customerId, status: "DELIVRD", eventId: "123" };
      return Response.json({ eventId: 123, messages: 0, errorReport: { optedOuts: 1 } });
    }, "ireps2");
  const add = () => managePushDestinations(db, auth, uid, { action: "add", mobileNumber: "+" + id }, send);
  const device = db.collection("push_notification_devices").doc(id);
  const verification = db.collection("push_notification_verifications").doc(id);
  const binding = db.collection("push_notification_device_bindings").doc(id);
  await assert.rejects(add(), { code: "unavailable" });
  assert.ok(report);
  assert.equal((await verification.get()).exists, false);
  await acceptCarrierDelivery(db, report);
  for (const ref of [device, verification, binding]) assert.equal((await ref.get()).exists, false);

  const original = { mobileNumber: "+" + id, pairingState: "PAIRED", talkToUs: false };
  await device.create(original);
  await assert.rejects(add(), { code: "unavailable" });
  assert.deepEqual((await device.get()).data(), original);
  assert.equal((await verification.get()).exists, false);
  await device.delete();
  await db.collection("users").doc(uid).delete();
});
