import { getAppCheck } from "firebase-admin/app-check";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { defineString } from "firebase-functions/params";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { acceptEnquiry, EnquiryReplayConflict, verifySubmissionKey } from "./acceptEnquiry.js";
import { devAlertChannels } from "./devChannels.js";
import { permitsTalkToUsAccess, requireEnabledTalkToUsAuth, requireTalkToUsAccount } from "./accessSettings.js";
import { talkToUsOrigins, talkToUsPushEnabledForProject } from "./talkToUsProjects.js";
import { InvalidEnquiry, validateEnquiry } from "./validateEnquiry.js";
import { MAX_CLIP_BYTES, stageVoiceClip } from "./voiceClip.js";

const allowedOrigins = talkToUsOrigins(process.env.GCLOUD_PROJECT);
const intakeAppId = defineString("TALK_TO_US_APP_CHECK_APP_ID", { default: "" });

const fields = new Set(["fields", "submissionKey", "voiceClip"]);
const maxRequestBytes = MAX_CLIP_BYTES + 32 * 1024;

async function readForm(request) {
  const contentType = request.get("Content-Type") || "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;") ||
      !request.rawBody || request.rawBody.length > maxRequestBytes) {
    throw new InvalidEnquiry({ form: "Invalid enquiry request." });
  }
  try {
    const payload = await new Request("http://localhost", {
      method: "POST", headers: { "Content-Type": contentType }, body: request.rawBody,
    }).formData();
    if ([...payload.keys()].some(name => !fields.has(name) || payload.getAll(name).length !== 1)) {
      throw new Error("Unexpected form data");
    }
    const rawFields = payload.get("fields");
    const submissionKey = payload.get("submissionKey");
    const clip = payload.get("voiceClip");
    if (typeof rawFields !== "string" || typeof submissionKey !== "string" || typeof clip === "string") {
      throw new Error("Malformed form data");
    }
    const parsedFields = JSON.parse(rawFields);
    validateEnquiry(parsedFields);
    return {
      submissionKey: verifySubmissionKey(submissionKey), fields: parsedFields,
      audioBytes: clip ? Buffer.from(await clip.arrayBuffer()) : undefined,
    };
  } catch (error) {
    if (error instanceof InvalidEnquiry) throw error;
    throw new InvalidEnquiry({ form: "Invalid enquiry request." });
  }
}

export const submitTalkToUsDev = onRequest({
  cors: allowedOrigins,
  maxInstances: 2,
  concurrency: 4,
  timeoutSeconds: 45,
}, async (request, response) => {
  if (!allowedOrigins.length || !intakeAppId.value()) {
    response.status(503).json({ error: "Talk to Us intake is unavailable." });
    return;
  }
  if (request.method !== "POST" || !allowedOrigins.includes(request.get("Origin"))) {
    response.status(403).json({ error: "Talk to Us intake is restricted to approved website origins." });
    return;
  }

  try {
    const token = request.get("X-Firebase-AppCheck");
    if (!token || (await getAppCheck().verifyToken(token)).appId !== intakeAppId.value()) throw new Error("app");
  } catch {
    response.status(403).json({ error: "The website request could not be verified." });
    return;
  }

  const db = getFirestore();
  const enquiryRef = db.collection("talk_to_us_enquiries").doc();
  let bucket;
  let verifiedAudio;
  try {
    const payload = await readForm(request);
    if (payload.audioBytes) {
      bucket = getStorage().bucket();
      verifiedAudio = await stageVoiceClip(bucket, enquiryRef.id, payload.audioBytes);
    }
    const receipt = await acceptEnquiry(db, FieldValue.serverTimestamp, {
      enquiryRef, submissionKey: payload.submissionKey, fields: payload.fields, verifiedAudio,
      requiredChannels: [], enabledChannels: devAlertChannels,
      permitsInAppRecipient: (uid, transaction) => permitsTalkToUsAccess(db, uid, transaction),
      queuePush: talkToUsPushEnabledForProject(process.env.GCLOUD_PROJECT),
    });
    if (receipt.replayed && verifiedAudio) {
      const { objectPath, generation } = verifiedAudio.reference;
      await bucket.file(objectPath, { generation }).delete({ ignoreNotFound: true }).catch(() => {});
    }
    response.status(receipt.replayed ? 200 : 201).json({ enquiryId: receipt.enquiryId });
  } catch (error) {
    if (error instanceof InvalidEnquiry) {
      response.status(400).json({ fields: error.fields });
    } else if (error instanceof EnquiryReplayConflict) {
      if (verifiedAudio) {
        const { objectPath, generation } = verifiedAudio.reference;
        await bucket.file(objectPath, { generation }).delete({ ignoreNotFound: true }).catch(() => {});
      }
      response.status(409).json({ error: error.message });
    } else {
      response.status(503).json({ error: "Could not confirm the enquiry. Try again." });
    }
  }
});

export const submitTalkToUsTestEnquiry = onCall({ maxInstances: 2, concurrency: 4 }, async request => {
  if (process.env.GCLOUD_PROJECT !== "ireps-test") throw new HttpsError("not-found", "TEST intake is unavailable.");
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in to continue.");
  const db = getFirestore();
  const auth = getAuth();
  await requireEnabledTalkToUsAuth(auth, uid);
  await requireTalkToUsAccount(db, uid, ["SPU"]);

  const { submissionKey, name, message } = request.data ?? {};
  if (typeof name !== "string" || !name.trim() || name.length > 100
    || typeof message !== "string" || message.length > 2000) {
    throw new HttpsError("invalid-argument", "Enter a valid sample enquiry name and message.");
  }

  try {
    const fields = {
      reasonCode: "question", name, surname: "Sample", organisation: "TEST",
      email: "sample@example.invalid", message,
    };
    const { enquiryId } = await acceptEnquiry(db, FieldValue.serverTimestamp, {
      submissionKey, fields, requiredChannels: [], enabledChannels: devAlertChannels,
      permitsInAppRecipient: (recipientUid, transaction) => permitsTalkToUsAccess(db, recipientUid, transaction),
      queuePush: true,
    });
    return { enquiryId };
  } catch (error) {
    if (error instanceof InvalidEnquiry) throw new HttpsError("invalid-argument", error.message);
    if (error instanceof EnquiryReplayConflict) throw new HttpsError("already-exists", error.message);
    throw error;
  }
});
