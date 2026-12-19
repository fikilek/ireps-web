const confirmationTargets = {
  "ireps-5c3e9": { label: "LIVE", host: "ireps-5c3e9.web.app" },
  ireps2: { label: "DEV", host: "ireps2.web.app" },
  "ireps-test": { label: "TEST", host: "ireps-test.web.app" },
};

const messagesUrl = "https://rest.smsportal.com/v1/BulkMessages";
const rejectedResponses = new Set([400, 401, 402, 403, 404, 422, 429]);

// This endpoint submits one destination. A rejected recipient overrides a batch event ID.
function rejectionReason(receipt) {
  const report = receipt?.errorReport ?? receipt?.ErrorReport;
  const errors = receipt?.errors ?? receipt?.Errors;
  const faults = report?.faults ?? report?.Faults;
  const codes = [errors, faults].flatMap(list => Array.isArray(list) ? list : [])
    .map(item => item?.errorCode ?? item?.ErrorCode ?? item?.status ?? item?.Status);
  if ((report?.optedOuts ?? report?.OptedOuts) > 0 || codes.includes("DestinationAddress.Optout")) {
    return "opt-out";
  }
  if (codes.includes("EmptySend.NoValidMessages")) return "no-valid-messages";
  if (errors?.length || faults?.length || (receipt?.statusCode ?? receipt?.StatusCode) >= 400) return "rejected";
  const queued = receipt?.messages ?? receipt?.Messages;
  return queued === 0 || queued === "0" ? "none-queued" : null;
}

export async function submitDeviceVerificationSms(destination, proof, credentials, carrierReference, request = fetch, project) {
  const target = typeof project === "string" && Object.hasOwn(confirmationTargets, project) && confirmationTargets[project];
  if (!target || !/^\+27[1-9]\d{8}$/u.test(destination) || !/^[0-9a-f]{32}$/u.test(proof)
    || !/^[0-9a-f]{48}$/u.test(carrierReference)) {
    return { status: "FAILED" };
  }
  const { clientId, apiSecret } = credentials ?? {};
  if (typeof clientId !== "string" || !clientId.trim() || typeof apiSecret !== "string" || !apiSecret.trim()) {
    return { status: "FAILED" };
  }

  const link = `https://${target.host}/confirm-device#${destination.slice(1)}.${proof}`;
  const content = `iREPS ${target.label}: Confirm this phone for push.\n${link}`;
  const authorization = Buffer.from(`${clientId}:${apiSecret}`).toString("base64");
  const response = await request(messagesUrl, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      SendOptions: { CheckOptOuts: true },
      Messages: [{ Destination: destination.slice(1), Content: content, CustomerId: carrierReference }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok && !rejectedResponses.has(response.status)) return { status: "UNCERTAIN" };
  const receipt = await response.json().catch(() => null);
  const reason = rejectionReason(receipt);
  if (reason || !response.ok) {
    // Do not log the provider response. It can contain the number and confirmation link.
    console.info("SMSPortal verification declined", { reason: reason ?? "http-rejection", httpStatus: response.status });
    return { status: "FAILED" };
  }
  const eventId = receipt?.eventId ?? receipt?.EventId;
  if (Number.isSafeInteger(eventId) && eventId > 0) {
    return { status: "PROVIDER_ACCEPTED", providerMessageId: String(eventId) };
  }
  if (typeof eventId === "string" && /^[1-9]\d*$/u.test(eventId)) {
    return { status: "PROVIDER_ACCEPTED", providerMessageId: eventId };
  }
  return { status: "UNCERTAIN" };
}
