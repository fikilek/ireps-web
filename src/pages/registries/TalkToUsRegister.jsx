import { useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  IREPS_TABLE_PAGE_SIZES, paginateIrepsTableRows, sortIrepsTableRows,
} from "../../components/table/irepsTableModel";
import {
  Empty, Icon, ManagementPanel, Metric, ReportingPeriod,
} from "./TalkToUsManagementParts";
import { enquiryDate, formatNumber, inPeriod, periodBounds } from "./talkToUsReporting";
import TalkToUsEnquiryDrawer from "./TalkToUsEnquiryDrawer";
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

function Pagination({ count, current, size, setSize, setPage, top, pagerRef }) {
  const { page, totalPages } = current;
  return (
    <div ref={pagerRef} className={top ? "pagination table-controls" : "pagination"}>
      <span className="row-count">Showing {(page - 1) * size + 1}–{Math.min(page * size, count)} of {formatNumber.format(count)} rows</span>
      <div className="pager-right">
        <label>Rows per page
          <select value={size} onChange={event => setSize(Number(event.target.value))} aria-label={top ? "Rows per page (top)" : "Rows per page (bottom)"}>
            {IREPS_TABLE_PAGE_SIZES.map(option => <option key={option}>{option}</option>)}
          </select>
        </label>
        <div className="page-buttons">
          <button className="btn" type="button" disabled={page === 1} onClick={() => setPage(1)}>First</button>
          <button className="btn" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button className="btn" type="button" disabled={page === totalPages} onClick={() => setPage(page + 1)}>Next</button>
          <button className="btn" type="button" disabled={page === totalPages} onClick={() => setPage(totalPages)}>Last</button>
        </div>
      </div>
    </div>
  );
}

function RegisterTable({ rows, columns, sort, changeSort, reasons, enquiryLink, size, page, setPage, setSize }) {
  const current = paginateIrepsTableRows(rows, page, size);
  const scroll = useRef(null);
  const rail = useRef(null);
  const pager = useRef(null);
  const table = useRef(null);
  useLayoutEffect(() => {
    const viewport = scroll.current;
    const scrollbar = rail.current;
    const controls = pager.current;
    const contents = table.current;
    function measure() {
      viewport.style.setProperty("--control-height", controls.offsetHeight + "px");
      scrollbar.hidden = contents.scrollWidth <= viewport.clientWidth;
      scrollbar.firstElementChild.style.width = contents.scrollWidth + scrollbar.clientWidth - viewport.clientWidth + "px";
    }
    measure();
    const observer = new ResizeObserver(measure);
    [viewport, controls, contents].forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  const pagerProps = { count: rows.length, current, size, setSize, setPage };

  return (
    <div className="registry">
      <div className="xrail" ref={rail} aria-hidden="true" onScroll={event => { scroll.current.scrollLeft = event.currentTarget.scrollLeft; }}><div /></div>
      <div className="table-scroll" ref={scroll} tabIndex={0} role="region" aria-label="Submitted enquiries table. Scroll horizontally if needed."
        onScroll={event => { rail.current.scrollLeft = event.currentTarget.scrollLeft; }}>
        <Pagination {...pagerProps} pagerRef={pager} top />
        <table ref={table}>
          <caption className="sr-only">Submitted enquiries. {rows.length} matching records, showing {size} per page.</caption>
          <thead><tr>{columns.map(({ key, label }) => (
            <th key={key} scope="col" aria-sort={sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
              <button type="button" className="sortbtn" onClick={() => changeSort(key)}>{label}
                <span aria-hidden="true">{sort.key === key ? (sort.direction === "asc" ? "↑" : "↓") : "↕"}</span>
              </button>
            </th>
          ))}</tr></thead>
          <tbody>{current.rows.map(row => (
            <tr key={row.id}>
              <td><Link className="cell-control" to={enquiryLink(row.id)}><Icon name="inbox" />{row.id}</Link><small>{enquiryDate(row.receivedAt)}</small></td>
              <td><span className="strong">{row.name} {row.surname}</span><small>{row.organisation}</small></td>
              <td>{reasons[row.reasonCode]}</td>
              <td><Icon name={row.voiceClip ? "mic" : "mail"} /> {contentKind(row)}</td>
              <td><span className={row.alert ? "status ok" : "status"}>{row.alert ? "Recorded" : "NAv"}</span></td>
              <td>{enquiryDate(row.updatedAt ?? row.receivedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <Pagination {...pagerProps} />
    </div>
  );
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
    { key: "received", label: "Enquiry / received", sortValue: row => row.receivedAt?.toMillis() },
    { key: "person", label: "Visitor / organisation", sortValue: row => `${row.name} ${row.surname}` },
    { key: "reason", label: "Enquiry reason", sortValue: row => reasons[row.reasonCode] },
    { key: "content", label: "Message / voice", sortValue: contentKind },
    { key: "alerts", label: "Alerts", sortValue: row => row.alert ? "Recorded" : "NAv" },
    { key: "updated", label: "Last updated", sortValue: row => (row.updatedAt ?? row.receivedAt)?.toMillis() },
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
    <div className="talk-to-us-register talk-to-us-management">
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
          matches.length ? <RegisterTable rows={sorted} columns={columns} sort={sort} reasons={reasons} enquiryLink={enquiryLink}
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
