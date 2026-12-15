import { talkToUsProjects } from "./talkToUsProjects.js";

export const acknowledgementMailbox = "talktous@ireps.co.za";

const mailboxPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const unsafeMailboxCharacters = /[<>,;:"()[\]\\\p{Cc}\p{Cf}]/u;

function normaliseMailbox(address) {
  if (typeof address !== "string" || address.length > 254 || !mailboxPattern.test(address)
    || unsafeMailboxCharacters.test(address)) return null;
  const [localPart, domain] = address.split("@");
  return `${localPart}@${domain.toLowerCase()}`;
}

function allowedRecipient(project, address, testRecipients) {
  const recipient = normaliseMailbox(address);
  if (!recipient || !Object.hasOwn(talkToUsProjects, project)) return null;
  if (project === "ireps-5c3e9") return recipient;
  return testRecipients.split(",").some(value => normaliseMailbox(value.trim()) === recipient) ? recipient : null;
}

async function sendAcknowledgement(sendMail, recipient, messageId) {
  try {
    const result = await sendMail({
      from: acknowledgementMailbox,
      replyTo: acknowledgementMailbox,
      to: { address: recipient, name: "" },
      envelope: { from: acknowledgementMailbox, to: [recipient] },
      subject: "We received your iREPS enquiry",
      text: "Thank you for contacting iREPS. We’ve received your enquiry. If you’d like to add anything, reply to this email.",
      messageId,
    });
    if (result.accepted?.length === 1 && !result.rejected?.length) return "PROVIDER_ACCEPTED";
    if (result.rejected?.length === 1 && !result.accepted?.length) return "FAILED";
  } catch (error) {
    // An explicit SMTP refusal confirms the server did not accept the send.
    if (Number.isInteger(error?.responseCode) && error.responseCode >= 400 && error.responseCode < 600) return "FAILED";
  }
  return "UNCERTAIN";
}

export async function deliverAcknowledgement(db, jobRef, { project, testRecipients = "", sendMail, serverTimestamp }) {
  const enquiryId = await db.runTransaction(async transaction => {
    const job = (await transaction.get(jobRef)).data();
    if (job?.status !== "PENDING" || job.enquiryId !== jobRef.id) return null;
    transaction.update(jobRef, { status: "SENDING", startedAt: serverTimestamp() });
    return job.enquiryId;
  });
  if (!enquiryId) return;

  let recipient;
  try {
    const enquiry = await db.collection("talk_to_us_enquiries").doc(enquiryId).get();
    recipient = allowedRecipient(project, enquiry.data()?.email, testRecipients);
  } catch {
    await jobRef.update({ status: "FAILED", completedAt: serverTimestamp() });
    return;
  }

  const status = recipient
    ? await sendAcknowledgement(sendMail, recipient, `<talk-to-us-acknowledgement-${project}-${enquiryId}@ireps.co.za>`)
    : "SKIPPED";
  await jobRef.update({ status, completedAt: serverTimestamp() });
}
