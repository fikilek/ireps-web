import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireActiveRoles } from "./authority.js";
import { looksLikeEmail, normaliseEmail } from "./emailChange.js";

const officeRoles = new Set(["ADM", "SALES"]);
const officeProjects = new Set(["ireps2", "ireps-test", "ireps-5c3e9"]);
const invitationCollection = "office_user_invitations";
const otpAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const maxAttempts = 8;
const attemptWindowMs = 15 * 60_000;
const otpDurationMs = 24 * 60 * 60_000;
const setupDurationMs = 15 * 60_000;
// The setup callable times out after 60 seconds. Do not take over a write
// while the original request can still be running.
const passwordWriteTimeoutMs = 2 * 60_000;

function digest(purpose, value) {
  return createHash("sha256").update(JSON.stringify([purpose, value])).digest("hex");
}

function matchesDigest(purpose, value, expected) {
  return typeof expected === "string" && /^[a-f0-9]{64}$/u.test(expected)
    && timingSafeEqual(Buffer.from(digest(purpose, value), "hex"), Buffer.from(expected, "hex"));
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
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/u.test(name)) {
    throw new HttpsError("invalid-argument", "Enter a first name and surname.");
  }
  return name;
}

function normaliseOtp(value) {
  return typeof value === "string" && value.length <= 32
    ? value.toUpperCase().replace(/[\s-]/gu, "") : "";
}

function generateOtp() {
  const secret = Array.from({ length: 16 }, () => otpAlphabet[randomInt(otpAlphabet.length)]).join("");
  return secret.match(/.{4}/gu).join("-");
}

function invalidSetup() {
  return new HttpsError("permission-denied", "The setup credential is invalid or has expired.");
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
}

async function adminWorkbases(db, role) {
  if (role !== "ADM") return [];
  return (await db.collection("lms").get()).docs
    .map(doc => ({ id: doc.id, name: doc.data().name || doc.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function issueOfficeInvitation(db, auth, actorUid, data, now = Date.now()) {
  const actor = await requireInviter(db, db, actorUid);
  if ((await getAuthUser(auth, actorUid))?.disabled !== false) {
    throw new HttpsError("permission-denied", "A SMARS Super User must issue this invitation.");
  }

  const email = officeEmail(data?.email);
  const name = personName(data?.name);
  const surname = personName(data?.surname);
  const role = data?.role ?? "ADM";
  if (!officeRoles.has(role)) {
    throw new HttpsError("invalid-argument", "Choose Admin or Sales.");
  }

  const ref = invitationRef(db, email);
  const reservation = await db.runTransaction(async transaction => {
    await requireInviter(db, transaction, actorUid);
    const existing = (await transaction.get(ref)).data();
    if (existing) {
      const sameAccount = existing.email === email && existing.role === role
        && existing.name === name && existing.surname === surname;
      if (!sameAccount || !["provisioning", "invited", "setup"].includes(existing.state)) {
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

  await ensureDisabledAuthUser(auth, reservation);
  const workbases = await adminWorkbases(db, role);
  const profileRef = db.collection("users").doc(reservation.uid);
  const oneTimePassword = generateOtp();
  const issuedTo = digest("otp", normaliseOtp(oneTimePassword));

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
    if (profileSnapshot.exists && !pendingOfficeProfile(profileSnapshot.data(), invite)) {
      throw new HttpsError("failed-precondition", "The invited account can no longer be set up.");
    }
    if (!profileSnapshot.exists) {
      transaction.create(profileRef, {
        uid: invite.uid,
        accountStatus: "PENDING",
        profile: { name, surname, displayName: name + " " + surname, email },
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
    }
    transaction.update(ref, {
      state: "invited",
      revision: invite.revision + 1,
      otpDigest: issuedTo,
      otpExpiresAtMs: now + otpDurationMs,
      setupDigest: FieldValue.delete(),
      setupExpiresAtMs: FieldValue.delete(),
      attemptCount: 0,
      attemptWindowAtMs: now,
      lastInvitedAt: FieldValue.serverTimestamp(),
      lastInvitedByUid: actorUid,
    });
  });
  return { success: true, uid: reservation.uid, oneTimePassword };
}

function attemptsAllowed(invite, now) {
  return now - invite.attemptWindowAtMs >= attemptWindowMs || invite.attemptCount < maxAttempts;
}

function recordSetupFailure(transaction, ref, invite, now) {
  const newWindow = now - invite.attemptWindowAtMs >= attemptWindowMs;
  transaction.update(ref, {
    attemptCount: newWindow ? 1 : invite.attemptCount + 1,
    attemptWindowAtMs: newWindow ? now : invite.attemptWindowAtMs,
  });
}

export async function beginOfficeSetup(db, data, now = Date.now()) {
  const ref = invitationRef(db, officeEmail(data?.email));
  const otp = normaliseOtp(data?.oneTimePassword);
  const setupToken = randomBytes(32).toString("base64url");
  const accepted = await db.runTransaction(async transaction => {
    const invite = (await transaction.get(ref)).data();
    if (invite?.state !== "invited" || invite.otpExpiresAtMs <= now || !attemptsAllowed(invite, now)) {
      return false;
    }
    if (!matchesDigest("otp", otp, invite.otpDigest)) {
      recordSetupFailure(transaction, ref, invite, now);
      return false;
    }

    transaction.update(ref, {
      state: "setup",
      setupDigest: digest("setup", setupToken),
      setupExpiresAtMs: now + setupDurationMs,
      attemptCount: 0,
      attemptWindowAtMs: now,
      setupStartedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!accepted) throw invalidSetup();
  return { setupToken };
}

async function claimPasswordSetup(db, ref, setupToken, password, now) {
  const writeId = randomUUID();
  return db.runTransaction(async transaction => {
    const invite = (await transaction.get(ref)).data();
    if (!invite || !["setup", "writingPassword", "passwordSet"].includes(invite.state)
      || invite.setupExpiresAtMs <= now || !attemptsAllowed(invite, now)) return null;
    if (!matchesDigest("setup", setupToken, invite.setupDigest)) {
      recordSetupFailure(transaction, ref, invite, now);
      return null;
    }
    if (setupToken === password || matchesDigest("otp", normaliseOtp(password), invite.otpDigest)) {
      throw new HttpsError("invalid-argument", "Choose a password different from the setup credential.");
    }
    const profileRef = db.collection("users").doc(invite.uid);
    if (!pendingOfficeProfile((await transaction.get(profileRef)).data(), invite)) return null;
    if (invite.state === "passwordSet") return { ...invite, profileRef };
    if (invite.state === "writingPassword" && now - invite.passwordWriteStartedMs < passwordWriteTimeoutMs) {
      throw new HttpsError("aborted", "Password setup is in progress. Try again shortly.");
    }
    transaction.update(ref, {
      state: "writingPassword", passwordWriteId: writeId, passwordWriteStartedMs: now,
    });
    return { ...invite, state: "writingPassword", passwordWriteId: writeId, profileRef };
  });
}

async function finishPasswordWrite(db, ref, invite, state) {
  await db.runTransaction(async transaction => {
    const current = (await transaction.get(ref)).data();
    if (current?.state !== "writingPassword" || current.passwordWriteId !== invite.passwordWriteId) {
      throw new HttpsError("aborted", "Password setup changed. Start setup again.");
    }
    transaction.update(ref, {
      state,
      passwordWriteId: FieldValue.delete(),
      passwordWriteStartedMs: FieldValue.delete(),
      ...(state === "passwordSet" ? { passwordReplacedAt: FieldValue.serverTimestamp() } : {}),
    });
  });
}

export async function completeOfficeSetup(db, auth, data, now = Date.now()) {
  const email = officeEmail(data?.email);
  const setupToken = typeof data?.setupToken === "string" && data.setupToken.length === 43 ? data.setupToken : "";
  const password = typeof data?.newPassword === "string" ? data.newPassword.trim() : "";
  if (password.length < 8 || password.length > 4096) {
    throw new HttpsError("invalid-argument", "Choose a password with at least 8 characters.");
  }
  const ref = invitationRef(db, email);
  const invite = await claimPasswordSetup(db, ref, setupToken, password, now);
  if (!invite) throw invalidSetup();

  const account = await getAuthUser(auth, invite.uid);
  if (account?.email !== email) throw invalidSetup();
  if (invite.state === "writingPassword") {
    if (!account.disabled) throw invalidSetup();
    try {
      // Temporaries were never set in Auth. The first real Auth password is
      // the invitee's, and the account remains disabled during this write.
      const changed = await auth.updateUser(invite.uid, { password, disabled: true });
      if (changed.uid !== invite.uid || !changed.disabled) throw invalidSetup();
    } catch (error) {
      if (["auth/invalid-password", "auth/password-does-not-meet-requirements"].includes(error.code)) {
        await finishPasswordWrite(db, ref, invite, "setup");
        throw new HttpsError("invalid-argument", "Choose a password that meets the password requirements.");
      }
      throw error;
    }
    await finishPasswordWrite(db, ref, invite, "passwordSet");
  }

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
    if (current?.uid !== invite.uid || !current.passwordReplacedAt) throw invalidSetup();
    if (current.state === "activated" && profile?.accountStatus === "ACTIVE") return;
    if (current.state !== "passwordSet" || !pendingOfficeProfile(profile, invite)
      || !matchesDigest("setup", setupToken, current.setupDigest)) throw invalidSetup();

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
      otpDigest: FieldValue.delete(),
      otpExpiresAtMs: FieldValue.delete(),
      setupDigest: FieldValue.delete(),
      setupExpiresAtMs: FieldValue.delete(),
      attemptCount: FieldValue.delete(),
      attemptWindowAtMs: FieldValue.delete(),
    });
  });
  return { activated: true };
}

function officeCallable(handler) {
  return async request => {
    if (!officeProjects.has(process.env.GCLOUD_PROJECT)) {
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
  issueOfficeInvitation(getFirestore(), getAuth(), request.auth?.uid, request.data)));

export const createAdminUser = onCall(officeCallable(() => {
  throw new HttpsError("failed-precondition", "Use the current office invitation to create an Admin or Sales account.");
}));

const setupRuntime = { maxInstances: 2, concurrency: 4, timeoutSeconds: 60 };
export const beginOfficeInvitationSetup = onCall(setupRuntime, officeCallable(request =>
  beginOfficeSetup(getFirestore(), request.data)));

export const completeOfficeInvitationSetup = onCall(setupRuntime, officeCallable(request =>
  completeOfficeSetup(getFirestore(), getAuth(), request.data)));
