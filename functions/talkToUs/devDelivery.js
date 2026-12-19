import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { defineString } from "firebase-functions/params";
import { permitsTalkToUsAccess, requireEnabledTalkToUsAuth } from "./accessSettings.js";
import { devAlertChannels } from "./devChannels.js";
import { talkToUsProjects } from "./talkToUsProjects.js";

const registerUrl = defineString("TALK_TO_US_REGISTER_URL", { default: "" });
const reasonLabels = {
  discussion: "Request a discussion",
  demo: "Request an iREPS demonstration",
  question: "Ask a question",
  feedback: "Provide feedback",
  partnership: "Explore a business partnership",
  other: "Other",
};

export function makeAlert(enquiry, enquiryId, register) {
  const link = new URL(register);
  link.searchParams.set("enquiry", enquiryId);
  const date = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short",
  }).format(enquiry.receivedAt.toDate());
  return {
    reason: reasonLabels[enquiry.reasonCode],
    receivedAt: enquiry.receivedAt,
    hasVoice: Boolean(enquiry.voiceClip),
    enquiryId,
    title: "New TalkToUs enquiry",
    text: `New TalkToUs enquiry\n${reasonLabels[enquiry.reasonCode]}\n${date} SAST\nVoice clip: ${enquiry.voiceClip ? "Yes" : "No"}\n${link.href}`,
  };
}

export async function deliverDevAlert(db, jobRef, { register, sendMail, resolveInApp, sendSms }) {
  const job = await db.runTransaction(async tx => {
    const snapshot = await tx.get(jobRef);
    const row = snapshot.data();
    if (row?.status !== "PENDING" || !["email", "inApp", "sms"].includes(row.channel)) return null;
    tx.update(jobRef, { status: "SENDING", startedAt: FieldValue.serverTimestamp() });
    return row;
  });
  if (!job) return;

  let externalSendStarted = false;
  try {
    const [person, enquiry] = await Promise.all([
      db.collection("talk_to_us_alert_recipients").doc(job.recipientId).get(),
      db.collection("talk_to_us_enquiries").doc(job.enquiryId).get(),
    ]);
    const recipient = person.data();
    if (!recipient?.enabled || recipient.channel !== job.channel || !enquiry.exists) {
      await jobRef.update({ status: "SKIPPED", completedAt: FieldValue.serverTimestamp() });
      return;
    }

    if (job.channel === "sms") {
      externalSendStarted = true;
      const outcome = await sendSms(recipient.destination);
      await jobRef.update({ ...outcome, completedAt: FieldValue.serverTimestamp() });
      return;
    }

    const alert = makeAlert(enquiry.data(), job.enquiryId, register);
    if (job.channel === "inApp") {
      await db.runTransaction(async tx => {
        const fresh = (await tx.get(jobRef)).data();
        if (fresh?.status !== "SENDING") return;
        const current = (await tx.get(person.ref)).data();
        if (!current?.enabled || current.channel !== "inApp" || current.destination !== recipient.destination
          || !await resolveInApp(current.destination, tx)) {
          tx.update(jobRef, { status: "SKIPPED", completedAt: FieldValue.serverTimestamp() });
          return;
        }
        const { text: _body, ...preview } = alert;
        tx.create(db.collection("talk_to_us_notifications").doc(jobRef.id), {
          ...preview, recipientUid: recipient.destination, readAt: null, createdAt: FieldValue.serverTimestamp(),
        });
        tx.update(jobRef, { status: "AVAILABLE", completedAt: FieldValue.serverTimestamp() });
      });
      return;
    }

    if (typeof recipient.destination !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(recipient.destination)) {
      throw new Error("Invalid email destination");
    }
    externalSendStarted = true;
    const result = await sendMail({
      to: recipient.destination, subject: alert.title, text: alert.text,
      messageId: `<talk-to-us-${jobRef.id}@ireps.co.za>`,
    });
    const status = result.accepted?.length && !result.rejected?.length ? "PROVIDER_ACCEPTED" : "FAILED";
    await jobRef.update({ status, completedAt: FieldValue.serverTimestamp() });
  } catch {
    await jobRef.update({
      status: externalSendStarted ? "UNCERTAIN" : "FAILED", completedAt: FieldValue.serverTimestamp(),
    });
  }
}

export const deliverTalkToUsDevAlert = onDocumentCreated({
  document: "talk_to_us_alert_outbox/{id}", secrets: [], maxInstances: 2, concurrency: 4,
}, async event => {
  const project = process.env.GCLOUD_PROJECT;
  if (!Object.hasOwn(talkToUsProjects, project) || !event.data || !registerUrl.value()) return;
  if (!devAlertChannels.includes(event.data.data()?.channel)) return;
  const register = new URL(registerUrl.value());
  if (!talkToUsProjects[project].includes(register.origin) || register.pathname !== "/talk-to-us") return;
  const db = getFirestore();
  await deliverDevAlert(db, event.data.ref, {
    register,
    async resolveInApp(uid, transaction) {
      try {
        if (!await permitsTalkToUsAccess(db, uid, transaction)) return false;
        await requireEnabledTalkToUsAuth(getAuth(), uid);
        return true;
      } catch (error) {
        if (["unauthenticated", "permission-denied", "auth/user-not-found"].includes(error.code)) return false;
        throw error;
      }
    },
  });
});
