import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireActiveRoles } from "./authority.js";
import { looksLikeEmail, normaliseEmail } from "./emailChange.js";

const officeRoles = new Set(["ADM", "SALES"]);
const officeOrigins = Object.freeze({
  ireps2: "https://ireps2.web.app",
  "ireps-test": "https://ireps-test.web.app",
  "ireps-5c3e9": "https://ireps-5c3e9.web.app",
});
const invitationCollection = "office_user_invitations";
const linkDurationMs = 24 * 60 * 60_000;
const linkTokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const invitationIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
// A timed-out Cloud Run request can still be waiting for both Firebase Admin
// Auth operations and their retries. Reclaim only after that retry envelope.
const passwordWriteTimeoutMs = 15 * 60_000;

function digest(purpose, value) {
  return createHash("sha256").update(JSON.stringify([purpose, value])).digest("hex");
}

function officeEmail(value) {
  const email = typeof value === "string" ? normaliseEmail(value) : "";
  if (email.length > 254 || !looksLikeEmail(email)) {
    throw new HttpsError("invalid-argument", "Enter a valid sign-in email.");
  }
  return email;
}

function personName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  // eslint-disable-next-line no-control-regex -- Account names cannot contain control characters.
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new HttpsError("invalid-argument", "Enter a first name and surname.");
  }
  return name;
}

function invalidSetup() {
  return new HttpsError("permission-denied", "This setup link is invalid or has expired.");
}

function previousCredentialFields() {
  return {
    otpDigest: FieldValue.delete(),
    otpExpiresAtMs: FieldValue.delete(),
    setupDigest: FieldValue.delete(),
    setupExpiresAtMs: FieldValue.delete(),
    attemptCount: FieldValue.delete(),
    attemptWindowAtMs: FieldValue.delete(),
    setupStartedAt: FieldValue.delete(),
  };
}

function clearSetupLink() {
  return {
    linkDigest: FieldValue.delete(),
    linkExpiresAtMs: FieldValue.delete(),
    ...previousCredentialFields(),
  };
}

function issuedOrigin(projectId) {
  if (!Object.hasOwn(officeOrigins, projectId)) {
    throw new HttpsError("unavailable", "Office invitations are unavailable.");
  }
  return officeOrigins[projectId];
}

function invitationRef(db, email) {
  return db.collection(invitationCollection).doc(digest("email", email));
}

function pendingOfficeProfile(profile, invite) {
  return profile?.accountStatus === "PENDING"
    && profile.onboarding?.mustChangePassword === true
    && profile.employment?.role === invite.role
    && profile.employment?.serviceProvider?.id === "smarsId"
    && profile.profile?.email === invite.email;
}

async function requireInviter(db, reader, uid) {
  const actor = await requireActiveRoles(db, uid, ["SPU"], reader);
  if (actor.employment?.role !== "SPU" || actor.employment?.serviceProvider?.id !== "smarsId") {
    throw new HttpsError("permission-denied", "A SMARS Super User must issue this invitation.");
  }
  return actor;
}

async function getAuthUser(auth, uid) {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    return null;
  }
}

async function ensureDisabledAuthUser(auth, invite) {
  let user = await getAuthUser(auth, invite.uid);
  if (!user) {
    try {
      user = await auth.createUser({
        uid: invite.uid,
        email: invite.email,
        displayName: invite.name + " " + invite.surname,
        disabled: true,
      });
    } catch (error) {
      if (!["auth/email-already-exists", "auth/uid-already-exists"].includes(error.code)) throw error;
      // Recover an Auth creation whose response was lost, but only for the
      // exact UID reserved by this invitation.
      user = await getAuthUser(auth, invite.uid);
    }
  }
  if (!user || user.email !== invite.email || !user.disabled) {
    throw new HttpsError("already-exists", "An account already uses this sign-in email.");
  }
  return user;
}

async function adminWorkbases(db, role) {
  if (role !== "ADM") return [];
  return (await db.collection("lms").get()).docs
    .map(doc => ({ id: doc.id, name: doc.data().name || doc.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function canReplacePendingLink(invite, now) {
  return ["provisioning", "invited", "setup", "cancelled"].includes(invite.state)
    || (invite.state === "writingPassword" && Number.isFinite(invite.passwordWriteStartedMs)
      && now - invite.passwordWriteStartedMs >= passwordWriteTimeoutMs);
}

export async function issueOfficeInvitation(db, auth, actorUid, data, projectId, now = Date.now()) {
  const origin = issuedOrigin(projectId);
  const actor = await requireInviter(db, db, actorUid);
  if ((await getAuthUser(auth, actorUid))?.disabled !== false) {
    throw new HttpsError("permission-denied", "A SMARS Super User must issue this invitation.");
  }

  const email = officeEmail(data?.email);
  const name = personName(data?.name);
  const surname = personName(data?.surname);
  const role = data?.role ?? "ADM";
  const displayName = name + " " + surname;
  if (!officeRoles.has(role)) {
    throw new HttpsError("invalid-argument", "Choose Admin or Sales.");
  }

  const ref = invitationRef(db, email);
  const reservation = await db.runTransaction(async transaction => {
    await requireInviter(db, transaction, actorUid);
    const existing = (await transaction.get(ref)).data();
    if (existing) {
      const sameAccount = existing.email === email && existing.role === role;
      if (sameAccount && existing.state === "writingPassword" && !canReplacePendingLink(existing, now)) {
        throw new HttpsError("aborted", "Password setup is in progress. Try again shortly.");
      }
      if (!sameAccount || !canReplacePendingLink(existing, now)) {
        throw new HttpsError("already-exists", "An account or invitation already uses this sign-in email.");
      }
      return existing;
    }
    const invite = { uid: randomUUID(), email, name, surname, role, state: "provisioning", revision: 0 };
    transaction.create(ref, {
      ...invite, createdByUid: actorUid, createdAt: FieldValue.serverTimestamp(),
    });
    return invite;
  });

  const authUser = await ensureDisabledAuthUser(auth, reservation);
  const workbases = await adminWorkbases(db, role);
  const profileRef = db.collection("users").doc(reservation.uid);
  const invitationId = randomUUID();
  const linkToken = randomBytes(32).toString("base64url");
  const linkDigest = digest("setup-link", linkToken);

  await db.runTransaction(async transaction => {
    await requireInviter(db, transaction, actorUid);
    const [invitationSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(ref), transaction.get(profileRef),
    ]);
    const invite = invitationSnapshot.data();
    if (invite?.uid !== reservation.uid || invite.revision !== reservation.revision
      || invite.state !== reservation.state) {
      throw new HttpsError("aborted", "This invitation changed. Open it again.");
    }
    const profile = profileSnapshot.data();
    if (profileSnapshot.exists && !pendingOfficeProfile(profile, invite)) {
      throw new HttpsError("failed-precondition", "The invited account can no longer be set up.");
    }
    // Keep Auth and Firestore in sync under the current invitation lock. This
    // operation only edits the display name of the reserved disabled Auth UID.
    const currentAuth = profileSnapshot.exists ? await getAuthUser(auth, invite.uid) : authUser;
    if (currentAuth?.email !== email || !currentAuth.disabled) {
      throw new HttpsError("failed-precondition", "The invited account can no longer be set up.");
    }
    if (currentAuth.displayName !== displayName) {
      const updatedAuth = await auth.updateUser(invite.uid, { displayName });
      if (updatedAuth.uid !== invite.uid || updatedAuth.email !== email
        || !updatedAuth.disabled || updatedAuth.displayName !== displayName) {
        throw new HttpsError("failed-precondition", "The invited account can no longer be set up.");
      }
    }
    if (!profileSnapshot.exists) {
      transaction.create(profileRef, {
        uid: invite.uid,
        accountStatus: "PENDING",
        profile: { name, surname, displayName, email },
        employment: { role, level: 1, serviceProvider: { id: "smarsId", name: "Smars" } },
        access: { workbases, activeWorkbase: workbases[0] ?? null },
        onboarding: { status: "PENDING", mustChangePassword: true },
        metadata: {
          createdAt: FieldValue.serverTimestamp(),
          createdByUid: actorUid,
          createdByUser: actor.profile?.displayName || actorUid,
          updatedAt: FieldValue.serverTimestamp(),
          updatedByUid: actorUid,
        },
      });
    } else if (profile.profile.name !== name || profile.profile.surname !== surname
      || profile.profile.displayName !== displayName) {
      transaction.update(profileRef, {
        "profile.name": name,
        "profile.surname": surname,
        "profile.displayName": displayName,
        "metadata.updatedAt": FieldValue.serverTimestamp(),
        "metadata.updatedByUid": actorUid,
      });
    }
    transaction.update(ref, {
      name,
      surname,
      state: "invited",
      revision: invite.revision + 1,
      invitationId,
      linkDigest,
      linkExpiresAtMs: now + linkDurationMs,
      passwordWriteId: FieldValue.delete(),
      passwordWriteStartedMs: FieldValue.delete(),
      ...previousCredentialFields(),
      lastInvitedAt: FieldValue.serverTimestamp(),
      lastInvitedByUid: actorUid,
    });
  });
  const setupUrl = new URL("/complete-invitation", origin);
  setupUrl.hash = "token=" + linkToken;
  return { uid: reservation.uid, invitationId, setupUrl: setupUrl.href };
}

export async function cancelOfficeSetupLink(db, auth, actorUid, data, now = Date.now()) {
  await requireInviter(db, db, actorUid);
  if ((await getAuthUser(auth, actorUid))?.disabled !== false) {
    throw new HttpsError("permission-denied", "A SMARS Super User must manage this invitation.");
  }
  const { uid, invitationId } = data ?? {};
  if (typeof uid !== "string" || !invitationIdPattern.test(uid) || typeof invitationId !== "string"
    || !invitationIdPattern.test(invitationId) || Object.keys(data).length !== 2) {
    throw new HttpsError("invalid-argument", "Choose the invitation to cancel.");
  }

  const matching = db.collection(invitationCollection).where("invitationId", "==", invitationId).limit(2);
  await db.runTransaction(async transaction => {
    await requireInviter(db, transaction, actorUid);
    const invitations = await transaction.get(matching);
    const snapshot = invitations.size === 1 ? invitations.docs[0] : null;
    const invite = snapshot?.data();
    if (invite?.uid !== uid) {
      throw new HttpsError("not-found", "This invitation is no longer current.");
    }
    if (invite.state === "cancelled") return;
    if (["writingPassword", "passwordSet"].includes(invite.state) && !canReplacePendingLink(invite, now)) {
      throw new HttpsError("aborted", "Password setup is in progress. Try again shortly.");
    }
    if (!canReplacePendingLink(invite, now)) {
      throw new HttpsError("failed-precondition", "Only a pending invitation can be cancelled.");
    }
    const [profileSnapshot, account] = await Promise.all([
      transaction.get(db.collection("users").doc(uid)),
      getAuthUser(auth, uid),
    ]);
    if (!pendingOfficeProfile(profileSnapshot.data(), invite) || account?.email !== invite.email || !account.disabled) {
      throw new HttpsError("failed-precondition", "Only a pending invitation can be cancelled.");
    }

    transaction.update(snapshot.ref, {
      state: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledByUid: actorUid,
      cancelledInvitationId: invitationId,
      passwordWriteId: FieldValue.delete(),
      passwordWriteStartedMs: FieldValue.delete(),
      ...clearSetupLink(),
    });
  });

  return { cancelled: true };
}

async function claimPasswordSetup(db, setupToken, password, now) {
  const writeId = randomUUID();
  const linkDigest = digest("setup-link", setupToken);
  const matching = db.collection(invitationCollection).where("linkDigest", "==", linkDigest).limit(2);

  return db.runTransaction(async transaction => {
    const invitations = await transaction.get(matching);
    const snapshot = invitations.size === 1 ? invitations.docs[0] : null;
    const invite = snapshot?.data();
    if (!invite || !["invited", "writingPassword", "passwordSet"].includes(invite.state)
      || !Number.isFinite(invite.linkExpiresAtMs) || invite.linkExpiresAtMs <= now) return null;
    if (setupToken === password) {
      throw new HttpsError("invalid-argument", "Choose a password different from the setup credential.");
    }

    const profileRef = db.collection("users").doc(invite.uid);
    if (!pendingOfficeProfile((await transaction.get(profileRef)).data(), invite)) return null;
    const ref = snapshot.ref;
    if (invite.state === "passwordSet") return { ...invite, profileRef, ref };
    if (invite.state === "writingPassword" && !canReplacePendingLink(invite, now)) {
      throw new HttpsError("aborted", "Password setup is in progress. Try again shortly.");
    }
    transaction.update(ref, {
      state: "writingPassword", passwordWriteId: writeId, passwordWriteStartedMs: now,
    });
    return { ...invite, state: "writingPassword", passwordWriteId: writeId, profileRef, ref };
  });
}

function assertPasswordClaim(current, invite) {
  if (current?.state !== "writingPassword" || current.passwordWriteId !== invite.passwordWriteId) {
    throw new HttpsError("aborted", "Password setup changed. Start setup again.");
  }
}

async function writeOfficePassword(db, auth, invite, password) {
  // Hold the exact invitation lock during the Auth operation so a request that
  // outlives its HTTP timeout cannot write across a cancel or reissue.
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(invite.ref)).data();
    assertPasswordClaim(current, invite);
    const account = await getAuthUser(auth, invite.uid);
    if (account?.email !== invite.email || !account.disabled) throw invalidSetup();

    const changed = await auth.updateUser(invite.uid, { password, disabled: true });
    if (changed.uid !== invite.uid || !changed.disabled) throw invalidSetup();
    transaction.update(invite.ref, {
      state: "passwordSet",
      passwordWriteId: FieldValue.delete(),
      passwordWriteStartedMs: FieldValue.delete(),
      passwordReplacedAt: FieldValue.serverTimestamp(),
    });
  }, { maxAttempts: 1 });
}

async function restoreInvitationAfterInvalidPassword(db, invite) {
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(invite.ref)).data();
    assertPasswordClaim(current, invite);
    transaction.update(invite.ref, {
      state: "invited",
      passwordWriteId: FieldValue.delete(),
      passwordWriteStartedMs: FieldValue.delete(),
    });
  });
}

export async function completeOfficeSetup(db, auth, data, now = Date.now()) {
  const { setupToken, newPassword } = data ?? {};
  if (typeof setupToken !== "string" || !linkTokenPattern.test(setupToken) || Object.keys(data).length !== 2) {
    throw invalidSetup();
  }
  const password = typeof newPassword === "string" ? newPassword.trim() : "";
  if (password.length < 8 || password.length > 4096) {
    throw new HttpsError("invalid-argument", "Choose a password with at least 8 characters.");
  }
  const invite = await claimPasswordSetup(db, setupToken, password, now);
  if (!invite) throw invalidSetup();
  const { ref, email } = invite;

  if (invite.state === "writingPassword") {
    try {
      await writeOfficePassword(db, auth, invite, password);
    } catch (error) {
      if (["auth/invalid-password", "auth/password-does-not-meet-requirements"].includes(error.code)) {
        await restoreInvitationAfterInvalidPassword(db, invite);
        throw new HttpsError("invalid-argument", "Choose a password that meets the password requirements.");
      }
      throw error;
    }
  }

  const account = await getAuthUser(auth, invite.uid);
  if (account?.email !== email) throw invalidSetup();
  if (account.disabled) {
    const enabled = await auth.updateUser(invite.uid, { disabled: false });
    if (enabled.uid !== invite.uid || enabled.disabled) throw invalidSetup();
  }

  await db.runTransaction(async transaction => {
    const [invitationSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(ref), transaction.get(invite.profileRef),
    ]);
    const current = invitationSnapshot.data();
    const profile = profileSnapshot.data();
    if (current?.uid !== invite.uid || current.invitationId !== invite.invitationId || !current.passwordReplacedAt) {
      throw invalidSetup();
    }
    if (current.state !== "passwordSet" || !pendingOfficeProfile(profile, invite)
      || current.linkDigest !== invite.linkDigest) throw invalidSetup();

    transaction.update(invite.profileRef, {
      accountStatus: "ACTIVE",
      "onboarding.status": "COMPLETED",
      "onboarding.mustChangePassword": false,
      "metadata.updatedAt": FieldValue.serverTimestamp(),
      "metadata.updatedByUid": invite.uid,
    });
    transaction.update(ref, {
      state: "activated",
      activatedAt: FieldValue.serverTimestamp(),
      ...clearSetupLink(),
    });
  });
  return { activated: true, email };
}

function officeCallable(handler) {
  return async request => {
    if (!Object.hasOwn(officeOrigins, process.env.GCLOUD_PROJECT)) {
      throw new HttpsError("unavailable", "Office invitations are unavailable.");
    }
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      // Never forward Auth errors or request data that could contain credentials.
      throw new HttpsError("unavailable", "Office account setup could not be completed. Try again.");
    }
  };
}

export const inviteAdminUser = onCall(officeCallable(request =>
  issueOfficeInvitation(getFirestore(), getAuth(), request.auth?.uid, request.data, process.env.GCLOUD_PROJECT)));

export const createAdminUser = onCall(officeCallable(() => {
  throw new HttpsError("failed-precondition", "Use the current office invitation to create an Admin or Sales account.");
}));

const setupRuntime = { maxInstances: 2, concurrency: 4, timeoutSeconds: 60 };
export const beginOfficeInvitationSetup = onCall(setupRuntime, officeCallable(() => {
  throw invalidSetup();
}));

export const cancelOfficeInvitation = onCall(setupRuntime, officeCallable(request =>
  cancelOfficeSetupLink(getFirestore(), getAuth(), request.auth?.uid, request.data)));

export const completeOfficeInvitationSetup = onCall(setupRuntime, officeCallable(request =>
  completeOfficeSetup(getFirestore(), getAuth(), request.data)));
