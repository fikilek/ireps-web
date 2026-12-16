import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, setDoc } from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { acceptEnquiry } from "../talkToUs/acceptEnquiry.js";
import { deliverDevAlert } from "../talkToUs/devDelivery.js";
import { markTalkToUsDevAlertRead, openTalkToUsDevVoice } from "../talkToUs/devRead.js";
import { permitsTalkToUsAccess, requireTalkToUsReader, saveTalkToUsAccess } from "../talkToUs/accessSettings.js";
import { assertOperationalCaller } from "../auth/operationalCallable.js";
import { updateUserCallable } from "../users/updateUserCallable.js";
import { dispatchTalkToUsPush, updatePushRegistration } from "../talkToUs/pushDelivery.js";
import { talkToUsPushEnabledForProject } from "../talkToUs/talkToUsProjects.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const storageEmulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
const projectId = "demo-talk-to-us-mobile";
const installationId = "83b61b73-77f4-4ced-a859-8d6adf29daae";
const token = "test-fcm-token-not-a-real-token";
const submissionKey = "57c2c1b7-1a49-4d04-b0dc-6379fea87cef";
const secondInstallationId = "ff1078e8-bd13-49ca-bc75-bd2b21e8be28";
const thirdInstallationId = "abcd44d5-b187-427e-8a22-b51095a63912";
const secondToken = "test-sales-fcm-token-not-a-real-token";
const change = (uid, accessEnabled, pushEnabled, previousAccessEnabled = false, previousPushEnabled = false) => ({
  uid, accessEnabled, pushEnabled, previousAccessEnabled, previousPushEnabled,
});
const smars = (role, id = "smarsId", accountStatus = "ACTIVE") => ({
  accountStatus, employment: { role, serviceProvider: { id } },
});
const enquiries = client => query(collection(client, "talk_to_us_enquiries"), orderBy("receivedAt", "desc"));

test("Talk To Us live listener, private records and opted-in push routing", {
  skip: !emulatorHost || !authEmulatorHost,
}, async t => {
  assert.match(emulatorHost, /^127\.0\.0\.1:\d+$/u);
  assert.match(authEmulatorHost, /^127\.0\.0\.1:\d+$/u);
  const testEnv = await initializeTestEnvironment({
    projectId,
    ...(storageEmulatorHost ? { storage: {
      host: "127.0.0.1", port: Number(storageEmulatorHost.split(":")[1]),
      rules: await readFile(new URL("../../storage.rules", import.meta.url), "utf8"),
    } } : {}),
    firestore: {
      host: "127.0.0.1", port: Number(emulatorHost.split(":")[1]),
      rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8"),
    },
  });
  const bucket = projectId + ".appspot.com";
  const app = initializeApp({ projectId, storageBucket: bucket });
  const db = getFirestore(app);
  t.after(async () => {
    await testEnv.cleanup();
    await db.terminate();
    await deleteApp(app);
  });

  const olderId = "oldEnquiry0123456789";
  await Promise.all(Object.entries({
    "users/spu": smars("SPU"),
    "users/adm": smars("ADM"),
    "users/office-pending": { ...smars("ADM", "smarsId", "PENDING"), onboarding: { mustChangePassword: true } },
    "users/non-office-pending": smars("FWR", "smarsId", "PENDING"),
    "users/role-changing": smars("FWR"),
    "users/sales-one": smars("SALES"),
    "users/sales-two": smars("SALES"),
    "users/manager": smars("MNG"),
    "users/foreign": smars("SALES", "anotherProvider"),
    "users/disabled": smars("SALES", "smarsId", "DISABLED"),
    "users/sales-three": smars("SALES"),
    "users/blocked": smars("SALES"),
    [`talk_to_us_push_devices/${installationId}`]: { uid: "sales-one", token },
    "talk_to_us_alert_recipients/spu": { enabled: true, channel: "inApp", destination: "spu" },
    "talk_to_us_access/spu": { accessEnabled: false, pushEnabled: false },
    "talk_to_us_access/adm": { accessEnabled: true, pushEnabled: true },
    "trns/example": { fixture: true },
    "teams/example": { fixture: true },
    [`talk_to_us_enquiries/${olderId}`]: { receivedAt: new Date("2026-12-14T12:00:00Z") },
  }).map(([path, value]) => db.doc(path).set(value)));

  const user = (uid, token = {}) => testEnv.authenticatedContext(uid, token).firestore();
  await Promise.all(["spu", "adm"].map(uid => assertFails(getDocs(enquiries(user(uid))))));
  const staleOrdinaryClaims = { role: "FWR" };
  const salesClient = user("sales-one", staleOrdinaryClaims);
  await assertFails(getDoc(doc(salesClient, "trns", "example")));
  await assertFails(getDoc(doc(salesClient, "teams", "example")));
  await assertFails(getDoc(doc(salesClient, "users", "adm")));
  assert.equal((await getDoc(doc(salesClient, "users", "sales-one"))).exists(), true);
  await setDoc(doc(salesClient, "users", "sales-one"), { profile: { name: "Sales" } }, { merge: true });
  await assertFails(setDoc(doc(salesClient, "users", "sales-one"), { employment: { role: "ADM" } }, { merge: true }));
  await assertFails(setDoc(doc(user("adm"), "users", "sales-one"), { accountStatus: "DISABLED" }, { merge: true }));
  assert.equal((await getDoc(doc(user("adm"), "teams", "example"))).exists(), true);
  await assert.rejects(assertOperationalCaller({ uid: "sales-one", token: staleOrdinaryClaims }, db), { code: "permission-denied" });
  await assertOperationalCaller({ uid: "adm", token: { role: "ADM" } }, db);
  await assertOperationalCaller(undefined, db);
  await assert.rejects(assertOperationalCaller({ uid: "no-profile", token: {} }, db), { code: "permission-denied" });
  await assertOperationalCaller({ uid: "non-office-pending", token: { role: "FWR" } }, db);
  await assert.rejects(assertOperationalCaller({ uid: "office-pending", token: { role: "ADM" } }, db), { code: "permission-denied" });

  if (storageEmulatorHost) {
    const privateVoice = "talk_to_us_enquiries/test/voice.webm";
    const operationalAsset = "premises/premise/test.txt";
    const salesStorage = testEnv.authenticatedContext("sales-one", staleOrdinaryClaims).storage();
    const spuStorage = testEnv.authenticatedContext("spu").storage();
    const adminStorage = testEnv.authenticatedContext("adm").storage();
    const pendingStorage = testEnv.authenticatedContext("office-pending", { role: "ADM" }).storage();
    await testEnv.withSecurityRulesDisabled(async context => {
      await uploadBytes(ref(context.storage(), privateVoice), new Uint8Array([1]));
    });
    await uploadBytes(ref(adminStorage, operationalAsset), new Uint8Array([2]));
    assert.equal((await getBytes(ref(adminStorage, operationalAsset))).byteLength, 1);
    await assertFails(getBytes(ref(salesStorage, operationalAsset)));
    await assertFails(getBytes(ref(pendingStorage, operationalAsset)));
    await assertFails(uploadBytes(ref(pendingStorage, operationalAsset), new Uint8Array([3])));
    await assertFails(uploadBytes(ref(salesStorage, operationalAsset), new Uint8Array([3])));
    await assertFails(getBytes(ref(adminStorage, privateVoice)));
    await assertFails(getBytes(ref(spuStorage, privateVoice)));
    await assertFails(getBytes(ref(salesStorage, privateVoice)));
  }
  await Promise.all(["manager", "foreign", "disabled"].map(uid => assertFails(getDocs(enquiries(user(uid))))));
  await assertFails(getDocs(enquiries(testEnv.unauthenticatedContext().firestore())));
  const policyCollection = "talk_to_us_access";
  const grant = uid => db.collection(policyCollection).doc(uid);
  await assertFails(getDocs(enquiries(user("sales-two"))));
  await assertFails(getDocs(enquiries(user("sales-one"))));
  const settingsAccess = collection(user("spu"), policyCollection);
  assert.equal((await getDocs(settingsAccess)).size, 2);
  await assertFails(getDocs(collection(user("sales-two"), policyCollection)));
  await assertFails(setDoc(doc(user("sales-one"), policyCollection, "sales-one"), { accessEnabled: true, pushEnabled: true }));

  const auth = getAuth(app);
  await Promise.all(["spu", "adm", "sales-one", "sales-two", "manager", "foreign", "disabled", "sales-three"].map(uid => auth.createUser({ uid })));
  await auth.createUser({ uid: "blocked", disabled: true });
  await auth.createUser({ uid: "role-changing" });
  const roleChangeRequest = actorUid => ({
    auth: { uid: actorUid },
    data: { userUid: "role-changing", newRole: "SALES" },
  });
  await assert.rejects(updateUserCallable.run(roleChangeRequest("adm")), { code: "permission-denied" });
  await grant("role-changing").set({ accessEnabled: true, pushEnabled: true, androidDeviceCount: 0 });
  assert.equal((await updateUserCallable.run(roleChangeRequest("spu"))).newRole, "SALES");
  assert.equal((await grant("role-changing").get()).get("accessEnabled"), false);
  assert.equal((await grant("role-changing").get()).get("pushEnabled"), false);
  await assertFails(getDocs(enquiries(user("role-changing"))));
  await grant("role-changing").delete();
  const save = (changes, actorUid = "spu") => saveTalkToUsAccess(db, auth, actorUid, { changes });
  await assert.rejects(save([change("sales-two", true, false)], "sales-two"), { code: "permission-denied" });
  await assert.rejects(save([change("spu", false, true)]), { code: "invalid-argument" });
  await assert.rejects(save([change("adm", true, false)]), { code: "permission-denied" });
  await assert.rejects(requireTalkToUsReader(db, auth, "spu"), { code: "permission-denied" });
  await assert.rejects(requireTalkToUsReader(db, auth, "adm"), { code: "permission-denied" });
  await assert.rejects(save([change("foreign", true, false)]), { code: "permission-denied" });
  await assert.rejects(save([change("blocked", true, true)]), { code: "permission-denied" });
  await assert.rejects(save([change("sales-two", false, true)]), { code: "invalid-argument" });
  await assert.rejects(save([change("sales-two", true, false), change("sales-two", true, false)]), { code: "invalid-argument" });

  const initialGrants = [change("sales-one", true, true), change("sales-two", true, false)];
  assert.deepEqual(await save(initialGrants), { saved: true });
  const saved = (await grant("sales-one").get()).data();
  assert.equal(saved.androidDeviceCount, 1);
  assert.equal(saved.updatedByUid, "spu");
  assert.deepEqual(await save(initialGrants), { saved: true });
  assert.equal((await grant("sales-one").get()).get("updatedAt").isEqual(saved.updatedAt), true);
  await assert.rejects(save([change("sales-three", true, true), change("sales-one", false, false, true, false)]),
    { code: "aborted" });
  assert.equal((await grant("sales-three").get()).exists, false);
  assert.equal((await getDocs(settingsAccess)).size, 4);
  assert.equal((await getDoc(doc(user("sales-two"), policyCollection, "sales-two"))).data().accessEnabled, true);
  await assertFails(getDoc(doc(user("sales-two"), policyCollection, "sales-one")));
  assert.equal((await getDocs(enquiries(user("sales-two")))).size, 1);
  await requireTalkToUsReader(db, auth, "sales-two");
  await assert.rejects(requireTalkToUsReader(db, auth, "blocked"), { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "blocked", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "manager", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "sales-two", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await updatePushRegistration(db, auth, "sales-one", { installationId, enabled: true, token });
  const clientDevice = doc(user("sales-one"), "talk_to_us_push_devices", installationId);
  assert.equal((await grant("sales-one").get()).get("androidDeviceCount"), 1);
  await assertFails(getDoc(clientDevice));
  await assertFails(setDoc(clientDevice, { uid: "sales-one", token }));

  let firstSnapshot;
  let secondSnapshot;
  const initial = new Promise((resolve, reject) => { firstSnapshot = { resolve, reject }; });
  const updated = new Promise((resolve, reject) => { secondSnapshot = { resolve, reject }; });
  const unlisten = onSnapshot(enquiries(user("sales-one")), snapshot => {
    const ids = snapshot.docs.map(row => row.id);
    if (ids.length === 1) firstSnapshot.resolve(ids);
    if (ids.length === 2) secondSnapshot.resolve(ids);
  }, error => {
    firstSnapshot.reject(error);
    secondSnapshot.reject(error);
  });
  t.after(unlisten);
  assert.deepEqual(await initial, [olderId]);

  const submission = {
    fields: { reasonCode: "feedback", name: "Sample", surname: "Enquiry", organisation: "Test", email: "visitor@example.org",
      referralSource: "other", referralSourceDetails: "DEV trade magazine" },
    submissionKey, requiredChannels: [], enabledChannels: ["inApp"],
    permitsInAppRecipient: (uid, transaction) => permitsTalkToUsAccess(db, uid, transaction),
    queuePush: talkToUsPushEnabledForProject("ireps2"),
  };
  const { enquiryId } = await acceptEnquiry(db, FieldValue.serverTimestamp, submission);
  assert.deepEqual(await acceptEnquiry(db, FieldValue.serverTimestamp, submission), { enquiryId, replayed: true });
  assert.deepEqual(await updated, [enquiryId, olderId]);
  assert.equal((await db.collection("talk_to_us_alert_outbox").get()).size, 0);
  for (const uid of ["sales-one", "sales-two"]) {
    const enquiry = await getDoc(doc(user(uid), "talk_to_us_enquiries", enquiryId));
    assert.equal(enquiry.data().referralSource, "Other - DEV trade magazine");
    assert.equal(Object.hasOwn(enquiry.data(), "referralSourceDetails"), false);
  }
  await assertFails(getDoc(doc(user("manager"), "talk_to_us_enquiries", enquiryId)));
  await assertFails(getDoc(doc(user("spu"), "talk_to_us_enquiries", enquiryId)));
  await assertFails(getDoc(doc(user("adm"), "talk_to_us_enquiries", enquiryId)));
  await db.doc("talk_to_us_alert_recipients/sales-one").set({ enabled: true, channel: "inApp", destination: "sales-one" });
  await db.doc("talk_to_us_notifications/notice").set({ recipientUid: "sales-one", enquiryId });
  assert.equal((await getDoc(doc(user("sales-one"), "talk_to_us_notifications", "notice"))).exists(), true);
  await assertFails(getDoc(doc(user("spu"), "talk_to_us_notifications", "notice")));
  await assertFails(getDoc(doc(user("sales-two"), "talk_to_us_notifications", "notice")));
  await assertFails(getDoc(doc(user("sales-one"), "talk_to_us_acknowledgement_outbox", enquiryId)));
  assert.equal((await db.doc(`talk_to_us_acknowledgement_outbox/${enquiryId}`).get()).exists, false);
  unlisten();

  const jobRef = db.doc(`talk_to_us_push_outbox/${enquiryId}`);
  assert.equal((await jobRef.get()).data().status, "PENDING");
  assert.equal((await db.collection("talk_to_us_push_outbox").get()).size, 1);
  const clientJob = doc(user("sales-one"), "talk_to_us_push_outbox", enquiryId);
  await assertFails(getDoc(clientJob));
  await assertFails(setDoc(clientJob, { enquiryId, status: "PENDING" }));
  const messages = [];
  const messaging = {
    async sendEachForMulticast(message) {
      messages.push(message);
      return { successCount: 1, responses: [{ success: true }] };
    },
  };
  await Promise.all([1, 2].map(() => dispatchTalkToUsPush(db, auth, messaging, jobRef)));
  assert.equal((await jobRef.get()).data().status, "PROVIDER_ACCEPTED");
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].tokens, [token]);
  assert.equal(messages[0].android.notification.title, "New Talk To Us enquiry");
  assert.deepEqual(messages[0].data, { type: "talkToUsEnquiry", enquiryId });
  await save([change("sales-one", true, false, true, true), change("sales-two", true, true, true, false)]);
  await requireTalkToUsReader(db, auth, "sales-one");
  await assert.rejects(updatePushRegistration(db, auth, "sales-one", { installationId, enabled: true, token }),
    { code: "permission-denied" });

  await Promise.all([secondInstallationId, thirdInstallationId].map(installationId =>
    updatePushRegistration(db, auth, "sales-two", { installationId, enabled: true, token: secondToken })));
  assert.equal((await grant("sales-two").get()).get("androidDeviceCount"), 2);

  const another = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "d2e35282-ff34-4315-b0e6-ce51bca90ee4" });
  const inAppDelivery = {
    register: new URL("https://example.org/talk-to-us"),
    resolveInApp: (uid, transaction) => permitsTalkToUsAccess(db, uid, transaction),
  };
  const alertJobs = await db.collection("talk_to_us_alert_outbox").get();
  assert.equal(alertJobs.size, 1);
  await deliverDevAlert(db, alertJobs.docs[0].ref, inAppDelivery);
  assert.equal((await alertJobs.docs[0].ref.get()).get("status"), "AVAILABLE");
  const recipientNotice = (await db.doc(`talk_to_us_notifications/${alertJobs.docs[0].id}`).get()).data();
  assert.equal(recipientNotice.recipientUid, "sales-one");
  assert.equal(recipientNotice.enquiryId, another.enquiryId);
  const anotherJob = db.doc(`talk_to_us_push_outbox/${another.enquiryId}`);
  await dispatchTalkToUsPush(db, auth, {
    async sendEachForMulticast(message) {
      assert.deepEqual(message.tokens, [secondToken]);
      return { successCount: 0, responses: [{ error: { code: "messaging/registration-token-not-registered" } }] };
    },
  }, anotherJob);
  assert.equal((await grant("sales-two").get()).get("androidDeviceCount"), 0);

  await Promise.all([
    updatePushRegistration(db, auth, "sales-two", { installationId: secondInstallationId, enabled: true, token }),
    updatePushRegistration(db, auth, "sales-two", { installationId: thirdInstallationId, enabled: true, token: secondToken }),
  ]);
  const racing = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "314bb7ee-0480-49df-8ba3-d54438cdcb70" });
  const racingJob = db.doc(`talk_to_us_push_outbox/${racing.enquiryId}`);
  const getAll = db.getAll.bind(db);
  let changedInstallations = false;
  db.getAll = async (...refs) => {
    if (!changedInstallations && refs.some(ref => ref.path === `talk_to_us_push_devices/${secondInstallationId}`)) {
      changedInstallations = true;
      await Promise.all([
        updatePushRegistration(db, auth, "sales-two", { installationId: secondInstallationId, enabled: false }),
        updatePushRegistration(db, auth, "sales-two", { installationId: thirdInstallationId, enabled: true, token: "rotated-device-fcm-token-not-real" }),
      ]);
    }
    return getAll(...refs);
  };
  try {
    await dispatchTalkToUsPush(db, auth, { async sendEachForMulticast() { assert.fail("stale device token was used"); } }, racingJob);
  } finally {
    db.getAll = getAll;
  }
  assert.equal(changedInstallations, true);
  assert.equal((await racingJob.get()).get("status"), "SKIPPED");
  assert.equal((await grant("sales-two").get()).get("androidDeviceCount"), 1);

  await save([change("sales-two", false, false, true, true), change("sales-one", false, false, true, false)]);
  await assert.rejects(requireTalkToUsReader(db, auth, "sales-two"), { code: "permission-denied" });
  await assertFails(getDoc(doc(user("sales-two"), "talk_to_us_enquiries", enquiryId)));
  await assertFails(getDocs(enquiries(user("sales-one"))));
  assert.equal((await getDocs(settingsAccess)).size, 4);

  // Turning off both grants must neither stop accepting website enquiries nor send to retained devices.
  const latest = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "1413b6ff-a08f-4e05-8034-1848344fe081" });
  const latestJob = db.doc(`talk_to_us_push_outbox/${latest.enquiryId}`);
  await dispatchTalkToUsPush(db, auth, { async sendEachForMulticast() { assert.fail("revoked token was used"); } }, latestJob);
  assert.equal((await latestJob.get()).get("status"), "SKIPPED");
  assert.equal((await db.doc("talk_to_us_alert_recipients/spu").get()).get("enabled"), true);
  const revokedJobs = await db.collection("talk_to_us_alert_outbox").where("enquiryId", "==", racing.enquiryId).get();
  assert.equal((await db.collection("talk_to_us_alert_outbox").get()).size, 2);
  assert.equal(revokedJobs.size, 1);
  await deliverDevAlert(db, revokedJobs.docs[0].ref, inAppDelivery);
  assert.equal((await revokedJobs.docs[0].ref.get()).get("status"), "SKIPPED");
  await assertFails(getDoc(doc(user("sales-one"), "talk_to_us_notifications", "notice")));

  await Promise.all([1, 2].map(() => updatePushRegistration(db, auth, "sales-one", { installationId, enabled: false })));
  assert.equal((await db.doc(`talk_to_us_push_devices/${installationId}`).get()).exists, false);
  assert.equal((await grant("sales-one").get()).get("androidDeviceCount"), 0);

  // An existing SPU can manage permissions while their own enquiry access is off.
  await save([change("spu", true, false)]);
  await requireTalkToUsReader(db, auth, "spu");
  await assert.rejects(updatePushRegistration(db, auth, "spu", { installationId, enabled: true, token }),
    { code: "permission-denied" });

  await save([change("spu", true, true, true, false)]);
  await updatePushRegistration(db, auth, "spu", { installationId, enabled: true, token });
  assert.equal((await grant("spu").get()).get("androidDeviceCount"), 1);

  const readSpu = user("spu");
  let resolveInitialSpu;
  let resolveNextSpu;
  let rejectSpuStream;
  const initialSpu = new Promise(resolve => { resolveInitialSpu = resolve; });
  const nextSpu = new Promise((resolve, reject) => { resolveNextSpu = resolve; rejectSpuStream = reject; });
  const stopSpu = onSnapshot(enquiries(readSpu), snapshot => {
    const newest = snapshot.docs[0]?.id;
    if (newest === latest.enquiryId) resolveInitialSpu(newest);
    else if (newest) resolveNextSpu(newest);
  }, rejectSpuStream);
  t.after(stopSpu);
  assert.equal(await Promise.race([initialSpu, nextSpu]), latest.enquiryId);
  const forSpu = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "1dbc69f7-f4a5-44b7-b427-ec111f22fd8c" });
  assert.equal(await nextSpu, forSpu.enquiryId);
  stopSpu();

  const spuJobs = await db.collection("talk_to_us_alert_outbox").where("enquiryId", "==", forSpu.enquiryId).get();
  assert.equal(spuJobs.size, 1);
  await deliverDevAlert(db, spuJobs.docs[0].ref, inAppDelivery);
  const spuNotice = doc(readSpu, "talk_to_us_notifications", spuJobs.docs[0].id);
  assert.equal((await getDoc(spuNotice)).data().recipientUid, "spu");
  await assertFails(getDoc(doc(user("adm"), "talk_to_us_notifications", spuJobs.docs[0].id)));

  const inheritedProject = process.env.GCLOUD_PROJECT;
  process.env.GCLOUD_PROJECT = "ireps2";
  t.after(() => {
    if (inheritedProject === undefined) delete process.env.GCLOUD_PROJECT;
    else process.env.GCLOUD_PROJECT = inheritedProject;
  });
  const call = (callable, uid, data) => callable.run({ auth: { uid }, data });
  const alertData = { id: spuJobs.docs[0].id };
  assert.deepEqual(await call(markTalkToUsDevAlertRead, "spu", alertData), { ok: true });
  assert.ok((await getDoc(spuNotice)).data().readAt);
  await assert.rejects(call(markTalkToUsDevAlertRead, "adm", alertData), { code: "permission-denied" });

  const voiceData = { enquiryId: forSpu.enquiryId };
  if (storageEmulatorHost) {
    const objectPath = `talk_to_us_enquiries/${forSpu.enquiryId}/recording`;
    const voice = Buffer.from([1, 2, 3, 4]);
    const contentType = "audio/webm";
    await testEnv.withSecurityRulesDisabled(async context => {
      const { metadata } = await uploadBytes(ref(context.storage("gs://" + bucket), objectPath), voice, { contentType });
      await db.collection("talk_to_us_enquiries").doc(forSpu.enquiryId).update({
        voiceClip: { objectPath, generation: metadata.generation, contentType, sizeBytes: voice.length },
      });
    });
    await assertFails(getBytes(ref(testEnv.authenticatedContext("spu").storage("gs://" + bucket), objectPath)));
    assert.deepEqual(await call(openTalkToUsDevVoice, "spu", voiceData), { contentType, data: voice.toString("base64") });
    await assert.rejects(call(openTalkToUsDevVoice, "adm", voiceData), { code: "permission-denied" });
  }

  const spuPushJob = db.doc(`talk_to_us_push_outbox/${forSpu.enquiryId}`);
  await dispatchTalkToUsPush(db, auth, {
    async sendEachForMulticast(message) {
      assert.deepEqual(message.tokens, [token]);
      return { successCount: 1, responses: [{ success: true }] };
    },
  }, spuPushJob);
  assert.equal((await spuPushJob.get()).get("status"), "PROVIDER_ACCEPTED");

  await save([change("spu", false, false, true, true)]);
  await assert.rejects(requireTalkToUsReader(db, auth, "spu"), { code: "permission-denied" });
  await assertFails(getDoc(doc(readSpu, "talk_to_us_enquiries", forSpu.enquiryId)));
  await assertFails(getDoc(spuNotice));
  await assert.rejects(call(markTalkToUsDevAlertRead, "spu", alertData), { code: "permission-denied" });
  await assert.rejects(call(openTalkToUsDevVoice, "spu", voiceData), { code: "permission-denied" });
  assert.equal((await getDocs(settingsAccess)).size, 4);
});
