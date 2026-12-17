const messagesUrl = "https://rest.smsportal.com/v1/BulkMessages";
const rejectedResponses = new Set([400, 401, 402, 403, 404, 422, 429]);

export async function submitDeviceVerificationSms(destination, proof, appHash, credentials, carrierReference, request = fetch) {
  if (!/^\+27[1-9]\d{8}$/u.test(destination) || !/^[0-9a-f]{32}$/u.test(proof)
    || !/^[A-Za-z0-9+/]{11}$/u.test(appHash)) {
    return { status: "FAILED" };
  }
  const { clientId, apiSecret } = credentials ?? {};
  if (typeof clientId !== "string" || !clientId.trim() || typeof apiSecret !== "string" || !apiSecret.trim()) {
    return { status: "FAILED" };
  }

  const content = `iREPS DEV device verification.\n${destination} ${proof}\n${appHash}`;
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
      Messages: [{ Destination: destination.slice(1), Content: content, CustomerId: carrierReference }],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { status: rejectedResponses.has(response.status) ? "FAILED" : "UNCERTAIN" };
  }

  const receipt = await response.json();
  if (receipt?.errors?.length || receipt?.statusCode >= 400) return { status: "FAILED" };
  const eventId = receipt?.eventId;
  if (Number.isSafeInteger(eventId) && eventId > 0) {
    return { status: "PROVIDER_ACCEPTED", providerMessageId: String(eventId) };
  }
  if (typeof eventId === "string" && /^[1-9]\d*$/u.test(eventId)) {
    return { status: "PROVIDER_ACCEPTED", providerMessageId: eventId };
  }
  return { status: "UNCERTAIN" };
}
