import { dateLabel, yearLabel, formatNumber, periodBounds } from "./talkToUsReporting";

export function Icon({ name }) {
  const icons = {
    inbox: <><path d="M4 4h16l2 12v4H2v-4z" /><path d="M2 16h6l2 3h4l2-3h6" /></>,
    activity: <path d="M2 12h5l3-8 4 16 3-8h5" />,
    db: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0" /></>,
    check: <path d="m5 12 4 4 10-10" />,
    chart: <path d="M3 3v18h18M7 17v-5m5 5V7m5 10v-9" />,
    bell: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 10h18c0-3-3-3-3-10m-8 13h4" />,
    globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5" /></>,
    layers: <path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    mic: <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 7 9-7" /></>,
    chat: <path d="M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.8-5A9 9 0 1 1 21 11Z" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9h.01" /></>,
  };
  return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>;
}

export function Metric({ label, icon, source, value, teal = false }) {
  return (
    <div className="metric" data-metric={label}>
      <div className="row"><span className="mini">{label}</span><span className={teal ? "tileico teal" : "tileico"}><Icon name={icon} /></span></div>
      <strong>{value == null ? "NAv" : formatNumber.format(value)}</strong>
      <div className="foot">{source}</div>
    </div>
  );
}

export function ManagementPanel({ title, subtitle, source, children }) {
  return (
    <section className="panel">
      <div className="paneltop"><div><h2>{title}</h2><p>{subtitle}</p></div>{source && <span className="source">{source}</span>}</div>
      {children}
    </section>
  );
}

export function Empty({ title, children, icon = "chart" }) {
  return <div className="empty"><Icon name={icon} /><strong>{title}</strong><p>{children}</p></div>;
}

export function ReportingPeriod({ period, setPeriod }) {
  const { start, today } = periodBounds(period);
  return (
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
  );
}
