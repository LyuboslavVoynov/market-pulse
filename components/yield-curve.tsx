"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty, Panel } from "./desk-panels";

interface YieldCurvePoint {
  tenor: string;
  latest: number | null;
  prior: number | null;
}

const yieldFormat = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value: number) => `${yieldFormat.format(value)}%`;

export function YieldCurve({ points, observationLabel, priorLabel }: {
  points: YieldCurvePoint[];
  observationLabel: string;
  priorLabel: string;
}) {
  const [compare, setCompare] = useState(true);
  const hasLatest = points.some(point => point.latest !== null);
  const hasPrior = points.some(point => point.prior !== null);
  const showPrior = hasPrior && (compare || !hasLatest);

  return <Panel title="Treasury yield curve" meta="Yield (%)">
    {hasLatest || hasPrior ? <div className="panel-body">
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {hasLatest && <span className="legend-symbol">
          <i className="chart-swatch" aria-hidden="true" />
          {observationLabel}
        </span>}
        {hasLatest && hasPrior && <button className="tool-button" type="button" aria-pressed={showPrior}
          onClick={() => setCompare(value => !value)}>
          {showPrior ? "Hide prior curve" : "Show prior curve"}
        </button>}
        {showPrior && <span className="legend-symbol">
          <i aria-hidden="true" style={{ width: 12, borderTop: "2px dashed var(--teal)" }} />
          {priorLabel}
        </span>}
      </div>
      <ResponsiveContainer width="100%" height={252} minWidth={0}>
        <LineChart data={points} title="Treasury yields by maturity" accessibilityLayer
          margin={{ top: 10, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--stroke)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="tenor" tick={{ fill: "var(--muted)", fontSize: 11 }} minTickGap={12}
            axisLine={{ stroke: "var(--stroke)" }} tickLine={false} />
          <YAxis domain={["dataMin - 0.15", "dataMax + 0.15"]} width={50} tickCount={5}
            tickFormatter={percent} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip
            formatter={value => typeof value === "number" ? percent(value) : "Unavailable"}
            contentStyle={{ background: "var(--panel-head)", border: "1px solid var(--stroke)", borderRadius: 5 }}
            labelStyle={{ color: "var(--text)", fontWeight: 600 }}
          />
          {hasLatest && <Line type="linear" dataKey="latest" name={observationLabel} stroke="var(--blue)"
            strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />}
          {showPrior && <Line type="linear" dataKey="prior" name={priorLabel} stroke="var(--teal)"
            strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
      <details className="description">
        <summary>Yield values by maturity</summary>
        <div className="table-scroll" tabIndex={0} aria-label="Treasury yield values">
          <table>
            <thead><tr><th scope="col">Maturity</th>
              {hasLatest && <th className="numeric" scope="col">{observationLabel}</th>}
              {hasPrior && <th className="numeric" scope="col">{priorLabel}</th>}
            </tr></thead>
            <tbody>{points.map(point => <tr key={point.tenor}>
              <th className="ticker-symbol" scope="row">{point.tenor}</th>
              {hasLatest && <td className="numeric">{point.latest === null ? <span aria-label="Unavailable">—</span> : percent(point.latest)}</td>}
              {hasPrior && <td className="numeric">{point.prior === null ? <span aria-label="Unavailable">—</span> : percent(point.prior)}</td>}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div> : <Empty>No verified Treasury yields are available for these dates.</Empty>}
  </Panel>;
}
