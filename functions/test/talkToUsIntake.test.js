import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptEnquiry, EnquiryReplayConflict } from "../talkToUs/acceptEnquiry.js";
import { InvalidEnquiry, validateEnquiry } from "../talkToUs/validateEnquiry.js";
import { talkToUsOrigins, talkToUsPushEnabledForProject } from "../talkToUs/talkToUsProjects.js";

test("the website preview origins are accepted by DEV only", () => {
  const publicOrigin = "https://ireps.co.za";
  assert.deepEqual(talkToUsOrigins("ireps2"), [
    publicOrigin,
    "https://ireps-website--premises-review-5ghxhdzb.web.app",
    "https://ireps-website--ireps-website-preview-6w451kyz.web.app",
  ]);
  assert.deepEqual(talkToUsOrigins("ireps-test"), [publicOrigin]);
  assert.deepEqual(talkToUsOrigins("ireps-5c3e9"), [publicOrigin]);
  assert.deepEqual(talkToUsOrigins("other-project"), []);
});

const fields = {
  reasonCode: "feedback", name: " Example ", surname: "Visitor",
  organisation: "Example Municipality", email: "visitor@example.org",
};
const submissionKey = "83b61b73-77f4-4ced-a859-8d6adf29daae";

function fixture(channels = ["email", "whatsapp", "inApp", "sms"]) {
  let id = 0;
  let queue = Promise.resolve();
  const documents = new Map();
  const db = {
    collection(name) {
      return {
        doc(key = String(++id)) { return { path: `${name}/${key}`, id: key }; },
        where() { return { recipients: true }; },
      };
    },
    runTransaction(callback) {
      const pending = queue.then(async () => {
        const writes = new Map();
        const answer = await callback({
          async get(ref) {
            if (ref.recipients) {
              return { docs: channels.map(channel => ({ id: channel, data: () => ({ channel }) })) };
            }
            return { exists: documents.has(ref.path), data: () => documents.get(ref.path) };
          },
          create(ref, data) {
            assert.equal(documents.has(ref.path) || writes.has(ref.path), false);
            writes.set(ref.path, data);
          },
        });
        for (const [path, data] of writes) documents.set(path, data);
        return answer;
      });
      queue = pending.catch(() => {});
      return pending;
    },
  };
  return { db, documents };
}

test("validates the required form values and drops inactive Other", () => {
  assert.deepEqual(validateEnquiry({ ...fields, otherReason: "Stale", voiceCallNumber: " " }), {
    ...fields, name: "Example",
  });
  assert.throws(() => validateEnquiry({ ...fields, reasonCode: "other" }), InvalidEnquiry);
  assert.equal(validateEnquiry({ ...fields, reasonCode: "other", otherReason: "a".repeat(200) }).otherReason.length, 200);
  assert.throws(() => validateEnquiry({ ...fields, reasonCode: "other", otherReason: "a".repeat(201) }), InvalidEnquiry);
  assert.equal(validateEnquiry({ ...fields, message: "a".repeat(2000) }).message.length, 2000);
  assert.throws(() => validateEnquiry({ ...fields, message: "a".repeat(2001) }), InvalidEnquiry);
  assert.throws(() => validateEnquiry({ ...fields, receivedAt: "forged" }), InvalidEnquiry);
});

test("concurrent retries create one receipt and one job for each approved channel", async () => {
  const { db, documents } = fixture();
  const args = { submissionKey, fields };
  const submit = value => acceptEnquiry(db, () => "server-timestamp", value);
  const [first, retry] = await Promise.all([submit(args), submit(args)]);
  assert.equal(first.replayed, false);
  assert.deepEqual(retry, { enquiryId: first.enquiryId, replayed: true });
  assert.equal(documents.size, 6);
  const enquiry = documents.get(`talk_to_us_enquiries/${first.enquiryId}`);
  assert.equal(enquiry.receivedAt, "server-timestamp");
  assert.deepEqual([...documents.values()].filter(value => value.channel).map(value => value.channel).sort(),
    ["email", "inApp", "sms", "whatsapp"]);
  await assert.rejects(submit({ ...args, fields: { ...fields, message: "Changed" } }), EnquiryReplayConflict);
  assert.equal(documents.size, 6);
});

test("only a server-provided audio reference is persisted", async () => {
  const { db, documents } = fixture();
  const verifiedAudio = {
    sha256: "asset-hash",
    reference: { objectPath: "private/test", generation: "12", sizeBytes: 1358, durationMs: 452, contentType: "audio/webm" },
  };
  const args = { submissionKey, fields, verifiedAudio };
  const receipt = await acceptEnquiry(db, () => "server-timestamp", args);
  assert.deepEqual(documents.get(`talk_to_us_enquiries/${receipt.enquiryId}`).voiceClip, verifiedAudio.reference);
  await assert.rejects(acceptEnquiry(db, () => "server-timestamp", {
    ...args, verifiedAudio: { ...verifiedAudio, sha256: "other-audio" },
  }), EnquiryReplayConflict);
});

test("incomplete delivery setup cannot acknowledge a new enquiry", async () => {
  const { db, documents } = fixture(["email", "inApp"]);
  await assert.rejects(acceptEnquiry(db, () => "server-timestamp", { submissionKey, fields }), /configuration is incomplete/);
  assert.equal(documents.size, 0);
});

test("only the exact DEV project enables push delivery", () => {
  assert.equal(talkToUsPushEnabledForProject("ireps2"), true);
  for (const project of ["ireps-test", "ireps-5c3e9", "other-project", "", undefined]) {
    assert.equal(talkToUsPushEnabledForProject(project), false);
  }
});

test("website intake without push creates one enquiry and one in-app alert without an acknowledgement job", async () => {
  const { db, documents } = fixture();
  const args = {
    submissionKey, fields, requiredChannels: ["inApp"], enabledChannels: ["inApp"],
  };
  const submit = () => acceptEnquiry(db, () => "server-timestamp", args);
  const [first, replay] = await Promise.all([submit(), submit()]);
  assert.deepEqual(replay, { enquiryId: first.enquiryId, replayed: true });
  assert.deepEqual([...documents.keys()].map(path => path.split("/")[0]).sort(), [
    "talk_to_us_alert_outbox", "talk_to_us_enquiries", "talk_to_us_submission_receipts",
  ]);
  const [job] = [...documents.values()].filter(value => value.channel);
  assert.deepEqual(job, {
    enquiryId: first.enquiryId, recipientId: "inApp", channel: "inApp", status: "PENDING",
    createdAt: "server-timestamp",
  });
});

test("DEV website intake queues one push and no acknowledgement across concurrent replays", async () => {
  const { db, documents } = fixture();
  const args = {
    submissionKey, fields, requiredChannels: ["inApp"], enabledChannels: ["inApp"],
    queuePush: talkToUsPushEnabledForProject("ireps2"),
  };
  const submit = () => acceptEnquiry(db, () => "server-timestamp", args);
  const [first, replay] = await Promise.all([submit(), submit()]);
  assert.deepEqual(replay, { enquiryId: first.enquiryId, replayed: true });
  assert.deepEqual([...documents.keys()].map(path => path.split("/")[0]).sort(), [
    "talk_to_us_alert_outbox", "talk_to_us_enquiries", "talk_to_us_push_outbox", "talk_to_us_submission_receipts",
  ]);
  assert.deepEqual(documents.get("talk_to_us_push_outbox/" + first.enquiryId), {
    enquiryId: first.enquiryId, status: "PENDING", createdAt: "server-timestamp",
  });
});

test("accepted requests queue one push and one acknowledgement across concurrent replays", async () => {
  const { db, documents } = fixture(["inApp"]);
  const args = {
    submissionKey, fields, requiredChannels: ["inApp"], enabledChannels: ["inApp"],
    queuePush: true, queueAcknowledgement: true,
  };
  const results = await Promise.all([1, 2].map(() => acceptEnquiry(db, () => "server-timestamp", args)));
  const enquiryId = results[0].enquiryId;
  assert.deepEqual(results, [{ enquiryId, replayed: false }, { enquiryId, replayed: true }]);
  for (const collection of ["talk_to_us_push_outbox", "talk_to_us_acknowledgement_outbox"]) {
    assert.deepEqual([...documents.keys()].filter(path => path.startsWith(collection)), [`${collection}/${enquiryId}`]);
    assert.deepEqual(documents.get(`${collection}/${enquiryId}`), {
      enquiryId, status: "PENDING", createdAt: "server-timestamp",
    });
  }
});
