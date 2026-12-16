import { createHash } from "node:crypto";
import { InvalidEnquiry, validateEnquiry } from "./validateEnquiry.js";

const SUBMISSION_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu;
const CHANNELS = new Set(["email", "whatsapp", "inApp", "sms"]);

function digest(values) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export class EnquiryReplayConflict extends Error {
  constructor() {
    super("Start a new submission to send changed enquiry details.");
    this.name = "EnquiryReplayConflict";
  }
}

export function verifySubmissionKey(value) {
  if (typeof value !== "string" || !SUBMISSION_ID.test(value)) {
    throw new InvalidEnquiry({ form: "Invalid submission key." });
  }
  return value.toLowerCase();
}

// The transport verifies the audio bytes and stages a private object before
// calling this writer. No client-supplied path or duration reaches Firestore.
export async function acceptEnquiry(db, serverTimestamp, {
  submissionKey, fields, verifiedAudio, enquiryRef = db.collection("talk_to_us_enquiries").doc(),
  requiredChannels = CHANNELS, enabledChannels = CHANNELS,
  permitsInAppRecipient = () => true,
  queuePush = false, queueAcknowledgement = false,
}) {
  const key = verifySubmissionKey(submissionKey);
  const enquiry = validateEnquiry(fields);
  const voiceClip = verifiedAudio?.reference;
  const fingerprint = digest([enquiry, verifiedAudio?.sha256 ?? null]);
  const receiptRef = db.collection("talk_to_us_submission_receipts").doc(digest([key]));
  const allowedChannels = new Set(enabledChannels);
  const recipients = db.collection("talk_to_us_alert_recipients").where("enabled", "==", true);

  return db.runTransaction(async transaction => {
    const receipt = await transaction.get(receiptRef);
    if (receipt.exists) {
      const previous = receipt.data();
      if (previous.fingerprint !== fingerprint) throw new EnquiryReplayConflict();
      return { enquiryId: previous.enquiryId, replayed: true };
    }

    const configured = await transaction.get(recipients);
    const candidates = configured.docs.map(doc => {
      const { channel, destination } = doc.data();
      return { id: doc.id, channel, destination };
    })
      .filter(target => allowedChannels.has(target.channel));
    const eligibility = await Promise.all(candidates.map(target =>
      target.channel !== "inApp" || permitsInAppRecipient(target.destination, transaction)));
    const targets = candidates.filter((_target, index) => eligibility[index]);
    if ([...requiredChannels].some(channel => !targets.some(target => target.channel === channel))) {
      throw new Error("TalkToUs delivery configuration is incomplete.");
    }

    transaction.create(enquiryRef, {
      schemaVersion: "1.0.0",
      receivedAt: serverTimestamp(),
      ...enquiry,
      ...(voiceClip ? { voiceClip } : {}),
    });
    transaction.create(receiptRef, {
      fingerprint,
      enquiryId: enquiryRef.id,
      receivedAt: serverTimestamp(),
    });
    for (const target of targets) {
      if (!CHANNELS.has(target.channel)) continue;
      const jobId = digest([enquiryRef.id, target.channel, target.id]);
      transaction.create(db.collection("talk_to_us_alert_outbox").doc(jobId), {
        enquiryId: enquiryRef.id,
        recipientId: target.id,
        channel: target.channel,
        status: "PENDING",
        createdAt: serverTimestamp(),
      });
    }
    const createDeliveryJob = collection => {
      transaction.create(db.collection(collection).doc(enquiryRef.id), {
        enquiryId: enquiryRef.id, status: "PENDING", createdAt: serverTimestamp(),
      });
    };
    if (queuePush) createDeliveryJob("talk_to_us_push_outbox");
    if (queueAcknowledgement) createDeliveryJob("talk_to_us_acknowledgement_outbox");
    return { enquiryId: enquiryRef.id, replayed: false };
  });
}
