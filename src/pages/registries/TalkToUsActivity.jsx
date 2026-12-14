import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { IREPS_TABLE_DEFAULT_PAGE_SIZE, paginateIrepsTableRows } from "../../components/table/irepsTableModel";
import { Empty, Icon, ManagementPanel, ReportingPeriod } from "./TalkToUsManagementParts";
import { enquiryDate, formatNumber, inPeriod, periodBounds } from "./talkToUsReporting";
import TalkToUsEnquiryDrawer from "./TalkToUsEnquiryDrawer";
import TalkToUsPagination from "./TalkToUsPagination";
import "./talkToUsActivity.css";

const activityKinds = ["All operational events", "Enquiry", "Staff", "Notification"];

function ActivityFeed({ events, openEnquiry }) {
  return events.map(event => (
    <div className="feedrow" key={event.key}>
      <div className={`feedico ${event.tint}`}><Icon name={event.icon} /></div>
      <div className="feedbody">
        <strong>{event.title}</strong>
        <p>{event.enquiryId} · {event.description}</p>
        <button className="btn link" type="button" onClick={() => openEnquiry(event.enquiryId)}>
          View enquiry <Icon name="arrow" />
        </button>
      </div>
      <time dateTime={event.timestamp.toDate().toISOString()}>{enquiryDate(event.timestamp)}</time>
    </div>
  ));
}

function OperationalActivity({ eventsState, reasons, period, openEnquiry, kind, setKind, size, setSize, page, setPage }) {
  const { rows, rowError, alerts, alertError } = eventsState;
  const { start, end } = periodBounds(period);
  const enquiries = rows?.map(row => ({
    key: `enquiry-${row.id}`, enquiryId: row.id, title: "New enquiry saved",
    description: reasons[row.reasonCode], timestamp: row.receivedAt, kind: "Enquiry", icon: "db", tint: "teal",
  })) ?? [];
  const notices = alerts?.map(alert => ({
    key: `notification-${alert.id}`, enquiryId: alert.enquiryId, title: "In-app · Recorded",
    description: "New-enquiry alert", timestamp: alert.createdAt, kind: "Notification", icon: "bell", tint: "orange",
  })) ?? [];
  const events = [...enquiries, ...notices]
    .filter(event => (kind === activityKinds[0] || event.kind === kind) && inPeriod(event.timestamp, start, end))
    .sort((a, b) => b.timestamp.toMillis() - a.timestamp.toMillis() || a.enquiryId.localeCompare(b.enquiryId));
  const current = paginateIrepsTableRows(events, page, size);
  const loading = (!rows && !rowError) || (!alerts && !alertError);
  const pager = {
    current, count: events.length, size, setPage,
    setSize: value => { setSize(value); setPage(1); },
  };

  return (
    <ManagementPanel title="Operational activity" subtitle="Saved enquiries, recorded staff actions and notification evidence" source="Firestore">
      <div className="toolbar">
        <select aria-label="Operational activity type" value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}>
          {activityKinds.map(option => <option key={option}>{option}</option>)}
        </select>
        <span className="spacer" />
        {!loading && <span className="count" role="status">{formatNumber.format(events.length)} matching events</span>}
      </div>
      {rowError && <p className="subtle" role="alert">Enquiry activity is unavailable.</p>}
      {alertError && <p className="subtle" role="alert">In-app notification activity is unavailable.</p>}
      {loading ? <div role="status"><Empty title="Loading activity…" icon="activity" /></div> :
        events.length ? <>
          <TalkToUsPagination {...pager} position="top" />
          <ActivityFeed events={current.rows} openEnquiry={openEnquiry} />
          <TalkToUsPagination {...pager} />
        </> : <Empty title="No activity" icon="activity">No matching operational events are recorded in this period.</Empty>}
    </ManagementPanel>
  );
}

function WebsiteSummary() {
  return (
    <ManagementPanel title="Website interaction summary" subtitle="Aggregate measurements · separate from the operational audit" source="GA4">
      <Empty title="Reporting unavailable" icon="chart">GA4 reporting is unavailable in DEV.</Empty>
    </ManagementPanel>
  );
}

export default function TalkToUsActivity({ rows, rowError, alerts, alertError, reasons }) {
  const [period, setPeriod] = useState(7);
  const [tab, setTab] = useState("Operational");
  const [kind, setKind] = useState(activityKinds[0]);
  const [size, setSize] = useState(IREPS_TABLE_DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const selected = params.get("enquiry");

  function selectEnquiry(id) {
    const next = new URLSearchParams(params);
    if (id) next.set("enquiry", id);
    else next.delete("enquiry");
    setParams(next, { replace: true });
  }

  return (
    <div className="talk-to-us-activity talk-to-us-management">
      <header className="header"><div>
        <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
        <h1 tabIndex={-1} id="talk-to-us-activity-title">Activity</h1>
        <p>Keep operational records separate from aggregate website interaction measurements.</p>
      </div></header>
      <ReportingPeriod period={period} setPeriod={value => { setPeriod(value); setPage(1); }} />
      <div className="notice"><Icon name="info" /><span>{tab === "Operational" ?
        "Operational events supplied by Firestore. In-app alert records are scoped to the signed-in recipient." :
        "GA4 reporting is unavailable in DEV. Website summaries contain aggregate measurements only."}</span></div>
      <div className="subtabs" role="group" aria-label="Activity source">
        {["Operational", "Website summary"].map(label => (
          <button key={label} type="button" className={tab === label ? "active" : ""} aria-pressed={tab === label}
            onClick={() => { setTab(label); setPage(1); }}>{label}</button>
        ))}
      </div>
      {tab === "Operational" ?
        <OperationalActivity eventsState={{ rows, rowError, alerts, alertError }} kind={kind} setKind={setKind}
          size={size} setSize={setSize} page={page} setPage={setPage}
          reasons={reasons} period={period} openEnquiry={selectEnquiry} /> : <WebsiteSummary />}
      {tab === "Operational" && selected && /^[a-z0-9]{20}$/iu.test(selected) &&
        <TalkToUsEnquiryDrawer key={selected} id={selected} reasons={reasons}
          alert={alerts?.find(alert => alert.enquiryId === selected)} close={() => selectEnquiry(null)}
          fallbackFocusId="talk-to-us-activity-title" />}
    </div>
  );
}
