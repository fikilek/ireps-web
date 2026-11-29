// The ITO monitoring screen, per worker. `DR-R001` 9.1.
//
// WHAT THIS IS WATCHING. Not the work - the record of it. `DR-R001` 9: "What
// the office sees is the last thing the server was told, not what the worker
// is doing. A worker can be standing at the meter with the job finished
// while the office still reads ACCEPTED." So every row carries when the
// worker was last heard from, and nothing here implies more than it knows.
//
// ONLY THE OFFICE CHANNEL. Field work is on the device until it is submitted
// and arrives finished; there is no in-between state to watch, so it never
// appears here. It is read in the TRN Registry.
//
// NO INVENTED NUMBER. A job issued before `workflow.issuedAt` was written has
// no age, and reads `NAv` - not `0`, not a dash, and never the record's
// creation time standing in for it (`UI-R008`).

import { describeHeard } from "../../../components/ito/itoWorkers.js";
// ONE WELL for which transaction is which. `DR-R001` 3.2 settles the
// pairing of a transaction type and the word the ITO page uses for it.
import { ITO_TRANSACTIONS } from "../../../components/ito/itoTransactions.js";
// The three days are the machine's, and are never restated (`DR-R001` 5.6).
import { EXPIRES_AFTER_MS } from "../../../../functions/meterLifecycle/trnStateMachine.js";
import {
  ITO_ACCEPTED_STATES,
  ITO_CREATED_STATES,
  ITO_ISSUED_STATES,
  ITO_TRN_TYPES,
  NAV,
  countRefusals,
  isBgoTrn,
  readOriginChannel,
  readTrnType,
  readWorkflowState,
} from "../dashboard/operationsSummary.js";

export { ITO_TRN_TYPES };

/** The states a job can be in on this screen. `DR-R001` 5. */
/**
 * `DELETED` is a state this screen knows about, and it is the only screen
 * that does. It has no column in the per-worker table - nobody holds a job
 * in the bin - and its own view instead (`DR-R001` 5.5, 9.2).
 */
export const ITO_DELETED_STATE = "DELETED";

export const ITO_STATES = Object.freeze([
  { key: "CREATED", label: "Created" },
  { key: "ISSUED", label: "Issued" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "COMPLETED", label: "Completed" },
  { key: "QA PASS", label: "QA PASS" },
  { key: "QA FAIL", label: "QA FAIL" },
]);

/** The short letters the office knows each transaction by. `DR-R001` 3.2. */
export const ITO_TRN_LETTERS = Object.freeze({
  METER_DISCONNECTION: "DCN",
  METER_RECONNECTION: "RCN",
  METER_INSPECTION: "INSP",
  METER_REMOVAL: "REM",
  METER_READING: "MREAD",
});

const text = (value) => String(value ?? "").trim();
const upper = (value) => text(value).toUpperCase();

/** Which of the five worker columns a job sits in, or null when it sits in none. */
export function columnFor(state) {
  const value = upper(state);

  if (ITO_ISSUED_STATES.includes(value)) return "issued";
  if (ITO_ACCEPTED_STATES.includes(value)) return "accepted";
  if (value === "COMPLETED") return "completed";
  if (value === "QA PASS") return "qaPass";
  if (value === "QA FAIL") return "qaFail";

  return null;
}

const isFinishedColumn = (column) =>
  column === "completed" || column === "qaPass" || column === "qaFail";

/**
 * Is this job waiting in the pool with nobody on it?
 *
 * `CREATED` has no column on the per-worker table on purpose: a job nobody
 * holds is nobody's, so it does not belong on a table about workers. It is
 * read in the Created view instead (`DR-R001` 9.2).
 */
export function isWaitingToBeGivenOut(trn) {
  return ITO_CREATED_STATES.includes(readWorkflowState(trn));
}

/**
 * Filter office-issued ITO work down to the TRNs belonging to one KPI card.
 * Returning all TRNs when no KPI filter (or `"total"`) is active lets the
 * KPI strip keep showing ward totals while narrowing the worker & TRN tables.
 */
export function filterItoWorkByKpi(work, kpiKey) {
  const list = Array.isArray(work) ? work : [];
  const key = text(kpiKey);

  if (!key || key === "total") return list;

  return list.filter((trn) => columnFor(readWorkflowState(trn)) === key);
}

/**
 * Narrow built worker rows to only the workers who actually contribute to the
 * selected KPI. Prevents workers who previously refused a TRN (now held or
 * completed by someone else) from appearing with `0` under state KPIs.
 */
export function filterWorkerRowsByKpi(rows, kpiKey) {
  const list = Array.isArray(rows) ? rows : [];
  const key = text(kpiKey);

  if (!key || key === "total") return list;

  return list.filter((row) => (Number(row?.[key]) || 0) > 0);
}

/**
 * The one worker a job is sitting with, or null.
 *
 * THREE SHAPES REACH THIS SCREEN and it must read all of them. The raw
 * document keeps `assignment.targets`; `normalizeTrnDoc` flattens the first
 * target to `target` / `targetType` / `targetId` / `targetName`; and the
 * meter's own marker carries `assignedTo`. Reading one of the three put
 * every job in Ward 6 under "Not with a worker" on the first build.
 *
 * `valueOrNav` turns a missing value into the literal string "NAv", so that
 * is an absence here, not an id.
 */
export function holderOf(trn) {
  const present = (value) => {
    const v = text(value);

    return v && upper(v) !== "NAV" ? v : "";
  };

  const named = (id, name) => (id ? { id, name: present(name) || NAV } : null);

  const targets = Array.isArray(trn?.assignment?.targets) ? trn.assignment.targets : [];
  const user = targets.find((target) => upper(target?.type) === "USER");

  if (user) {
    const found = named(present(user.id) || present(user.uid), user.name);

    if (found) return found;
  }

  // normalizeTrnDoc's flattened first target.
  if (upper(trn?.targetType || trn?.target?.type) === "USER") {
    const found = named(
      present(trn?.targetId) || present(trn?.target?.id) || present(trn?.target?.uid),
      trn?.targetName || trn?.target?.name,
    );

    if (found) return found;
  }

  const assigned = trn?.assignedTo || trn?.trnActiveLifecycle?.assignedTo;

  return named(present(assigned?.id) || present(assigned?.uid), assigned?.name);
}

function issuedAtMs(trn) {
  const raw = trn?.issuedAt ?? trn?.workflow?.issuedAt;

  if (!raw) return null;

  const ms = raw instanceof Date ? raw.getTime() : Date.parse(String(raw));

  return Number.isFinite(ms) ? ms : null;
}

/**
 * Office-issued individual work, narrowed to what the office asked to see.
 *
 * An empty tick list means every one of them, which is what the filter bar
 * shows when nothing is ticked — not nothing at all.
 */
export function selectItoWork(
  trns,
  { trnTypes = [], states = [], deleted = "exclude" } = {},
) {
  const wantedTypes = trnTypes.length ? trnTypes.map(upper) : null;
  const wantedStates = states.length ? states.map(upper) : null;

  return (Array.isArray(trns) ? trns : []).filter((trn) => {
    if (readOriginChannel(trn) !== "OFFICE") return false;
    if (isBgoTrn(trn)) return false;

    // EVERY READER EXCLUDES DELETED (`DR-R001` 5.5), and the one screen that
    // must see the bin asks for it BY NAME here rather than re-filtering the
    // raw transactions itself. Raw re-filtering would lose the three things
    // this function also does - the office-channel narrowing, the ITO-type
    // narrowing, and nothing-ticked-means-everything - and the two copies
    // would drift.
    //
    //   "exclude" - the default, and what every other view wants
    //   "only"    - the Deleted view, which is the only way to restore
    const isDeleted = readWorkflowState(trn) === "DELETED";

    if (deleted === "only") {
      if (!isDeleted) return false;
    } else if (isDeleted) {
      return false;
    }

    const type = readTrnType(trn);

    if (!ITO_TRN_TYPES.includes(type)) return false;
    if (wantedTypes && !wantedTypes.includes(type)) return false;

    if (wantedStates) {
      const state = readWorkflowState(trn);
      const named = ITO_CREATED_STATES.includes(state)
        ? "CREATED"
        : (columnFor(state) || "").toUpperCase();

      if (!named || !wantedStates.includes(named)) return false;
    }

    return true;
  });
}

// What a worker holds, or held. A refusal is not among them: it is
// something he did, counted apart and shown outside his total.
const emptyCounts = () => ({ issued: 0, accepted: 0, completed: 0, qaPass: 0, qaFail: 0 });

/**
 * A row per worker: what he holds, how it is spread across the four states,
 * the oldest job still waiting on him, and when he was last heard from.
 *
 * A job whose holder is not in the user directory still makes a row. Work is
 * not dropped because a person record is missing — that is how a job nobody
 * is watching becomes a job nobody knows about.
 */
export function buildWorkerRows({ trns, usersById = {}, liveByUid = {}, nowMs } = {}) {
  const byWorker = new Map();
  const refusalsByUid = new Map();

  const bucketFor = (uid, name) => {
    if (!byWorker.has(uid)) {
      byWorker.set(uid, {
        uid,
        name,
        counts: emptyCounts(),
        total: 0,
        types: new Map(),
        unaccounted: [],
        oldestIssuedMs: null,
        lastUpdatedMs: null,
      });
    }

    const found = byWorker.get(uid);

    if (!found.name || found.name === NAV) found.name = name;

    return found;
  };

  const unheld = {
    uid: "",
    name: "Not with a worker",
    counts: emptyCounts(),
    total: 0,
    types: new Map(),
    unaccounted: [],
    oldestIssuedMs: null,
    lastUpdatedMs: null,
    unheld: true,
  };

  let unheldUsed = false;

  for (const trn of Array.isArray(trns) ? trns : []) {
    // A refusal is something a worker DID, not work he holds. It is counted
    // against him wherever the job has since gone - and a refused job has
    // gone to CREATED with nobody on it (`DR-R001` 5.1), so counting it from
    // the job's holder would count nothing at all.
    for (const refusal of refusalsOn(trn)) {
      const uid = text(refusal?.uid);

      if (!uid) continue;

      const held = refusalsByUid.get(uid) || { count: 0, name: text(refusal?.name) || NAV, jobs: [] };

      held.count += 1;

      if (held.jobs.length < 25) {
        held.jobs.push({
          trnId: text(trn?.trnId || trn?.id) || NAV,
          meterNo: text(trn?.astNo) || NAV,
          erfNo: text(trn?.erfNo) || NAV,
          letter: ITO_TRN_LETTERS[readTrnType(trn)] || NAV,
          reason: text(refusal?.reason) || NAV,
        });
      }

      refusalsByUid.set(uid, held);
    }

    // A job waiting in the pool is nobody's, so it is on nobody's row. It is
    // read in the Created view instead (`DR-R001` 9.2).
    if (isWaitingToBeGivenOut(trn)) continue;

    const column = columnFor(readWorkflowState(trn));
    const type = readTrnType(trn);
    const holder = holderOf(trn);

    const target = holder ? bucketFor(holder.id, holder.name) : unheld;

    if (!holder) unheldUsed = true;

    target.types.set(type, (target.types.get(type) || 0) + 1);

    // The Total is the sum of the columns beside it, by construction - owner,
    // 11 October 2026. A row that does not add up is the fault found on his
    // phone that morning, so it cannot be built that way here.
    if (column) {
      target.counts[column] += 1;
      target.total += 1;
    } else {
      target.unaccounted.push(readWorkflowState(trn) || "(no state)");
    }

    // Only work still waiting on him has an age worth showing. A completed
    // job has stopped waiting.
    if (column === "issued" || column === "accepted") {
      const ms = issuedAtMs(trn);

      if (ms !== null && (target.oldestIssuedMs === null || ms < target.oldestIssuedMs)) {
        target.oldestIssuedMs = ms;
      }
    }

    // WHEN ANYTHING OF HIS LAST MOVED. Owner, 12 October 2026: "the one that
    // got updated last must be on top". A worker's row is a summary of his
    // jobs, so the row changed when the newest of them changed - issued,
    // accepted, rejected, completed, taken back, any of it.
    //
    // ALL of his work counts here, including what he has finished: the
    // question this answers is "where did something just happen", and a job
    // completing is something happening.
    const changed = toMs(trn?.metadata?.updatedAt);

    if (changed !== null && (target.lastUpdatedMs === null || changed > target.lastUpdatedMs)) {
      target.lastUpdatedMs = changed;
    }
  }

  // A worker who holds nothing but has refused something still gets a row.
  // Dropping him would hide the refusal with him.
  for (const uid of refusalsByUid.keys()) {
    bucketFor(uid, refusalsByUid.get(uid).name);
  }

  const now = Number.isFinite(nowMs) ? nowMs : null;

  const toRow = (worker) => {
    const user = usersById?.[worker.uid] || null;
    const live = liveByUid?.[worker.uid] || null;
    const capturedAt = live?.capturedAtMs ?? live?.capturedAt ?? null;
    const refused = refusalsByUid.get(worker.uid) || { count: 0, jobs: [] };

    return {
      uid: worker.uid,
      name: text(user?.name) || worker.name || NAV,
      role: text(user?.role) || NAV,
      // The board says "Subcontractor" here. Nothing records which provider
      // is the main contractor, so his provider's NAME is shown instead of a
      // classification that would have to be guessed.
      provider: text(user?.serviceProviderName) || "",
      transactions: lettersFor(worker.types),
      ...worker.counts,
      total: worker.total,
      refused: refused.count,
      refusedJobs: refused.jobs,
      unaccounted: worker.unaccounted,
      oldestWaiting: describeAge(worker.oldestIssuedMs, now),
      oldestWaitingMs: worker.oldestIssuedMs,
      lastUpdatedMs: worker.lastUpdatedMs,
      lastHeard: describeHeard(toMs(capturedAt), now ?? Date.now()),
      unheld: Boolean(worker.unheld),
    };
  };

  const rows = Array.from(byWorker.values()).map(toRow);

  // Work with no holder is its own row, never dropped - the same reason the
  // per-area view gives "not in a geofence" a row: drop it and the rows stop
  // adding up to the figures above them, and the gap becomes invisible.
  if (unheldUsed) rows.push(toRow(unheld));

  return rows.sort(byLastUpdated);
}

/** Every refusal written on a job. `DR-R001` 5.7. */
export function refusalsOn(trn) {
  const written = trn?.workflow?.rejections ?? trn?.rejections;

  if (Array.isArray(written)) return written;

  // Records rejected before 11 October 2026 carry one reason and no list.
  if (countRefusals(trn) === 0) return [];

  return [
    {
      uid: text(trn?.acceptedRejectedUid ?? trn?.assignment?.acceptedRejectedUid),
      name: text(trn?.acceptedRejectedUser ?? trn?.assignment?.acceptedRejectedUser) || NAV,
      reason: text(trn?.rejectReason ?? trn?.assignment?.rejectReason) || NAV,
    },
  ];
}

/**
 * Newest activity first. Owner, 12 October 2026: *"the one that got updated
 * last must be on top"*.
 *
 * A row whose time cannot be read goes to the BOTTOM, never the top. An
 * unknown time is not a recent one, and `UI-R008` refuses to let an unknown
 * sit where a fact belongs - a worker whose records carry no readable stamp
 * must not be presented as the one something just happened to.
 *
 * Where two rows are equally recent - or neither has a time at all - the old
 * order decides: the man carrying the most work still out, then by name. So
 * the table stays deterministic rather than drifting between loads.
 */
function byLastUpdated(a, b) {
  const left = Number.isFinite(a?.lastUpdatedMs) ? a.lastUpdatedMs : null;
  const right = Number.isFinite(b?.lastUpdatedMs) ? b.lastUpdatedMs : null;

  if (left !== right) {
    if (left === null) return 1;
    if (right === null) return -1;

    return right - left;
  }

  return byMostWaiting(a, b);
}

/** `ISSUED` reads as `Issued`. The word is iREPS's; only the case is ours. */
function titleCase(value) {
  const word = String(value ?? "").trim();

  if (!word) return "";

  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function byMostWaiting(a, b) {
  const waiting = b.issued + b.accepted - (a.issued + a.accepted);

  if (waiting !== 0) return waiting;

  return String(a.name).localeCompare(String(b.name));
}

function toMs(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));

  return Number.isFinite(ms) ? ms : null;
}

export function lettersFor(counts) {
  // The board writes them with their counts - "DCN 6 · RCN 2" - so the
  // office reads what he is carrying, not merely which kinds.
  const entries = counts instanceof Map ? Array.from(counts.entries()) : Object.entries(counts || {});

  const parts = entries
    .map(([type, n]) => [ITO_TRN_LETTERS[upper(type)], Number(n) || 0])
    .filter(([letter]) => letter)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([letter, n]) => `${letter} ${n}`);

  return parts.length ? parts.join(" · ") : NAV;
}

/**
 * How long the oldest job has been waiting, in the office's own plain words.
 *
 * `NAv` when it cannot be known — a job issued before the stamp was written
 * has no age, and the record's creation time is not a substitute for one.
 */
export function describeAge(sinceMs, nowMs) {
  if (sinceMs === null || sinceMs === undefined) return NAV;
  if (!Number.isFinite(nowMs)) return NAV;

  const minutes = Math.floor((nowMs - sinceMs) / 60000);

  if (minutes < 0) return NAV;
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} h`;

  return `${Math.floor(hours / 24)} d`;
}

/**
 * What is counted but has no column, said in words beneath the table.
 *
 * Cancelled jobs, and any state nobody gave a column. The alternative is the
 * fault of 11 October: counted in one place, drawn in none, with nothing
 * saying why the numbers would not add up.
 */
export function monitoringAside(rows, work = null) {
  const list = Array.isArray(rows) ? rows : [];

  const refusals = list.reduce((n, row) => n + (Number(row?.refused) || 0), 0);
  const unplaced = Array.from(new Set(list.flatMap((row) => row?.unaccounted || [])));

  const notes = [];

  // THE SCREEN RECONCILES ITS OWN TWO NUMBERS. Owner, 12 October 2026, on
  // TEST: the filter bar read "7 jobs in this ward" and the figures read
  // "TOTAL 2", side by side, with nothing joining them. Every number was
  // right and the screen was unreadable - the other five were waiting in the
  // pool, and a reader had no way to know that.
  //
  // Per worker can only show work a worker HOLDS. Work nobody holds is not
  // missing, it is in Waiting - so it is said here, in words, by the same
  // rule that says a refusal is said rather than dropped.
  if (Array.isArray(work) && work.length) {
    const held = list.reduce((n, row) => n + (Number(row?.total) || 0), 0);
    const waiting = work.length - held;

    if (waiting > 0) {
      notes.push(
        `${work.length} in this ward: ${held} held by a worker, ${waiting} waiting in the pool`,
      );
    }
  }

  // A rejection returns the TRN to CREATED (`DR-R001` 5.1) — it has no state
  // or worker column, so any rejection count is noted beneath the table.
  if (refusals > 0) notes.push(`${refusals} rejected in this ward`);
  if (unplaced.length) notes.push(`not in any column: ${unplaced.join(", ")}`);

  return notes;
}

export function summariseWorkers(rows) {
  const totals = { ...emptyCounts(), workers: 0, total: 0, refused: 0, oldestWaitingMs: null };

  for (const row of Array.isArray(rows) ? rows : []) {
    totals.issued += row.issued || 0;
    totals.accepted += row.accepted || 0;
    totals.completed += row.completed || 0;
    totals.qaPass += row.qaPass || 0;
    totals.qaFail += row.qaFail || 0;
    totals.refused += row.refused || 0;
    totals.total += row.total || 0;

    if (!row.unheld) totals.workers += 1;

    if (
      row.oldestWaitingMs !== null &&
      row.oldestWaitingMs !== undefined &&
      (totals.oldestWaitingMs === null || row.oldestWaitingMs < totals.oldestWaitingMs)
    ) {
      totals.oldestWaitingMs = row.oldestWaitingMs;
    }
  }

  return totals;
}

/**
 * What the ticked transactions say, in the office's own words.
 *
 * Used for the Clear button's count and for the line beside it, so the two
 * can never name different things.
 */
export function describeTicks(trnTypes) {
  const letters = (Array.isArray(trnTypes) ? trnTypes : [])
    .map((type) => ITO_TRN_LETTERS[upper(type)])
    .filter(Boolean);

  if (!letters.length) return { count: 0, words: "", showing: "Nothing ticked shows every transaction." };

  // "DCN", "DCN and RCN", "DCN, RCN and INSP" - read aloud the way the
  // office would say it, not joined with commas to the end.
  const words =
    letters.length === 1
      ? letters[0]
      : `${letters.slice(0, -1).join(", ")} and ${letters[letters.length - 1]}`;

  return { count: letters.length, words, showing: `Showing ${words}.` };
}

/**
 * HOW LONG IT HAS BEEN WAITING. `DR-R001` 9.2.
 *
 * From when it came BACK to the pool, which is what `workflow.
 * returnedToCreatedAt` records - written by every move that lands in
 * `Created`. It is not `issuedAt`: that is when the job was last given OUT,
 * so a job cancelled after three days would read as having waited three days
 * when it came back a minute ago. A plausible number covering a fact nobody
 * held is what `UI-R008` refuses.
 *
 * A job made at the button and never allocated has neither stamp. It has
 * been waiting since it was made, and `metadata.createdAt` is the right
 * answer for that one - it is not a substitute for anything, it IS when the
 * waiting began.
 */
export function waitingSinceMs(trn) {
  const candidates = [
    trn?.returnedToCreatedAt,
    trn?.workflow?.returnedToCreatedAt,
    // Never allocated: the record's own birth is when the waiting started.
    trn?.createdAt,
    trn?.metadata?.createdAt,
  ];

  for (const candidate of candidates) {
    const ms = Date.parse(String(candidate ?? ""));

    if (Number.isFinite(ms)) return ms;
  }

  return null;
}

const cleanId = (value) => {
  const s = text(value);
  return s && upper(s) !== "NAV" ? s : "";
};

function baseTrnIdentityFields(trn) {
  const trnType = readTrnType(trn);

  return {
    id: String(trn?.trnId || trn?.id || ""),
    letter: ITO_TRN_LETTERS[trnType] || NAV,
    trnType,
    work: workFor(trnType),
    meterNo: String(trn?.astNo || NAV),
    astId: cleanId(trn?.astId),
    erfNo: String(trn?.erfNo || NAV),
    erfId: cleanId(trn?.erfId),
    premiseId: cleanId(trn?.premiseId),
    wardPcode: text(trn?.wardPcode),
    wardNo: text(trn?.wardNo),
    address: String(trn?.address || NAV),
  };
}

/** One row per job waiting to be given out. `DR-R001` 9.2. */
export function buildWaitingRows(work, nowMs) {
  return (Array.isArray(work) ? work : [])
    .filter(isWaitingToBeGivenOut)
    .map((trn) => {
      const refusals = refusalsOn(trn);
      const last = refusals[refusals.length - 1] || null;

      return {
        ...baseTrnIdentityFields(trn),
        refusals,
        // WHO refused it and WHY, in two columns rather than one sentence
        // (owner, 12 October 2026). A job made and never allocated has
        // nobody and no reason, and says NAv rather than inventing either.
        rejectedBy: last ? text(last.name) || NAV : NAV,
        rejectedReason: last ? text(last.reason) || NAV : NAV,
        waitingSince: describeAge(waitingSinceMs(trn), nowMs),
        waitingSinceMs: waitingSinceMs(trn),
      };
    })
    .sort((a, b) => String(a.meterNo).localeCompare(String(b.meterNo)));
}

/**
 * The ITO page's word for a transaction type, so a row can link to it.
 *
 * `DR-R001` 3.2 settles the pairing and `ITO_TRANSACTIONS` holds it, so this
 * reads that list rather than keeping a second map of five lines beside it.
 */
export function workFor(trnType) {
  const found = ITO_TRANSACTIONS.find(
    (item) => item.trnType === upper(trnType),
  );

  return found ? found.work : "";
}

const SAST = "Africa/Johannesburg";

/** Format any timestamp/ISO date in Africa/Johannesburg with explicit timezone label. */
export function formatSaDateTime(value) {
  if (!value || value === NAV) return NAV;

  const ms = toMs(value);
  if (ms === null) return NAV;

  const parts = new Intl.DateTimeFormat("en-ZA", {
    timeZone: SAST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(new Date(ms))
    .reduce((out, part) => ({ ...out, [part.type]: part.value }), {});

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} SAST`;
}

function sortByLatestUpdatedDesc(a, b) {
  if (a.updatedAtMs !== b.updatedAtMs) {
    if (a.updatedAtMs === null) return 1;
    if (b.updatedAtMs === null) return -1;
    return b.updatedAtMs - a.updatedAtMs;
  }
  return String(a.meterNo).localeCompare(String(b.meterNo));
}

/** One row per job in the bin, sorted with the latest update on top. */
export function buildDeletedRows(work, nowMs) {
  return (Array.isArray(work) ? work : [])
    .map((trn) => {
      const deletedAtMs = toMs(trn?.deletedAt ?? trn?.workflow?.deletedAt);
      const updatedAtRaw =
        trn?.metadata?.updatedAt ??
        trn?.updatedAt ??
        trn?.deletedAt ??
        trn?.workflow?.deletedAt;
      const updatedAtMs = toMs(updatedAtRaw);

      return {
        ...baseTrnIdentityFields(trn),
        why: text(trn?.deleteReason ?? trn?.workflow?.deleteReason) || NAV,
        by: text(trn?.deletedByUser ?? trn?.workflow?.deletedByUser) || NAV,
        updatedAt: formatSaDateTime(updatedAtRaw),
        updatedAtMs,
        lastUpdatedMs: updatedAtMs,
        deletedAtMs,
        binnedFor: describeAge(deletedAtMs, nowMs),
      };
    })
    .sort(sortByLatestUpdatedDesc);
}

/**
 * WHEN THE THREE-DAY CLOCK WILL RETURN A JOB. `DR-R001` 5.6.
 *
 * Only a job in `Issued` is on the clock: the owner settled that work a man
 * has accepted is never taken off him by a timer, because the clock cannot
 * see that he is standing at the meter.
 *
 * And a job with no `workflow.issuedAt` is **never** returned, however old
 * the record. Most work issued before 10 October 2026 carries none, and an
 * unknown age is not a long one (`UI-R008`). It says so rather than showing
 * a number nobody holds.
 */
export function describeExpiry(trn, nowMs) {
  const state = columnFor(readWorkflowState(trn));

  if (state === "accepted") return "not on the clock";
  if (state !== "issued") return NAV;

  const issuedAt = Date.parse(String(trn?.issuedAt ?? trn?.workflow?.issuedAt ?? ""));

  if (!Number.isFinite(issuedAt)) return "never";

  const left = issuedAt + EXPIRES_AFTER_MS - nowMs;

  if (left <= 0) return "due now";

  const hours = Math.floor(left / (60 * 60 * 1000));

  return hours >= 24 ? `in ${Math.floor(hours / 24)} d` : `in ${hours} h`;
}

function buildTrnMonitoringRow(trn, nowMs) {
  const state = columnFor(readWorkflowState(trn));
  const issuedAtMs = toMs(trn?.issuedAt ?? trn?.workflow?.issuedAt);
  const updatedAtRaw = trn?.metadata?.updatedAt ?? trn?.updatedAt;
  const updatedAtMs = toMs(updatedAtRaw);

  return {
    ...baseTrnIdentityFields(trn),
    // The office's own reason for sending it, in the words it chose.
    reason:
      text(trn?.instructionReasonWords) ||
      text(trn?.assignment?.instruction?.reason?.words) ||
      NAV,
    stateKey: state,
    state: titleCase(readWorkflowState(trn)) || NAV,
    isIssued: state === "issued",
    isCompleted: isFinishedColumn(state),
    // A state the five cannot place. It is drawn and counted, and no
    // action is offered on it - the machine would refuse one anyway, and
    // offering a button that cannot work is worse than offering none.
    unplaceable: state === null,
    // How long it has been his. From when it was issued - that IS when it
    // became his - and NAv when nothing recorded it.
    heldFor: describeAge(issuedAtMs, nowMs),
    expires: describeExpiry(trn, nowMs),
    issuedAtMs,
    updatedAt: formatSaDateTime(updatedAtRaw),
    updatedAtMs,
    lastUpdatedMs: updatedAtMs,
  };
}

/** Flat table of every non-deleted office-issued TRN in the ward, latest updated on top. */
export function buildAllTrnRows(work, nowMs, { usersById = {}, liveByUid = {} } = {}) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();

  return (Array.isArray(work) ? work : [])
    .map((trn) => {
      const holder = holderOf(trn);
      const uid = holder?.id || "";
      const user = uid ? usersById?.[uid] || null : null;
      const live = uid ? liveByUid?.[uid] || null : null;
      const capturedAt = live?.capturedAtMs ?? live?.capturedAt ?? null;
      const waiting = isWaitingToBeGivenOut(trn);

      return {
        ...buildTrnMonitoringRow(trn, nowMs),
        workerUid: uid,
        workerName: uid ? text(user?.name) || holder.name || NAV : waiting ? "Waiting" : NAV,
        workerRole: uid ? text(user?.role) || NAV : NAV,
        workerProvider: uid ? text(user?.serviceProviderName) || "" : "",
        workerLastHeard: uid ? describeHeard(toMs(capturedAt), now) : NAV,
      };
    })
    .sort(sortByLatestUpdatedDesc);
}

/**
 * Every job one worker holds. `DR-R001` 9.3.
 *
 * HOLDS means `Issued` and `Accepted` - the two states in which the job is
 * his. His completed work is his too, but it is finished and is not a load;
 * it is counted at the top of his page rather than listed as something to
 * act on.
 */
export function buildWorkerJobRows(work, uid, nowMs) {
  const wanted = text(uid);

  if (!wanted) return [];

  return (Array.isArray(work) ? work : [])
    .filter((trn) => {
      const holder = holderOf(trn);

      if (!holder || holder.id !== wanted) return false;

      const placed = columnFor(readWorkflowState(trn));

      // EVERYTHING WITH HIS NAME ON IT, finished work included. Owner,
      // 13 October 2026, on TEST: "2 missing trns. ..for Siya .. 1 INSP and 1
      // DCN". One of them was his completed disconnection, which this used to
      // leave out and count only in a tile above the table. A page called
      // "What Siya is carrying" that silently omits a job is the same fault as
      // a ward count that does not add up - the arithmetic was right and the
      // screen could not be read.
      //
      // It is safe to list it now because the status column says COMPLETED
      // rather than describing the job in words of its own, so a reader can
      // see at a glance which rows are still work and which are history.
      //
      // Anything iREPS cannot place is kept too, for the reason it always
      // was: a record nobody can see is a record nobody fixes. It keeps its
      // raw word and is offered no action.
      return ["issued", "accepted", "completed", "qaPass", "qaFail"].includes(placed) || placed === null;
    })
    .map((trn) => buildTrnMonitoringRow(trn, nowMs))
    .sort(sortByLatestUpdatedDesc);
}

/** What he has finished, which is his but is not a load. */
export function countWorkerCompleted(work, uid) {
  const wanted = text(uid);

  if (!wanted) return 0;

  return (Array.isArray(work) ? work : []).filter((trn) => {
    const holder = holderOf(trn);

    return holder && holder.id === wanted && isFinishedColumn(columnFor(readWorkflowState(trn)));
  }).length;
}

/** State-backed summary counts for a worker's detail header tiles (`DR-R001` 9.3). */
export function summariseWorkerJobs(jobs = []) {
  const counts = emptyCounts();

  for (const job of Array.isArray(jobs) ? jobs : []) {
    const key = job?.stateKey ?? columnFor(job?.state);

    if (key && key in counts) {
      counts[key] += 1;
    }
  }

  return {
    total: counts.issued + counts.accepted + counts.completed + counts.qaFail + counts.qaPass,
    ...counts,
  };
}

/** Cleanly format a worker's `describeHeard` phrase without duplicate "heard" wording. */
export function formatWorkerLastHeard(lastHeard) {
  const raw = text(lastHeard);

  if (!raw || raw === NAV || raw === "never heard from") return "never heard from";
  if (raw.toLowerCase().startsWith("last ")) return raw;
  if (raw.toLowerCase().startsWith("heard ")) return `last ${raw}`;

  return `last heard ${raw}`;
}
