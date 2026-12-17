import test from "node:test";
import assert from "node:assert/strict";
import { submitDevSms } from "../talkToUs/bulkSms.js";

const destination = "+27820000000";
const token = { tokenId: "test-id", tokenSecret: "test-secret" };

test("BulkSMS receives one private, fixed alert and returns its message identifier", async () => {
  const result = await submitDevSms(destination, token, async (url, options) => {
    assert.equal(url, "https://api.bulksms.com/v1/messages");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Basic " + Buffer.from("test-id:test-secret").toString("base64"));
    assert.deepEqual(JSON.parse(options.body), {
      to: destination, body: "New TalkToUs enquiry. Sign in to iREPS DEV to view it.",
    });
    return Response.json([{ id: "12345", status: { type: "SENT" } }], { status: 201 });
  });
  assert.deepEqual(result, { status: "PROVIDER_ACCEPTED", providerMessageId: "12345", providerStatus: "SENT" });
});

test("BulkSMS distinguishes an explicit rejection from an uncertain response", async () => {
  assert.deepEqual(await submitDevSms(destination, token, async () => new Response(null, { status: 402 })), { status: "FAILED" });
  assert.deepEqual(await submitDevSms(destination, token, async () => new Response(null, { status: 503 })), { status: "UNCERTAIN" });
  assert.deepEqual(await submitDevSms(destination, token, async () => Response.json([])), { status: "UNCERTAIN" });
  assert.deepEqual(await submitDevSms("+12025550100", token, assert.fail), { status: "FAILED" });
});
