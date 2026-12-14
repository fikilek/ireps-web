import { useState } from "react";
import { IREPS_TABLE_DEFAULT_PAGE_SIZE, sortIrepsTableRows } from "../../components/table/irepsTableModel";
import { Empty, Icon, ManagementPanel, ReportingPeriod } from "./TalkToUsManagementParts";
import TalkToUsDetailsDrawer from "./TalkToUsDetailsDrawer";
import TalkToUsEnquiryDrawer from "./TalkToUsEnquiryDrawer";
import TalkToUsTable from "./TalkToUsTable";
import { enquiryDate, formatNumber, inPeriod, periodBounds } from "./talkToUsReporting";
import "./talkToUsNotificationDelivery.css";

const channels = { Email: "mail", WhatsApp: "chat", "In-app": "bell" };
const outcomes = ["All outcomes", "Needs attention", "Delivered", "Available", "Provider accepted", "Failed", "Uncertain", "Queued"];
const outcomeClasses = { Delivered: "ok", Available: "ok", "Provider accepted": "info", Failed: "bad", Uncertain: "wait", Queued: "wait" };
const defaultSort = { key: "updated", direction: "desc" };
const headingId = "talk-to-us-delivery-title";

function countText(value) {
  return value == null ? "NAv" : formatNumber.format(value);
}

function needsAttention(row) {
  return row.outcome === "Failed" || row.outcome === "Uncertain";
}

function attemptCount(row) {
  return row.attempts == null ? null : new Set(row.attempts.map(attempt => attempt.number)).size;
}

function Outcome({ value }) {
  return <span className={["status", outcomeClasses[value]].filter(Boolean).join(" ")}>{value}</span>;
}

function ChannelCard({ channel, icon, rows }) {
  const inApp = channel === "In-app";
  const confirmed = inApp ? "Available" : "Delivered";
  const metrics = [
    [inApp ? "Available in app" : "Confirmed delivered", rows?.filter(row => row.outcome === confirmed).length, "confirmed"],
    ["Needs attention", rows?.filter(needsAttention).length, "attention"],
    ["Provider accepted", rows?.filter(row => row.outcome === "Provider accepted").length],
    ["Queued", rows?.filter(row => row.outcome === "Queued").length],
  ];
  return (
    <section className="panel channel-card">
      <div className="channelrow">
        <div className="tileico"><Icon name={icon} /></div>
        <div><h2>{channel}</h2><p className="small">{rows ? `${countText(rows.length)} notifications · complete selected period` : "Delivery evidence unavailable"}</p></div>
      </div>
      <div className="channel-stats">
        {metrics.map(([label, value, tone]) => <div key={label}><b className={tone}>{countText(value)}</b><span>{label}</span></div>)}
      </div>
    </section>
  );
}

function DeliveryEvidence({ record, close, openEnquiry }) {
  const count = attemptCount(record);
  return (
    <TalkToUsDetailsDrawer eyebrow="NOTIFICATION EVIDENCE" title={record.channel + " delivery"}
      close={close} fallbackFocusId={headingId} className="talk-to-us-delivery-evidence">
      <ManagementPanel title="Channel outcome" subtitle={record.enquiryId} source="Firestore">
        <Outcome value={record.outcome} />
        <dl className="detailgrid">
          <div><dt>Recipient</dt><dd>{record.recipient ?? "NAv"}</dd></div>
          <div><dt>Trigger</dt><dd>New accepted enquiry</dd></div>
          <div><dt>Last recorded</dt><dd>{enquiryDate(record.lastRecordedAt ?? record.createdAt)}</dd></div>
          <div><dt>Delivery attempts</dt><dd>{countText(count)}</dd></div>
        </dl>
        <button className="btn link" type="button" onClick={() => openEnquiry(record.enquiryId)}>Open enquiry <Icon name="arrow" /></button>
      </ManagementPanel>
      <ManagementPanel title="Attempt history" subtitle="Provider acceptance and delivery are separate evidence">
        {count == null ? <Empty title="Attempt history unavailable" icon="clock">Individual attempts are unavailable for this channel record.</Empty> :
          count === 0 ? <Empty title="Queued" icon="clock">No delivery attempt is recorded yet.</Empty> :
          record.attempts.map((attempt, index) => (
            <div className="feedrow" key={index}>
              <div className="feedbody"><strong>Attempt {attempt.number} · <Outcome value={attempt.outcome} /></strong><p>{attempt.description}</p></div>
              <time>{enquiryDate(attempt.recordedAt)}</time>
            </div>
          ))}
      </ManagementPanel>
      {record.outcome === "Uncertain" && <div className="subtle warn">Delivery is unresolved.</div>}
      <div className="subtle">Delivery evidence is read-only.</div>
    </TalkToUsDetailsDrawer>
  );
}

export default function TalkToUsNotificationDelivery({ records, error, availableChannels, reasons }) {
  const [period, setPeriod] = useState(7);
  const [channel, setChannel] = useState("All channels");
  const [outcome, setOutcome] = useState("All outcomes");
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(IREPS_TABLE_DEFAULT_PAGE_SIZE);
  const [evidenceId, setEvidenceId] = useState(null);
  const [enquiryId, setEnquiryId] = useState(null);

  const { start, end } = periodBounds(period);
  const periodRecords = records?.filter(row => inPeriod(row.createdAt, start, end));
  const matches = periodRecords?.filter(row => (
    (channel === "All channels" || row.channel === channel) &&
    (outcome === "All outcomes" || (outcome === "Needs attention" ? needsAttention(row) : row.outcome === outcome))
  ));
  const evidence = records?.find(row => row.id === evidenceId);
  const columns = [
    { key: "enquiry", label: "Enquiry", sortValue: row => row.enquiryId,
      render: row => <button type="button" className="cell-control" onClick={() => setEnquiryId(row.enquiryId)}><Icon name="inbox" />{row.enquiryId}</button> },
    { key: "channel", label: "Channel", sortValue: row => row.channel,
      render: row => <><Icon name={channels[row.channel]} /> {row.channel}</> },
    { key: "updated", label: "Last recorded", sortValue: row => (row.lastRecordedAt ?? row.createdAt)?.toMillis(),
      render: row => enquiryDate(row.lastRecordedAt ?? row.createdAt) },
    { key: "outcome", label: "Outcome", sortValue: row => row.outcome, render: row => <Outcome value={row.outcome} /> },
    { key: "attempts", label: "Attempts", sortValue: attemptCount, sortEmptyLast: true, render: row => countText(attemptCount(row)) },
    { key: "evidence", label: "Evidence",
      render: row => <button type="button" className="cell-control" aria-label={`Inspect ${row.channel} evidence for ${row.enquiryId}`}
        onClick={() => setEvidenceId(row.id)}><Icon name="eye" />Inspect</button> },
  ];
  const sorted = sortIrepsTableRows(matches, columns, sort);
  const lastPage = Math.max(1, Math.ceil((matches?.length ?? 0) / size));
  if (matches && page > lastPage) setPage(lastPage);

  function clear() {
    setOutcome("All outcomes");
    setChannel("All channels");
    setPage(1);
  }

  function changeSort(key) {
    const direction = sort.key === key ? (sort.direction === "asc" ? "desc" : "asc") : (key === "updated" ? "desc" : "asc");
    setSort({ key, direction });
    setPage(1);
  }

  function openEvidenceEnquiry(id) {
    setEvidenceId(null);
    setEnquiryId(id);
  }

  return (
    <div className="talk-to-us-delivery talk-to-us-records talk-to-us-management">
      <header className="header"><div>
        <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
        <h1 tabIndex={-1} id={headingId}>Notification Delivery</h1>
        <p>Inspect independent email, WhatsApp and in-app delivery outcomes for new enquiries.</p>
      </div></header>
      <ReportingPeriod period={period} setPeriod={value => { setPeriod(value); setPage(1); }} />
      <div className="notice"><Icon name="info" /><span>Delivery evidence supplied by Firestore. In-app records are scoped to the signed-in recipient.</span></div>
      <div className="grid3">
        {Object.entries(channels).map(([name, icon]) => <ChannelCard key={name} channel={name} icon={icon}
          rows={availableChannels.includes(name) ? periodRecords?.filter(row => row.channel === name) : undefined} />)}
      </div>
      <ManagementPanel title="Delivery register" subtitle="Independent outcomes and preserved attempt history" source="Firestore">
        <div className="toolbar">
          <select aria-label="Notification channel" value={channel} onChange={event => { setChannel(event.target.value); setPage(1); }}>
            {["All channels", ...Object.keys(channels)].map(option => <option key={option}>{option}</option>)}
          </select>
          <select aria-label="Notification outcome" value={outcome} onChange={event => { setOutcome(event.target.value); setPage(1); }}>
            {outcomes.map(option => <option key={option}>{option}</option>)}
          </select>
          <button className="btn" type="button" disabled={channel === "All channels" && outcome === "All outcomes"} onClick={clear}>Clear filters</button>
          <span className="spacer" />
          {matches && <span className="count" role="status">{countText(matches.length)} matching · {countText(periodRecords.length)} in period</span>}
        </div>
        {error ? <div role="alert"><Empty title="Notification evidence unavailable" icon="bell">The delivery register could not be loaded.</Empty></div> :
          !matches ? <div role="status"><Empty title="Loading notifications…" icon="bell" /></div> :
          matches.length ? <TalkToUsTable title="Notification delivery" rows={sorted} columns={columns} sort={sort}
            changeSort={changeSort} page={page} size={size} setPage={setPage} setSize={value => { setSize(value); setPage(1); }} /> :
          <Empty title="No matching notifications" icon="bell">{channel !== "All channels" && !availableChannels.includes(channel) ?
            channel + " delivery evidence is unavailable." : "Change the channel, outcome or reporting period."}</Empty>}
      </ManagementPanel>
      <div className="notice delivery-note"><Icon name="info" /> Provider acceptance does not prove delivery. In-app availability does not prove reading. An alert failure does not invalidate a saved enquiry.</div>
      {evidence && <DeliveryEvidence record={evidence} close={() => setEvidenceId(null)} openEnquiry={openEvidenceEnquiry} />}
      {enquiryId && /^[a-z0-9]{20}$/iu.test(enquiryId) &&
        <TalkToUsEnquiryDrawer key={enquiryId} id={enquiryId} reasons={reasons}
          alert={records?.find(row => row.channel === "In-app" && row.enquiryId === enquiryId)}
          close={() => setEnquiryId(null)} fallbackFocusId={headingId} />}
    </div>
  );
}
