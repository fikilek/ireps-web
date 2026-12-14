import { applicationDefault } from "firebase-admin/app";
import { logger } from "firebase-functions";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireDevSmars } from "./devRead.js";

const propertyId = "569543150";
const reportingAccount = "ireps-dev-ga4-reader@ireps2.iam.gserviceaccount.com";
const previewHost = "ireps-website--premises-review-5ghxhdzb.web.app";
const reportingZone = "Africa/Johannesburg";
const daysAllowed = [1, 7, 30];
const dateKey = new Intl.DateTimeFormat("en-ZA", {
  timeZone: reportingZone, year: "numeric", month: "2-digit", day: "2-digit",
});
const reports = new Map();
let readerToken;

function exact(fieldName, value) {
  return { filter: { fieldName, stringFilter: { matchType: "EXACT", caseSensitive: true, value } } };
}

export function visitReportRequest(days) {
  if (!daysAllowed.includes(days)) throw new HttpsError("invalid-argument", "Select an available reporting period.");
  return {
    dateRanges: [{ startDate: days === 1 ? "today" : `${days - 1}daysAgo`, endDate: "today" }],
    metrics: [{ name: "sessions" }],
    dimensionFilter: {
      andGroup: {
        expressions: [exact("hostName", previewHost), exact("pagePath", "/talk-to-us"), exact("eventName", "page_view")],
      },
    },
  };
}

export function visitReportCount(report) {
  const metadata = report.metadata;
  if (metadata?.subjectToThresholding || metadata?.dataLossFromOtherRow || metadata?.emptyReason ||
      (metadata?.timeZone && metadata.timeZone !== reportingZone)) return null;
  if (report.metricHeaders?.[0]?.name !== "sessions") return null;
  if (!report.rows?.length && !report.rowCount) return 0;
  if (report.rows?.length !== 1) return null;
  const value = report.rows[0].metricValues?.[0]?.value;
  if (typeof value !== "string" || !/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value))) return null;
  return Number(value);
}

async function postJson(url, token, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`${new URL(url).hostname} HTTP ${response.status}`);
  return response.json();
}

async function readToken() {
  if (readerToken?.expires > Date.now() + 30_000) return readerToken.value;
  const runtime = await applicationDefault().getAccessToken();
  const url = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${reportingAccount}:generateAccessToken`;
  const token = await postJson(url, runtime.access_token, {
    scope: ["https://www.googleapis.com/auth/analytics.readonly"], lifetime: "900s",
  });
  if (!token.accessToken) throw new Error("Report reader token missing");
  readerToken = { value: token.accessToken, expires: Date.parse(token.expireTime) };
  return readerToken.value;
}

async function readVisits(payload) {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const body = await postJson(url, await readToken(), payload);
  return { count: visitReportCount(body), retrievedAt: new Date().toISOString() };
}

export const readTalkToUsDevVisits = onCall({ maxInstances: 2, concurrency: 4, timeoutSeconds: 25 }, async request => {
  await requireDevSmars(request.auth?.uid);
  const days = request.data?.days;
  const payload = visitReportRequest(days);
  const now = Date.now();
  const date = dateKey.format(new Date(now));
  let entry = reports.get(days);
  if (entry?.date !== date || entry.expires <= now) {
    const result = readVisits(payload).catch(error => {
      logger.warn("DEV TalkToUs visit report unavailable", { reason: error.message });
      return { count: null, retrievedAt: null };
    });
    entry = { date, expires: now + 45_000, result };
    reports.set(days, entry);
  }
  return entry.result;
});
