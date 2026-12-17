import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { dispatchTalkToUsPush } from "../talkToUs/pushDelivery.js";
import { managePushDestinations, managePushHandset } from "../talkToUs/spuPushDestinations.js";

const host = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = "demo-ireps-push-destinations";

test("SPU manages independent User and Device destinations in a clean directory", { skip: !host }, async t => {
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
  const manage = (payload, actor = "spu") => managePushDestinations(db, auth, actor, payload);
  const spu = clients.authenticatedContext("spu").firestore();
  const admin = clients.authenticatedContext("admin").firestore();
  const devices = "push_notification_devices";
  const policies = "push_notification_users";
  const privateBindings = "push_notification_device_bindings";
  const id = "27820000001";
  const token = "synthetic-spu-push-token";
  const calls = [];
  const messenger = {
    async sendEachForMulticast(message) {
      calls.push(message);
      return { successCount: message.tokens.length, responses: message.tokens.map(() => ({ success: true })) };
    },
  };
  const send = async () => {
    const outbox = db.collection("talk_to_us_push_outbox").doc();
    await outbox.create({ status: "PENDING", enquiryId: outbox.id });
    await dispatchTalkToUsPush(db, auth, messenger, outbox, "ireps2");
    return [outbox.id, (await outbox.get()).get("status")];
  };

  assert.deepEqual((await getDocs(collection(spu, "users"))).docs.map(row => row.id).sort(), Object.keys(profiles).sort());
  assert.equal((await getDocs(collection(spu, policies))).size, 0);
  assert.equal((await getDocs(collection(spu, devices))).size, 0);
  await assertFails(getDocs(collection(admin, devices)));
  await assertFails(getDocs(collection(admin, policies)));
  await assertFails(getDocs(collection(spu, privateBindings)));
  await assertFails(setDoc(doc(spu, devices, id), { talkToUs: true }));
  await assert.rejects(manage({ action: "add", mobileNumber: "0820000001" }, "admin"), { code: "permission-denied" });

  await db.collection("talk_to_us_push_devices").doc(randomUUID()).create({
    version: 2, enrolledByUid: "spu", enabled: true, token: "synthetic-old-registration-token",
  });
  assert.equal((await send())[1], "SKIPPED");
  assert.equal(calls.length, 0);

  const { code } = await manage({ action: "add", mobileNumber: "082 000 0001" });
  const row = db.collection(devices).doc(id);
  assert.equal((await row.get()).get("talkToUs"), false);
  const switchDevice = (on, previous) => manage({ action: "devices", changes: [{ id, on, previous }] });
  await switchDevice(true, false);
  assert.equal((await send())[1], "SKIPPED");
  const installationId = randomUUID();
  const receipt = await managePushHandset(db, { token, installationId, code });
  assert.equal(receipt.id, id);
  assert.equal((await send())[1], "SKIPPED");
  await assert.rejects(manage({ action: "confirm", id, confirmation: "9999999" }), { code: "permission-denied" });
  await manage({ action: "confirm", id, confirmation: receipt.confirmation });
  assert.equal((await row.get()).get("pairingState"), "PAIRED");
  await assert.rejects(managePushHandset(db, { token, installationId, code }), { code: "permission-denied" });
  const [enquiryId, status] = await send();
  assert.equal(status, "PROVIDER_ACCEPTED");
  assert.deepEqual(calls, [{
    tokens: [token], android: { priority: "high" }, data: { type: "talkToUsEnquiry", enquiryId },
  }]);

  await manage({ action: "users", changes: [{ id: "fieldworker", on: true, previous: false }] });
  const policy = doc(spu, policies, "fieldworker");
  assert.equal((await getDoc(policy)).data().talkToUs, true);
  await assertFails(setDoc(policy, { talkToUs: false }));
  assert.equal((await send())[1], "PROVIDER_ACCEPTED");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].tokens, [token]);
  await switchDevice(false, true);
  assert.equal((await send())[1], "SKIPPED");
  await manage({ action: "remove", id });
  assert.equal((await getDocs(collection(spu, devices))).size, 0);
  assert.equal((await db.collection(privateBindings).doc(id).get()).exists, false);
  await assert.rejects(managePushHandset(db, { id, token, deviceKey: receipt.deviceKey }), { code: "failed-precondition" });
  assert.equal((await send())[1], "SKIPPED");
});
