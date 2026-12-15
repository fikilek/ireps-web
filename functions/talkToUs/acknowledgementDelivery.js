import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { defineBoolean, defineString } from "firebase-functions/params";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import nodemailer from "nodemailer";
import { acknowledgementMailbox, deliverAcknowledgement } from "./acknowledgement.js";
import { talkToUsProjects } from "./talkToUsProjects.js";

export const talkToUsAcknowledgementEnabled = defineBoolean("TALK_TO_US_ACKNOWLEDGEMENT_ENABLED", { default: false });
const testRecipients = defineString("TALK_TO_US_ACKNOWLEDGEMENT_TEST_RECIPIENTS", { default: "" });
const passwordSecretName = "TALK_TO_US_ACKNOWLEDGEMENT_SMTP_PASSWORD";
const smtpHost = "cp67.domains.co.za";

export const deliverTalkToUsAcknowledgement = onDocumentCreated({
  document: "talk_to_us_acknowledgement_outbox/{id}",
  secrets: [passwordSecretName],
  timeoutSeconds: 120,
  maxInstances: 2,
  concurrency: 4,
  retry: true,
}, async event => {
  const project = process.env.GCLOUD_PROJECT;
  if (!event.data || !Object.hasOwn(talkToUsProjects, project) || !talkToUsAcknowledgementEnabled.value()) return;
  const password = process.env[passwordSecretName];
  if (!password) throw new Error("Talk To Us acknowledgement mailbox is not configured.");

  await deliverAcknowledgement(getFirestore(), event.data.ref, {
    project,
    testRecipients: testRecipients.value(),
    serverTimestamp: FieldValue.serverTimestamp,
    async sendMail(message) {
      const smtp = nodemailer.createTransport({
        host: smtpHost,
        port: 465,
        secure: true,
        auth: { user: acknowledgementMailbox, pass: password },
        tls: { servername: smtpHost },
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 30000,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
      try {
        return await smtp.sendMail(message);
      } finally {
        smtp.close();
      }
    },
  });
});
