const messagesUrl = "https://api.bulksms.com/v1/messages";
const body = "New TalkToUs enquiry. Sign in to iREPS DEV to view it.";
const rejectedResponses = new Set([400, 401, 402, 403, 404, 422, 429]);

async function submitSms(destination, credentials, body, request) {
  if (typeof destination !== "string" || !/^\+27[1-9]\d{8}$/u.test(destination)) {
    return { status: "FAILED" };
  }
  const { tokenId, tokenSecret } = credentials ?? {};
  if (typeof tokenId !== "string" || !tokenId || typeof tokenSecret !== "string" || !tokenSecret) {
    return { status: "FAILED" };
  }

  const authorization = Buffer.from(`${tokenId}:${tokenSecret}`).toString("base64");
  const response = await request(messagesUrl, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ to: destination, body }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    return { status: rejectedResponses.has(response.status) ? "FAILED" : "UNCERTAIN" };
  }

  const messages = await response.json();
  const [message] = Array.isArray(messages) ? messages : [];
  if (typeof message?.id !== "string" || !message.id || typeof message.status?.type !== "string") {
    return { status: "UNCERTAIN" };
  }
  const providerStatus = message.status.type;
  const status = ["FAILED", "DELETED", "REJECTED"].includes(providerStatus) ? "FAILED" : "PROVIDER_ACCEPTED";
  return { status, providerMessageId: message.id, providerStatus };
}

export function submitDevSms(destination, credentials, request = fetch) {
  return submitSms(destination, credentials, body, request);
}

export function submitDeviceVerificationSms(destination, proof, appHash, credentials, request = fetch) {
  if (!/^[0-9a-f]{32}$/u.test(proof) || !/^[A-Za-z0-9+/]{11}$/u.test(appHash)) {
    return Promise.resolve({ status: "FAILED" });
  }
  const message = `iREPS DEV device verification.\n${destination} ${proof}\n${appHash}`;
  return submitSms(destination, credentials, message, request);
}
