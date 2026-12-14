import { useState } from "react";
import { Link } from "react-router-dom";
import { talkToUsBase } from "./talkToUsNavigation";
import "./talkToUsOverview.css";

const timeZone = "Africa/Johannesburg";
const day = 86_400_000;
const sastOffset = 7_200_000;
const dateLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short" });
const yearLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, year: "numeric" });
const receiptLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const formatNumber = new Intl.NumberFormat("en-ZA");

function Icon({ name }) {
  const icons = {
    inbox: <><path d="M4 4h16l2 12v4H2v-4z" /><path d="M2 16h6l2 3h4l2-3h6" /></>,
    chart: <path d="M3 3v18h18M7 17v-5m5 5V7m5 10v-9" />,
    bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 10h18c0-3-3-3-3-10m-8 13h4" />,
    globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5" /></>,
    layers: <path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    mic: <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 7 9-7" /></>,
    chat: <path d="M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.8-5A9 9 0 1 1 21 11Z" />,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9h.01" /></>,
  };
  return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>;
}

const websiteMetrics = [
  ["Website users", "users", "GA4 · measured users"],
  ["Sessions", "globe", "GA4 · processed sessions"],
  ["Page views", "layers", "GA4 · includes repeat views"],
  ["TalkToUs visits", "eye", "GA4 · sessions with page view"],
];

function Metric({ label, icon, source, value, teal = false }) {
  return (
    <div className="metric" data-metric={label}>
      <div className="row"><span className="mini">{label}</span><span className={teal ? "tileico teal" : "tileico"}><Icon name={icon} /></span></div>
      <strong>{value == null ? "NAv" : formatNumber.format(value)}</strong>
      <div className="foot">{source}</div>
    </div>
  );
}

function OverviewPanel({ title, subtitle, source, children }) {
  return (
    <section className="panel">
      <div className="paneltop"><div><h2>{title}</h2><p>{subtitle}</p></div><span className="source">{source}</span></div>
      {children}
    </section>
  );
}

function Empty({ title, children, icon = "chart" }) {
  return <div className="empty"><Icon name={icon} /><strong>{title}</strong><p>{children}</p></div>;
}

function Bar({ label, icon, value, width }) {
  return (
    <div className="barrow">
      <span className="label">{icon && <Icon name={icon} />} {label}</span><b>{value}</b>
      <div className="track" aria-hidden="true"><div className="fill" style={{ width: width + "%" }} /></div>
    </div>
  );
}

function inPeriod(value, start, end) {
  const millis = value?.toMillis();
  return millis >= start && millis < end;
}

export default function TalkToUsOverview({ rows, error, alerts, alertError, reasons, enquiryLink }) {
  const [period, setPeriod] = useState(7);
  const today = Math.floor((Date.now() + sastOffset) / day) * day - sastOffset;
  const start = today - (period - 1) * day;
  const end = today + day;
  const enquiries = rows?.filter(row => inPeriod(row.receivedAt, start, end));
  const notices = alerts?.filter(alert => inPeriod(alert.receivedAt ?? alert.createdAt, start, end));
  const counts = Object.entries(reasons).map(([code, label]) => [
    label, enquiries?.filter(row => row.reasonCode === code).length ?? 0,
  ]);
  const maxCount = Math.max(1, ...counts.map(([, count]) => count));
  const notificationChannels = [
    ["Email", "mail", null],
    ["WhatsApp", "chat", null],
    ["In-app", "bell", notices?.length],
    ["SMS", "chat", null],
  ];

  return (
    <div className="talk-to-us-overview">
      <header className="header">
        <div>
          <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
          <h1>TalkToUs Overview</h1>
          <p>A unified view of public website performance, saved enquiries and owner notifications.</p>
        </div>
      </header>
      <div className="filters">
        <div className="period" role="group" aria-label="Reporting period">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"]].map(([days, label]) => (
            <button key={days} type="button" className={days === period ? "active" : ""} aria-pressed={days === period} onClick={() => setPeriod(days)}>{label}</button>
          ))}
        </div>
        <div className="period-desc"><Icon name="calendar" /> {dateLabel.format(start)} – {dateLabel.format(today)} {yearLabel.format(today)}</div>
        <div className="spacer" />
        <span className="small">Africa/Johannesburg (SAST)</span>
      </div>
      <div className="notice"><Icon name="info" /><span>GA4 reporting is unavailable in DEV. Enquiry data is supplied by Firestore.</span></div>
      <div className="metrics">
        {websiteMetrics.map(([label, icon, source]) => <Metric key={label} label={label} icon={icon} source={source} />)}
        <Metric label="Accepted enquiries" icon="inbox" source="Firestore · full selected period" value={enquiries?.length} teal />
        <Metric label="Voice attachments" icon="mic" source="Firestore · part of enquiries" value={enquiries?.filter(row => row.voiceClip).length} teal />
      </div>
      <div className="grid2">
        <OverviewPanel title="Website traffic" subtitle="Measured users and page views by day" source="GA4">
          <Empty title="Reporting unavailable">GA4 reporting is unavailable in DEV.</Empty>
        </OverviewPanel>
        <OverviewPanel title="Enquiry reasons" subtitle="Accepted enquiries · complete selected period" source="Firestore">
          {error ? <Empty title="Enquiries unavailable">The enquiry register could not be loaded.</Empty> :
            enquiries == null ? <p role="status">Loading enquiries…</p> :
            enquiries.length === 0 ? <Empty title="No activity">There are no matching records in this period.</Empty> :
            counts.map(([label, count]) => <Bar key={label} label={label} value={formatNumber.format(count)} width={100 * count / maxCount} />)}
        </OverviewPanel>
      </div>
      <div className="grid2">
        <OverviewPanel title="Recent enquiries" subtitle="Most recently received enquiries" source="Firestore">
          {enquiries?.length > 0 ? enquiries.slice(0, 4).map(row => (
            <div key={row.id} className="feedrow">
              <div className="feedico teal"><Icon name={row.voiceClip ? "mic" : "mail"} /></div>
              <div className="feedbody"><strong>{reasons[row.reasonCode]}</strong><p>{row.organisation}</p><Link className="cell-control" to={enquiryLink(row.id)}>{row.id}</Link></div>
              <time>{receiptLabel.format(row.receivedAt.toDate())} SAST</time>
            </div>
          )) : <Empty title={error ? "Enquiries unavailable" : enquiries == null ? "Loading enquiries…" : "No enquiries found"} icon="inbox">Accepted enquiries for the selected period appear here.</Empty>}
          <Link className="btn link" to={talkToUsBase + "/enquiry-register"}>View full register <Icon name="arrow" /></Link>
        </OverviewPanel>
        <OverviewPanel title="Notification delivery" subtitle="Confirmed delivery / in-app availability · selected period" source="Firestore">
          {notificationChannels.map(([label, icon, count]) => (
            <Bar key={label} label={label} icon={icon} value={count == null ? "NAv" : `${formatNumber.format(count)} / ${formatNumber.format(count)}`} width={count > 0 ? 100 : 0} />
          ))}
          <div className="subtle">{alertError ? "In-app notifications are unavailable." : "In-app counts are for the signed-in recipient."}</div>
          <Link className="btn link" to={talkToUsBase + "/notification-delivery"}>Inspect delivery records <Icon name="arrow" /></Link>
        </OverviewPanel>
      </div>
    </div>
  );
}
