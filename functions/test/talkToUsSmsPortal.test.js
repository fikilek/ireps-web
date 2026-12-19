import test from "node:test";
import assert from "node:assert/strict";
import { submitDeviceVerificationSms } from "../talkToUs/smsPortal.js";

const mobileNumber = "+27820000001";
const proof = "0123456789abcdef".repeat(2);

const carrierReference = "abcd".repeat(12);
const credentials = { clientId: "mock-id", apiSecret: "mock-secret" };

function submit(request) {
  return submitDeviceVerificationSms(mobileNumber, proof, credentials, carrierReference, request, "ireps2");
}

test("SMSPortal receives one live SMS with the DEV confirmation link", async () => {
  const result = await submit(async (url, options) => {
    assert.equal(url, "https://rest.smsportal.com/v1/BulkMessages");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Basic " + Buffer.from("mock-id:mock-secret").toString("base64"));
    const content = `iREPS DEV: Confirm this phone for push.\nhttps://ireps2.web.app/confirm-device#${mobileNumber.slice(1)}.${proof}`;
    assert.deepEqual(JSON.parse(options.body), {
      SendOptions: { CheckOptOuts: true },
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
  assert.deepEqual(await submit(async () => Response.json({ statusCode: 503 }, { status: 503 })), { status: "UNCERTAIN" });
  assert.deepEqual(await submit(async () => Response.json({ eventId: 0 })), { status: "UNCERTAIN" });
});

test("opt-outs and zero queued messages take precedence over a v1 batch ID without retrying", async t => {
  const log = t.mock.method(console, "info", () => {});
  for (const [body, status, reason] of [
    [{ errorReport: { optedOuts: 1 } }, 200, "opt-out"],
    [{ ErrorReport: { OptedOuts: 1, Faults: [] }, Messages: 0 }, 200, "opt-out"],
    [{ errors: [{ errorCode: "DestinationAddress.Optout" }] }, 400, "opt-out"],
    [{ ErrorReport: { Faults: [{ Status: "DestinationAddress.Optout" }] } }, 200, "opt-out"],
    [{ errors: [{ errorCode: "EmptySend.NoValidMessages" }] }, 400, "no-valid-messages"],
    [{ messages: 0 }, 200, "none-queued"],
    [{ Messages: "0" }, 200, "none-queued"],
    [{ errorReport: { faults: [{ status: "Invalid" }] } }, 200, "rejected"],
  ]) {
    const request = t.mock.fn(async () => Response.json({ eventId: 42, sample: proof, ...body }, { status }));
    assert.deepEqual(await submit(request), { status: "FAILED" });
    assert.equal(request.mock.callCount(), 1);
    assert.deepEqual(log.mock.calls.at(-1).arguments, [
      "SMSPortal verification declined", { reason, httpStatus: status },
    ]);
  }
});

test("v1 success with no opt-outs is accepted only for delivery tracking", async () => {
  const response = { EventId: 42, Messages: 1, ErrorReport: { OptedOuts: 0, Faults: [] } };
  assert.deepEqual(await submit(async () => Response.json(response)),
    { status: "PROVIDER_ACCEPTED", providerMessageId: "42" });
  assert.deepEqual(await submit(async () => new Response("bad gateway", { status: 502 })), { status: "UNCERTAIN" });
});

test("invalid inputs and missing SMSPortal credentials cannot send", async () => {
  assert.deepEqual(await submitDeviceVerificationSms(mobileNumber, proof, credentials, "invalid", assert.fail),
    { status: "FAILED" });
  assert.deepEqual(await submitDeviceVerificationSms(mobileNumber, proof, {}, carrierReference, assert.fail, "ireps2"), { status: "FAILED" });
  assert.deepEqual(await submitDeviceVerificationSms("+12025550100", proof, credentials, carrierReference, assert.fail, "ireps2"),
    { status: "FAILED" });
});

test("verification SMS for TEST links only to TEST and keeps the carrier reference", async () => {
  const destination = "+27820000001";
  const proof = "a".repeat(32);
  const customerId = "b".repeat(48);
  const request = async (_url, options) => {
    const { Messages: [message] } = JSON.parse(options.body);
    assert.match(message.Content, /^iREPS TEST:/u);
    assert.ok(message.Content.includes("https://ireps-test.web.app/confirm-device#" + destination.slice(1) + "." + proof));
    assert.equal(message.CustomerId, customerId);
    return { ok: true, json: async () => ({ eventId: 123 }) };
  };
  assert.deepEqual(await submitDeviceVerificationSms(destination, proof, { clientId: "test", apiSecret: "test" },
    customerId, request, "ireps-test"), { status: "PROVIDER_ACCEPTED", providerMessageId: "123" });
  assert.deepEqual(await submitDeviceVerificationSms(destination, proof, { clientId: "test", apiSecret: "test" },
    customerId, assert.fail, "unknown"), { status: "FAILED" });
});

test("LIVE confirmation uses only the LIVE host and missing targets cannot send", async () => {
  const request = async (_, options) => {
    const { Messages: [message] } = JSON.parse(options.body);
    assert.equal(message.Content, "iREPS LIVE: Confirm this phone for push.\nhttps://ireps-5c3e9.web.app/confirm-device#" + mobileNumber.slice(1) + "." + proof);
    return Response.json({ eventId: 123 });
  };
  assert.equal((await submitDeviceVerificationSms(mobileNumber, proof, credentials, carrierReference, request, "ireps-5c3e9")).status, "PROVIDER_ACCEPTED");
  assert.equal((await submitDeviceVerificationSms(mobileNumber, proof, credentials, carrierReference, assert.fail)).status, "FAILED");
});
