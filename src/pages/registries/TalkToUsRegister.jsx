import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { sortIrepsTableRows } from "../../components/table/irepsTableModel";
import {
  Empty, Icon, ManagementPanel, Metric, ReportingPeriod,
} from "./TalkToUsManagementParts";
import { enquiryDate, formatNumber, inPeriod, periodBounds } from "./talkToUsReporting";
import TalkToUsEnquiryDrawer from "./TalkToUsEnquiryDrawer";
import TalkToUsTable from "./TalkToUsTable";
import "./talkToUsRegister.css";

const defaultSort = { key: "received", direction: "desc" };
const allAttachments = "All attachments";
const contentOptions = [
  allAttachments, "With voice clip", "Without voice clip", "Text only", "Voice only", "Text + voice", "Contact only",
];

function contentKind(item) {
  if (item.voiceClip) return item.message ? "Text + voice" : "Voice only";
  return item.message ? "Text only" : "Contact only";
}

function matchesContent(item, filter) {
  if (filter === allAttachments) return true;
  if (filter === "With voice clip") return Boolean(item.voiceClip);
  if (filter === "Without voice clip") return !item.voiceClip;
  return contentKind(item) === filter;
}

export default function TalkToUsRegister({ rows, error, alerts, reasons, enquiryLink }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("enquiry");
  const [period, setPeriod] = useState(7);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [content, setContent] = useState(allAttachments);
  const [sort, setSort] = useState(defaultSort);
  const [size, setSize] = useState(5);
  const [page, setPage] = useState(1);

  const { start, end } = periodBounds(period);
  const inSelectedPeriod = rows?.filter(row => inPeriod(row.receivedAt, start, end));
  const query = search.trim().toLowerCase();
  const active = Boolean(search || reason || content !== allAttachments);
  const alertsByEnquiry = new Map(alerts?.map(alert => [alert.enquiryId, alert]));
  const matches = inSelectedPeriod?.filter(row => (
    (!reason || row.reasonCode === reason) && matchesContent(row, content) &&
    [row.id, row.name, row.surname, row.organisation, row.email, reasons[row.reasonCode]]
      .join(" ").toLowerCase().includes(query)
  )).map(row => ({ ...row, alert: alertsByEnquiry.get(row.id) }));
  const columns = [
    { key: "received", label: "Enquiry / received", sortValue: row => row.receivedAt?.toMillis(),
      render: row => <><Link className="cell-control" to={enquiryLink(row.id)}><Icon name="inbox" />{row.id}</Link><small>{enquiryDate(row.receivedAt)}</small></> },
    { key: "person", label: "Visitor / organisation", sortValue: row => `${row.name} ${row.surname}`,
      render: row => <><span className="strong">{row.name} {row.surname}</span><small>{row.organisation}</small></> },
    { key: "reason", label: "Enquiry reason", sortValue: row => reasons[row.reasonCode], render: row => reasons[row.reasonCode] },
    { key: "content", label: "Message / voice", sortValue: contentKind,
      render: row => <><Icon name={row.voiceClip ? "mic" : "mail"} /> {contentKind(row)}</> },
    { key: "alerts", label: "Alerts", sortValue: row => row.alert ? "Recorded" : "NAv",
      render: row => <span className={row.alert ? "status ok" : "status"}>{row.alert ? "Recorded" : "NAv"}</span> },
    { key: "updated", label: "Last updated", sortValue: row => (row.updatedAt ?? row.receivedAt)?.toMillis(),
      render: row => enquiryDate(row.updatedAt ?? row.receivedAt) },
  ];
  const sorted = sortIrepsTableRows(matches, columns, sort);

  const lastPage = Math.max(1, Math.ceil((matches?.length ?? 0) / size));
  if (matches && page > lastPage) setPage(lastPage);

  function resetFilters() {
    setSearch("");
    setReason("");
    setContent(allAttachments);
    setPage(1);
  }

  function closeDrawer() {
    const next = new URLSearchParams(params);
    next.delete("enquiry");
    setParams(next, { replace: true });
  }

  return (
    <div className="talk-to-us-register talk-to-us-records talk-to-us-management">
      <header className="header"><div>
        <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
        <h1 tabIndex={-1} id="enquiry-register-title">Enquiry Register</h1>
        <p>Review accepted enquiries and their submitted details in one protected register.</p>
      </div></header>
      <ReportingPeriod period={period} setPeriod={value => { setPeriod(value); setPage(1); }} />
      <div className="notice"><Icon name="info" /><span>Accepted enquiries supplied by Firestore. In-app alert records are scoped to the signed-in recipient.</span></div>
      <div className="grid3">
        <Metric label="Accepted enquiries" icon="inbox" source="Complete matching query · not loaded rows" value={matches?.length} teal />
        <Metric label="With voice clip" icon="mic" source="Included in matching enquiries" value={matches?.filter(row => row.voiceClip).length} teal />
        <Metric label="Contact only" icon="mail" source="Neither message nor clip supplied" value={matches?.filter(row => contentKind(row) === "Contact only").length} />
      </div>
      <ManagementPanel title="Submitted enquiries" subtitle="All accepted submissions · select a reference to open details" source="Firestore">
        <div className="toolbar">
          <label className="search"><Icon name="search" />
            <input type="search" aria-label="Search enquiries" placeholder="Search name, organisation or ID" value={search}
              onChange={event => { setSearch(event.target.value); setPage(1); }} />
          </label>
          <select aria-label="Enquiry reason" value={reason} onChange={event => { setReason(event.target.value); setPage(1); }}>
            <option value="">All reasons</option>
            {Object.entries(reasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
          <select aria-label="Message and voice content" value={content} onChange={event => { setContent(event.target.value); setPage(1); }}>
            {contentOptions.map(option => <option key={option}>{option}</option>)}
          </select>
          <button className="btn" type="button" disabled={!active} onClick={resetFilters}>Clear filters</button>
          <span className="spacer" />
          {matches && <span className="count" role="status">{formatNumber.format(matches.length)} matching · {formatNumber.format(inSelectedPeriod.length)} in period</span>}
        </div>
        {error ? <div role="alert"><Empty title="Enquiry register unavailable" icon="inbox">The enquiry register could not be loaded.</Empty></div> :
          !matches ? <div role="status"><Empty title="Loading enquiries…" icon="inbox" /></div> :
          matches.length ? <TalkToUsTable title="Submitted enquiries" rows={sorted} columns={columns} sort={sort}
            size={size} page={page} setPage={setPage} setSize={value => { setSize(value); setPage(1); }}
            changeSort={key => {
              setSort({ key, direction: sort.key === key && sort.direction === "asc" ? "desc" : "asc" });
              setPage(1);
            }} /> :
            <Empty title="No enquiries found" icon="inbox">Change the filters or reporting period.</Empty>}
      </ManagementPanel>
      <div className="notice register-note"><Icon name="info" /> Each enquiry is counted once. Opening details does not mark it answered or change its handling history.</div>
      {selected && /^[a-z0-9]{20}$/iu.test(selected) &&
        <TalkToUsEnquiryDrawer key={selected} id={selected} reasons={reasons} alert={alertsByEnquiry.get(selected)} close={closeDrawer} />}
    </div>
  );
}
