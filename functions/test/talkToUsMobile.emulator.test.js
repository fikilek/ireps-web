import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, setDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { acceptEnquiry } from "../talkToUs/acceptEnquiry.js";
import { requireTalkToUsReader, saveTalkToUsAccess } from "../talkToUs/accessSettings.js";
import { dispatchTalkToUsPush, updatePushRegistration } from "../talkToUs/pushDelivery.js";
import { talkToUsPushEnabledForProject } from "../talkToUs/talkToUsProjects.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const projectId = "demo-talk-to-us-mobile";
const installationId = "83b61b73-77f4-4ced-a859-8d6adf29daae";
const token = "test-fcm-token-not-a-real-token";
const submissionKey = "57c2c1b7-1a49-4d04-b0dc-6379fea87cef";
const secondInstallationId = "ff1078e8-bd13-49ca-bc75-bd2b21e8be28";
const thirdInstallationId = "abcd44d5-b187-427e-8a22-b51095a63912";
const secondToken = "test-admin-fcm-token-not-a-real-token";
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
    firestore: {
      host: "127.0.0.1", port: Number(emulatorHost.split(":")[1]),
      rules: await readFile(new URL("../../firestore.rules", import.meta.url), "utf8"),
    },
  });
  const app = initializeApp({ projectId }, "talk-to-us-mobile-test");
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
    "users/manager": smars("MNG"),
    "users/foreign": smars("ADM", "anotherProvider"),
    "users/disabled": smars("SPU", "smarsId", "DISABLED"),
    "users/second-admin": smars("ADM"),
    "users/blocked": smars("SPU"),
    [`talk_to_us_push_devices/${installationId}`]: { uid: "spu", token },
    "talk_to_us_alert_recipients/spu": { enabled: true, channel: "inApp", destination: "spu" },
    [`talk_to_us_enquiries/${olderId}`]: { receivedAt: new Date("2026-12-14T12:00:00Z") },
  }).map(([path, value]) => db.doc(path).set(value)));

  const user = uid => testEnv.authenticatedContext(uid).firestore();
  await Promise.all(["manager", "foreign", "disabled"].map(uid => assertFails(getDocs(enquiries(user(uid))))));
  await assertFails(getDocs(enquiries(testEnv.unauthenticatedContext().firestore())));
  const policyCollection = "talk_to_us_access";
  const grant = uid => db.collection(policyCollection).doc(uid);
  await assertFails(getDocs(enquiries(user("adm"))));
  await assertFails(getDocs(enquiries(user("spu"))));
  const settingsAccess = collection(user("spu"), policyCollection);
  assert.equal((await getDocs(settingsAccess)).size, 0);
  await assertFails(getDocs(collection(user("adm"), policyCollection)));
  await assertFails(setDoc(doc(user("spu"), policyCollection, "spu"), { accessEnabled: true, pushEnabled: true }));

  const auth = getAuth(app);
  await Promise.all(["spu", "adm", "manager", "foreign", "disabled", "second-admin"].map(uid => auth.createUser({ uid })));
  await auth.createUser({ uid: "blocked", disabled: true });
  const save = (changes, actorUid = "spu") => saveTalkToUsAccess(db, auth, actorUid, { changes });
  await assert.rejects(save([change("adm", true, false)], "adm"), { code: "permission-denied" });
  await assert.rejects(save([change("foreign", true, false)]), { code: "permission-denied" });
  await assert.rejects(save([change("blocked", true, true)]), { code: "permission-denied" });
  await assert.rejects(save([change("adm", false, true)]), { code: "invalid-argument" });
  await assert.rejects(save([change("adm", true, false), change("adm", true, false)]), { code: "invalid-argument" });

  const initialGrants = [change("spu", true, true), change("adm", true, false)];
  assert.deepEqual(await save(initialGrants), { saved: true });
  const saved = (await grant("spu").get()).data();
  assert.equal(saved.androidDeviceCount, 1);
  assert.equal(saved.updatedByUid, "spu");
  assert.deepEqual(await save(initialGrants), { saved: true });
  assert.equal((await grant("spu").get()).get("updatedAt").isEqual(saved.updatedAt), true);
  await assert.rejects(save([change("second-admin", true, true), change("spu", false, false, true, false)]),
    { code: "aborted" });
  assert.equal((await grant("second-admin").get()).exists, false);
  assert.equal((await getDocs(settingsAccess)).size, 2);
  assert.equal((await getDoc(doc(user("adm"), policyCollection, "adm"))).data().accessEnabled, true);
  await assertFails(getDoc(doc(user("adm"), policyCollection, "spu")));
  assert.equal((await getDocs(enquiries(user("adm")))).size, 1);
  await requireTalkToUsReader(db, auth, "adm");
  await assert.rejects(requireTalkToUsReader(db, auth, "blocked"), { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "blocked", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "manager", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "adm", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await updatePushRegistration(db, auth, "spu", { installationId, enabled: true, token });
  const clientDevice = doc(user("spu"), "talk_to_us_push_devices", installationId);
  assert.equal((await grant("spu").get()).get("androidDeviceCount"), 1);
  await assertFails(getDoc(clientDevice));
  await assertFails(setDoc(clientDevice, { uid: "spu", token }));

  let firstSnapshot;
  let secondSnapshot;
  const initial = new Promise((resolve, reject) => { firstSnapshot = { resolve, reject }; });
  const updated = new Promise((resolve, reject) => { secondSnapshot = { resolve, reject }; });
  const unlisten = onSnapshot(enquiries(user("spu")), snapshot => {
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
    submissionKey, requiredChannels: ["inApp"], enabledChannels: ["inApp"],
    queuePush: talkToUsPushEnabledForProject("ireps2"),
  };
  const { enquiryId } = await acceptEnquiry(db, FieldValue.serverTimestamp, submission);
  assert.deepEqual(await acceptEnquiry(db, FieldValue.serverTimestamp, submission), { enquiryId, replayed: true });
  assert.deepEqual(await updated, [enquiryId, olderId]);
  for (const uid of ["spu", "adm"]) {
    const enquiry = await getDoc(doc(user(uid), "talk_to_us_enquiries", enquiryId));
    assert.equal(enquiry.data().referralSource, "Other - DEV trade magazine");
    assert.equal(Object.hasOwn(enquiry.data(), "referralSourceDetails"), false);
  }
  await assertFails(getDoc(doc(user("manager"), "talk_to_us_enquiries", enquiryId)));
  await assertFails(getDoc(doc(user("spu"), "talk_to_us_acknowledgement_outbox", enquiryId)));
  assert.equal((await db.doc(`talk_to_us_acknowledgement_outbox/${enquiryId}`).get()).exists, false);
  unlisten();

  const jobRef = db.doc(`talk_to_us_push_outbox/${enquiryId}`);
  assert.equal((await jobRef.get()).data().status, "PENDING");
  assert.equal((await db.collection("talk_to_us_push_outbox").get()).size, 1);
  const clientJob = doc(user("spu"), "talk_to_us_push_outbox", enquiryId);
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
  await save([change("spu", true, false, true, true), change("adm", true, true, true, false)]);
  await requireTalkToUsReader(db, auth, "spu");
  await assert.rejects(updatePushRegistration(db, auth, "spu", { installationId, enabled: true, token }),
    { code: "permission-denied" });

  await Promise.all([secondInstallationId, thirdInstallationId].map(installationId =>
    updatePushRegistration(db, auth, "adm", { installationId, enabled: true, token: secondToken })));
  assert.equal((await grant("adm").get()).get("androidDeviceCount"), 2);

  const another = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "d2e35282-ff34-4315-b0e6-ce51bca90ee4" });
  const anotherJob = db.doc(`talk_to_us_push_outbox/${another.enquiryId}`);
  await dispatchTalkToUsPush(db, auth, {
    async sendEachForMulticast(message) {
      assert.deepEqual(message.tokens, [secondToken]);
      return { successCount: 0, responses: [{ error: { code: "messaging/registration-token-not-registered" } }] };
    },
  }, anotherJob);
  assert.equal((await grant("adm").get()).get("androidDeviceCount"), 0);

  await Promise.all([
    updatePushRegistration(db, auth, "adm", { installationId: secondInstallationId, enabled: true, token }),
    updatePushRegistration(db, auth, "adm", { installationId: thirdInstallationId, enabled: true, token: secondToken }),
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
        updatePushRegistration(db, auth, "adm", { installationId: secondInstallationId, enabled: false }),
        updatePushRegistration(db, auth, "adm", { installationId: thirdInstallationId, enabled: true, token: "rotated-device-fcm-token-not-real" }),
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
  assert.equal((await grant("adm").get()).get("androidDeviceCount"), 1);

  await save([change("adm", false, false, true, true), change("spu", false, false, true, false)]);
  await assert.rejects(requireTalkToUsReader(db, auth, "adm"), { code: "permission-denied" });
  await assertFails(getDoc(doc(user("adm"), "talk_to_us_enquiries", enquiryId)));
  await assertFails(getDocs(enquiries(user("spu"))));
  assert.equal((await getDocs(settingsAccess)).size, 2);

  // Turning off both grants must neither stop accepting website enquiries nor send to retained devices.
  const latest = await acceptEnquiry(db, FieldValue.serverTimestamp,
    { ...submission, submissionKey: "1413b6ff-a08f-4e05-8034-1848344fe081" });
  const latestJob = db.doc(`talk_to_us_push_outbox/${latest.enquiryId}`);
  await dispatchTalkToUsPush(db, auth, { async sendEachForMulticast() { assert.fail("revoked token was used"); } }, latestJob);
  assert.equal((await latestJob.get()).get("status"), "SKIPPED");
  assert.equal((await db.doc("talk_to_us_alert_recipients/spu").get()).get("enabled"), true);

  await Promise.all([1, 2].map(() => updatePushRegistration(db, auth, "spu", { installationId, enabled: false })));
  assert.equal((await db.doc(`talk_to_us_push_devices/${installationId}`).get()).exists, false);
  assert.equal((await grant("spu").get()).get("androidDeviceCount"), 0);
});
