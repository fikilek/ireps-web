import { applicationDefault } from "firebase-admin/app";
import { logger } from "firebase-functions";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { devPreviewHosts } from "./devPreviewHosts.js";
import { requireTalkToUsSmars } from "./devRead.js";

const propertyId = "569543150";
const reportingAccount = "ireps-dev-ga4-reader@ireps2.iam.gserviceaccount.com";
const previewHostFilter = {
  filter: { fieldName: "hostName", inListFilter: { values: devPreviewHosts, caseSensitive: true } },
};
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
        expressions: [previewHostFilter, exact("pagePath", "/talk-to-us"), exact("eventName", "page_view")],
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

const trackedScreens = [
  ["/", "Website opening | iREPS"],
  ["/revenue-protection", "Revenue Protection movie | iREPS"],
  ["/hero-design", "Website hero | iREPS"],
  ["/talk-to-us", "Talk to Us | iREPS"],
];
const overviewMetrics = ["totalUsers", "sessions", "screenPageViews"];
const trendMetrics = ["totalUsers", "screenPageViews"];

function allOf(...expressions) {
  return { andGroup: { expressions } };
}

export function overviewReportRequests(days) {
  const { dateRanges } = visitReportRequest(days);
  const pageFilter = allOf(previewHostFilter, exact("eventName", "page_view"), {
    orGroup: { expressions: trackedScreens.map(([path, title]) => allOf(exact("pagePath", path), exact("pageTitle", title))) },
  });

  return {
    totals: { dateRanges, dimensionFilter: pageFilter, metrics: overviewMetrics.map(name => ({ name })) },
    daily: {
      dateRanges, dimensionFilter: pageFilter, metrics: trendMetrics.map(name => ({ name })),
      dimensions: [{ name: "date" }], orderBys: [{ dimension: { dimensionName: "date" } }],
    },
    screens: {
      dateRanges, dimensionFilter: pageFilter, metrics: [{ name: "screenPageViews" }],
      dimensions: [{ name: "pagePath" }],
    },
    door: {
      dateRanges, metrics: [{ name: "sessions" }],
      dimensionFilter: allOf(previewHostFilter, exact("pagePath", "/talk-to-us"), exact("eventName", "talk_to_us_enter")),
    },
  };
}

function usableReport(report, metrics) {
  const metadata = report?.metadata;
  if (metadata?.subjectToThresholding || metadata?.dataLossFromOtherRow || metadata?.emptyReason ||
      (metadata?.timeZone && metadata.timeZone !== reportingZone)) return false;
  return report?.metricHeaders?.length === metrics.length &&
    metrics.every((name, index) => name === report.metricHeaders[index].name);
}

function rowCounts(row, length) {
  if (row?.metricValues?.length !== length) return null;
  const values = row.metricValues.map(({ value }) =>
    typeof value === "string" && /^\d+$/u.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null);
  return values.includes(null) ? null : values;
}

function singleCounts(report, metrics) {
  if (!usableReport(report, metrics)) return null;
  if (!report.rows?.length && !report.rowCount) return metrics.map(() => 0);
  if (report.rows?.length !== 1) return null;
  return rowCounts(report.rows[0], metrics.length);
}

function dailyCounts(report) {
  if (!usableReport(report, trendMetrics)) return null;
  if (!report.rows?.length && !report.rowCount) return [];
  if (report.dimensionHeaders?.[0]?.name !== "date" || report.rows?.length !== report.rowCount) return null;
  const daily = [];
  for (const row of report.rows) {
    const date = row.dimensionValues?.[0]?.value;
    const values = rowCounts(row, trendMetrics.length);
    if (!values || !/^\d{8}$/u.test(date ?? "")) return null;
    const [users, pageViews] = values;
    daily.push({ date, users, pageViews });
  }
  return daily;
}

function screenCounts(report) {
  if (!usableReport(report, ["screenPageViews"])) return null;
  const counts = Object.fromEntries(trackedScreens.map(([path]) => [path, 0]));
  if (!report.rows?.length && !report.rowCount) return counts;
  if (report.dimensionHeaders?.[0]?.name !== "pagePath" || report.rows?.length !== report.rowCount) return null;
  const seen = new Set();
  for (const row of report.rows) {
    const path = row.dimensionValues?.[0]?.value;
    const values = rowCounts(row, 1);
    if (!Object.hasOwn(counts, path) || seen.has(path) || !values) return null;
    seen.add(path);
    counts[path] = values[0];
  }
  return counts;
}

export function overviewReportResult({ totals, daily, door, screens }) {
  const [users = null, sessions = null, pageViews = null] = singleCounts(totals, overviewMetrics) ?? [];
  return {
    users, sessions, pageViews,
    visits: singleCounts(door, ["sessions"])?.[0] ?? null,
    daily: dailyCounts(daily),
    screens: screenCounts(screens),
  };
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

async function runReport(token, payload) {
  const url = "https://analyticsdata.googleapis.com/v1beta/properties/" + propertyId + ":runReport";
  return postJson(url, token, payload);
}

async function readOverview(requests) {
  const token = await readToken();
  const results = await Promise.all(Object.entries(requests).map(async ([key, request]) => {
    try {
      return [key, await runReport(token, request)];
    } catch (error) {
      logger.warn("DEV Overview GA4 report unavailable", { report: key, reason: error.message });
      return [key, null];
    }
  }));
  return overviewReportResult(Object.fromEntries(results));
}

async function readVisits(payload) {
  const body = await runReport(await readToken(), payload);
  return { count: visitReportCount(body), retrievedAt: new Date().toISOString() };
}

export const readTalkToUsDevVisits = onCall({ maxInstances: 2, concurrency: 4, timeoutSeconds: 25 }, async request => {
  if (process.env.GCLOUD_PROJECT !== "ireps2") throw new HttpsError("unavailable", "Website statistics are unavailable.");
  await requireTalkToUsSmars(request.auth?.uid);
  const days = request.data?.days;
  const overview = request.data?.report === "overview";
  const payload = overview ? overviewReportRequests(days) : visitReportRequest(days);
  const cacheKey = overview ? "overview:" + days : days;
  const now = Date.now();
  const date = dateKey.format(new Date(now));
  let entry = reports.get(cacheKey);
  if (entry?.date !== date || entry.expires <= now) {
    const result = (overview ? readOverview(payload) : readVisits(payload)).catch(error => {
      logger.warn("DEV TalkToUs visit report unavailable", { reason: error.message });
      return overview ? overviewReportResult({}) : { count: null, retrievedAt: null };
    });
    entry = { date, expires: now + 45_000, result };
    reports.set(cacheKey, entry);
  }
  return entry.result;
});
