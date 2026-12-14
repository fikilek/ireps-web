import { useId } from "react";
import { Empty } from "./TalkToUsManagementParts";
import { formatNumber } from "./talkToUsReporting";

const blue = "#135bd8";
const teal = "#0f9f95";
const colours = [blue, teal, "#7c92c4", "#f97316", "#94a3b8"];

export function AnalyticsBars({ rows, colour = teal, total }) {
  if (rows.every(([, count]) => count === 0)) return <Empty title="No activity">There are no matching records in this period.</Empty>;
  const max = Math.max(total ?? Math.max(...rows.map(([, count]) => count ?? 0)), 1);
  return rows.map(([label, count]) => (
    <div className="barrow" key={label}>
      <span className="label">{label}</span>
      <b>{count == null ? "NAv" : formatNumber.format(count)}</b>
      <div className="track" aria-hidden="true">
        <div className="fill" style={{ background: colour, width: Math.min(100, 100 * (count ?? 0) / max) + "%" }} />
      </div>
    </div>
  ));
}

export function AnalyticsDonut({ rows }) {
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  if (!total) return <Empty title="No activity">No matching measurements.</Empty>;
  let previous = 0;
  const slices = [];
  for (const [index, [label, count]] of rows.entries()) {
    const share = 100 * count / total;
    slices.push({ label, count, start: previous, end: previous + share, share, colour: colours[index % colours.length] });
    previous += share;
  }
  const stops = slices.map(({ colour, start, end }) => `${colour} ${start}% ${end}%`).join(", ");
  return (
    <div className="donutwrap">
      <div className="donut" style={{ background: `conic-gradient(${stops})` }} role="img"
        aria-label={slices.map(({ label, count }) => `${label}: ${formatNumber.format(count)} sessions`).join(", ")}>
        <div className="donutcore"><b>{formatNumber.format(total)}</b><span>sessions</span></div>
      </div>
      <div className="donutlegend" aria-hidden="true">
        {slices.map(({ label, share, colour }) => (
          <div className="item" key={label}><span><i className="swatch" style={{ background: colour }} />{label}</span><b>{Math.round(share)}%</b></div>
        ))}
      </div>
    </div>
  );
}

const plot = { width: 650, height: 190, left: 43, right: 615, top: 14, bottom: 160 };

export function AnalyticsTrend({ series, group }) {
  const areaId = useId();
  if (!series) return <Empty title="Reporting unavailable">No processed GA4 report is available for this grouping.</Empty>;
  if (!series.length) return <Empty title="No measured activity">The report is available and contains zero matching sessions.</Empty>;

  const peak = Math.max(1, ...series.flatMap(({ users, pageViews }) => [users, pageViews]));
  const step = Math.max(1, 10 ** Math.floor(Math.log10(peak / 4)));
  const max = Math.ceil(peak / (step * 4)) * step * 4;
  const x = index => plot.left + (plot.right - plot.left) * (series.length === 1 ? .5 : index / (series.length - 1));
  const y = value => plot.bottom - (plot.bottom - plot.top) * value / max;
  const points = key => series.map((point, index) => `${x(index)},${y(point[key])}`).join(" ");
  const labelStep = Math.max(1, Math.ceil(series.length / 7));
  const summary = series.map(point => `${point.label}: ${point.users} users, ${point.pageViews} page views`).join("; ");
  return (
    <>
      <div className="legend">
        <span><i className="swatch" style={{ background: blue }} />Measured users</span>
        <span><i className="swatch" style={{ background: teal }} />Page views</span>
      </div>
      <svg className="plot" viewBox={`0 0 ${plot.width} ${plot.height}`} role="img" aria-label={`${group} grouped measured users and page views. ${summary}`}>
        <defs>
          <linearGradient id={areaId} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={teal} stopOpacity=".14" /><stop offset="1" stopColor={teal} stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map(index => {
          const value = max * index / 4;
          return <g key={value}>
            <line x1={plot.left} x2={plot.right} y1={y(value)} y2={y(value)} stroke="#e3eaf3" />
            <text x={plot.left - 8} y={y(value) + 4} textAnchor="end" fill="#64748b" fontSize="10">{Math.round(value)}</text>
          </g>;
        })}
        <polygon points={`${x(0)},${plot.bottom} ${points("pageViews")} ${x(series.length - 1)},${plot.bottom}`} fill={`url(#${areaId})`} />
        <polyline points={points("pageViews")} fill="none" stroke={teal} strokeWidth="2.6" strokeLinejoin="round" />
        <polyline points={points("users")} fill="none" stroke={blue} strokeWidth="2.6" strokeLinejoin="round" />
        {series.map((point, index) => <g key={point.label}>
          <circle cx={x(index)} cy={y(point.pageViews)} r="3" fill={teal}><title>{point.label}: {point.pageViews} page views</title></circle>
          <circle cx={x(index)} cy={y(point.users)} r="3" fill={blue}><title>{point.label}: {point.users} measured users</title></circle>
          {(series.length < 9 || index % labelStep === 0 || index === series.length - 1) &&
            <text x={x(index)} y={plot.height - 7} textAnchor="middle" fill="#64748b" fontSize={group === "week" ? 9 : 10}>{point.label}</text>}
        </g>)}
      </svg>
    </>
  );
}
