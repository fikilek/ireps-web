/* eslint-disable no-unused-vars -- JSX component tags are reported as unused by this project ESLint config. */
import { formatPct, KPI_SCOPES } from "../trnRegistryKpis.js";
import "./TrnRegistryKpis.css";

function formatCount(value) {
  return Number(value || 0).toLocaleString("en-ZA");
}

function KpiCard({
  title,
  code,
  value,
  pct,
  sub,
  tone = "",
  active = false,
  mini = false,
  onClick,
}) {
  const classes = [
    "trn-kpi-card",
    mini ? "trn-kpi-mini-card" : "",
    tone ? `tone-${tone}` : "",
    active ? "is-active" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={classes}
      aria-pressed={active}
      onClick={onClick}
    >
      <div className="trn-kpi-top">
        <span className="trn-kpi-title">{title}</span>
        {code ? <span className="trn-kpi-code">{code}</span> : null}
      </div>
      <div className="trn-kpi-value-row">
        <span className="trn-kpi-value">{formatCount(value)}</span>
        {pct !== undefined ? <span className="trn-kpi-pct">{pct}</span> : null}
      </div>
      {sub ? <div className="trn-kpi-sub">{sub}</div> : null}
    </button>
  );
}

export default function TrnRegistryKpis({
  kpis,
  workbaseName,
  scope,
  kpiFilter,
  showBreakdown,
  onToggleBreakdown,
  onSelectScope,
  onToggleFilter,
}) {
  const isFilterActive = (kind, value) =>
    Boolean(kpiFilter && kpiFilter.kind === kind && kpiFilter.value === value);

  const bStates = kpis.unsubmitted.states;
  const bParts = [bStates.CREATED, bStates.ISSUED, bStates.ACCEPTED];
  if (bStates.OTHER > 0) bParts.push(bStates.OTHER);

  const cAccess = kpis.submitted.access;
  const cUtility = kpis.submitted.utility;
  const dQa = kpis.access.qa;
  const dOrigin = kpis.access.origin;
  const naReasons = kpis.noAccess.reasons;

  const focusedSubScope =
    kpiFilter?.kind === "subScope"
      ? kpiFilter.value
      : kpiFilter?.kind === "qa" || kpiFilter?.kind === "origin"
        ? "D"
        : kpiFilter?.kind === "naReason"
          ? "E"
          : null;

  const showD = focusedSubScope !== "E";
  const showE = focusedSubScope !== "D";

  return (
    <section className="trn-kpi-shell" aria-label="TRN Registry KPIs">
      <div>
        <div className="trn-kpi-tier-header">
          <span className="trn-kpi-tier-title">Level 1 · Workbase Total</span>
          <div className="trn-kpi-tier-actions">
            <span className="trn-kpi-equation">
              A ({formatCount(kpis.total)}) = B ({formatCount(kpis.unsubmitted.count)}) + C (
              {formatCount(kpis.submitted.count)})
            </span>
            <button
              type="button"
              className="trn-kpi-toggle-btn"
              aria-expanded={showBreakdown}
              onClick={onToggleBreakdown}
            >
              {showBreakdown ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <div className="trn-kpi-tier1-row">
          <KpiCard
            title="All TRNs"
            code="A"
            value={kpis.total}
            pct="100%"
            sub={`Everything in ${workbaseName || "LM"}`}
            active={scope === KPI_SCOPES.ALL && !kpiFilter}
            onClick={() => onSelectScope(KPI_SCOPES.ALL)}
          />

          <div className="trn-kpi-op" aria-hidden="true">
            =
          </div>

          <KpiCard
            title="Unsubmitted TRNs"
            code="B"
            tone="amber"
            value={kpis.unsubmitted.count}
            pct={formatPct(kpis.unsubmitted.count, kpis.total)}
            sub="Created, Issued, Accepted"
            active={scope === KPI_SCOPES.UNSUBMITTED && !kpiFilter}
            onClick={() => onSelectScope(KPI_SCOPES.UNSUBMITTED)}
          />

          <div className="trn-kpi-op" aria-hidden="true">
            +
          </div>

          <KpiCard
            title="Submitted TRNs"
            code="C"
            value={kpis.submitted.count}
            pct={formatPct(kpis.submitted.count, kpis.total)}
            sub="Default Registry View"
            active={scope === KPI_SCOPES.SUBMITTED && !kpiFilter}
            onClick={() => onSelectScope(KPI_SCOPES.SUBMITTED)}
          />
        </div>
      </div>

      {showBreakdown && scope === KPI_SCOPES.UNSUBMITTED ? (
        <div className="trn-kpi-branch">
          <div className="trn-kpi-tier-header">
            <span className="trn-kpi-tier-title">Breakdown of B · Unsubmitted TRNs</span>
            <span className="trn-kpi-equation">
              B ({formatCount(kpis.unsubmitted.count)}) = {bParts.map(formatCount).join(" + ")}
            </span>
          </div>
          <div className="trn-kpi-mini-grid">
            <KpiCard
              mini
              tone="amber"
              title="Created"
              value={bStates.CREATED}
              pct={formatPct(bStates.CREATED, kpis.unsubmitted.count)}
              active={isFilterActive("unsubmittedState", "CREATED")}
              onClick={() =>
                onToggleFilter(KPI_SCOPES.UNSUBMITTED, {
                  kind: "unsubmittedState",
                  value: "CREATED",
                })
              }
            />
            <KpiCard
              mini
              tone="amber"
              title="Issued"
              value={bStates.ISSUED}
              pct={formatPct(bStates.ISSUED, kpis.unsubmitted.count)}
              active={isFilterActive("unsubmittedState", "ISSUED")}
              onClick={() =>
                onToggleFilter(KPI_SCOPES.UNSUBMITTED, {
                  kind: "unsubmittedState",
                  value: "ISSUED",
                })
              }
            />
            <KpiCard
              mini
              tone="amber"
              title="Accepted"
              value={bStates.ACCEPTED}
              pct={formatPct(bStates.ACCEPTED, kpis.unsubmitted.count)}
              active={isFilterActive("unsubmittedState", "ACCEPTED")}
              onClick={() =>
                onToggleFilter(KPI_SCOPES.UNSUBMITTED, {
                  kind: "unsubmittedState",
                  value: "ACCEPTED",
                })
              }
            />
            {bStates.OTHER > 0 ? (
              <KpiCard
                mini
                tone="red"
                title="Other / Audit"
                value={bStates.OTHER}
                pct={formatPct(bStates.OTHER, kpis.unsubmitted.count)}
                active={isFilterActive("unsubmittedState", "OTHER")}
                onClick={() =>
                  onToggleFilter(KPI_SCOPES.UNSUBMITTED, {
                    kind: "unsubmittedState",
                    value: "OTHER",
                  })
                }
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {showBreakdown && scope !== KPI_SCOPES.UNSUBMITTED ? (
        <div className="trn-kpi-branch">
          <div className="trn-kpi-grid-2">
            <div className="trn-kpi-group">
              <div className="trn-kpi-tier-header">
                <span className="trn-kpi-tier-title">Access Split</span>
                <span className="trn-kpi-equation">
                  C ({formatCount(kpis.submitted.count)}) = D ({formatCount(cAccess.D)}) + E (
                  {formatCount(cAccess.E)})
                  {cAccess.OTHER > 0 ? ` + ${formatCount(cAccess.OTHER)}` : ""}
                </span>
              </div>
              <div className="trn-kpi-mini-grid">
                <KpiCard
                  mini
                  tone="green"
                  title="Access"
                  code="D"
                  value={cAccess.D}
                  pct={formatPct(cAccess.D, kpis.submitted.count)}
                  active={isFilterActive("subScope", "D")}
                  onClick={() =>
                    onToggleFilter(KPI_SCOPES.SUBMITTED, {
                      kind: "subScope",
                      value: "D",
                    })
                  }
                />
                <KpiCard
                  mini
                  tone="orange"
                  title="No Access"
                  code="E"
                  value={cAccess.E}
                  pct={formatPct(cAccess.E, kpis.submitted.count)}
                  active={isFilterActive("subScope", "E")}
                  onClick={() =>
                    onToggleFilter(KPI_SCOPES.SUBMITTED, {
                      kind: "subScope",
                      value: "E",
                    })
                  }
                />
                {cAccess.OTHER > 0 ? (
                  <KpiCard
                    mini
                    title="Other / NAv"
                    value={cAccess.OTHER}
                    pct={formatPct(cAccess.OTHER, kpis.submitted.count)}
                    active={isFilterActive("subScope", "OTHER")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "subScope",
                        value: "OTHER",
                      })
                    }
                  />
                ) : null}
              </div>
            </div>

            <div className="trn-kpi-group">
              <div className="trn-kpi-tier-header">
                <span className="trn-kpi-tier-title">Utility Split (on C)</span>
                <span className="trn-kpi-equation">
                  C ({formatCount(kpis.submitted.count)}) = {formatCount(cUtility.ELECTRICITY)} +{" "}
                  {formatCount(cUtility.WATER)} + {formatCount(cUtility.UNKNOWN)}
                </span>
              </div>
              <div className="trn-kpi-mini-grid">
                <KpiCard
                  mini
                  title="Electricity"
                  value={cUtility.ELECTRICITY}
                  pct={formatPct(cUtility.ELECTRICITY, kpis.submitted.count)}
                  active={isFilterActive("utility", "ELECTRICITY")}
                  onClick={() =>
                    onToggleFilter(KPI_SCOPES.SUBMITTED, {
                      kind: "utility",
                      value: "ELECTRICITY",
                    })
                  }
                />
                <KpiCard
                  mini
                  tone="teal"
                  title="Water"
                  value={cUtility.WATER}
                  pct={formatPct(cUtility.WATER, kpis.submitted.count)}
                  active={isFilterActive("utility", "WATER")}
                  onClick={() =>
                    onToggleFilter(KPI_SCOPES.SUBMITTED, {
                      kind: "utility",
                      value: "WATER",
                    })
                  }
                />
                <KpiCard
                  mini
                  title="Unknown / NAv"
                  value={cUtility.UNKNOWN}
                  pct={formatPct(cUtility.UNKNOWN, kpis.submitted.count)}
                  active={isFilterActive("utility", "UNKNOWN")}
                  onClick={() =>
                    onToggleFilter(KPI_SCOPES.SUBMITTED, {
                      kind: "utility",
                      value: "UNKNOWN",
                    })
                  }
                />
              </div>
            </div>
          </div>

          {showD ? (
            <div className="trn-kpi-grid-2">
              <div className="trn-kpi-group">
                <div className="trn-kpi-tier-header">
                  <span className="trn-kpi-tier-title">D · QA Status</span>
                  <span className="trn-kpi-equation">
                    D ({formatCount(kpis.access.count)}) = {formatCount(dQa.COMPLETED)} +{" "}
                    {formatCount(dQa["QA PASS"])} + {formatCount(dQa["QA FAIL"])}
                    {dQa.OTHER > 0 ? ` + ${formatCount(dQa.OTHER)}` : ""}
                  </span>
                </div>
                <div className="trn-kpi-mini-grid">
                  <KpiCard
                    mini
                    tone="amber"
                    title="QA Pending"
                    value={dQa.COMPLETED}
                    pct={formatPct(dQa.COMPLETED, kpis.access.count)}
                    active={isFilterActive("qa", "COMPLETED")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "qa",
                        value: "COMPLETED",
                      })
                    }
                  />
                  <KpiCard
                    mini
                    tone="green"
                    title="QA Pass"
                    value={dQa["QA PASS"]}
                    pct={formatPct(dQa["QA PASS"], kpis.access.count)}
                    active={isFilterActive("qa", "QA PASS")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "qa",
                        value: "QA PASS",
                      })
                    }
                  />
                  <KpiCard
                    mini
                    tone="red"
                    title="QA Fail"
                    value={dQa["QA FAIL"]}
                    pct={formatPct(dQa["QA FAIL"], kpis.access.count)}
                    active={isFilterActive("qa", "QA FAIL")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "qa",
                        value: "QA FAIL",
                      })
                    }
                  />
                  {dQa.OTHER > 0 ? (
                    <KpiCard
                      mini
                      title="Other"
                      value={dQa.OTHER}
                      pct={formatPct(dQa.OTHER, kpis.access.count)}
                      active={isFilterActive("qa", "OTHER")}
                      onClick={() =>
                        onToggleFilter(KPI_SCOPES.SUBMITTED, {
                          kind: "qa",
                          value: "OTHER",
                        })
                      }
                    />
                  ) : null}
                </div>
              </div>

              <div className="trn-kpi-group">
                <div className="trn-kpi-tier-header">
                  <span className="trn-kpi-tier-title">D · Origin</span>
                  <span className="trn-kpi-equation">
                    D ({formatCount(kpis.access.count)}) = {formatCount(dOrigin.BGO)} +{" "}
                    {formatCount(dOrigin.ITO)} + {formatCount(dOrigin.FIELD)}
                    {dOrigin.OTHER > 0 ? ` + ${formatCount(dOrigin.OTHER)}` : ""}
                  </span>
                </div>
                <div className="trn-kpi-mini-grid">
                  <KpiCard
                    mini
                    title="BGO"
                    value={dOrigin.BGO}
                    pct={formatPct(dOrigin.BGO, kpis.access.count)}
                    active={isFilterActive("origin", "BGO")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "origin",
                        value: "BGO",
                      })
                    }
                  />
                  <KpiCard
                    mini
                    title="ITO"
                    value={dOrigin.ITO}
                    pct={formatPct(dOrigin.ITO, kpis.access.count)}
                    active={isFilterActive("origin", "ITO")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "origin",
                        value: "ITO",
                      })
                    }
                  />
                  <KpiCard
                    mini
                    title="Field"
                    value={dOrigin.FIELD}
                    pct={formatPct(dOrigin.FIELD, kpis.access.count)}
                    active={isFilterActive("origin", "FIELD")}
                    onClick={() =>
                      onToggleFilter(KPI_SCOPES.SUBMITTED, {
                        kind: "origin",
                        value: "FIELD",
                      })
                    }
                  />
                  {dOrigin.OTHER > 0 ? (
                    <KpiCard
                      mini
                      title="NAv"
                      value={dOrigin.OTHER}
                      pct={formatPct(dOrigin.OTHER, kpis.access.count)}
                      active={isFilterActive("origin", "OTHER")}
                      onClick={() =>
                        onToggleFilter(KPI_SCOPES.SUBMITTED, {
                          kind: "origin",
                          value: "OTHER",
                        })
                      }
                    />
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {showE ? (
            <div className="trn-kpi-group">
              <div className="trn-kpi-tier-header">
                <span className="trn-kpi-tier-title">E · No Access Reasons</span>
                <span className="trn-kpi-equation">
                  E ({formatCount(kpis.noAccess.count)}) ={" "}
                  {naReasons.length > 0
                    ? naReasons.map((item) => formatCount(item.count)).join(" + ")
                    : "0"}
                </span>
              </div>
              {naReasons.length > 0 ? (
                <div className="trn-kpi-reason-grid">
                  {naReasons.map((reason) => {
                    const active = isFilterActive("naReason", reason.key);
                    return (
                      <button
                        key={reason.key}
                        type="button"
                        className={`trn-kpi-reason-chip${active ? " is-active" : ""}`}
                        aria-pressed={active}
                        onClick={() =>
                          onToggleFilter(KPI_SCOPES.SUBMITTED, {
                            kind: "naReason",
                            value: reason.key,
                            groupedKeys: reason.groupedKeys,
                          })
                        }
                      >
                        <span>{reason.label}</span>
                        <span className="trn-kpi-reason-count">{formatCount(reason.count)}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="trn-kpi-sub">No No-Access rows in this workbase.</div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
