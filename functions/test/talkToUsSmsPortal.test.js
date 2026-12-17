import test from "node:test";
import assert from "node:assert/strict";
import { submitDeviceVerificationSms } from "../talkToUs/smsPortal.js";

const mobileNumber = "+27820000001";
const proof = "0123456789abcdef".repeat(2);
const appHash = "abcDEF+0123";
const carrierReference = "abcd".repeat(12);
const credentials = { clientId: "mock-id", apiSecret: "mock-secret" };

function submit(request) {
  return submitDeviceVerificationSms(mobileNumber, proof, appHash, credentials, carrierReference, request);
}

test("SMSPortal receives one live SMS with the original Android verification format", async () => {
  const result = await submit(async (url, options) => {
    assert.equal(url, "https://rest.smsportal.com/v1/BulkMessages");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Basic " + Buffer.from("mock-id:mock-secret").toString("base64"));
    const content = `iREPS DEV device verification.\n${mobileNumber} ${proof}\n${appHash}`;
    assert.deepEqual(JSON.parse(options.body), {
      Messages: [{ Destination: mobileNumber.slice(1), Content: content, CustomerId: carrierReference }],
    });
    assert.ok(Buffer.byteLength(content, "utf8") <= 140);
    return Response.json({ eventId: 18693028105, cost: 1, errors: [] });
  });

  assert.deepEqual(result, { status: "PROVIDER_ACCEPTED", providerMessageId: "18693028105" });
});

test("SMSPortal signals rejection before the handset wait", async () => {
  assert.deepEqual(await submit(async () => new Response(null, { status: 403 })), { status: "FAILED" });
  assert.deepEqual(await submit(async () => Response.json({ eventId: 42, errors: [{ code: "Refused" }] })),
    { status: "FAILED" });
});

test("an ambiguous provider receipt never records a successful handset verification", async () => {
  assert.deepEqual(await submit(async () => new Response(null, { status: 503 })), { status: "UNCERTAIN" });
  assert.deepEqual(await submit(async () => Response.json({ eventId: 0 })), { status: "UNCERTAIN" });
});

test("invalid inputs and missing SMSPortal credentials cannot send", async () => {
  assert.deepEqual(await submitDeviceVerificationSms(mobileNumber, proof, "invalid", credentials, carrierReference, assert.fail),
    { status: "FAILED" });
  assert.deepEqual(await submitDeviceVerificationSms(mobileNumber, proof, appHash, {}, carrierReference, assert.fail), { status: "FAILED" });
  assert.deepEqual(await submitDeviceVerificationSms("+12025550100", proof, appHash, credentials, carrierReference, assert.fail),
    { status: "FAILED" });
});
