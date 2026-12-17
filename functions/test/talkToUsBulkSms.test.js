import test from "node:test";
import assert from "node:assert/strict";
import { submitDevSms, submitDeviceVerificationSms } from "../talkToUs/bulkSms.js";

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

test("device verification uses the Android app hash and a proof with no enquiry details", async () => {
  const proof = "0123456789abcdef".repeat(2);
  const appHash = "abcDEF+0123";
  const number = "+27820000001";
  const result = await submitDeviceVerificationSms(number, proof, appHash,
    { tokenId: "mock-id", tokenSecret: "mock-secret" }, async (_url, options) => {
      const { to, body } = JSON.parse(options.body);
      assert.equal(to, number);
      assert.deepEqual(body.split(/\r?\n/u), ["iREPS DEV device verification.", number + " " + proof, appHash]);
      assert.ok(Buffer.byteLength(body, "utf8") <= 140);
      return { ok: true, async json() { return [{ id: "stub", status: { type: "ACCEPTED" } }]; } };
    });
  assert.equal(result.status, "PROVIDER_ACCEPTED");
  const invalid = await submitDeviceVerificationSms(number, proof, "invalid", {},
    async () => assert.fail("Invalid verification SMS was sent"));
  assert.equal(invalid.status, "FAILED");
});
