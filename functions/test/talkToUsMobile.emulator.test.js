import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, setDoc } from "firebase/firestore";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { acceptEnquiry } from "../talkToUs/acceptEnquiry.js";
import { dispatchTalkToUsPush, updatePushRegistration } from "../talkToUs/pushDelivery.js";
import { talkToUsPushEnabledForProject } from "../talkToUs/talkToUsProjects.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const projectId = "demo-talk-to-us-mobile";
const installationId = "83b61b73-77f4-4ced-a859-8d6adf29daae";
const token = "test-fcm-token-not-a-real-token";
const submissionKey = "57c2c1b7-1a49-4d04-b0dc-6379fea87cef";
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
    "talk_to_us_alert_recipients/spu": { enabled: true, channel: "inApp", destination: "spu" },
    [`talk_to_us_enquiries/${olderId}`]: { receivedAt: new Date("2026-12-14T12:00:00Z") },
  }).map(([path, value]) => db.doc(path).set(value)));

  const user = uid => testEnv.authenticatedContext(uid).firestore();
  await Promise.all(["manager", "foreign", "disabled"].map(uid => assertFails(getDocs(enquiries(user(uid))))));
  await assertFails(getDocs(enquiries(testEnv.unauthenticatedContext().firestore())));
  assert.equal((await getDocs(enquiries(user("adm")))).size, 1);

  const auth = getAuth(app);
  await Promise.all(["spu", "adm", "manager"].map(uid => auth.createUser({ uid })));
  await auth.createUser({ uid: "blocked", disabled: true });
  await db.doc("users/blocked").set(smars("SPU"));
  await assert.rejects(updatePushRegistration(db, auth, "blocked", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "manager", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await assert.rejects(updatePushRegistration(db, auth, "adm", { installationId, enabled: true, token }),
    { code: "permission-denied" });
  await updatePushRegistration(db, auth, "spu", { installationId, enabled: true, token });
  const clientDevice = doc(user("spu"), "talk_to_us_push_devices", installationId);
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
  await updatePushRegistration(db, auth, "spu", { installationId, enabled: false });
  assert.equal((await db.doc(`talk_to_us_push_devices/${installationId}`).get()).exists, false);
});
