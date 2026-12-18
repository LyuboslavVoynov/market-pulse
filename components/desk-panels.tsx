import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import type { DashboardRisk, Metric, ResultTable } from "@/lib/dashboard/model";

export function Panel({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2>{meta && <span className="panel-meta">{meta}</span>}</div>{children}</section>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

export function formatNumber(value: number, digits?: number) {
  return value.toLocaleString("en-GB", { maximumFractionDigits: digits ?? 2, minimumFractionDigits: digits ?? 0 });
}

function MetricValue({ metric }: { metric: Metric }) {
  if (metric.value === null) return <span aria-label="Unavailable">—</span>;
  const unit = metric.format === "price" ? "" : metric.unit;
  return <>{formatNumber(metric.value, metric.format || unit === "%" ? 2 : undefined)}{unit === "%" ? "%" : unit ? <small className="unit"> {unit}</small> : null}</>;
}

export function Change({ metric }: { metric: Metric }) {
  if (metric.change === null) return <span aria-label="Unavailable">—</span>;
  const up = metric.change > 0;
  const color = metric.change === 0 ? "" : (up !== Boolean(metric.risingIsAdverse) ? "up" : "down");
  const sign = metric.change === 0 ? "" : up ? "+" : "−";
  const unit = metric.format === "percent" ? " bp" : metric.unit === "%" ? "%" : metric.unit ? ` ${metric.unit}` : "";
  return <span className={`change ${color}`}>{sign}{formatNumber(Math.abs(metric.change), metric.format === "price" ? 2 : undefined)}{unit}</span>;
}

export function MetricStrip({ metrics }: { metrics: Metric[] }) {
  if (!metrics.length) return null;
  return <section className="tickers" aria-label="Market snapshot">{metrics.map(metric => (
    <div key={metric.symbol} className="ticker" title={metricTitle(metric)}>
      <div className="tile-top"><b>{metric.symbol}</b><span className="cadence">{metric.freshness}</span></div>
      <div className="tile-read"><span><MetricValue metric={metric} /></span><Change metric={metric} /></div>
    </div>
  ))}</section>;
}

function metricTitle(metric: Metric) {
  return [metric.name, metric.provider, metric.asOf && `Observation ${metric.asOf}`, metric.refreshedAt && `Retrieved ${metric.refreshedAt}`].filter(Boolean).join(" · ");
}

export function MetricTable({ title, meta, metrics, empty, showSymbol = false }: {
  title: string; meta?: string; metrics: Metric[]; empty: string; showSymbol?: boolean;
}) {
  return <Panel title={title} meta={meta}>{metrics.length ? <div className="table-scroll" tabIndex={0} aria-label={title}>
    <table>
      <thead><tr>{showSymbol && <th scope="col">Symbol</th>}<th scope="col">Indicator</th><th scope="col" className="numeric">Latest</th><th scope="col" className="numeric">Change</th><th scope="col">Freshness</th></tr></thead>
      <tbody>{metrics.map(metric => <tr key={metric.symbol} title={metricTitle(metric)}>
        {showSymbol && <th scope="row" className="ticker-symbol">{metric.symbol}</th>}
        <td>{metric.name}</td><td className="numeric"><MetricValue metric={metric} /></td>
        <td className="numeric"><Change metric={metric} /></td>
        <td><span className={`table-cadence${metric.value === null ? " missing" : ""}`}>{metric.freshness}</span></td>
      </tr>)}</tbody>
    </table>
  </div> : <Empty>{empty}</Empty>}</Panel>;
}

export function RiskPanel({ risk }: { risk: DashboardRisk }) {
  const bars = Array.from({ length: 20 }, (_, index) => index);
  return <Panel title="Market risk score" meta="Model-derived">
    <div className="risk-content">
      <div className="risk-main">
        <span><b className="risk-number">{risk.score ?? "—"}</b><span className="risk-base">/ 100</span></span>
        <span className="risk-label">{risk.regime}</span>
        {typeof risk.change === "number" && <span className="risk-change">{risk.change > 0 ? "+" : ""}{risk.change} pts</span>}
      </div>
      <div className="risk-ruler-area" aria-hidden="true">
        <div className="risk-ruler">{bars.map(index => <span key={index} style={risk.score === null || index >= Math.round(risk.score / 5) ? { background: "var(--stroke)" } : undefined} />)}</div>
        <div className="risk-ends"><span>Lower pressure</span><span>Higher pressure</span></div>
      </div>
      {risk.components.map(component => <div key={component.label} className="risk-row" title={`${component.weight}% target weight`}>
        <span>{component.label}</span><span className="risk-meter" aria-hidden="true"><i style={{ width: `${component.score ?? 0}%`, background: (component.score ?? 0) > 60 ? "var(--warning)" : "var(--teal)" }} /></span>
        <b className="risk-num">{component.score ?? "—"}</b>
      </div>)}
    </div>
    <p className="risk-foot"><span>Data coverage <b>{formatNumber(risk.coverage)}%</b></span><span>Confidence <b>{risk.confidence}</b></span></p>
  </Panel>;
}

export function NumericTable({ data }: { data: ResultTable }) {
  return <Panel title={data.title}>{data.description && <p className="panel-body description">{data.description}</p>}
    {data.rows.length ? <div className="table-scroll" aria-label={data.title} tabIndex={0}><table>
      <thead><tr>{data.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{data.rows.map((row, index) => <tr key={index}>{row.map((cell, position) => (
        <td key={position}>{typeof cell === "number" ? formatNumber(cell) : cell ?? "—"}</td>
      ))}</tr>)}</tbody>
    </table></div> : <Empty>No qualifying observations for this view.</Empty>}
  </Panel>;
}

export function SignalList({ signals, title = "Market signals" }: {
  signals: { title: string; detail: string; severity: string }[]; title?: string;
}) {
  return <Panel title={title}>{signals.length ? <ul className="signal-list">{signals.map(signal => (
    <li key={signal.title}><AlertTriangle size={14} className="signal-icon" /><div>
      <strong>{signal.title}</strong><p>{signal.detail}</p><span className="table-cadence">{signal.severity}</span>
    </div></li>
  ))}</ul> : <Empty>No qualifying signals in the available observations.</Empty>}</Panel>;
}
