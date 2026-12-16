import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { saveTalkToUsAccess } from "../talkToUs/accessSettings.js";
import { dispatchTalkToUsPush, updatePushRegistration } from "../talkToUs/pushDelivery.js";

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const projectId = "demo-talk-to-us-device-push";
const sponsor = "sales-device-sponsor";
const manager = "spu-device-manager";
const ordinaryAdmin = "admin-device-ineligible";
const firstToken = "synthetic-installation-token-v2-one";
const nextToken = "synthetic-installation-token-v2-rotated";
const oldToken = "synthetic-installation-token-v1-only";

const policy = (access = true, push = true) => ({ accessEnabled: access, pushEnabled: push, androidDeviceCount: 0 });
const smars = role => ({ accountStatus: "ACTIVE", employment: { role, serviceProvider: { id: "smarsId" } } });

test("DEV device enrollment, proof-only lifecycle, legacy counts and dispatch", {
  skip: !firestoreHost || !authHost,
}, async t => {
  assert.match(firestoreHost, /^127\.0\.0\.1:\d+$/u);
  assert.match(authHost, /^127\.0\.0\.1:\d+$/u);
  const app = initializeApp({ projectId }, "talk-to-us-device-push");
  const db = getFirestore(app);
  const auth = getAuth(app);
  const clients = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: "127.0.0.1", port: Number(firestoreHost.split(":")[1]),
      rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8"),
    },
  });
  t.after(async () => {
    await clients.cleanup();
    await db.terminate();
    await deleteApp(app);
  });
  const account = uid => db.collection("users").doc(uid);
  const grants = uid => db.collection("talk_to_us_access").doc(uid);
  const installations = id => db.collection("talk_to_us_push_devices").doc(id);

  await Promise.all([
    account(sponsor).set(smars("SALES")), grants(sponsor).set(policy()), auth.createUser({ uid: sponsor }),
    account(manager).set(smars("SPU")), grants(manager).set(policy()), auth.createUser({ uid: manager }),
    account(ordinaryAdmin).set(smars("ADM")), grants(ordinaryAdmin).set(policy()), auth.createUser({ uid: ordinaryAdmin }),
  ]);

  const install = randomUUID();
  const otherInstall = randomUUID();
  const legacyOnly = randomUUID();
  const register = (uid, payload, project = "ireps2") => updatePushRegistration(db, auth, uid, payload, project);
  const v2 = (installationId, token = firstToken) => ({ version: 2, installationId, enabled: true, token });
  const stop = (installationId, deviceKey) => ({ version: 2, installationId, enabled: false, deviceKey });
  const v1 = (installationId, token = firstToken) => ({ installationId, enabled: true, token });

  await assert.rejects(register(undefined, v2(install)), { code: "unauthenticated" });
  await assert.rejects(register(ordinaryAdmin, v2(install)), { code: "permission-denied" });
  await assert.rejects(register(sponsor, v2(install), "ireps-test"), { code: "unavailable" });
  await assert.rejects(register(sponsor, v2(install), "ireps-5c3e9"), { code: "unavailable" });
  await assert.rejects(register(sponsor, { ...v2(install), token: undefined }), { code: "invalid-argument" });
  assert.equal((await installations(install).get()).exists, false);

  await register(sponsor, v1(install));
  await assert.rejects(register(manager, v2(install)), { code: "permission-denied" });
  const granted = await register(sponsor, v2(install));
  assert.equal(granted.enabled, true);
  assert.ok(/^[a-f0-9]{64}$/u.test(granted.deviceKey));
  const upgraded = (await installations(install).get()).data();
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.enrolledByUid, sponsor);
  assert.equal(upgraded.uid, undefined);
  assert.equal(upgraded.deviceKeyHash, createHash("sha256").update(granted.deviceKey, "hex").digest("hex"));
  assert.equal(JSON.stringify(upgraded).includes(granted.deviceKey), false);
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 1);
  await assertFails(getDoc(doc(clients.authenticatedContext(manager).firestore(), "talk_to_us_push_devices", install)));
  await assertFails(getDoc(doc(clients.unauthenticatedContext().firestore(), "talk_to_us_push_devices", install)));

  assert.deepEqual(await register(sponsor, { installationId: install, enabled: false }), { enabled: false });
  assert.deepEqual((await installations(install).get()).data(), upgraded);
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 1);
  await assert.rejects(register(manager, { installationId: install, enabled: false }), { code: "permission-denied" });
  await assert.rejects(register(sponsor, v1(install, nextToken)), { code: "permission-denied" });
  await assert.rejects(register(manager, v2(install)), { code: "permission-denied" });
  await assert.rejects(register(undefined, { ...v2(install, nextToken), deviceKey: "a".repeat(64) }), { code: "permission-denied" });

  const recovered = await register(sponsor, v2(install));
  assert.ok(/^[a-f0-9]{64}$/u.test(recovered.deviceKey));
  assert.equal(recovered.deviceKey === granted.deviceKey, false);
  await assert.rejects(register(undefined, stop(install, granted.deviceKey)), { code: "permission-denied" });
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 1);
  assert.deepEqual(await register(undefined, { ...v2(install, nextToken), deviceKey: recovered.deviceKey }), { enabled: true });
  assert.equal((await installations(install).get()).get("token"), nextToken);

  await register(sponsor, v1(legacyOnly, oldToken));
  await grants(sponsor).update({ androidDeviceCount: FieldValue.delete() });
  await saveTalkToUsAccess(db, auth, manager, { changes: [{
    uid: sponsor, accessEnabled: true, pushEnabled: false,
    previousAccessEnabled: true, previousPushEnabled: true,
  }] });
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 2);

  // Device routing does not read the sponsoring user's role or grants at send.
  await account(sponsor).update({ accountStatus: "DISABLED" });
  await auth.updateUser(sponsor, { disabled: true });
  const outbox = async () => {
    const ref = db.collection("talk_to_us_push_outbox").doc();
    await ref.create({ status: "PENDING", enquiryId: ref.id });
    return ref;
  };
  const capture = [];
  const messenger = {
    async sendEachForMulticast(message) {
      capture.push(message);
      return { successCount: message.tokens.length, responses: message.tokens.map(() => ({ success: true })) };
    },
  };
  const devJob = await outbox();
  await dispatchTalkToUsPush(db, auth, messenger, devJob, "ireps2");
  assert.equal((await devJob.get()).get("status"), "PROVIDER_ACCEPTED");
  assert.deepEqual(capture, [{
    tokens: [nextToken],
    android: { priority: "high" },
    data: { type: "talkToUsEnquiry", enquiryId: devJob.id },
  }]);

  const outsideDev = await outbox();
  await dispatchTalkToUsPush(db, auth, messenger, outsideDev, "ireps-test");
  assert.equal((await outsideDev.get()).get("status"), "SKIPPED");
  assert.equal(capture.length, 1);

  await register(manager, v1(otherInstall, nextToken));
  const mixed = await outbox();
  await dispatchTalkToUsPush(db, auth, messenger, mixed, "ireps2");
  assert.equal((await mixed.get()).get("status"), "PROVIDER_ACCEPTED");
  assert.equal(capture.length, 2);
  assert.deepEqual(capture[1].tokens, [nextToken]);
  assert.equal(capture[1].android.notification, undefined);
  await register(manager, { installationId: otherInstall, enabled: false });

  const rotationDuringSend = await outbox();
  await dispatchTalkToUsPush(db, auth, {
    async sendEachForMulticast(message) {
      assert.deepEqual(message.tokens, [nextToken]);
      await register(undefined, { ...v2(install, firstToken), deviceKey: recovered.deviceKey });
      return { successCount: 0, responses: [{ error: { code: "messaging/registration-token-not-registered" } }] };
    },
  }, rotationDuringSend, "ireps2");
  assert.equal((await installations(install).get()).get("token"), firstToken);
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 2);

  const expiry = await outbox();
  await dispatchTalkToUsPush(db, auth, {
    async sendEachForMulticast(message) {
      assert.deepEqual(message.tokens, [firstToken]);
      return { successCount: 0, responses: [{ error: { code: "messaging/registration-token-not-registered" } }] };
    },
  }, expiry, "ireps2");
  assert.equal((await installations(install).get()).exists, false);
  assert.equal((await grants(sponsor).get()).get("androidDeviceCount"), 1);
  await assert.rejects(register(undefined, { ...v2(install), deviceKey: recovered.deviceKey }), { code: "failed-precondition" });
  assert.deepEqual(await register(undefined, stop(install, recovered.deviceKey)), { enabled: false });

  const fresh = await register(manager, v2(otherInstall, nextToken));
  assert.ok(/^[a-f0-9]{64}$/u.test(fresh.deviceKey));
  assert.equal((await grants(manager).get()).get("androidDeviceCount"), 1);
  const cancelledDuringRead = await outbox();
  const readAll = db.getAll.bind(db);
  let stopOnce = false;
  db.getAll = async (...refs) => {
    if (!stopOnce && refs.some(ref => ref.path === installations(otherInstall).path)) {
      stopOnce = true;
      assert.deepEqual(await register(undefined, stop(otherInstall, fresh.deviceKey)), { enabled: false });
    }
    return readAll(...refs);
  };
  try {
    await dispatchTalkToUsPush(db, auth, messenger, cancelledDuringRead, "ireps2");
  } finally {
    db.getAll = readAll;
  }
  assert.equal(stopOnce, true);
  assert.equal((await cancelledDuringRead.get()).get("status"), "SKIPPED");
  assert.equal((await grants(manager).get()).get("androidDeviceCount"), 0);
  assert.equal(capture.length, 2);
});
