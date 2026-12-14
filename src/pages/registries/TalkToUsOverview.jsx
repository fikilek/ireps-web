import { useState } from "react";
import { Link } from "react-router-dom";
import { db } from "../../firebase";
import { talkToUsBase } from "./talkToUsNavigation";
import { Icon, Metric, ManagementPanel, Empty, ReportingPeriod } from "./TalkToUsManagementParts";
import { inPeriod, periodBounds, receiptLabel, formatNumber, dateLabel } from "./talkToUsReporting";
import useTalkToUsDevOverview from "./useTalkToUsDevOverview";
import { AnalyticsTrend } from "./TalkToUsAnalyticsCharts";
import "./talkToUsWebsiteAnalytics.css";
import "./talkToUsOverview.css";

const websiteMetrics = [
  ["Website users", "users", "GA4 · distinct measured users", "users"],
  ["Sessions", "globe", "GA4 · measured website visits", "sessions"],
  ["Page views", "layers", "GA4 · includes repeat views", "pageViews"],
  ["TalkToUs visits", "eye", "GA4 · sessions with a door entry", "visits"],
];

const monitoredScreens = [
  ["/", "Website opening", "globe"],
  ["/revenue-protection", "Revenue Protection movie", "eye"],
  ["/hero-design", "Hero", "layers"],
  ["/talk-to-us", "Talk to Us", "eye"],
];

function Bar({ label, icon, value, width }) {
  return (
    <div className="barrow">
      <span className="label">{icon && <Icon name={icon} />} {label}</span><b>{value}</b>
      <div className="track" aria-hidden="true"><div className="fill" style={{ width: width + "%" }} /></div>
    </div>
  );
}

export default function TalkToUsOverview({ rows, error, alerts, alertError, reasons, enquiryLink, uid }) {
  const [period, setPeriod] = useState(7);
  const { start, end } = periodBounds(period);
  const report = useTalkToUsDevOverview(period, uid);
  const traffic = report?.daily?.map(({ date, users, pageViews }) => {
    const day = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6))));
    return { label: dateLabel.format(day), users, pageViews };
  });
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
    <div className="talk-to-us-overview talk-to-us-management">
      <header className="header">
        <div>
          <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
          <h1>TalkToUs Overview</h1>
          <p>A unified view of public website performance, saved enquiries and owner notifications.</p>
        </div>
      </header>
      <ReportingPeriod period={period} setPeriod={setPeriod} />
      <div className="notice"><Icon name="info" /><span>Website statistics use GA4 data from {db.app.options.projectId === "ireps2" ? "the iREPS Website Traffic DEV property" : "ireps.co.za"}. Recent activity may take time to appear. Enquiry data is supplied by Firestore.</span></div>
      <div className="metrics">
        {websiteMetrics.map(([label, icon, source, key]) => <Metric key={key} label={label} icon={icon} source={source} value={report?.[key]} />)}
        <Metric label="Accepted enquiries" icon="inbox" source="Firestore · full selected period" value={enquiries?.length} teal />
        <Metric label="Voice attachments" icon="mic" source="Firestore · part of enquiries" value={enquiries?.filter(row => row.voiceClip).length} teal />
      </div>
      <section aria-labelledby="overview-screen-views">
        <h2 className="screen-metrics-heading" id="overview-screen-views">Page views by screen</h2>
        <div className="metrics screen-metrics">
          {monitoredScreens.map(([path, label, icon]) =>
            <Metric key={path} label={label} icon={icon} source="GA4 · page views" value={report?.screens?.[path]} />)}
        </div>
      </section>
      <div className="grid2">
        <ManagementPanel title="Website traffic" subtitle="Measured users and page views by day" source="GA4">
          <div className="talk-to-us-analytics">
            <AnalyticsTrend series={traffic} group="day" />
          </div>
        </ManagementPanel>
        <ManagementPanel title="Enquiry reasons" subtitle="Accepted enquiries · complete selected period" source="Firestore">
          {error ? <Empty title="Enquiries unavailable">The enquiry register could not be loaded.</Empty> :
            enquiries == null ? <p role="status">Loading enquiries…</p> :
            enquiries.length === 0 ? <Empty title="No activity">There are no matching records in this period.</Empty> :
            counts.map(([label, count]) => <Bar key={label} label={label} value={formatNumber.format(count)} width={100 * count / maxCount} />)}
        </ManagementPanel>
      </div>
      <div className="grid2">
        <ManagementPanel title="Recent enquiries" subtitle="Most recently received enquiries" source="Firestore">
          {enquiries?.length > 0 ? enquiries.slice(0, 4).map(row => (
            <div key={row.id} className="feedrow">
              <div className="feedico teal"><Icon name={row.voiceClip ? "mic" : "mail"} /></div>
              <div className="feedbody"><strong>{reasons[row.reasonCode]}</strong><p>{row.organisation}</p><Link className="cell-control" to={enquiryLink(row.id)}>{row.id}</Link></div>
              <time>{receiptLabel.format(row.receivedAt.toDate())} SAST</time>
            </div>
          )) : <Empty title={error ? "Enquiries unavailable" : enquiries == null ? "Loading enquiries…" : "No enquiries found"} icon="inbox">Accepted enquiries for the selected period appear here.</Empty>}
          <Link className="btn link" to={talkToUsBase + "/enquiry-register"}>View full register <Icon name="arrow" /></Link>
        </ManagementPanel>
        <ManagementPanel title="Notification delivery" subtitle="Confirmed delivery / in-app availability · selected period" source="Firestore">
          {notificationChannels.map(([label, icon, count]) => (
            <Bar key={label} label={label} icon={icon} value={count == null ? "NAv" : `${formatNumber.format(count)} / ${formatNumber.format(count)}`} width={count > 0 ? 100 : 0} />
          ))}
          <div className="subtle">{alertError ? "In-app notifications are unavailable." : "In-app counts are for the signed-in recipient."}</div>
          <Link className="btn link" to={talkToUsBase + "/notification-delivery"}>Inspect delivery records <Icon name="arrow" /></Link>
        </ManagementPanel>
      </div>
    </div>
  );
}
