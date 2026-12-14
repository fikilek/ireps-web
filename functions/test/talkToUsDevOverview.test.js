import assert from "node:assert/strict";
import test from "node:test";
import { overviewReportRequests, overviewReportResult, reportSource, visitReportRequest } from "../talkToUs/devVisitReport.js";

const headers = (...names) => names.map(name => ({ name }));
const row = (...values) => ({ metricValues: values.map(value => ({ value })) });

test("each environment reads its own GA4 property", () => {
  const testReader = "website-analytics@ireps-test.iam.gserviceaccount.com";
  const liveReader = "website-analytics@ireps-5c3e9.iam.gserviceaccount.com";
  assert.equal(reportSource("ireps2", "").propertyId, "569543150");
  assert.ok(reportSource("ireps2", "").hosts.includes("ireps.co.za"));
  assert.equal(reportSource("ireps-test", testReader).propertyId, "542439971");
  assert.equal(reportSource("ireps-test", testReader).streamId, "16548807191");
  assert.equal(reportSource("ireps-5c3e9", liveReader).propertyId, "569623954");
  assert.equal(reportSource("ireps-test", liveReader), null);
  assert.equal(reportSource("ireps-5c3e9", testReader), null);
  assert.equal(reportSource("unknown", testReader), null);
});

test("all TEST reporting reads only the public website stream", () => {
  const { hosts, streamId } = reportSource("ireps-test", "website-analytics@ireps-test.iam.gserviceaccount.com");
  const requests = Object.values(overviewReportRequests(7, hosts, streamId));
  requests.push(visitReportRequest(7, hosts, streamId));
  for (const request of requests) {
    const filters = request.dimensionFilter.andGroup.expressions[0].andGroup.expressions;
    assert.deepEqual(filters[0].filter.inListFilter.values, ["ireps.co.za"]);
    assert.deepEqual(filters[1].filter, {
      fieldName: "streamId",
      stringFilter: { matchType: "EXACT", caseSensitive: true, value: "16548807191" },
    });
  }
});

test("public traffic requests are scoped to ireps.co.za", () => {
  const publicHosts = ["ireps.co.za"];
  const { totals, daily, door, screens } = overviewReportRequests(7, publicHosts);
  for (const request of [totals, daily, door, screens]) {
    assert.deepEqual(request.dimensionFilter.andGroup.expressions[0].filter, {
      fieldName: "hostName",
      inListFilter: { values: publicHosts, caseSensitive: true },
    });
  }
});

test("overview requests use only the preview and approved screen pairs or the door event", () => {
  const { totals, daily, door, screens } = overviewReportRequests(30);
  for (const request of [totals, daily, door, screens]) {
    assert.deepEqual(request.dateRanges, [{ startDate: "29daysAgo", endDate: "today" }]);
    const { fieldName, inListFilter } = request.dimensionFilter.andGroup.expressions[0].filter;
    assert.equal(fieldName, "hostName");
    assert.deepEqual(inListFilter, {
      values: ["ireps-website--premises-review-5ghxhdzb.web.app", "ireps-website--ireps-website-preview-6w451kyz.web.app"],
      caseSensitive: true,
    });
  }
  const [, view, allowed] = totals.dimensionFilter.andGroup.expressions;
  assert.equal(view.filter.stringFilter.value, "page_view");
  assert.deepEqual(allowed.orGroup.expressions.map(pair => pair.andGroup.expressions.map(entry => entry.filter.stringFilter.value)), [
    ["/", "Website opening | iREPS"], ["/revenue-protection", "Revenue Protection movie | iREPS"],
    ["/hero-design", "Website hero | iREPS"], ["/talk-to-us", "Talk to Us | iREPS"],
  ]);
  assert.equal(door.dimensionFilter.andGroup.expressions[2].filter.stringFilter.value, "talk_to_us_enter");
  assert.deepEqual(totals.metrics, headers("totalUsers", "sessions", "screenPageViews"));
  assert.deepEqual(daily.dimensions, headers("date"));
  assert.deepEqual(screens.dimensions, headers("pagePath"));
  assert.deepEqual(screens.dimensionFilter, totals.dimensionFilter);
  assert.throws(() => overviewReportRequests(31), { code: "invalid-argument" });
});

test("overview returns period totals and daily chart values without summing users across days", () => {
  const totals = { metricHeaders: headers("totalUsers", "sessions", "screenPageViews"), rows: [row("2", "5", "8")] };
  const daily = { metricHeaders: headers("totalUsers", "screenPageViews"), dimensionHeaders: headers("date"), rowCount: 2,
    rows: [
      { dimensionValues: [{ value: "20261213" }], ...row("2", "3") },
      { dimensionValues: [{ value: "20261214" }], ...row("2", "5") },
    ],
  };
  const door = { metricHeaders: headers("sessions"), rows: [row("3")] };
  const screens = { metricHeaders: headers("screenPageViews"), dimensionHeaders: headers("pagePath"), rowCount: 2, rows: [
    { dimensionValues: [{ value: "/" }], ...row("3") },
    { dimensionValues: [{ value: "/talk-to-us" }], ...row("5") },
  ] };
  const report = { totals, daily, door, screens };
  for (const section of Object.values(report)) section.metadata = { timeZone: "Etc/GMT-2" };
  assert.deepEqual(overviewReportResult(report), {
    users: 2, sessions: 5, pageViews: 8, visits: 3,
    daily: [{ date: "20261213", users: 2, pageViews: 3 }, { date: "20261214", users: 2, pageViews: 5 }],
    screens: { "/": 3, "/revenue-protection": 0, "/hero-design": 0, "/talk-to-us": 5 },
  });
});

test("unavailable report sections remain distinct from a valid empty report", () => {
  const totals = { metricHeaders: headers("totalUsers", "sessions", "screenPageViews"), rowCount: 0 };
  const daily = { metricHeaders: headers("totalUsers", "screenPageViews"), metadata: { emptyReason: "Not ready" } };
  const door = { metricHeaders: headers("sessions"), rowCount: 0, metadata: { timeZone: "Africa/Johannesburg" } };
  assert.deepEqual(overviewReportResult({ totals, daily, door }), { users: 0, sessions: 0, pageViews: 0, visits: 0, daily: null, screens: null });
  assert.deepEqual(overviewReportResult({ daily: { metricHeaders: headers("totalUsers", "screenPageViews") } }),
    { users: null, sessions: null, pageViews: null, visits: null, daily: [], screens: null });
});
