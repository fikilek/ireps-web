import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireActiveRoles } from "../auth/authority.js";
import { talkToUsProjects } from "./talkToUsProjects.js";

export const talkToUsAccessCollection = "talk_to_us_access";
export const talkToUsPushDevicesCollection = "talk_to_us_push_devices";
export const talkToUsRoles = Object.freeze(["SPU", "SALES"]);
const maxChanges = 50;

export async function requireTalkToUsAccount(db, uid, roles = talkToUsRoles, reader = db) {
  const account = await requireActiveRoles(db, uid, roles, reader);
  if (account.employment?.serviceProvider?.id !== "smarsId" || !roles.includes(account.employment?.role)) {
    throw new HttpsError("permission-denied", "This account is not eligible for Talk To Us.");
  }
  return account;
}

export async function requireEnabledTalkToUsAuth(auth, uid) {
  try {
    if (!(await auth.getUser(uid)).disabled) return;
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }
  throw new HttpsError("permission-denied", "This account is not eligible for Talk To Us.");
}

export function talkToUsAccessDoc(db, uid) {
  return db.collection(talkToUsAccessCollection).doc(uid);
}

export async function countTalkToUsPushDevices(db, transaction, uid) {
  const collection = db.collection(talkToUsPushDevicesCollection);
  const [legacy, enrolled] = await Promise.all([
    transaction.get(collection.where("uid", "==", uid).select()),
    transaction.get(collection.where("enrolledByUid", "==", uid).select()),
  ]);
  return new Set([...legacy.docs, ...enrolled.docs].map(device => device.id)).size;
}

export function isActiveSmarsTalkToUsAccount(profile) {
  return profile?.accountStatus === "ACTIVE" && talkToUsRoles.includes(profile.employment?.role)
    && profile.employment?.serviceProvider?.id === "smarsId";
}

export async function permitsTalkToUsAccess(db, uid, reader = db) {
  if (!validUid(uid)) return false;
  const account = db.collection("users").doc(uid);
  const grant = talkToUsAccessDoc(db, uid);
  const [accountSnapshot, grantSnapshot] = await Promise.all(reader === db
    ? [account.get(), grant.get()]
    : [reader.get(account), reader.get(grant)]);
  return isActiveSmarsTalkToUsAccount(accountSnapshot.data()) && grantSnapshot.data()?.accessEnabled === true;
}

export function allowsTalkToUsPush(grant) {
  return grant?.accessEnabled === true && grant.pushEnabled === true;
}

export async function requireTalkToUsReader(db, auth, uid) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  await requireEnabledTalkToUsAuth(auth, uid);
  const allowed = await db.runTransaction(transaction => permitsTalkToUsAccess(db, uid, transaction), { readOnly: true });
  if (!allowed) {
    throw new HttpsError("permission-denied", "Your account cannot access Talk To Us enquiries.");
  }
}

function validUid(uid) {
  return typeof uid === "string" && uid.length > 0 && uid.length <= 128
    && uid !== "." && uid !== ".." && !uid.includes("/") && !/^__.*__$/u.test(uid);
}

function readChanges(payload) {
  const changes = payload?.changes;
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > maxChanges || Object.keys(payload).length !== 1) {
    throw new HttpsError("invalid-argument", "Choose between 1 and 50 Talk To Us accounts to update.");
  }

  const seen = new Set();
  for (const change of changes) {
    if (!change || !validUid(change.uid) || seen.has(change.uid) || Object.keys(change).length !== 5
      || typeof change.accessEnabled !== "boolean" || typeof change.pushEnabled !== "boolean"
      || typeof change.previousAccessEnabled !== "boolean" || typeof change.previousPushEnabled !== "boolean"
      || (change.pushEnabled && !change.accessEnabled)) {
      throw new HttpsError("invalid-argument", "Each account must have valid permissions. Android push requires Talk To Us access.");
    }
    seen.add(change.uid);
  }
  return changes;
}

export async function saveTalkToUsAccess(db, auth, actorUid, payload) {
  if (!actorUid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  const changes = readChanges(payload);
  await requireEnabledTalkToUsAuth(auth, actorUid);

  await db.runTransaction(async transaction => {
    await requireTalkToUsAccount(db, actorUid, ["SPU"], transaction);
    const updates = await Promise.all(changes.map(async change => {
      const { uid, accessEnabled, pushEnabled, previousAccessEnabled, previousPushEnabled } = change;
      const ref = talkToUsAccessDoc(db, uid);
      const [snapshot] = await Promise.all([
        transaction.get(ref),
        requireTalkToUsAccount(db, uid, talkToUsRoles, transaction),
        requireEnabledTalkToUsAuth(auth, uid),
      ]);
      const existing = snapshot.data();
      const hasAccess = existing?.accessEnabled === true;
      const hasPush = existing?.pushEnabled === true;
      if (hasAccess === accessEnabled && hasPush === pushEnabled) return null;
      if (hasAccess !== previousAccessEnabled || hasPush !== previousPushEnabled) {
        throw new HttpsError("aborted", "Talk To Us settings changed. Review the latest settings and try again.");
      }

      // The first grant may adopt device registrations created before this settings screen.
      const androidDeviceCount = existing?.androidDeviceCount
        ?? await countTalkToUsPushDevices(db, transaction, uid);
      return { ref, accessEnabled, pushEnabled, androidDeviceCount };
    }));

    for (const update of updates) {
      if (!update) continue;
      const { ref, ...permissions } = update;
      transaction.set(ref, { ...permissions, updatedAt: FieldValue.serverTimestamp(), updatedByUid: actorUid });
    }
  });
  return { saved: true };
}

export const saveTalkToUsSettings = onCall({ maxInstances: 2, concurrency: 4 }, request => {
  if (!Object.hasOwn(talkToUsProjects, process.env.GCLOUD_PROJECT)) {
    throw new HttpsError("unavailable", "Talk To Us is unavailable.");
  }
  return saveTalkToUsAccess(getFirestore(), getAuth(), request.auth?.uid, request.data);
});
