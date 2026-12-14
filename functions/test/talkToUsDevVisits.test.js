import assert from "node:assert/strict";
import test from "node:test";
import { visitReportCount, visitReportRequest } from "../talkToUs/devVisitReport.js";

test("visit reports request just the session count for the DEV TalkToUs page", () => {
  const report = visitReportRequest(7);
  assert.deepEqual(report.dateRanges, [{ startDate: "6daysAgo", endDate: "today" }]);
  assert.deepEqual(report.metrics, [{ name: "sessions" }]);
  const [host, ...eventFilters] = report.dimensionFilter.andGroup.expressions;
  assert.deepEqual(host.filter, {
    fieldName: "hostName",
    inListFilter: {
      values: ["ireps-website--premises-review-5ghxhdzb.web.app", "ireps-website--ireps-website-preview-6w451kyz.web.app"],
      caseSensitive: true,
    },
  });
  assert.deepEqual(eventFilters.map(({ filter }) => [filter.fieldName, filter.stringFilter.matchType, filter.stringFilter.value]), [
    ["pagePath", "EXACT", "/talk-to-us"],
    ["eventName", "EXACT", "page_view"],
  ]);
  assert.equal(visitReportRequest(1).dateRanges[0].startDate, "today");
  assert.equal(visitReportRequest(30).dateRanges[0].startDate, "29daysAgo");
  assert.throws(() => visitReportRequest(31), { code: "invalid-argument" });
});

test("report results distinguish valid numbers and zero from absent or unusable measurements", () => {
  const metricHeaders = [{ name: "sessions" }];
  const rows = [{ metricValues: [{ value: "5" }] }];
  assert.equal(visitReportCount({ metricHeaders, rows, metadata: { timeZone: "Africa/Johannesburg" } }), 5);
  assert.equal(visitReportCount({ metricHeaders, rowCount: 0 }), 0);
  assert.equal(visitReportCount({ metricHeaders, rows, metadata: { subjectToThresholding: true } }), null);
  assert.equal(visitReportCount({ metricHeaders, rows, metadata: { timeZone: "America/Los_Angeles" } }), null);
  assert.equal(visitReportCount({ metricHeaders, metadata: { emptyReason: "Unavailable" } }), null);
  assert.equal(visitReportCount({ metricHeaders, rows: [{ metricValues: [{ value: "-1" }] }] }), null);
});

test("visit counts use Johannesburg or equivalent fixed UTC+02 reporting dates", () => {
  const metricHeaders = [{ name: "sessions" }];
  const rows = [{ metricValues: [{ value: "5" }] }];
  for (const timeZone of ["Etc/GMT-2", "GMT+02:00", "UTC+02:00", "+02:00"]) {
    assert.equal(visitReportCount({ metricHeaders, rows, metadata: { timeZone } }), 5, timeZone);
  }
  for (const timeZone of ["Etc/GMT+2", "UTC", "Europe/Berlin"]) {
    assert.equal(visitReportCount({ metricHeaders, rows, metadata: { timeZone } }), null, timeZone);
  }
});
