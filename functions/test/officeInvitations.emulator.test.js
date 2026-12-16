import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { beginOfficeInvitationSetup, cancelOfficeSetupLink, completeOfficeSetup, issueOfficeInvitation } from "../auth/officeInvitations.js";

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const projectId = "demo-office-invites";
const devProject = "ireps2";
const personalPassword = "synthetic-personal-password-DEV-only";
const testNow = 1_795_000_000_000;
const linkLifetime = 24 * 60 * 60_000;
const permissionDenied = { code: "permission-denied" };
const state = uid => ({
  accountStatus: "ACTIVE", employment: { role: uid === "adm" ? "ADM" : "SPU", serviceProvider: {
    id: uid === "foreign" ? "different-provider" : "smarsId",
  } },
});

async function emulatorSignIn(email, password) {
  const response = await fetch("http://" + authHost + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator-only", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await response.json();
  return { status: response.status, uid: body.localId };
}

function setupToken(link, origin = "https://ireps2.web.app") {
  const url = new URL(link);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/complete-invitation");
  assert.equal(url.search, "");
  assert.match(url.hash, /^#token=[A-Za-z0-9_-]{43}$/u);
  return url.hash.slice("#token=".length);
}

function cancelRequest(invite) {
  return { uid: invite.uid, invitationId: invite.invitationId };
}

function officeRecord(db, email) {
  const key = createHash("sha256").update(JSON.stringify(["email", email])).digest("hex");
  return db.collection("office_user_invitations").doc(key);
}

test("office setup links invite, cancel, reissue and activate the exact pending identity", {
  skip: !authHost || !firestoreHost,
}, async t => {
  assert.match(authHost, /^127\.0\.0\.1:\d+$/u);
  assert.match(firestoreHost, /^127\.0\.0\.1:\d+$/u);
  const app = initializeApp({ projectId }, "office-invitation-links");
  const db = getFirestore(app);
  const auth = getAuth(app);
  t.after(async () => {
    await db.terminate();
    await deleteApp(app);
  });
  const profile = uid => db.collection("users").doc(uid);
  await Promise.all([
    ...["spu", "adm", "foreign", "disabled"].flatMap(uid => [
      profile(uid).set(state(uid)), auth.createUser({ uid, disabled: uid === "disabled" }),
    ]),
    db.collection("lms").doc("sample-workbase").set({ name: "Synthetic workbase" }),
  ]);

  const sales = { email: "synthetic-sales@example.invalid", name: "Synthetic", surname: "Sales", role: "SALES" };
  const issue = (input = sales, now = testNow, project = devProject) => issueOfficeInvitation(db, auth, "spu", input, project, now);
  const cancel = (invite, now = testNow) => cancelOfficeSetupLink(db, auth, "spu", cancelRequest(invite), now);
  const complete = (token, now = testNow, authClient = auth, newPassword = personalPassword) => completeOfficeSetup(db, authClient, {
    setupToken: token, newPassword,
  }, now);
  const sample = suffix => ({ ...sales, email: "synthetic-" + suffix + "@example.invalid" });

  await assert.rejects(issueOfficeInvitation(db, auth, undefined, sales, devProject), { code: "unauthenticated" });
  await assert.rejects(issueOfficeInvitation(db, auth, "adm", sales, devProject), permissionDenied);
  await assert.rejects(issueOfficeInvitation(db, auth, "foreign", sales, devProject), permissionDenied);
  await assert.rejects(issueOfficeInvitation(db, auth, "disabled", sales, devProject), permissionDenied);
  await assert.rejects(issue({ ...sales, role: "SPU" }), { code: "invalid-argument" });
  await assert.rejects(issue(sales, testNow, "unexpected-project"), { code: "unavailable" });

  const invite = await issue({ ...sales, redirect: "https://example.invalid/untrusted" });
  assert.deepEqual(Object.keys(invite).sort(), ["invitationId", "setupUrl", "uid"]);
  const initialToken = setupToken(invite.setupUrl);
  const row = officeRecord(db, sales.email);
  const pending = (await profile(invite.uid).get()).data();
  assert.equal(pending.accountStatus, "PENDING");
  assert.equal(pending.onboarding.mustChangePassword, true);
  assert.equal(pending.employment.role, "SALES");
  assert.deepEqual(pending.access, { activeWorkbase: null, workbases: [] });
  assert.equal((await auth.getUser(invite.uid)).disabled, true);
  assert.ok((await emulatorSignIn(sales.email, initialToken)).status >= 400);
  assert.ok((await emulatorSignIn(sales.email, personalPassword)).status >= 400);
  assert.equal((await row.get()).get("state"), "invited");
  assert.equal((await row.get()).get("linkExpiresAtMs"), testNow + linkLifetime);
  assert.equal(JSON.stringify((await row.get()).data()).includes(initialToken), false);

  // Closing the dialog changes nothing on the server. Explicitly submitting the
  // corrected name replaces the link while preserving the pending identity.
  const correctedInput = { ...sales, email: sales.email.toUpperCase(), name: "Corrected", surname: "Person" };
  const corrected = await issue(correctedInput);
  const correctedToken = setupToken(corrected.setupUrl);
  assert.equal(corrected.uid, invite.uid);
  assert.notEqual(corrected.invitationId, invite.invitationId);
  const correctedProfile = (await profile(invite.uid).get()).data();
  assert.deepEqual(correctedProfile.profile, {
    email: sales.email, name: "Corrected", surname: "Person", displayName: "Corrected Person",
  });
  assert.equal(correctedProfile.accountStatus, "PENDING");
  assert.equal(correctedProfile.employment.role, "SALES");
  const correctedAuth = await auth.getUser(invite.uid);
  assert.equal(correctedAuth.displayName, "Corrected Person");
  assert.equal(correctedAuth.disabled, true);
  assert.equal((await row.get()).get("surname"), "Person");
  await assert.rejects(complete(initialToken), permissionDenied);
  await assert.rejects(cancel(invite), { code: "not-found" });
  await assert.rejects(issue({ ...correctedInput, role: "ADM" }), { code: "already-exists" });
  const separate = await issue({ ...correctedInput, email: "separate-office@example.invalid" });
  assert.notEqual(separate.uid, invite.uid);
  assert.equal((await row.get()).get("invitationId"), corrected.invitationId);

  await assert.rejects(cancelOfficeSetupLink(db, auth, "adm", cancelRequest(corrected), testNow), permissionDenied);
  await assert.rejects(cancelOfficeSetupLink(db, auth, "foreign", cancelRequest(corrected), testNow), permissionDenied);
  await assert.rejects(cancelOfficeSetupLink(db, auth, "spu", { ...cancelRequest(corrected), uid: randomUUID() }, testNow), { code: "not-found" });
  assert.deepEqual(await cancel(corrected), { cancelled: true });
  assert.deepEqual(await cancel(corrected), { cancelled: true });
  await assert.rejects(complete(correctedToken), permissionDenied);
  assert.equal((await row.get()).get("linkDigest"), undefined);
  assert.equal((await profile(invite.uid).get()).get("accountStatus"), "PENDING");
  assert.equal((await auth.getUser(invite.uid)).disabled, true);

  const reissued = await issue(correctedInput);
  const freshToken = setupToken(reissued.setupUrl);
  assert.equal(reissued.uid, invite.uid);
  assert.notEqual(reissued.invitationId, invite.invitationId);
  assert.notEqual(freshToken, initialToken);
  assert.equal((await row.get()).get("cancelledInvitationId"), corrected.invitationId);
  await assert.rejects(cancel(invite), { code: "not-found" });
  await assert.rejects(complete(initialToken), permissionDenied);
  await assert.rejects(complete("a".repeat(43)), permissionDenied);
  await assert.rejects(complete(freshToken, testNow + linkLifetime), permissionDenied);
  await assert.rejects(complete(freshToken, testNow, auth, freshToken), { code: "invalid-argument" });
  await assert.rejects(completeOfficeSetup(db, auth, { email: sales.email, setupToken: freshToken, newPassword: personalPassword }, testNow), permissionDenied);

  let notifyClaim;
  let unblockWrite;
  const claimed = new Promise(resolve => { notifyClaim = resolve; });
  const writing = new Promise(resolve => { unblockWrite = resolve; });
  const slowAuth = {
    getUser: uid => auth.getUser(uid),
    async updateUser(uid, change) {
      if (Object.hasOwn(change, "password")) {
        notifyClaim();
        await writing;
      }
      return auth.updateUser(uid, change);
    },
  };
  const inProgress = complete(freshToken, testNow, slowAuth);
  let competing;
  try {
    await Promise.race([claimed, inProgress]);
    assert.equal((await profile(invite.uid).get()).get("accountStatus"), "PENDING");
    competing = Promise.allSettled([
      inProgress,
      cancel(reissued),
      issue(),
      complete(freshToken),
    ]);
  } finally {
    unblockWrite();
    if (!competing) await inProgress;
  }
  const [firstSubmit, cancellation, replacementAttempt, secondSubmit] = await competing;
  for (const result of [cancellation, replacementAttempt]) {
    assert.equal(result.status, "rejected");
    assert.ok(["aborted", "failed-precondition", "already-exists"].includes(result.reason.code));
  }
  const completions = [firstSubmit, secondSubmit].filter(result => result.status === "fulfilled");
  assert.equal(completions.length, 1);
  assert.deepEqual(completions[0].value, { activated: true, email: sales.email });
  await assert.rejects(complete(freshToken), permissionDenied);
  await assert.rejects(cancel(reissued), { code: "failed-precondition" });
  await assert.rejects(issue(), { code: "already-exists" });

  const after = (await profile(invite.uid).get()).data();
  assert.equal(after.accountStatus, "ACTIVE");
  assert.equal(after.onboarding.mustChangePassword, false);
  assert.equal(after.employment.role, "SALES");
  assert.equal((await db.collection("talk_to_us_access").doc(invite.uid).get()).exists, false);
  assert.equal((await emulatorSignIn(sales.email, personalPassword)).uid, invite.uid);
  assert.ok((await emulatorSignIn(sales.email, freshToken)).status >= 400);
  const audit = (await row.get()).data();
  assert.equal(audit.state, "activated");
  assert.equal(audit.lastInvitedByUid, "spu");
  assert.equal(audit.cancelledByUid, "spu");
  assert.ok(audit.activatedAt && audit.passwordReplacedAt && audit.cancelledAt);
  assert.equal(audit.linkDigest, undefined);
  for (const credential of [personalPassword, initialToken, freshToken]) {
    assert.equal(JSON.stringify(audit).includes(credential), false);
  }

  const administrator = { email: "synthetic-admin@example.invalid", name: "Synthetic", surname: "Admin" };
  const adminInvite = await issue(administrator, testNow, "ireps-test");
  const adminToken = setupToken(adminInvite.setupUrl, "https://ireps-test.web.app");
  const adminPending = (await profile(adminInvite.uid).get()).data();
  assert.equal(adminPending.employment.role, "ADM");
  assert.deepEqual(adminPending.access.activeWorkbase, { id: "sample-workbase", name: "Synthetic workbase" });
  const interruptedEnable = {
    getUser: uid => auth.getUser(uid),
    async updateUser(uid, change) {
      const result = await auth.updateUser(uid, change);
      if (change.disabled === false) throw new Error("Synthetic interruption after Auth enable");
      return result;
    },
  };
  await assert.rejects(complete(adminToken, testNow, interruptedEnable), /Synthetic interruption/u);
  assert.equal((await profile(adminInvite.uid).get()).get("accountStatus"), "PENDING");
  await assert.rejects(cancel(adminInvite), { code: "aborted" });
  assert.deepEqual(await complete(adminToken), { activated: true, email: administrator.email });

  const abandoned = sample("lease");
  const abandonedInvite = await issue(abandoned, testNow, "ireps-5c3e9");
  const abandonedToken = setupToken(abandonedInvite.setupUrl, "https://ireps-5c3e9.web.app");
  const interruptedWrite = {
    getUser: uid => auth.getUser(uid),
    async updateUser() { throw new Error("Synthetic interruption before Auth write"); },
  };
  await assert.rejects(complete(abandonedToken, testNow, interruptedWrite), /Synthetic interruption/u);
  const afterLease = testNow + 16 * 60_000;
  const replacement = await issue(abandoned, afterLease);
  assert.equal(replacement.uid, abandonedInvite.uid);
  await assert.rejects(complete(abandonedToken), permissionDenied);
  await cancel(replacement, afterLease);

  // Simulate the persisted legacy state without issuing or accepting a legacy credential.
  const legacy = sample("legacy");
  const legacyInvite = await issue(legacy);
  const legacyRow = officeRecord(db, legacy.email);
  const previousToken = "z".repeat(43);
  const oldDigest = createHash("sha256").update(JSON.stringify(["setup", previousToken])).digest("hex");
  await legacyRow.set({ uid: legacyInvite.uid, email: legacy.email, name: legacy.name, surname: legacy.surname,
    role: "SALES", state: "setup", revision: 1, setupDigest: oldDigest, setupExpiresAtMs: testNow + linkLifetime });
  await assert.rejects(complete(previousToken), permissionDenied);
  const savedProject = process.env.GCLOUD_PROJECT;
  process.env.GCLOUD_PROJECT = devProject;
  try {
    await assert.rejects(beginOfficeInvitationSetup.run({
      data: { email: legacy.email, oneTimePassword: "synthetic-legacy-value" },
    }), permissionDenied);
  } finally {
    if (savedProject === undefined) delete process.env.GCLOUD_PROJECT;
    else process.env.GCLOUD_PROJECT = savedProject;
  }
  const migrated = await issue(legacy);
  assert.equal(migrated.uid, legacyInvite.uid);
  assert.equal((await legacyRow.get()).get("setupDigest"), undefined);
  await assert.rejects(complete(previousToken), permissionDenied);
  assert.deepEqual(await complete(setupToken(migrated.setupUrl)), { activated: true, email: legacy.email });
});
