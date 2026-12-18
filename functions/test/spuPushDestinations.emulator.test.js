import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, where } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { acceptAndroidVerification, acceptCarrierDelivery } from "../talkToUs/androidDeviceVerification.js";
import { dispatchTalkToUsPush } from "../talkToUs/pushDelivery.js";
import { acceptTalkToUsPushReceipt, managePushDestinations, managePushHandset } from "../talkToUs/spuPushDestinations.js";

const host = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = "demo-ireps-push-destinations";

test("SMS delivers the row and an Android link confirms push without enabling Talk To Us", { skip: !host, timeout: 25_000 }, async t => {
  assert.match(host, /^127\.0\.0\.1:\d+$/u);
  const app = initializeApp({ projectId }, projectId);
  const db = getFirestore(app);
  const clients = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: "127.0.0.1", port: Number(host.split(":")[1]),
      rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8"),
    },
  });
  t.after(async () => {
    await clients.cleanup();
    await db.terminate();
    await deleteApp(app);
  });
  await clients.clearFirestore();

  const profiles = { spu: ["SPU", "smarsId"], admin: ["ADM", "smarsId"], fieldworker: ["FWR", "anotherProvider"] };
  await Promise.all(Object.entries(profiles).map(([uid, [role, id]]) =>
    db.collection("users").doc(uid).set({ accountStatus: "ACTIVE", employment: { role, serviceProvider: { id } } })));
  const auth = { async getUser() { return { disabled: false }; } };
  const spu = clients.authenticatedContext("spu").firestore();
  const admin = clients.authenticatedContext("admin").firestore();
  const devices = "push_notification_devices";
  const policies = "push_notification_users";
  const privateBindings = "push_notification_device_bindings";
  const proofs = "push_notification_verifications";
  const readyDevices = client => query(collection(client, devices), where("pairingState", "==", "PAIRED"));
  const id = "27820000001";
  const token = "synthetic-spu-push-token";
  const calls = [];
  const checks = [];
  let rejectPushAddress = false;
  const messenger = {
    async send(message, dryRun) {
      assert.equal(dryRun, true);
      checks.push(message.token);
      if (rejectPushAddress) throw Object.assign(new Error(), { code: "messaging/registration-token-not-registered" });
    },
    async sendEach(messages) {
      calls.push(messages);
      return { successCount: messages.length, responses: messages.map(() => ({ success: true })) };
    },
  };
  const deviceKey = "a".repeat(64);
  const installationId = randomUUID();
  const smsCalls = [];
  let delivery = "FAILED";
  let smsSubmitted;

  async function sendSms(mobileNumber, proof, customerId) {
    smsCalls.push(mobileNumber);
    if (delivery === "FAILED") return { status: "FAILED" };
    const eventId = String(smsCalls.length + 500);
    const report = { phoneNumber: mobileNumber, customerId, eventId };
    if (delivery === "UNDELIV") await acceptCarrierDelivery(db, { ...report, status: delivery });
    else smsSubmitted.resolve({ report, proof });
    return { status: "PROVIDER_ACCEPTED", providerMessageId: eventId };
  }

  const manage = (payload, actor = "spu") => managePushDestinations(db, auth, actor, payload, sendSms);
  const send = async (project = "ireps2") => {
    const outbox = db.collection("talk_to_us_push_outbox").doc();
    await outbox.create({ status: "PENDING", enquiryId: outbox.id });
    await dispatchTalkToUsPush(db, auth, messenger, outbox, project);
    return [outbox.id, (await outbox.get()).get("status")];
  };

  assert.deepEqual((await getDocs(collection(spu, "users"))).docs.map(row => row.id).sort(), Object.keys(profiles).sort());
  assert.equal((await getDocs(collection(spu, policies))).size, 0);
  assert.equal((await getDocs(readyDevices(spu))).size, 0);
  await assertFails(getDocs(readyDevices(admin)));
  await assertFails(getDocs(collection(admin, policies)));
  await assertFails(getDocs(collection(spu, privateBindings)));
  await assertFails(getDocs(collection(spu, proofs)));
  await assertFails(setDoc(doc(spu, devices, id), { talkToUs: true }));
  await assert.rejects(manage({ action: "add", mobileNumber: "0820000001" }, "admin"), { code: "permission-denied" });

  await db.collection("talk_to_us_push_devices").doc(randomUUID()).create({
    version: 2, enrolledByUid: "spu", enabled: true, token: "synthetic-old-registration-token",
  });
  assert.equal((await send())[1], "SKIPPED");
  assert.equal(calls.length, 0);

  const row = db.collection(devices).doc(id);
  const proofRecord = db.collection(proofs).doc(id);
  const add = () => manage({ action: "add", mobileNumber: "082 000 0001" });
  await assert.rejects(manage({ action: "add", mobileNumber: "abcdefgh" }), { code: "invalid-argument" });
  assert.deepEqual(smsCalls, []);
  await assert.rejects(add(), { code: "unavailable" });
  assert.equal((await row.get()).exists, false);
  assert.deepEqual(checks, []);

  await db.collection(devices).doc("27820000002").create({ pairingState: "PENDING", talkToUs: false });
  const initial = Promise.withResolvers();
  const added = Promise.withResolvers();
  const stopDevices = onSnapshot(readyDevices(spu), { includeMetadataChanges: true }, snapshot => {
    if (snapshot.metadata.fromCache) return;
    if (snapshot.empty) initial.resolve(true);
    else added.resolve(snapshot.docs[0].data());
  }, error => { initial.reject(error); added.reject(error); });
  t.after(stopDevices);
  await initial.promise;

  delivery = "UNDELIV";
  await assert.rejects(add(), { code: "failed-precondition", message: /carrier could not deliver/ });
  assert.equal((await row.get()).exists, false);
  assert.equal((await proofRecord.get()).exists, false);
  assert.deepEqual(checks, []);

  delivery = "WAITING";
  smsSubmitted = Promise.withResolvers();
  const adding = add();
  const { report, proof } = await smsSubmitted.promise;
  assert.equal((await row.get()).exists, false);
  assert.equal((await proofRecord.get()).get("carrierStatus"), "WAITING");
  await assert.rejects(add(), { code: "already-exists" });
  await acceptCarrierDelivery(db, { ...report, status: "DELIVRD", customerId: "a".repeat(48) });
  await acceptCarrierDelivery(db, { ...report, status: "SUBMITD" });
  assert.equal((await row.get()).exists, false);
  assert.equal(smsCalls.length, 3);
  await acceptCarrierDelivery(db, { ...report, status: "DELIVRD" });
  assert.deepEqual(await adding, { added: true });
  const addedRow = await added.promise;
  assert.equal(addedRow.talkToUs, false);
  assert.equal(addedRow.verificationMethod, "CARRIER_SMS");
  assert.deepEqual(checks, []);
  assert.equal((await db.collection(privateBindings).doc(id).get()).exists, false);
  assert.equal(addedRow.createdByUid, "spu");
  assert.ok(addedRow.createdAt);
  assert.ok(addedRow.smsDeliveredAt);
  assert.equal(addedRow.updatedAt, undefined);
  assert.equal(addedRow.pushConfirmedAt, undefined);
  await assertFails(getDoc(doc(spu, devices, "27820000002")));

  const switchDevice = (on, previous) => manage({ action: "devices", changes: [{ id, on, previous }] });
  assert.equal((await send())[1], "SKIPPED");
  const androidData = { mobileNumber: report.phoneNumber, proof, confirmation: "SMS_LINK", installationId, deviceKey, token };
  await assert.rejects(acceptAndroidVerification(db, { ...androidData, confirmation: undefined }, messenger),
    { code: "permission-denied" });
  await assert.rejects(acceptAndroidVerification(db, { ...androidData, proof: "f".repeat(32) }, messenger),
    { code: "permission-denied" });
  rejectPushAddress = true;
  await assert.rejects(acceptAndroidVerification(db, androidData, messenger), { code: "failed-precondition" });
  assert.equal((await row.get()).get("pushConfirmedAt"), undefined);
  rejectPushAddress = false;

  // A fresh link preserves the existing row, and a tap can arrive before the DLR.
  await proofRecord.update({ expiresAt: new Date(Date.now() - 1) });
  smsSubmitted = Promise.withResolvers();
  const resending = add();
  const resend = await smsSubmitted.promise;
  await assert.rejects(acceptAndroidVerification(db, androidData, messenger), { code: "permission-denied" });
  const ready = Promise.withResolvers();
  const stopReady = onSnapshot(readyDevices(spu), snapshot => {
    if (snapshot.docs[0]?.get("pushConfirmedAt")) ready.resolve(snapshot.docs[0].data());
  }, ready.reject);
  t.after(stopReady);
  const confirm = { ...androidData, proof: resend.proof };
  const confirming = acceptAndroidVerification(db, confirm, messenger);
  assert.equal((await row.get()).get("pushConfirmedAt"), undefined);
  await acceptCarrierDelivery(db, { ...resend.report, status: "DELIVRD" });
  assert.deepEqual(await resending, { added: false, resent: true });
  assert.deepEqual(await confirming, { verified: true });
  const confirmed = await ready.promise;
  assert.equal(confirmed.talkToUs, false);
  assert.equal(confirmed.updatedAt, undefined);
  assert.equal(confirmed.createdByUid, addedRow.createdByUid);
  assert.ok(confirmed.createdAt.isEqual(addedRow.createdAt));
  assert.equal((await send())[1], "SKIPPED");
  assert.deepEqual(await acceptAndroidVerification(db, confirm, messenger), { verified: true });
  await assert.rejects(acceptAndroidVerification(db, { ...confirm, installationId: randomUUID() }, messenger),
    { code: "permission-denied" });
  assert.deepEqual(checks, [token, token]);
  assert.equal((await proofRecord.get()).exists, false);
  await assert.rejects(add(), { code: "already-exists" });
  assert.deepEqual(await managePushHandset(db, { id, token, deviceKey }), { paired: true });
  await switchDevice(true, false);
  const changed = (await row.get()).data();
  assert.equal(changed.updatedByUid, "spu");
  assert.ok(changed.updatedAt);
  assert.equal(changed.createdAt.toMillis(), addedRow.createdAt.toMillis());
  const [enquiryId, status] = await send();
  assert.equal(status, "PROVIDER_ACCEPTED");
  assert.equal(calls.length, 1);
  const [message] = calls[0];
  assert.equal(message.token, token);
  assert.equal(message.data.type, "talkToUsEnquiry");
  assert.equal(message.data.enquiryId, enquiryId);
  assert.match(message.data.receiptProof, /^[0-9a-f]{64}$/u);
  const summary = db.collection("talk_to_us_push_deliveries").doc(enquiryId);
  assert.equal((await summary.get()).exists, false);
  await assertFails(getDocs(collection(spu, "talk_to_us_push_outbox", enquiryId, "destinations")));
  await assertFails(getDocs(collection(admin, "talk_to_us_push_deliveries")));
  await assertFails(setDoc(doc(spu, summary.path), { count: 3 }));
  const receipt = { enquiryId, id, deviceKey, proof: message.data.receiptProof };
  await assert.rejects(acceptTalkToUsPushReceipt(db, { ...receipt, proof: "f".repeat(64) }), { code: "permission-denied" });
  await assert.rejects(acceptTalkToUsPushReceipt(db, { ...receipt, deviceKey: "b".repeat(64) }), { code: "permission-denied" });
  await acceptTalkToUsPushReceipt(db, receipt);
  const receiptDoc = doc(spu, summary.path, "devices", id);
  const firstReceipt = (await getDoc(receiptDoc)).data();
  assert.equal(firstReceipt.mobileNumber, "+" + id);
  assert.ok(firstReceipt.deliveredAt.toMillis());
  await acceptTalkToUsPushReceipt(db, receipt);
  assert.deepEqual((await getDoc(receiptDoc)).data(), firstReceipt);
  assert.equal((await getDoc(doc(spu, summary.path))).data().count, 1);

  await manage({ action: "users", changes: [{ id: "fieldworker", on: true, previous: false }] });
  const policy = doc(spu, policies, "fieldworker");
  assert.equal((await getDoc(policy)).data().talkToUs, true);
  await assertFails(setDoc(policy, { talkToUs: false }));
  assert.equal((await send())[1], "PROVIDER_ACCEPTED");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].map(message => message.token), [token]);
  await switchDevice(false, true);
  assert.equal((await send())[1], "SKIPPED");
  await manage({ action: "remove", id });
  assert.equal((await getDocs(readyDevices(spu))).size, 0);
  assert.equal((await db.collection(privateBindings).doc(id).get()).exists, false);
  await assert.rejects(managePushHandset(db, { id, token, deviceKey }), { code: "failed-precondition" });
  assert.equal((await send())[1], "SKIPPED");

  const ids = ["27820000003", "27820000004", "27820000005"];
  const credentials = ids.map((id, index) => ({ id, deviceKey: String(index + 1).repeat(64) }));
  for (const { id, deviceKey } of credentials) {
    await db.collection(devices).doc(id).create({ pairingState: "PAIRED", talkToUs: true, pushConfirmedAt: new Date() });
    await db.collection(privateBindings).doc(id).create({
      token: "synthetic-device-token-" + id,
      deviceKeyHash: createHash("sha256").update(deviceKey).digest("hex"),
    });
  }
  const [laterEnquiry, laterStatus] = await send("ireps-test");
  assert.equal(laterStatus, "PROVIDER_ACCEPTED");
  const proofsByToken = new Map(calls.at(-1).map(message => [message.token, message.data.receiptProof]));
  assert.equal(new Set(proofsByToken.values()).size, 3);
  const confirmDevice = ({ id, deviceKey }) => acceptTalkToUsPushReceipt(db, {
    enquiryId: laterEnquiry, id, deviceKey, proof: proofsByToken.get("synthetic-device-token-" + id),
  });
  const counts = doc(spu, "talk_to_us_push_deliveries", laterEnquiry);
  await confirmDevice(credentials[0]);
  assert.equal((await getDoc(counts)).data().count, 1);
  await Promise.all([confirmDevice(credentials[1]), confirmDevice(credentials[2]), confirmDevice(credentials[2])]);
  assert.equal((await getDoc(counts)).data().count, 3);
  assert.equal((await getDocs(collection(spu, counts.path, "devices"))).size, 3);
  await assertFails(getDocs(collection(admin, counts.path, "devices")));
});
