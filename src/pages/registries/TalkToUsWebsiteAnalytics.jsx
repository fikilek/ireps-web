import { useState } from "react";
import { Empty, Icon, ManagementPanel, Metric, ReportingPeriod } from "./TalkToUsManagementParts";
import { AnalyticsBars, AnalyticsDonut, AnalyticsTrend } from "./TalkToUsAnalyticsCharts";
import "./talkToUsWebsiteAnalytics.css";

const metrics = [
  ["Website users", "users", "GA4 · deduplicated users", "users"],
  ["Sessions", "globe", "GA4 · processed sessions", "sessions"],
  ["Page views", "layers", "GA4 · includes repeat views", "pageViews"],
  ["TalkToUs sessions", "eye", "GA4 · page visited", "talkToUsSessions"],
  ["Form opened", "inbox", "GA4 · sessions", "formOpened", true],
  ["Tracked accepted submissions", "check", "GA4 · confirmed sessions", "accepted", true],
];

function percent(part, whole) {
  return part != null && whole > 0 ? (100 * part / whole).toFixed(1) + "%" : "NAv";
}

function AnalyticsReport({ report, group, setGroup }) {
  const { totals, traffic, pages, sources, devices, milestones, journey, invitations, engagement } = report;
  return (
    <>
      <div className="metrics">
        {metrics.map(([label, icon, source, key, teal]) =>
          <Metric key={key} label={label} icon={icon} source={source} value={totals[key]} teal={teal} />)}
      </div>
      <div className="grid2">
        <ManagementPanel title="Website traffic trend" subtitle="Measured users and page views by reporting interval" source="GA4">
          <div className="chart-controls">
            <label htmlFor="analytics-group-by">Group by</label>
            <select id="analytics-group-by" value={group} onChange={event => setGroup(event.target.value)}>
              <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option>
            </select>
          </div>
          <AnalyticsTrend series={traffic[group]} group={group} />
          <div className="subtle">Users are deduplicated inside each bucket. Bucket user counts are not additive.</div>
        </ManagementPanel>
        <ManagementPanel title="Most viewed pages" subtitle="Page views across the full measured selection" source="GA4">
          <AnalyticsBars colour="#135bd8" rows={[...pages].sort((a, b) => b[1] - a[1])} />
        </ManagementPanel>
      </div>
      <div className="grid2 equal">
        <ManagementPanel title="Traffic sources" subtitle="Measured sessions by acquisition source" source="GA4"><AnalyticsDonut rows={sources} /></ManagementPanel>
        <ManagementPanel title="Devices" subtitle="Measured sessions by device category" source="GA4"><AnalyticsDonut rows={devices} /></ManagementPanel>
      </div>
      <div className="grid2 equal">
        <ManagementPanel title="Reception movie engagement" subtitle="Sessions reaching each playback milestone" source="GA4">
          <AnalyticsBars colour="#135bd8" total={totals.talkToUsSessions} rows={[
            ["TalkToUs page visited", totals.talkToUsSessions],
            ["Door opening reached", milestones.door],
            ["City view reached", milestones.city],
            ["Storyline completed", milestones.completed],
          ]} />
          <div className="subtle">A replayed sequence is not a new person. Playback is not proof that someone watched or listened.</div>
        </ManagementPanel>
        <ManagementPanel title="Enquiry submission journey" subtitle="Same-session measured cohort" source="GA4">
          <AnalyticsBars total={journey.visits} rows={[
            ["TalkToUs sessions", journey.visits], ["Form opened", journey.opened], ["Form started", journey.started],
            ["Confirmed submission measured", journey.accepted],
          ]} />
          <div className="progress-meta"><span>Completion · submitted / opened</span><b>{percent(journey.accepted, journey.opened)}</b></div>
          <div className="progress-meta"><span>Opening rate · opened / TalkToUs sessions</span><b>{percent(journey.opened, journey.visits)}</b></div>
          <div className="subtle">All text and voice combinations are permitted. Form access does not depend on finishing the movie.</div>
        </ManagementPanel>
      </div>
      <div className="grid2 equal">
        <ManagementPanel title="Form button usage" subtitle="Sessions attributed to the first form-opening invitation" source="GA4">
          <AnalyticsBars colour="#135bd8" rows={invitations} />
        </ManagementPanel>
        <ManagementPanel title="Voice and social engagement" subtitle="Measured interaction sessions" source="GA4">
          <AnalyticsBars rows={[
            ["Voice action selected", engagement.voiceSelected], ["Recording completed", engagement.recorded],
            ["Accepted submission with voice", engagement.acceptedWithVoice], ...engagement.social,
          ]} />
          <div className="subtle">Voice completions are included in accepted submissions, not added as extra enquiries.</div>
        </ManagementPanel>
      </div>
      <div className="subtle">Website metrics are measured by GA4. This view contains aggregate measurements only.</div>
    </>
  );
}

// Reports contain display-ready aggregates for each SAST period. In particular,
// traffic buckets carry separately deduplicated user counts for each grouping.
export default function TalkToUsWebsiteAnalytics({ reports }) {
  const [period, setPeriod] = useState(7);
  const [group, setGroup] = useState("day");
  const report = reports?.[period];
  const unavailable = "GA4 reporting is unavailable for the selected period.";
  const notice = report?.coverage ?? (report ? "GA4 · Processed website measurements." : unavailable);

  return (
    <div className="talk-to-us-management talk-to-us-analytics">
      <header className="header"><div>
        <div className="eyebrow">PRIVATE MANAGEMENT · WEBSITE INTELLIGENCE</div>
        <h1>Website Analytics</h1>
        <p>Understand how visitors discover iREPS and engage with the website and TalkToUs experience.</p>
      </div></header>
      <ReportingPeriod period={period} setPeriod={setPeriod} />
      <div className="notice" role="status"><Icon name="info" /><span>{notice}</span></div>
      {report ? <AnalyticsReport report={report} group={group} setGroup={setGroup} /> :
        <ManagementPanel title="GA4 report" subtitle="Website analytics · selected reporting period" source="GA4">
          <Empty title="Reporting unavailable">{unavailable}</Empty>
          {reports?.[7] && <button className="btn" type="button" onClick={() => setPeriod(7)}>View last 7 days</button>}
        </ManagementPanel>}
    </div>
  );
}
