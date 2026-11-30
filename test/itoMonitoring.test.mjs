// The ITO monitoring screen, per worker. `DR-R001` 9.1.
//
// Reshaped on 11 October 2026 when the state machine landed: a refusal
// stopped being a state, so a refused job is back in `Created` with nobody
// on it. The table is about workers, so a job nobody holds is on nobody's
// row — and a refusal is counted as something a worker DID, outside the
// total of what he holds.
import test from "node:test";
import assert from "node:assert/strict";

import {
  ITO_STATES,
  buildWorkerJobRows,
  buildWorkerRows,
  columnFor,
  describeAge,
  describeTicks,
  filterItoWorkByKpi,
  formatWorkerLastHeard,
  holderOf,
  isWaitingToBeGivenOut,
  lettersFor,
  monitoringAside,
  refusalsOn,
  selectItoWork,
  summariseWorkerJobs,
  summariseWorkers,
} from "../src/pages/operations/ito-dashboard/itoMonitoring.js";

const NOW = Date.parse("2026-10-11T06:00:00.000Z");
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();

const job = (over = {}) => ({
  trnType: "METER_DISCONNECTION",
  originChannel: "OFFICE",
  workflowState: "ISSUED",
  assignment: { targets: [{ type: "USER", id: "u1", name: "Peter M." }] },
  issuedAt: ago(30),
  ...over,
});

/** A job Kaiser refused: back in Created, with his refusal on the record. */
const refused = (over = {}) =>
  job({
    workflowState: "CREATED",
    assignment: { targets: [] },
    workflow: {
      rejections: [{ uid: "kaiser", name: "Kaiser Kaiser", reason: "Dog on the property" }],
    },
    ...over,
  });

test("the six ITO worker states, and Progress is not among them", () => {
  assert.deepEqual(
    ITO_STATES.map((s) => s.key),
    ["CREATED", "ISSUED", "ACCEPTED", "COMPLETED", "QA PASS", "QA FAIL"],
  );
});

test("a worker's columns are what he holds or held, and a refusal is not one", () => {
  assert.equal(columnFor("ISSUED"), "issued");
  assert.equal(columnFor("REASSIGNED"), "issued", "a reassign is waiting to be accepted");
  assert.equal(columnFor("ACCEPTED"), "accepted");
  assert.equal(columnFor("COMPLETED"), "completed");
  assert.equal(columnFor("QA PASS"), "qaPass");
  assert.equal(columnFor("QA FAIL"), "qaFail");

  // A job nobody holds is nobody's, so it has no column on a table about
  // workers. It is read in the Created view instead (DR-R001 9.2).
  assert.equal(columnFor("CREATED"), null);
  assert.equal(isWaitingToBeGivenOut({ workflowState: "CREATED" }), true);

  assert.equal(columnFor("IN_PROGRESS"), null, "nothing exists between accepted and done");
  assert.equal(columnFor("REJECTED"), null, "a refusal is not a state");
});

test("a refused job is on nobody's row, and his refusal still counts", () => {
  // The heart of the change. Kaiser refused two; they went back to the pool
  // with nobody on them. He holds one. The office still sees he refused two.
  const rows = buildWorkerRows({
    trns: [
      job({ assignment: { targets: [{ type: "USER", id: "kaiser", name: "Kaiser Kaiser" }] } }),
      refused(),
      refused(),
    ],
    nowMs: NOW,
  });

  assert.equal(rows.length, 1, "the two in the pool are on nobody's row");

  const kaiser = rows[0];

  assert.equal(kaiser.total, 1, "he holds one");
  assert.equal(kaiser.issued, 1);
  assert.equal(kaiser.refused, 2, "and he refused two");
  assert.equal(kaiser.refusedJobs.length, 2);
  assert.equal(kaiser.refusedJobs[0].reason, "Dog on the property");
});

test("a worker who holds nothing but refused something still gets a row", () => {
  // Dropping him would hide the refusal with him.
  const rows = buildWorkerRows({ trns: [refused()], nowMs: NOW });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Kaiser Kaiser");
  assert.equal(rows[0].total, 0);
  assert.equal(rows[0].refused, 1);
});

test("the Total is the sum of the columns beside it", () => {
  const rows = buildWorkerRows({
    trns: [
      job(),
      job({ workflowState: "ACCEPTED" }),
      job({ workflowState: "COMPLETED" }),
      job({ workflowState: "QA PASS" }),
      job({ workflowState: "QA FAIL" }),
      refused(),
    ],
    nowMs: NOW,
  });

  const peter = rows.find((r) => r.uid === "u1");

  assert.equal(
    peter.issued + peter.accepted + peter.completed + peter.qaPass + peter.qaFail,
    peter.total,
  );
  assert.equal(peter.total, 5);
  assert.equal(peter.refused, 0, "the refusal was Kaiser's, not his");
});

test("a row per worker, with the directory name winning", () => {
  const rows = buildWorkerRows({
    trns: [job(), job({ workflowState: "ACCEPTED" })],
    usersById: { u1: { name: "Peter Mokoena", role: "FWR", serviceProviderName: "RSTE" } },
    nowMs: NOW,
  });

  assert.equal(rows[0].name, "Peter Mokoena");
  assert.equal(rows[0].provider, "RSTE");
  assert.equal(rows[0].transactions, "DCN 2");
});

test("work with no holder gets its own row, never dropped", () => {
  // Not the same as a job in Created: this one is Issued and nobody has it,
  // which is a fault the office has to be able to see.
  const rows = buildWorkerRows({
    trns: [job(), job({ assignment: { targets: [] } })],
    nowMs: NOW,
  });

  const orphan = rows.find((r) => r.unheld);

  assert.ok(orphan, "an issued job with nobody on it must still be visible");
  assert.equal(orphan.issued, 1);
  assert.equal(summariseWorkers(rows).issued, 2, "and it counts in the figures above");
});

test("the figures above the table are the sum of the rows beneath it", () => {
  const rows = buildWorkerRows({
    trns: [
      job(),
      job({ workflowState: "ACCEPTED" }),
      job({
        workflowState: "COMPLETED",
        assignment: { targets: [{ type: "USER", id: "u2", name: "B" }] },
      }),
      job({
        workflowState: "QA PASS",
        assignment: { targets: [{ type: "USER", id: "u2", name: "B" }] },
      }),
      job({
        workflowState: "QA FAIL",
        assignment: { targets: [{ type: "USER", id: "u2", name: "B" }] },
      }),
      refused(),
    ],
    nowMs: NOW,
  });

  const totals = summariseWorkers(rows);
  const summed = rows.reduce(
    (acc, r) => ({
      issued: acc.issued + r.issued,
      accepted: acc.accepted + r.accepted,
      completed: acc.completed + r.completed,
      qaPass: acc.qaPass + r.qaPass,
      qaFail: acc.qaFail + r.qaFail,
      refused: acc.refused + r.refused,
    }),
    { issued: 0, accepted: 0, completed: 0, qaPass: 0, qaFail: 0, refused: 0 },
  );

  assert.deepEqual(
    {
      issued: totals.issued,
      accepted: totals.accepted,
      completed: totals.completed,
      qaPass: totals.qaPass,
      qaFail: totals.qaFail,
      refused: totals.refused,
    },
    summed,
  );
  assert.equal(
    totals.total,
    totals.issued + totals.accepted + totals.completed + totals.qaPass + totals.qaFail,
  );
});

test("refusals are said in words beneath the table, never dropped", () => {
  const rows = buildWorkerRows({ trns: [job(), refused(), refused()], nowMs: NOW });

  assert.deepEqual(monitoringAside(rows), ["2 rejected in this ward"]);
  assert.deepEqual(monitoringAside(buildWorkerRows({ trns: [refused()], nowMs: NOW })), [
    "1 rejected in this ward",
  ]);
  assert.deepEqual(monitoringAside(buildWorkerRows({ trns: [job()], nowMs: NOW })), []);
});

test("a state with no column is named beneath the table", () => {
  const rows = buildWorkerRows({ trns: [job({ workflowState: "SOMETHING_NEW" })], nowMs: NOW });

  assert.equal(rows[0].total, 0);
  assert.deepEqual(monitoringAside(rows), ["not in any column: SOMETHING_NEW"]);
});

test("a record refused before the list existed is still counted", () => {
  // Records rejected before 11 October 2026 carry one reason and no list.
  const legacy = job({
    workflowState: "REJECTED",
    assignment: {
      targets: [],
      acceptedRejectedUid: "kaiser",
      acceptedRejectedUser: "Kaiser Kaiser",
      rejectReason: "Gate locked",
    },
  });

  assert.deepEqual(refusalsOn(legacy), [
    { uid: "kaiser", name: "Kaiser Kaiser", reason: "Gate locked" },
  ]);

  assert.equal(buildWorkerRows({ trns: [legacy], nowMs: NOW })[0].refused, 1);
});

test("a deleted job is in nothing at all", () => {
  // DR-R001 5.5: every reader excludes DELETED.
  assert.equal(selectItoWork([job({ workflowState: "DELETED" }), job()]).length, 1);
});

test("only office-issued individual work is watched", () => {
  const picked = selectItoWork([
    job(),
    job({ originChannel: "FIELD" }),
    job({ trnType: "METER_DISCOVERY" }),
  ]);

  assert.equal(picked.length, 1);
});

test("nothing ticked means everything, not nothing", () => {
  const work = [job(), job({ trnType: "METER_READING", workflowState: "COMPLETED" }), refused()];

  assert.equal(selectItoWork(work, { trnTypes: [], states: [] }).length, 3);
  assert.equal(selectItoWork(work, { trnTypes: ["METER_READING"] }).length, 1);
  assert.equal(selectItoWork(work, { states: ["COMPLETED"] }).length, 1);
  assert.equal(selectItoWork(work, { states: ["CREATED"] }).length, 1, "created can be asked for");
});

test("the oldest waiting job is the oldest still waiting", () => {
  const rows = buildWorkerRows({
    trns: [
      job({ issuedAt: ago(30) }),
      job({ issuedAt: ago(600), workflowState: "COMPLETED" }),
      job({ issuedAt: ago(90), workflowState: "ACCEPTED" }),
    ],
    nowMs: NOW,
  });

  assert.equal(rows[0].oldestWaiting, "1 h", "the completed one has stopped waiting");
});

test("a job issued before the stamp was written has no age, and says so", () => {
  const rows = buildWorkerRows({ trns: [job({ issuedAt: null })], nowMs: NOW });

  assert.equal(rows[0].oldestWaiting, "NAv");
  assert.equal(rows[0].oldestWaitingMs, null);
});

test("ages are said in plain words, and an unknown stays NAv", () => {
  assert.equal(describeAge(NOW - 30000, NOW), "just now");
  assert.equal(describeAge(NOW - 25 * 60000, NOW), "25 min");
  assert.equal(describeAge(NOW - 3 * 3600000, NOW), "3 h");
  assert.equal(describeAge(NOW - 50 * 3600000, NOW), "2 d");
  assert.equal(describeAge(null, NOW), "NAv");
  assert.equal(describeAge(NOW, null), "NAv");
});

test("when a worker was last heard from comes from the live feed, or never", () => {
  const rows = buildWorkerRows({
    trns: [job(), job({ assignment: { targets: [{ type: "USER", id: "u9", name: "Thandi K." }] } })],
    liveByUid: { u1: { capturedAtMs: NOW - 4 * 60000 } },
    nowMs: NOW,
  });

  assert.match(rows.find((r) => r.uid === "u1").lastHeard, /4/);
  assert.equal(rows.find((r) => r.uid === "u9").lastHeard, "never heard from");
});

test("the holder is found in all three shapes this screen is fed", () => {
  assert.deepEqual(holderOf(job()), { id: "u1", name: "Peter M." });
  assert.deepEqual(holderOf({ targetType: "USER", targetId: "u7", targetName: "Kaiser" }), {
    id: "u7",
    name: "Kaiser",
  });
  assert.equal(holderOf({ targetType: "USER", targetId: "NAv" }), null, "NAv is an absence");
  assert.equal(holderOf({ targetType: "TEAM", targetId: "t1" }), null);
});

test("the letters carry their counts, as the board draws them", () => {
  assert.equal(
    lettersFor(new Map([["METER_DISCONNECTION", 6], ["METER_RECONNECTION", 2]])),
    "DCN 6 · RCN 2",
  );
  assert.equal(lettersFor(new Map()), "NAv");
});

test("the ticks are said the way the office would say them", () => {
  assert.equal(describeTicks([]).showing, "Nothing ticked shows every transaction.");
  assert.equal(describeTicks(["METER_DISCONNECTION"]).showing, "Showing DCN.");
  assert.equal(
    describeTicks(["METER_DISCONNECTION", "METER_RECONNECTION"]).showing,
    "Showing DCN and RCN.",
  );
  assert.equal(describeTicks(["METER_RECONNECTION", "METER_REMOVAL"]).count, 2);
});

test("the Clear button is drawn only when there is something to clear", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(
    new URL("../src/pages/operations/ItoDashboardPage.jsx", import.meta.url),
    "utf8",
  );

  assert.match(page, /ticks\.count > 0 \? \(/);
  assert.match(page, /onClick=\{\(\) => setTrnTypes\(\[\]\)\}/);
  assert.doesNotMatch(page, /disabled=\{!ticks\.count\}/, "never a dead control");
});

test("the screen reconciles its own two numbers", () => {
  // Owner, 12 October 2026, on TEST: the filter bar read "7 jobs in this
  // ward" and the figures read "TOTAL 2", side by side, with nothing joining
  // them. Every number was right and the screen was unreadable.
  //
  // Per worker can only draw work a worker HOLDS. Work nobody holds is not
  // missing - it is in Waiting - so the screen must say so rather than leave
  // a reader to find five jobs.
  const rows = [
    { total: 1, issued: 1, accepted: 0, completed: 0, refused: 0, unaccounted: [] },
    { total: 1, issued: 1, accepted: 0, completed: 0, refused: 0, unaccounted: [] },
    { total: 0, issued: 0, accepted: 0, completed: 0, refused: 4, unaccounted: [] },
  ];
  const work = new Array(7).fill({});   // the ward's 7 office jobs

  const notes = monitoringAside(rows, work);

  assert.ok(
    notes.some((n) => n.includes("7 in this ward") && n.includes("2 held") && n.includes("5 waiting")),
    `expected the reconciliation, got: ${JSON.stringify(notes)}`,
  );

  // and the rejections are still said
  assert.ok(notes.some((n) => n.includes("4 rejected")));
});

test("it says nothing when everything in the ward is held", () => {
  // A line reading "2 in this ward: 2 held, 0 waiting" is noise. It appears
  // only when there is something to explain.
  const rows = [{ total: 2, issued: 2, accepted: 0, completed: 0, refused: 0, unaccounted: [] }];

  const notes = monitoringAside(rows, new Array(2).fill({}));

  assert.ok(!notes.some((n) => n.includes("waiting in the pool")), JSON.stringify(notes));
});

test("it still works when the ward's work was not handed in", () => {
  // The old call site passed one argument. It must not throw or invent.
  const rows = [{ total: 1, issued: 1, accepted: 0, completed: 0, refused: 1, unaccounted: [] }];

  const notes = monitoringAside(rows);

  assert.ok(!notes.some((n) => n.includes("waiting in the pool")));
  assert.ok(notes.some((n) => n.includes("1 rejected")));
});

/** A job held by one named worker, with a server update time. */
const heldBy = (uid, name, updatedAt) =>
  job({
    assignment: { targets: [{ type: "USER", id: uid, name }] },
    metadata: updatedAt === null ? {} : { updatedAt },
  });

test("the worker something last happened to is at the top", () => {
  // Owner, 12 October 2026: "the one that got updated last must be on top".
  const rows = buildWorkerRows({
    trns: [
      heldBy("u1", "Older", "2026-10-12T08:00:00.000Z"),
      heldBy("u2", "Newest", "2026-10-12T20:00:00.000Z"),
      heldBy("u3", "Middle", "2026-10-12T12:00:00.000Z"),
    ],
    nowMs: NOW,
  });

  assert.deepEqual(rows.map((r) => r.name), ["Newest", "Middle", "Older"]);
});

test("a worker's NEWEST job decides his place, not his oldest", () => {
  // His row summarises all his work, so it moved when the newest of them did.
  const rows = buildWorkerRows({
    trns: [
      heldBy("u1", "Busy", "2026-10-12T07:00:00.000Z"),
      heldBy("u1", "Busy", "2026-10-12T22:00:00.000Z"),
      heldBy("u2", "Quiet", "2026-10-12T10:00:00.000Z"),
    ],
    nowMs: NOW,
  });

  assert.equal(rows[0].name, "Busy");
});

test("an unreadable time sorts to the BOTTOM, never the top", () => {
  // `UI-R008`: an unknown is not a recent one. A worker whose records carry
  // no readable stamp must not be shown as the man something just happened
  // to - that would be a plausible answer standing in for no answer.
  const rows = buildWorkerRows({
    trns: [
      heldBy("u1", "NoStamp", null),
      heldBy("u2", "Stamped", "2026-10-12T09:00:00.000Z"),
    ],
    nowMs: NOW,
  });

  assert.deepEqual(rows.map((r) => r.name), ["Stamped", "NoStamp"]);
});

test("equally recent rows keep a settled order, so the table does not drift", () => {
  const at = "2026-10-12T10:00:00.000Z";
  const rows = buildWorkerRows({
    trns: [heldBy("u1", "Bravo", at), heldBy("u2", "Alpha", at)],
    nowMs: NOW,
  });

  assert.deepEqual(rows.map((r) => r.name), ["Alpha", "Bravo"]);
});

// ---------------------------------------------------------------------------
// `registry-tables.md` 12B, owner 12 October 2026: "in all iREPS tables ...
// the latest updated row must go on top". These pin the SHARED table, so the
// rule reaches every screen rather than this one.
// ---------------------------------------------------------------------------

test("12B: any table's opening order is newest first", async () => {
  const { openingOrder } = await import("../src/components/table/irepsTableModel.js");

  const rows = [
    { id: "old", updatedAt: "2026-10-12T08:00:00.000Z" },
    { id: "new", updatedAt: "2026-10-12T20:00:00.000Z" },
    { id: "mid", updatedAt: "2026-10-12T12:00:00.000Z" },
  ];

  assert.deepEqual(openingOrder(rows).map((r) => r.id), ["new", "mid", "old"]);
});

test("12B: a row with no readable time goes to the bottom", async () => {
  const { openingOrder } = await import("../src/components/table/irepsTableModel.js");

  const rows = [
    { id: "none" },
    { id: "stamped", updatedAt: "2026-10-12T09:00:00.000Z" },
    { id: "unreadable", updatedAt: "not a date" },
  ];

  const order = openingOrder(rows).map((r) => r.id);

  assert.equal(order[0], "stamped");
  assert.deepEqual(order.slice(1).sort(), ["none", "unreadable"]);
});

test("12B: a table whose rows carry no time is left exactly as it was", async () => {
  // Inventing an order would be worse than leaving it (`UI-R008`).
  const { openingOrder } = await import("../src/components/table/irepsTableModel.js");

  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

  assert.deepEqual(openingOrder(rows), rows, "same array, untouched");
});

test("12B: equally recent rows keep the order they arrived in", async () => {
  const { openingOrder } = await import("../src/components/table/irepsTableModel.js");

  const at = "2026-10-12T10:00:00.000Z";
  const rows = [{ id: "first", updatedAt: at }, { id: "second", updatedAt: at }];

  assert.deepEqual(openingOrder(rows).map((r) => r.id), ["first", "second"]);
});

test("12B: it reads the shapes iREPS records actually use", async () => {
  const { rowUpdatedAtMs } = await import("../src/components/table/irepsTableModel.js");

  assert.equal(rowUpdatedAtMs({ lastUpdatedMs: 1000 }), 1000);
  assert.equal(rowUpdatedAtMs({ updatedAtMs: 2000 }), 2000);
  assert.equal(rowUpdatedAtMs({ metadata: { updatedAt: "2026-10-12T00:00:00.000Z" } }), Date.parse("2026-10-12T00:00:00.000Z"));
  assert.equal(rowUpdatedAtMs({ updatedAt: new Date(3000) }), 3000);
  assert.equal(rowUpdatedAtMs({ updatedAt: { toDate: () => new Date(4000) } }), 4000, "a Firestore Timestamp");

  // and nothing invented where there is nothing
  assert.equal(rowUpdatedAtMs({}), null);
  assert.equal(rowUpdatedAtMs({ updatedAt: "" }), null);
  assert.equal(rowUpdatedAtMs({ updatedAt: "rubbish" }), null);
  assert.equal(rowUpdatedAtMs(null), null);
});

test("12B: a reader's own sort wins over the opening order", async () => {
  // The rule says where the table STARTS, not where it must stay.
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { dirname, join } = await import("node:path");
  const here = dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(join(here, "..", "src/components/table/IrepsTable.jsx"), "utf8");

  assert.match(src, /if \(sort\?\.key\) return sortIrepsTableRows\(filtered, columns, sort\);/);
  assert.match(src, /return openingOrder\(filtered\);/);
});

test("ITO v2: KPIs, Per worker columns, view buttons, Map modal, and IrepsTable header alignment", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(
    new URL("../src/pages/operations/ItoDashboardPage.jsx", import.meta.url),
    "utf8",
  );
  const table = await readFile(
    new URL("../src/components/table/IrepsTable.jsx", import.meta.url),
    "utf8",
  );

  // Per area and On the map buttons removed
  assert.doesNotMatch(page, /label: "Per area"/);
  assert.doesNotMatch(page, /label: "On the map"/);

  // Oldest waiting KPI and Oldest waiting / Last heard from columns removed
  assert.doesNotMatch(page, /key: "oldest"/);
  assert.doesNotMatch(page, /key: "oldestWaiting"/);
  assert.doesNotMatch(page, /key: "lastHeard"/);

  // Refused KPI & Per worker column removed (DR-R001 5.1 / 9.1.1: REJECTED is not a state)
  assert.doesNotMatch(page, /label: "Refused"/);
  assert.doesNotMatch(page, /key: "refused"/);

  // 6 KPIs + 8 Per worker columns in exact order
  const figuresStart = page.indexOf("const figures = [");
  const figuresBlock = page.slice(figuresStart, page.indexOf("];", figuresStart));
  assert.deepEqual(
    [...figuresBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Total", "Issued", "Accepted", "Completed", "QA PASS", "QA FAIL"],
  );

  const workerFiguresStart = page.indexOf("const workerFigures = [");
  const workerFiguresBlock = page.slice(workerFiguresStart, page.indexOf("];", workerFiguresStart));
  assert.deepEqual(
    [...workerFiguresBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Total", "Issued", "Accepted", "Completed", "QA FAIL", "QA PASS"],
  );

  const colsStart = page.indexOf("const columns = useMemo");
  const colsBlock = page.slice(colsStart, page.indexOf("], []);", colsStart));
  assert.deepEqual(
    [...colsBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Field worker", "Map", "Total", "Issued", "Accepted", "Completed", "QA PASS", "QA FAIL"],
  );

  // Map icon omitted for unheld / Total = 0 rows
  assert.match(colsBlock, /!row\.unheld && row\.total > 0/);
  assert.match(page, /WorkerMetersMapModal/);

  // IrepsTable header aligns with column.align
  assert.match(table, /textAlign: column\.align \|\| "left"/);
  assert.match(table, /justifyContent: "flex-end"/);

  // View buttons (Per worker, Waiting, Deleted) live inside WardScopeHeader rightContent
  const wardHeader = await readFile(
    new URL("../src/pages/ward-scope/components/WardScopeHeader.jsx", import.meta.url),
    "utf8",
  );
  assert.match(wardHeader, /rightContent = null/);
  assert.match(page, /<WardScopeHeader[\s\S]*rightContent=\{/);
});

test("ITO v2: workerMetersMap resolves meter GPS, premise GPS fallback, and reports missing GPS honestly", async () => {
  const { resolveWorkerMapPoints } = await import(
    "../src/pages/operations/ito-dashboard/workerMetersMap.js"
  );

  const jobs = [
    { id: "J1", astId: "A1", premiseId: "P1", meterNo: "M1", letter: "DCN", state: "Issued", erfNo: "10", address: "1 Main" },
    { id: "J2", astId: "A2", premiseId: "P2", meterNo: "M2", letter: "RCN", state: "Qa pass", erfNo: "11", address: "2 Main" },
    { id: "J3", astId: "A3", premiseId: "P3", meterNo: "M3", letter: "INSP", state: "Qa fail", erfNo: "12", address: "3 Main" },
    { id: "J4", astId: "A1", premiseId: "P1", meterNo: "M1", letter: "INSP", state: "Accepted", erfNo: "10", address: "1 Main" },
  ];

  const { located, missingGps } = resolveWorkerMapPoints({
    jobs,
    metersById: {
      A1: { ast: { location: { gps: { lat: -26.1, lng: 28.1 } } } },
      A3: { ast: { location: { gps: { lat: 0, lng: 0 } } } },
    },
    premisesById: {
      P1: { location: { lat: -26.2, lng: 28.2 } },
      P2: { location: { lat: -26.3, lng: 28.3 } },
    },
  });

  assert.equal(located.length, 3);
  assert.equal(missingGps.length, 1);
  assert.equal(missingGps[0].id, "J3");

  const j1 = located.find((x) => x.id === "J1");
  const j2 = located.find((x) => x.id === "J2");
  const j4 = located.find((x) => x.id === "J4");

  assert.equal(j1.gpsSource, "Meter GPS");
  assert.equal(j1.exactLat, -26.1);
  assert.equal(j2.gpsSource, "Premise GPS");
  assert.equal(j2.status.label, "QA PASS");
  assert.ok(j4.lat !== j1.lat || j4.lng !== j1.lng, "overlapping jobs on same meter separate slightly");
});

test("ITO KPI filters: filterItoWorkByKpi narrows TRNs per KPI without altering ward totals", async () => {
  const { readFile } = await import("node:fs/promises");
  const {
    filterItoWorkByKpi,
    filterWorkerRowsByKpi,
    buildWorkerRows,
    buildWorkerJobRows,
    summariseWorkers,
  } = await import("../src/pages/operations/ito-dashboard/itoMonitoring.js");

  const trns = [
    job({ id: "t-issued", workflowState: "ISSUED", assignment: { targets: [{ type: "USER", id: "u1", name: "Siya" }] } }),
    job({ id: "t-accepted", workflowState: "ACCEPTED", assignment: { targets: [{ type: "USER", id: "u1", name: "Siya" }] } }),
    job({ id: "t-completed", workflowState: "COMPLETED", assignment: { targets: [{ type: "USER", id: "u2", name: "Simo" }] } }),
    job({ id: "t-qapass", workflowState: "QA PASS", assignment: { targets: [{ type: "USER", id: "u2", name: "Simo" }] } }),
    job({ id: "t-qafail", workflowState: "QA FAIL", assignment: { targets: [{ type: "USER", id: "u2", name: "Simo" }] } }),
    refused({ id: "t-refused" }),
  ];

  // Baseline totals over unfiltered work remain constant across KPI clicks.
  const baselineTotals = summariseWorkers(buildWorkerRows({ trns, nowMs: NOW }));
  assert.equal(baselineTotals.total, 5);
  assert.equal(baselineTotals.issued, 1);
  assert.equal(baselineTotals.accepted, 1);
  assert.equal(baselineTotals.completed, 1);
  assert.equal(baselineTotals.qaPass, 1);
  assert.equal(baselineTotals.qaFail, 1);
  assert.equal(baselineTotals.refused, 1);

  assert.equal(filterItoWorkByKpi(trns, null).length, 6);
  assert.equal(filterItoWorkByKpi(trns, "total").length, 6);
  assert.deepEqual(filterItoWorkByKpi(trns, "issued").map((t) => t.id), ["t-issued"]);
  assert.deepEqual(filterItoWorkByKpi(trns, "accepted").map((t) => t.id), ["t-accepted"]);
  assert.deepEqual(filterItoWorkByKpi(trns, "completed").map((t) => t.id), ["t-completed"]);
  assert.deepEqual(filterItoWorkByKpi(trns, "qaPass").map((t) => t.id), ["t-qapass"]);
  assert.deepEqual(filterItoWorkByKpi(trns, "qaFail").map((t) => t.id), ["t-qafail"]);

  // Downstream Per worker + worker job list only show QA PASS TRNs when QA PASS is selected.
  const qaPassWork = filterItoWorkByKpi(trns, "qaPass");
  const qaPassWorkers = buildWorkerRows({ trns: qaPassWork, nowMs: NOW });
  assert.deepEqual(qaPassWorkers.map((w) => w.uid), ["u2"]);
  assert.deepEqual(buildWorkerJobRows(qaPassWork, "u2", NOW).map((j) => j.id), ["t-qapass"]);
  assert.equal(buildWorkerJobRows(qaPassWork, "u1", NOW).length, 0);

  // Kaiser rejected a TRN that Simo later completed: Kaiser must NOT appear with Completed: 0
  // when filtering by Completed, even though Kaiser's rejection lives on that TRN.
  const kaiserRejectedThenCompleted = refused({
    id: "t-completed-after-rejection",
    workflowState: "COMPLETED",
    assignment: { targets: [{ type: "USER", id: "u2", name: "Simo" }] },
    workflow: {
      rejections: [{ uid: "kaiser", name: "Kaiser Kaiser", reason: "No access" }],
    },
  });
  const completedWork = filterItoWorkByKpi([...trns, kaiserRejectedThenCompleted], "completed");
  const rawCompletedWorkers = buildWorkerRows({ trns: completedWork, nowMs: NOW });
  assert.ok(rawCompletedWorkers.some((w) => w.uid === "kaiser" && w.completed === 0));
  const filteredCompletedWorkers = filterWorkerRowsByKpi(rawCompletedWorkers, "completed");
  assert.deepEqual(filteredCompletedWorkers.map((w) => w.uid), ["u2"]);

  // Page wiring assertions: KPI cards are buttons, totals use unfilteredRows when kpiFilter active,
  // zero-count rows excluded from Per worker, and Clear Filters resets kpiFilter.
  const page = await readFile(
    new URL("../src/pages/operations/ItoDashboardPage.jsx", import.meta.url),
    "utf8",
  );
  assert.match(page, /row\.total > 0 \|\| row\.unaccounted\?\.length > 0/);
  assert.match(page, /filterItoWorkByKpi\(work, kpiFilter\)/);
  assert.match(page, /filterWorkerRowsByKpi\(/);
  assert.match(page, /summariseWorkers\(kpiFilter \? unfilteredRows : visible\)/);
  assert.match(page, /aria-pressed=\{isSelected\}/);
  assert.match(page, /extraFiltersActive=\{Boolean\(kpiFilter\)\}/);
  assert.match(page, /onClearFilters=\{\(\) => setKpiFilter\(null\)\}/);
});

test("ITO selectors exclude TRN BGO bulk geofence child TRNs even with originChannel=OFFICE", async () => {
  const { summariseIto } = await import(
    "../src/pages/operations/dashboard/operationsSummary.js"
  );

  const individualTrn = job({ id: "ito-1", workflowState: "ISSUED" });
  const bgoByOrigin = job({
    id: "bgo-1",
    workflowState: "ACCEPTED",
    origin: { channel: "OFFICE", source: "BGO" },
    assignment: { targets: [{ type: "SP", id: "sp-1", name: "RSTE" }] },
  });
  const bgoByKind = job({
    id: "bgo-2",
    workflowState: "COMPLETED",
    bgoKind: "BGO_TRN",
    bgoBatchId: "BGO_123",
    assignment: { targets: [{ type: "TEAM", id: "tm-1", name: "Team 1" }] },
  });
  const bgoByBucket = job({
    id: "bgo-3",
    workflowState: "QA FAIL",
    bucket: { type: "BULK_GEOFENCE" },
    assignment: { targets: [{ type: "TEAM", id: "tm-1", name: "Team 1" }] },
  });

  const all = [individualTrn, bgoByOrigin, bgoByKind, bgoByBucket];
  assert.deepEqual(selectItoWork(all).map((t) => t.id), ["ito-1"]);

  const summary = summariseIto(all);
  assert.equal(summary.total, 1);
  assert.equal(summary.issued, 1);
  assert.equal(summary.accepted, 0);
  assert.equal(summary.completed, 0);
});

test("ITO All view: buildAllTrnRows formats all non-deleted TRNs latest-first and page wires All tab", async () => {
  const { readFile } = await import("node:fs/promises");
  const { buildAllTrnRows } = await import(
    "../src/pages/operations/ito-dashboard/itoMonitoring.js"
  );

  const work = [
    job({
      id: "t-old",
      astNo: "M-OLD",
      workflowState: "ISSUED",
      assignment: { targets: [{ type: "USER", id: "u1", name: "Peter" }] },
      metadata: { updatedAt: "2026-10-12T08:00:00.000Z" },
    }),
    refused({
      id: "t-waiting",
      astNo: "M-WAIT",
      metadata: { updatedAt: "2026-10-12T10:00:00.000Z" },
    }),
    job({
      id: "t-newest",
      astNo: "M-NEW",
      workflowState: "QA PASS",
      assignment: { targets: [{ type: "USER", id: "u2", name: "Simo" }] },
      metadata: { updatedAt: "2026-10-12T12:00:00.000Z" },
    }),
  ];

  const rows = buildAllTrnRows(work, NOW, {
    usersById: { u2: { name: "Simo Phemba", role: "FWR", serviceProviderName: "RSTE" } },
  });

  assert.deepEqual(rows.map((r) => r.id), ["t-newest", "t-waiting", "t-old"]);
  assert.equal(rows[0].workerName, "Simo Phemba");
  assert.equal(rows[0].workerProvider, "RSTE");
  assert.equal(rows[0].state, "Qa pass");
  assert.match(rows[0].updatedAt, /SAST$/);
  assert.equal(rows[1].workerName, "Waiting");
  assert.equal(rows[1].workerUid, "");

  const page = await readFile(
    new URL("../src/pages/operations/ItoDashboardPage.jsx", import.meta.url),
    "utf8",
  );
  const viewsBlock = page.slice(page.indexOf("const VIEWS = ["), page.indexOf("];", page.indexOf("const VIEWS = [")));
  assert.deepEqual(
    [...viewsBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Per worker", "All", "Waiting", "Deleted"],
  );
  assert.match(page, /view === "all"/);
  assert.match(page, /title="All transactions"/);
  assert.match(page, /const allColumns = useMemo/);
  assert.match(page, /label: "Trn Type",\s*filter: "select"/);
  assert.match(page, /key: "workerName",\s*label: "Field worker",\s*filter: "select"/);
  assert.doesNotMatch(page, /label: "Why it was sent"/);
  assert.match(page, /key: "updatedAt",\s*label: "Updated At",\s*filter: "date"/);
  assert.match(page, /buildUpdatedAtColumn\(\)/);

  const mapModal = await readFile(
    new URL("../src/pages/operations/ito-dashboard/WorkerMetersMapModal.jsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(mapModal, /Worker live GPS/);
  assert.doesNotMatch(mapModal, /readWorkerLivePoint/);
  assert.match(page, /rightContent=\{\s*worker \? null :/);

  // Direct /operations/ito route, no Operations Dashboard, and Operations sidebar labels
  const layout = await readFile(
    new URL("../src/layouts/ConsoleLayout.jsx", import.meta.url),
    "utf8",
  );
  const routes = await readFile(
    new URL("../src/routes/AppRoutes.jsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /label: "Adhoc Workorders \(Individual\)",\s*path: "\/operations\/ito"/);
  assert.match(layout, /label: "Adhoc Workorders \(Bulk\)",\s*path: "\/operations\/trn-bgo"/);
  assert.doesNotMatch(layout, /path: "\/operations\/dashboard"/);
  assert.match(routes, /path="\/operations\/ito"[\s\S]*<ItoDashboardPage \/>/);
  assert.doesNotMatch(routes, /<OperationsDashboardPage \/>/);
  assert.doesNotMatch(page, /Operations \/ Dashboard/);

  // Fixed two-line Operations submenu labels & CSS enforcement
  assert.match(layout, /labelLines:\s*\["Adhoc Workorders",\s*"\(Individual\)"\]/);
  assert.match(layout, /labelLines:\s*\["Adhoc Workorders",\s*"\(Bulk\)"\]/);
  assert.match(layout, /labelLines:\s*\["Targeted Audit",\s*"Register"\]/);
  assert.match(layout, /labelLines:\s*\["Sweep Audit",\s*"Register"\]/);
  assert.match(layout, /className="sidebar-nav-label-stack"/);
  assert.match(layout, /className="sidebar-nav-label-line"/);
  const appCss = await readFile(new URL("../src/App.css", import.meta.url), "utf8");
  assert.match(appCss, /\.sidebar-nav-label-stack\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
  assert.match(appCss, /\.sidebar-nav-label-line\s*\{[^}]*display:\s*block;[^}]*white-space:\s*nowrap;/s);

  // Worker detail page: 6 canonical interactive KPI tiles (replacing he holds / not answered / finished)
  const workerJobs = buildWorkerJobRows(
    [
      job({ id: "w1", workflowState: "ISSUED" }),
      job({ id: "w2", workflowState: "ACCEPTED" }),
      job({ id: "w3", workflowState: "COMPLETED" }),
      job({ id: "w4", workflowState: "QA FAIL" }),
      job({ id: "w5", workflowState: "QA PASS" }),
      job({ id: "w6", workflowState: "QA PASS" }),
    ],
    "u1",
    NOW,
  );
  assert.deepEqual(summariseWorkerJobs(workerJobs), {
    total: 6,
    issued: 1,
    accepted: 1,
    completed: 1,
    qaFail: 1,
    qaPass: 2,
  });
  const qaPassOnly = buildWorkerJobRows(
    filterItoWorkByKpi(
      [
        job({ id: "w1", workflowState: "ISSUED" }),
        job({ id: "w4", workflowState: "QA FAIL" }),
        job({ id: "w5", workflowState: "QA PASS" }),
      ],
      "qaPass",
    ),
    "u1",
    NOW,
  );
  assert.deepEqual(
    qaPassOnly.map((r) => r.id),
    ["w5"],
  );
  assert.equal(formatWorkerLastHeard("heard 1 d ago"), "last heard 1 d ago");
  assert.equal(formatWorkerLastHeard("never heard from"), "never heard from");
  assert.equal(formatWorkerLastHeard("NAv"), "never heard from");
  assert.doesNotMatch(page, /he holds|not answered/);
  assert.match(page, /formatWorkerLastHeard\(worker\.lastHeard\)/);
  assert.match(page, /const workerFigures = \[/);
  assert.match(page, /renderKpiButtons\(workerFigures,\s*styles\.workerCount\)/);

  // Page eyebrow & console bar keep Adhoc Workorders (Individual); h2 title reads Individual Transaction Origination (ITO)
  assert.match(page, /<p style=\{styles\.eyebrow\}>Operations \/ Adhoc Workorders \(Individual\)<\/p>/);
  assert.match(page, /<h2 style=\{styles\.title\}>Individual Transaction Origination \(ITO\)<\/h2>/);
  assert.match(layout, /pathname === "\/operations\/ito"[\s\S]*return "Adhoc Workorders \(Individual\)"/);
  assert.match(page, /title=\{`Issued to \$\{worker\.name\}`\}/);
  assert.doesNotMatch(page, /is carrying/);

  // Bidirectional link: TRN ID column in both All and Issued to {worker}, plus inbound URL deep-link filtering
  assert.match(page, /function buildTrnIdColumn\(navigate\)/);
  assert.match(page, /key: "id",\s*label: "TRN ID"/);
  assert.match(page, /navigate\(`\/registries\/trns\?trnId=\$\{encodeURIComponent\(row\.id\)\}`\)/);
  const allColsBlock = page.slice(page.indexOf("const allColumns = useMemo"), page.indexOf("const waitingColumns = useMemo"));
  const workerColsBlock = page.slice(page.indexOf("const workerJobColumns = useMemo"), page.indexOf("const deletedColumns = useMemo"));
  assert.match(allColsBlock, /buildTrnIdColumn\(navigate\)/);
  assert.match(workerColsBlock, /buildTrnIdColumn\(navigate\)/);
  assert.match(page, /useSearchParams/);
  assert.match(page, /requestedTrnId/);
  assert.match(page, /clearFocusedTrn/);
});
