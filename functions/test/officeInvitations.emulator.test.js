import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beginOfficeSetup, completeOfficeSetup, issueOfficeInvitation } from "../auth/officeInvitations.js";

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = "demo-office-invites";
const firstPhonePassword = "synthetic-personal-password-DEV-only";

async function emulatorSignIn(email, password) {
  const endpoint = "http://" + authHost + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator-only";
  const result = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  return { status: result.status, data: await result.json() };
}

test("SMARS office invitations quarantine temporary credentials and activate the exact account", {
  skip: !authHost || !firestoreHost,
}, async t => {
  assert.match(authHost, /^127\.0\.0\.1:\d+$/u);
  assert.match(firestoreHost, /^127\.0\.0\.1:\d+$/u);
  const app = initializeApp({ projectId }, "office-invitations-test");
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const auth = getAuth(app);
  const profile = uid => db.collection("users").doc(uid);
  const active = (role, company = "smarsId") => ({
    accountStatus: "ACTIVE", employment: { role, serviceProvider: { id: company } },
  });
  await Promise.all([
    profile("spu-fixture").set(active("SPU")),
    auth.createUser({ uid: "spu-fixture" }),
    profile("admin-fixture").set(active("ADM")),
    auth.createUser({ uid: "admin-fixture" }),
    profile("external-spu-fixture").set(active("SPU", "different-provider")),
    auth.createUser({ uid: "external-spu-fixture" }),
    db.collection("lms").doc("fixture-workbase").set({ name: "Synthetic workbase" }),
  ]);
  const sample = { email: "synthetic-sales@example.invalid", name: "Synthetic", surname: "Sales", role: "SALES" };
  const mail = { email: sample.email };
  const issue = (data = sample) => issueOfficeInvitation(db, auth, "spu-fixture", data);
  await assert.rejects(issueOfficeInvitation(db, auth, "admin-fixture", sample), { code: "permission-denied" });
  await assert.rejects(issueOfficeInvitation(db, auth, "external-spu-fixture", sample), { code: "permission-denied" });
  await assert.rejects(issue({ ...sample, role: "SPU" }), { code: "invalid-argument" });

  const invite = await issue();
  assert.match(invite.oneTimePassword, /^(?:[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-){3}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/u);
  assert.equal((await auth.getUser(invite.uid)).disabled, true);
  const pending = (await profile(invite.uid).get()).data();
  assert.equal(pending.accountStatus, "PENDING");
  assert.equal(pending.onboarding.mustChangePassword, true);
  assert.equal(pending.employment.role, "SALES");
  assert.deepEqual(pending.access, { activeWorkbase: null, workbases: [] });
  assert.ok((await emulatorSignIn(mail.email, invite.oneTimePassword)).status >= 400);

  const reissued = await issue();
  assert.equal(reissued.uid, invite.uid);
  assert.notEqual(reissued.oneTimePassword, invite.oneTimePassword);
  await assert.rejects(beginOfficeSetup(db, { ...mail, oneTimePassword: invite.oneTimePassword }), { code: "permission-denied" });
  const attempts = await Promise.allSettled([
    beginOfficeSetup(db, { ...mail, oneTimePassword: reissued.oneTimePassword }),
    beginOfficeSetup(db, { ...mail, oneTimePassword: reissued.oneTimePassword }),
  ]);
  const succeeded = attempts.filter(attempt => attempt.status === "fulfilled");
  assert.equal(succeeded.length, 1);
  const { setupToken } = succeeded[0].value;
  assert.equal((await auth.getUser(invite.uid)).disabled, true);
  assert.equal((await profile(invite.uid).get()).get("accountStatus"), "PENDING");
  assert.ok((await emulatorSignIn(mail.email, reissued.oneTimePassword)).status >= 400);
  await assert.rejects(completeOfficeSetup(db, auth, {
    ...mail, setupToken, newPassword: reissued.oneTimePassword,
  }), { code: "invalid-argument" });
  await assert.rejects(completeOfficeSetup(db, auth, {
    ...mail, setupToken: "a".repeat(43), newPassword: firstPhonePassword,
  }), { code: "permission-denied" });

  const interruptedAuth = {
    getUser: uid => auth.getUser(uid),
    async updateUser(uid, update) {
      const changed = await auth.updateUser(uid, update);
      if (update.disabled === false) throw new Error("Synthetic interruption after Auth enabled the account");
      return changed;
    },
  };
  const complete = { ...mail, setupToken, newPassword: firstPhonePassword };
  await assert.rejects(completeOfficeSetup(db, interruptedAuth, complete),
    /Synthetic interruption after Auth enabled the account/u);
  assert.equal((await profile(invite.uid).get()).get("accountStatus"), "PENDING");
  assert.deepEqual(await completeOfficeSetup(db, auth, complete), { activated: true });
  await assert.rejects(completeOfficeSetup(db, auth, complete), { code: "permission-denied" });

  const activeSales = (await profile(invite.uid).get()).data();
  assert.equal(activeSales.accountStatus, "ACTIVE");
  assert.equal(activeSales.onboarding.mustChangePassword, false);
  assert.equal(activeSales.employment.role, "SALES");
  assert.equal((await emulatorSignIn(mail.email, firstPhonePassword)).data.localId, invite.uid);
  assert.ok((await emulatorSignIn(mail.email, reissued.oneTimePassword)).status >= 400);
  const records = await db.collection("office_user_invitations").get();
  assert.equal(records.size, 1);
  const audit = records.docs[0].data();
  assert.equal(audit.state, "activated");
  assert.equal(audit.lastInvitedByUid, "spu-fixture");
  assert.ok(audit.activatedAt && audit.passwordReplacedAt);
  const savedAudit = JSON.stringify(audit);
  for (const credential of [firstPhonePassword, setupToken, invite.oneTimePassword, reissued.oneTimePassword]) {
    assert.equal(savedAudit.includes(credential), false);
  }
  await assert.rejects(issue(), { code: "already-exists" });

  const admin = await issue({ email: "synthetic-admin@example.invalid", name: "Synthetic", surname: "Admin" });
  const pendingAdmin = (await profile(admin.uid).get()).data();
  assert.equal(pendingAdmin.accountStatus, "PENDING");
  assert.equal(pendingAdmin.employment.role, "ADM");
  assert.deepEqual(pendingAdmin.access.activeWorkbase, { id: "fixture-workbase", name: "Synthetic workbase" });
  assert.equal((await auth.getUser(admin.uid)).disabled, true);
});

test("wrong one-time passwords are throttled and expired invitations cannot be exchanged", {
  skip: !authHost || !firestoreHost,
}, async t => {
  assert.match(authHost, /^127\.0\.0\.1:\d+$/u);
  assert.match(firestoreHost, /^127\.0\.0\.1:\d+$/u);
  const app = initializeApp({ projectId }, "office-invitations-throttle-test");
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const auth = getAuth(app);
  const email = "synthetic-throttle@example.invalid";
  await auth.createUser({ uid: "spu-throttle-fixture" });
  await db.collection("users").doc("spu-throttle-fixture").set({
    accountStatus: "ACTIVE", employment: { role: "SPU", serviceProvider: { id: "smarsId" } },
  });
  const now = 1_795_000_000_000;
  const invite = await issueOfficeInvitation(db, auth, "spu-throttle-fixture", {
    email, role: "SALES", name: "Synthetic", surname: "Throttle",
  }, now);
  for (let attempt = 0; attempt < 8; attempt++) {
    await assert.rejects(beginOfficeSetup(db, { email, oneTimePassword: "incorrect" }, now), { code: "permission-denied" });
  }
  const begin = { email, oneTimePassword: invite.oneTimePassword };
  await assert.rejects(beginOfficeSetup(db, begin, now), { code: "permission-denied" });
  await assert.rejects(beginOfficeSetup(db, begin, now + 24 * 60 * 60_000), { code: "permission-denied" });
  const { setupToken } = await beginOfficeSetup(db, begin, now + 15 * 60_000);
  assert.equal(setupToken.length, 43);
});
