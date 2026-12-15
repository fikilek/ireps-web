import assert from "node:assert/strict";
import { test } from "node:test";
import { deliverAcknowledgement } from "../talkToUs/acknowledgement.js";

const testEmail = "Submitter@example.org";
const enquiryId = "enquiry-1";
const serverTimestamp = () => "server timestamp";

function fixture(email = testEmail) {
  const job = { enquiryId, status: "PENDING", createdAt: serverTimestamp() };
  const jobRef = {
    id: enquiryId,
    async update(fields) { Object.assign(job, fields); },
  };
  let transactionQueue = Promise.resolve();
  const db = {
    runTransaction(callback) {
      const next = transactionQueue.then(() => callback({
        async get(ref) {
          assert.equal(ref, jobRef);
          return { data: () => ({ ...job }) };
        },
        update(ref, fields) {
          assert.equal(ref, jobRef);
          Object.assign(job, fields);
        },
      }));
      transactionQueue = next.catch(() => {});
      return next;
    },
    collection(name) {
      assert.equal(name, "talk_to_us_enquiries");
      return {
        doc(id) {
          assert.equal(id, enquiryId);
          return { async get() { return { data: () => ({ email, message: "Protected enquiry content" }) }; } };
        },
      };
    },
  };
  return { job, deliver: options => deliverAcknowledgement(db, jobRef, {
    project: "ireps2", testRecipients: testEmail, serverTimestamp, ...options,
  }) };
}

test("concurrent delivery events send one acknowledgement with the approved copy and mailbox", async () => {
  const { job, deliver } = fixture();
  assert.equal(job.status, "PENDING");
  const sent = [];
  async function sendMail(mail) {
    assert.equal(job.status, "SENDING");
    sent.push(mail);
    return { accepted: [testEmail], rejected: [] };
  }

  await Promise.all([deliver({ sendMail }), deliver({ sendMail })]);

  assert.deepEqual(sent, [{
    from: "talktous@ireps.co.za",
    replyTo: "talktous@ireps.co.za",
    to: { address: testEmail, name: "" },
    envelope: { from: "talktous@ireps.co.za", to: [testEmail] },
    subject: "We received your iREPS enquiry",
    text: "Thank you for contacting iREPS. We’ve received your enquiry. If you’d like to add anything, reply to this email.",
    messageId: "<talk-to-us-acknowledgement-ireps2-enquiry-1@ireps.co.za>",
  }]);
  assert.deepEqual(job, {
    enquiryId, status: "PROVIDER_ACCEPTED", createdAt: serverTimestamp(),
    startedAt: serverTimestamp(), completedAt: serverTimestamp(),
  });
});

test("a repeated event leaves a claimed SENDING job for the original worker or operator reconciliation", async () => {
  const { job, deliver } = fixture();
  job.status = "SENDING";
  job.startedAt = serverTimestamp();
  let sent = false;
  await deliver({ sendMail: () => { sent = true; } });
  assert.equal(sent, false);
  assert.equal(job.status, "SENDING");
  assert.equal(job.completedAt, undefined);
});

test("DEV and TEST send only to approved test inboxes, and invalid recipients are skipped in LIVE", async () => {
  const blocked = [
    { project: "ireps2", testRecipients: "" },
    { project: "ireps2", testRecipients: "submitter@example.org" },
    { project: "ireps-test", testRecipients: "other@example.org" },
    { project: "ireps-5c3e9", email: "one,two@example.org" },
    { project: "unknown", testRecipients: testEmail },
  ];
  for (const { email, ...settings } of blocked) {
    const { job, deliver } = fixture(email);
    await deliver({ ...settings, sendMail: () => assert.fail("unexpected SMTP send") });
    assert.equal(job.status, "SKIPPED");
  }

  for (const settings of [
    { project: "ireps-test", testRecipients: `other@example.org, ${testEmail}` },
    { project: "ireps-5c3e9", testRecipients: "" },
  ]) {
    const { job, deliver } = fixture();
    await deliver({ ...settings, sendMail: async mail => {
      assert.deepEqual(mail.envelope.to, [testEmail]);
      return { accepted: [testEmail], rejected: [] };
    } });
    assert.equal(job.status, "PROVIDER_ACCEPTED");
  }
});

test("a known SMTP refusal and an unconfirmed send have distinct outcomes with no blind retry", async () => {
  const cases = [
    ["FAILED", () => ({ accepted: [], rejected: [testEmail] })],
    ["FAILED", () => { throw Object.assign(new Error("SMTP refusal"), { responseCode: 550 }); }],
    ["UNCERTAIN", () => { throw new Error("Connection lost"); }],
    ["UNCERTAIN", () => ({ accepted: [], rejected: [] })],
  ];
  for (const [expected, sendMail] of cases) {
    const { job, deliver } = fixture();
    await deliver({ sendMail });
    assert.equal(job.status, expected);
    let resent = false;
    await deliver({ sendMail: () => { resent = true; } });
    assert.equal(resent, false);
    assert.equal(job.status, expected);
  }
});
