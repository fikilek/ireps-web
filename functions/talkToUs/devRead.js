import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { permitsTalkToUsAccess, requireTalkToUsReader } from "./accessSettings.js";
import { talkToUsProjects } from "./talkToUsProjects.js";
import { MAX_CLIP_BYTES } from "./voiceClip.js";

export async function requireTalkToUsSmars(uid) {
  if (!Object.hasOwn(talkToUsProjects, process.env.GCLOUD_PROJECT)) {
    throw new HttpsError("unavailable", "Talk to Us is unavailable.");
  }
  const db = getFirestore();
  await requireTalkToUsReader(db, getAuth(), uid);
  return db;
}

export const openTalkToUsDevVoice = onCall({ maxInstances: 2, concurrency: 4 }, async request => {
  const db = await requireTalkToUsSmars(request.auth?.uid);
  const id = request.data?.enquiryId;
  if (typeof id !== "string" || !/^[a-z0-9]{20}$/iu.test(id)) throw new HttpsError("invalid-argument", "Invalid enquiry reference.");
  const enquiry = await db.collection("talk_to_us_enquiries").doc(id).get();
  const clip = enquiry.data()?.voiceClip;
  if (!clip || clip.objectPath !== `talk_to_us_enquiries/${id}/recording` ||
      !/^\d+$/u.test(clip.generation) || !["audio/webm", "audio/mp4"].includes(clip.contentType) ||
      !Number.isInteger(clip.sizeBytes) || clip.sizeBytes <= 0 || clip.sizeBytes > MAX_CLIP_BYTES) {
    throw new HttpsError("not-found", "The voice clip is unavailable.");
  }
  const [bytes] = await getStorage().bucket().file(clip.objectPath, { generation: clip.generation })
    .download();
  if (bytes.length !== clip.sizeBytes) throw new HttpsError("data-loss", "The voice clip is unavailable.");
  await requireTalkToUsReader(db, getAuth(), request.auth.uid);
  return { contentType: clip.contentType, data: bytes.toString("base64") };
});

export const markTalkToUsDevAlertRead = onCall(async request => {
  const uid = request.auth?.uid;
  const db = await requireTalkToUsSmars(uid);
  const id = request.data?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/u.test(id)) throw new HttpsError("invalid-argument", "Invalid notification reference.");
  const ref = db.collection("talk_to_us_notifications").doc(id);
  await db.runTransaction(async tx => {
    if (!await permitsTalkToUsAccess(db, uid, tx)) {
      throw new HttpsError("permission-denied", "Your account cannot access Talk To Us enquiries.");
    }
    const alert = (await tx.get(ref)).data();
    if (alert?.recipientUid !== uid) throw new HttpsError("not-found", "Notification unavailable.");
    if (!alert.readAt) tx.update(ref, { readAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});
