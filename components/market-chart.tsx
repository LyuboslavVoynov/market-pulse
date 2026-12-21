"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { ColorType, createChart, LineSeries, type BusinessDay } from "lightweight-charts";
import type { ChartLine } from "@/lib/dashboard/model";
import { useDesk } from "./trading-shell";

export function MarketChart({
  title, measurement, lines, empty, footer,
}: { title: string; measurement: string; lines: ChartLine[]; empty: string; footer?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { theme } = useDesk();
  const hasData = lines.some(line => line.points.length > 0);

  useEffect(() => {
    const chartNode = host.current;
    if (!chartNode || !hasData) return;
    const css = getComputedStyle(chartNode);
    const palette = (name: string, fallback: string) => css.getPropertyValue(`--${name}`).trim() || fallback;
    const chart = createChart(chartNode, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: palette("panel", "#304358") },
        textColor: palette("muted", "#b7c8da"),
        fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11,
        attributionLogo: true,
      },
      grid: { vertLines: { color: theme === "light" ? "#d8e2ed" : "#425a73" }, horzLines: { color: theme === "light" ? "#d8e2ed" : "#425a73" } },
      rightPriceScale: { borderColor: palette("stroke", "#536981") },
      timeScale: { borderColor: palette("stroke", "#536981"), rightOffset: 1 },
    });
    for (const line of lines) {
      if (!line.points.length) continue;
      const series = chart.addSeries(LineSeries, {
        color: palette(line.color, "#9cd2ff"), lineWidth: 2, priceLineVisible: false,
      });
      series.setData([...line.points].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, value }) => {
        const [year, month, day] = date.slice(0, 10).split("-").map(Number);
        return { time: { year, month, day } satisfies BusinessDay, value };
      }));
    }
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [lines, hasData, theme]);

  useEffect(() => {
    if (!expanded) return;
    const handleEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [expanded]);

  return (
    <section className={`panel chart${expanded ? " fs" : ""}`} aria-label={title}>
      <div className="panel-head"><h2>{title}</h2><div className="chart-tools">
        <span className="panel-meta">{measurement}</span>
        {hasData && <button className="expand" type="button" aria-label={expanded ? "Restore chart" : "Expand chart"} aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>}
      </div></div>
      {hasData ? <div className="chart-body">
        <div className="chart-legend">{lines.filter(line => line.points.length).map(line => <span key={line.name} className="legend-symbol">
          <i className="chart-swatch" style={{ background: `var(--${line.color})` }} aria-hidden="true" />
          {line.name}<b className="legend-val">{line.points.at(-1)?.value.toLocaleString("en-GB", { maximumFractionDigits: 2 })}</b>
        </span>)}</div>
        <div ref={host} className="chart-host" role="img" aria-label={`${title}. ${measurement}. Use chart pointer controls to inspect observations.`} />
      </div> : <div className="empty-state"><strong>Chart unavailable</strong><p>{empty}</p></div>}
      {footer}
    </section>
  );
}
