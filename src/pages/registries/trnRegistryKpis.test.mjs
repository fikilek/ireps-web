import assert from "node:assert/strict";
import test from "node:test";

import {
  KPI_SCOPES,
  getTrnRegistryScopeRows,
  matchesTrnKpiFilter,
  summariseTrnRegistryKpis,
} from "./trnRegistryKpis.js";

const SAMPLE_ROWS = [
  // B: Unsubmitted (3)
  { trnId: "t-b1", workflowState: "CREATED", hasAccess: "YES", originChannel: "OFFICE" },
  { trnId: "t-b2", workflowState: "ISSUED", hasAccess: "YES", originChannel: "OFFICE" },
  { trnId: "t-b3", workflowState: "ACCEPTED", hasAccess: "YES", originChannel: "OFFICE" },

  // C -> D: Submitted + Access (4)
  {
    trnId: "t-d1",
    workflowState: "COMPLETED",
    hasAccess: "YES",
    meterType: "ELECTRICITY",
    originChannel: "OFFICE",
  },
  {
    trnId: "t-d2",
    workflowState: "QA PASS",
    hasAccess: "YES",
    meterType: "ELECTRICITY",
    originChannel: "FIELD",
  },
  {
    trnId: "t-d3",
    workflowState: "QA FAIL",
    hasAccess: "YES",
    meterType: "WATER",
    originChannel: "OFFICE",
    bgoBatchId: "TRN_BGO_001",
  },
  {
    trnId: "t-d4",
    workflowState: "COMPLETED",
    hasAccess: "YES",
    meterType: "ELECTRICITY",
    originChannel: "OFFICE",
    bgoBatchId: "MD_BGO_002",
  },

  // C -> E: Submitted + No Access (3)
  {
    trnId: "t-e1",
    workflowState: "COMPLETED",
    hasAccess: "NO",
    meterType: "ELECTRICITY",
    accessReason: "Gate Locked",
    originChannel: "OFFICE",
  },
  {
    trnId: "t-e2",
    workflowState: "COMPLETED",
    hasAccess: "NO",
    meterType: "NAv",
    accessReason: "Gate Locked",
    originChannel: "FIELD",
  },
  {
    trnId: "t-e3",
    workflowState: "COMPLETED",
    hasAccess: "NO",
    meterType: "NAv",
    accessReason: "NAv",
    originChannel: "FIELD",
  },
];

test("summariseTrnRegistryKpis balances A = B + C and C = D + E", () => {
  const kpis = summariseTrnRegistryKpis(SAMPLE_ROWS);

  assert.equal(kpis.total, 10);
  assert.equal(kpis.unsubmitted.count, 3);
  assert.equal(kpis.submitted.count, 7);
  assert.equal(kpis.unsubmitted.count + kpis.submitted.count, kpis.total);

  // B states sum to B
  assert.deepEqual(kpis.unsubmitted.states, {
    CREATED: 1,
    ISSUED: 1,
    ACCEPTED: 1,
    OTHER: 0,
  });

  // C = D + E
  assert.equal(kpis.submitted.access.D, 4);
  assert.equal(kpis.submitted.access.E, 3);
  assert.equal(kpis.submitted.access.OTHER, 0);
  assert.equal(kpis.submitted.access.D + kpis.submitted.access.E, kpis.submitted.count);

  // C utility split sums to C (including office-created NA electricity row)
  assert.deepEqual(kpis.submitted.utility, {
    ELECTRICITY: 4,
    WATER: 1,
    UNKNOWN: 2,
  });
  assert.equal(
    kpis.submitted.utility.ELECTRICITY +
      kpis.submitted.utility.WATER +
      kpis.submitted.utility.UNKNOWN,
    kpis.submitted.count,
  );

  // D QA split sums to D
  assert.deepEqual(kpis.access.qa, {
    COMPLETED: 2,
    "QA PASS": 1,
    "QA FAIL": 1,
    OTHER: 0,
  });

  // D Origin split sums to D (TRN_BGO + MD_BGO -> BGO)
  assert.deepEqual(kpis.access.origin, {
    BGO: 2,
    ITO: 1,
    FIELD: 1,
    OTHER: 0,
  });

  // E No Access reasons sum to E with Unspecified / NAv last
  assert.equal(kpis.noAccess.reasons.length, 2);
  assert.equal(kpis.noAccess.reasons[0].label, "Gate Locked");
  assert.equal(kpis.noAccess.reasons[0].count, 2);
  assert.equal(kpis.noAccess.reasons[1].label, "Unspecified / NAv");
  assert.equal(kpis.noAccess.reasons[1].count, 1);
});

test("getTrnRegistryScopeRows partitions A, B, and C cleanly", () => {
  assert.equal(getTrnRegistryScopeRows(SAMPLE_ROWS, KPI_SCOPES.ALL).length, 10);
  assert.equal(getTrnRegistryScopeRows(SAMPLE_ROWS, KPI_SCOPES.UNSUBMITTED).length, 3);
  assert.equal(getTrnRegistryScopeRows(SAMPLE_ROWS, KPI_SCOPES.SUBMITTED).length, 7);
});

test("matchesTrnKpiFilter filters each KPI dimension accurately", () => {
  const filterCount = (kpiFilter) =>
    SAMPLE_ROWS.filter((row) => matchesTrnKpiFilter(row, kpiFilter)).length;

  assert.equal(filterCount({ kind: "unsubmittedState", value: "CREATED" }), 1);
  assert.equal(filterCount({ kind: "subScope", value: "D" }), 4);
  assert.equal(filterCount({ kind: "subScope", value: "E" }), 3);
  assert.equal(filterCount({ kind: "utility", value: "ELECTRICITY" }), 4);
  assert.equal(filterCount({ kind: "utility", value: "WATER" }), 1);
  assert.equal(filterCount({ kind: "utility", value: "UNKNOWN" }), 2);
  assert.equal(filterCount({ kind: "qa", value: "COMPLETED" }), 2);
  assert.equal(filterCount({ kind: "qa", value: "QA PASS" }), 1);
  assert.equal(filterCount({ kind: "qa", value: "QA FAIL" }), 1);
  assert.equal(filterCount({ kind: "origin", value: "BGO" }), 2);
  assert.equal(filterCount({ kind: "origin", value: "ITO" }), 1);
  assert.equal(filterCount({ kind: "origin", value: "FIELD" }), 1);
  assert.equal(filterCount({ kind: "naReason", value: "Gate Locked" }), 2);
  assert.equal(filterCount({ kind: "naReason", value: "Unspecified / NAv" }), 1);
});

test("more than 6 No Access reasons collapse into Other Reasons and still match", () => {
  const manyNaRows = [
    "Reason 1",
    "Reason 2",
    "Reason 3",
    "Reason 4",
    "Reason 5",
    "Reason 6",
    "Reason 7",
  ].map((reason, index) => ({
    trnId: `na-${index}`,
    workflowState: "COMPLETED",
    hasAccess: "NO",
    accessReason: reason,
  }));

  const kpis = summariseTrnRegistryKpis(manyNaRows);
  assert.equal(kpis.noAccess.reasons.length, 6);
  const other = kpis.noAccess.reasons[5];
  assert.equal(other.label, "Other Reasons");
  assert.equal(other.count, 2);
  assert.equal(
    manyNaRows.filter((row) => matchesTrnKpiFilter(row, { kind: "naReason", ...other })).length,
    2,
  );
});
