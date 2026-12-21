"use client";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { investorBrief, smartMoney } from "@/lib/dashboard/brief";
import { nextRelease, releaseTime } from "@/lib/dashboard/release-time";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { getPulse } from "@/lib/dashboard/pulse";
import type { ChartLine, MarketSummaryData, Metric } from "@/lib/dashboard/model";
import { sectorSymbols } from "@/lib/dashboard/navigation";
import styles from "./snapshot.module.css";

const equity = ["SPY", "QQQ", "DIA", "IWM", "RSP", "SMH", "EFA"];
const assets = ["TLT", "LQD", "HYG", "GLD", "USO", "UUP"];
const names: Record<string, string> = {
  DIA: "Dow 30", EFA: "Developed ex-US", GLD: "Gold", USO: "Oil futures", UUP: "US dollar",
  RSP: "S&P equal weight", TLT: "20+ yr Treasury", LQD: "IG bonds", HYG: "High yield",
};
const number = new Intl.NumberFormat("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const date = new Intl.DateTimeFormat("en-GB", {day: "2-digit", month: "short", timeZone: "America/New_York"});
const time = new Intl.DateTimeFormat("en-GB", {hour: "2-digit", minute: "2-digit", timeZone: "America/New_York"});

function Change({ value, unit }: { value: number | null; unit: string }) {
  if (value === null) return <>—</>;
  const rounded = Number(value.toFixed(2));
  return <span className={rounded > 0 ? styles.up : rounded < 0 ? styles.down : undefined}>
    {rounded > 0 ? "+" : ""}{number.format(rounded)}{unit}
  </span>;
}

function Quotes({ title, rows }: { title: string; rows: Metric[] }) {
  return <section><h2>{title}<small>ETF · USD</small></h2>
    <table><thead><tr><th>Instrument</th><th>Last</th><th>vs close</th><th>ET</th></tr></thead>
      <tbody>{rows.map(row => {
        const stamp = row.asOf && new Date(row.asOf);
        const stale = row.freshness.toLowerCase() === "stale";
        return <tr key={row.symbol}>
          <td><b>{row.symbol}</b> {names[row.symbol] ?? row.name}</td>
          <td>{row.value === null ? "—" : number.format(row.value)}</td>
          <td><Change value={row.change} unit="%" /></td>
          <td title={[row.provider, row.asOf, row.freshness].join(" · ")}>{stamp ? stale ? date.format(stamp) + "*" : time.format(stamp) : "—"}</td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}

function Series({ title, source, rows }: { title: string; source: string; rows: {line: ChartLine; unit: string}[] }) {
  return <section><h2>{title}<small>{source}</small></h2>
    <table><thead><tr><th>Indicator</th><th>Latest</th><th>Δ prior</th><th>As of</th></tr></thead>
      <tbody>{rows.map(({line, unit}) => {
        const last = line.points.at(-1);
        const prior = line.points.at(-2);
        const change = last && prior ? (last.value - prior.value) * (unit === "%" ? 100 : 1) : null;
        return <tr key={line.name}><td>{line.name}</td>
          <td>{last ? number.format(last.value) + unit : "—"}</td>
          <td><Change value={change} unit={unit === "%" ? " bp" : unit === "% OI" ? " pp" : unit} /></td>
          <td>{last ? date.format(new Date(last.date + "T12:00:00Z")) : "—"}</td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}

type Session = { authenticated: boolean; demo: boolean };

export function MarketSummary(props: Session) {
  const [client] = useState(() => new QueryClient({defaultOptions: {queries: {
    retry: false,
    staleTime: 300_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  }}}));
  return <QueryClientProvider client={client}><Snapshot {...props} /></QueryClientProvider>;
}

function subscribeVisibility(update: () => void) {
  document.addEventListener("visibilitychange", update);
  return () => document.removeEventListener("visibilitychange", update);
}

async function requestJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("Update failed. Refresh to retry.");
  return response.json();
}

function Snapshot({ authenticated, demo }: Session) {
  const enabled = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible", () => false);
  const pulse = useQuery({
    enabled,
    queryKey: ["pulse"],
    queryFn: ({ signal }) => requestJson<Awaited<ReturnType<typeof getPulse>>>("/api/market/pulse", signal),
  });
  const index = pulse.data?.index;
  const calendar = pulse.data?.calendar;
  const stories = pulse.data?.stories ?? [];
  const query = useQuery({
    queryKey: ["market-summary", 31],
    enabled,
    queryFn: ({ signal }) => requestJson<MarketSummaryData>("/api/market/summary?days=31", signal),
  });
  const data = query.data;
  const regime = query.isError ? null : data?.regime;
  const brief = investorBrief(regime);
  const managers = data && smartMoney(data.positioning);
  const shortDate = (day:string) => date.format(Date.parse(day+"T12:00Z"));
  const drivers = regime?.factors.filter(f => f.vote !== 0).sort((a,b) => (b.vote-a.vote)*regime.score);
  const explanation = regime && drivers?.length
    ? (regime.label === "Neutral" && drivers.length > 1
      ? [drivers.find(f => f.vote > 0), drivers.find(f => f.vote < 0)].filter(Boolean)
      : drivers.slice(0,2)).map(f => f?.reason).join(" · ")
    : "Little change";
  const quotes = new Map(data?.instruments.map(row => [row.symbol, row]));
  const select = (symbols: readonly string[]) => symbols.flatMap(symbol => quotes.get(symbol) ?? []);
  const sectors = select(sectorSymbols).sort((a,b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
  const advancing = sectors.filter(row => row.change !== null && row.change > 0).length;
  const covered = sectors.filter(row => row.change !== null).length;
  const providers = [...new Set(data?.instruments.map(row => row.provider).filter(Boolean))];
  return <main id="main" className={styles.board}>
    <header><h1>MarketPulse</h1>
      {regime ? <details className={styles.regime}>
        <summary>
          <b className={regime.label === "Risk On" ? styles.up : regime.label === "Risk Off" ? styles.down : undefined}>{regime.label}</b>
          <span>{explanation}</span> · Why?
        </summary>
        <div>
          <strong>Market regime · {regime.label} · {regime.score > 0 ? "+" : ""}{regime.score}</strong>
          <p>5 sessions · {regime.start} → {regime.date} · {regime.factors.length}/4 inputs</p>
          {regime.factors.map(f => <div key={f.name} className={styles.factor}>
            <span>{f.name}</span><span>{f.move}</span><span>{f.reason}</span>
            <b className={f.vote > 0 ? styles.up : f.vote < 0 ? styles.down : undefined}>{f.vote > 0 ? "+1" : f.vote}</b>
          </div>)}
          <p>Risk On at +2 or higher, Risk Off at −2 or lower. Otherwise Neutral.</p>
          <p>Each signal contributes one point in either direction. Minimum moves are 0.5% for SPY, 0.25 pp for equal-weight outperformance or underperformance, 5 bp for high-yield spreads and 1 point for VIX. Smaller moves count as zero.</p>
          <p>Rising SPY, stronger equal weight, narrower spreads and lower VIX favour Risk On. Missing inputs are excluded. This describes recent conditions, not a forecast.</p>
        </div>
      </details> : data && <span>Regime unavailable · need 3 recent matched inputs</span>}
      {demo && <span>Demo · sample data</span>}
      {authenticated && <form action="/auth/sign-out" method="post"><button>Sign out</button></form>}
      <span>{query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "Loading…"}</span>
      <button type="button" onClick={() => { query.refetch(); pulse.refetch(); }} disabled={query.isFetching || pulse.isFetching}>{query.isFetching || pulse.isFetching ? "Updating…" : "Refresh"}</button>
    </header>
    {query.isError && <p role="alert">{query.error.message}</p>}
    {managers && !query.isError && <section className={styles.brief} aria-label="Investor summary">
      <div data-tone={brief.tone} title="Extra yield on high-yield US corporate bonds over Treasuries. A five-session change of at least 5 basis points (0.05 percentage points) sets the signal.">
        <b>Credit <i>{brief.tone}</i>{regime && <small>{shortDate(regime.start)} → {shortDate(regime.date)}</small>}</b>
        <strong>{brief.market}</strong>
        <span>{brief.meaning}</span>
        {regime?.spread != null && <span>{brief.tone === "Bullish" ? "Risk premium falling" : brief.tone === "Bearish" ? "Risk premium rising" : "Risk premium steady"} · 5 sessions</span>}
      </div>
      <div data-tone={managers.tone} title={managers.start && "Asset managers’ net S&P futures position as a share of open contracts, "+managers.start+" to "+managers.date+". CFTC reports positions, not motives."}>
        <b>Smart money <i>{managers.tone}</i><small>{managers.start && shortDate(managers.start)+" → "+shortDate(managers.date)}</small></b>
        <strong>{managers.headline} {managers.move}</strong>
        <span>Managers’ net share of S&P futures</span>
        <span>{managers.detail}</span>
      </div>
      {data?.liquidity && <div data-tone={data.liquidity.tone} title="Weekly proxy for available cash, not stock inflows. Fed assets minus Treasury cash and overnight reverse repos. Changes of at least 0.5% set the colour.">
        <b>Liquidity <i>{data.liquidity.tone}</i><small>{data.liquidity.start && data.liquidity.date && shortDate(data.liquidity.start)+" → "+shortDate(data.liquidity.date)}</small></b>
        <strong>{data.liquidity.value}</strong>
        {data.liquidity.comparison && <span>{data.liquidity.comparison}</span>}<span>{data.liquidity.meaning}</span>
      </div>}
      {data?.volatilitySignal && <div data-tone={data.volatilitySignal.tone} title="VIX compared with three-month VIX. Within 5% is neutral. This compares expected swings, not price direction.">
        <b>Volatility <i>{data.volatilitySignal.tone}</i><small>{data.volatilitySignal.date && shortDate(data.volatilitySignal.date)}</small></b>
        <strong>{data.volatilitySignal.value}</strong>
        {data.volatilitySignal.comparison && <span>{data.volatilitySignal.comparison}</span>}<span>{data.volatilitySignal.meaning}</span>
      </div>}
      <div className={styles.watch}><b>Watch for</b><strong>{brief.watch}</strong><span>{brief.why}</span></div>
    </section>}
    <div className={styles.lead}>
      <section><h2>Fear &amp; Greed <small>US equities</small></h2>
        {index ? <a className={styles.gauge} href="https://feargreedflow.com/data" target="_blank" rel="noreferrer">
          <div><strong>{index.score}</strong> / 100 · {index.score < 25 ? "Extreme fear" : index.score < 45 ? "Fear" : index.score <= 55 ? "Neutral" : index.score <= 75 ? "Greed" : "Extreme greed"}</div>
          <div className={styles.scale}><i style={{left: index.score + "%"}} /></div>
          <small>Feargreedflow · {index.date} ↗</small>
        </a> : <p>{pulse.isPending ? "Loading…" : "Index unavailable"}</p>}
      </section>
      <section><h2>Market drivers <small title="Ranked by US market relevance and recency, with priority for distinct topics">Top stories · {pulse.data?.today} ET</small></h2>
        {stories.map(story => <a className={styles.story} key={story.link} href={story.link} target="_blank" rel="noreferrer">
          <small>{time.format(story.stamp)}</small><b>{story.topic}</b><span title={story.title}>{story.title}</span><small>{story.source} ↗</small>
        </a>)}
        {!stories.length && <p>{pulse.isPending ? "Loading…" : "No current market stories available."}</p>}
      </section>
    </div>
    {!demo && <ReleaseCalendar calendar={calendar} active={enabled} pending={pulse.isPending} />}
    {data && <>
      {data.checks && !query.isError && <details className={styles.checks}>
        <summary>
          <b>Divergences ▾</b>
          {data.checks.map(c => <span key={c.name}>
            <small>{c.name} {c.date?.slice(5)}</small>
            <strong className={c.tone === "neutral" ? undefined : styles[c.tone]}>{c.label}</strong>
          </span>)}
        </summary>
        <div>Daily closes · ETF changes use unadjusted prices. Each comparison uses matching dates.</div>
        {data.checks.map(c => <div key={c.name}><b>{c.name}</b> · {c.detail}</div>)}
        <div>Credit compares SPY with high-yield spreads. Breadth flags SPY up and RSP down. Small caps flags IWM and RSP beating SPY. Defensive rotation requires falling 10-year yields and XLP, XLU and XLV beating SPY on average.</div>
      </details>}
      <div className={styles.grid}>
        <div>
          <Quotes title="Equity benchmarks" rows={select(equity)} />
          <Quotes title="Bonds, commodities & FX" rows={select(assets)} />
        </div>
        <div>
          <Series title="Rates & funding" source="FRED" rows={data.macro.lines.map(line => ({line, unit:"%"}))} />
          <Series title="Credit & volatility" source="FRED" rows={[
            ...data.credit.lines.map(line => ({line, unit:" bp"})),
            ...data.volatility.lines.map(line => ({line, unit:""})),
          ]} />
          <Series title="S&P futures positioning" source="CFTC · weekly" rows={data.positioning.lines.map(line => ({line, unit:"% OI"}))} />
        </div>
        <div>
          <Quotes title="US sectors" rows={sectors} />
          <section><h2>Market breadth<small>ETF proxies</small></h2>
            <div className={styles.breadth}>{covered ? `${advancing} of ${covered} sectors higher` : "Sector moves unavailable"}
              {covered > 0 && <div className={styles.track}><div style={{width: `${100 * advancing / covered}%`}} /></div>}
              {data.breadth.lines.map(line => {
                const last = line.points.at(-1);
                return last && line.points.length > 1 ? <div key={line.name}>RSP / SPY · 1M <Change value={last.value - 100} unit="%" /> · {last.date}</div> : null;
              })}
            </div>
          </section>
        </div>
      </div>
      <footer>{providers.join(" / ")} · * Stale trade · Δ prior = change from previous observation · bp = basis points · pp = percentage points · OI = open interest</footer>
      <footer>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</footer>
    </>}
  </main>;
}


function ReleaseCalendar({calendar,active,pending}: {
  calendar: Awaited<ReturnType<typeof getPulse>>["calendar"] | undefined;
  active: boolean;
  pending: boolean;
}) {
  const [now,setNow] = useState(Date.now);
  const next = nextRelease(calendar?.events ?? [],now);
  const ticking = active && !!next;
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick,1000);
    const initial = window.setTimeout(tick,0);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initial);
    };
  }, [ticking]);
  const calendarDate = (day:string) => date.format(Date.parse(day+"T12:00:00Z"));
  return <section className={styles.calendar} aria-label="US economic calendar">
      <h2>US calendar · UK time <small>{calendar ? calendarDate(calendar.start)+" – "+calendarDate(calendar.end) : "This week"}</small>
        {calendar?.events.length ? <output role="timer" aria-live="off">
          {next ? (next.count > 1 ? "Next "+next.count+" in " : "Next in ")+next.countdown :
            calendar.events.some(e => !e.releaseAt && !e.actual) ? "Time unavailable" : "Week complete"}
        </output> : null}
      </h2>
      {calendar?.events.map(event => <a data-next={!!next && event.releaseAt === next.at} key={event.date+event.title} href={event.url} target="_blank" rel="noreferrer">
        <time dateTime={event.releaseAt ? new Date(event.releaseAt).toISOString() : event.date}>
          {event.releaseAt ? releaseTime(event.releaseAt) : calendarDate(event.date)+" · Time TBC"}
        </time>
        {event.title} ↗
        <div className={styles.figures} title="Actual from FRED · Forecast and previous from Forex Factory · — pending or unavailable">
          Actual <b data-impact={event.impact?.direction} title={event.impact?.reason}>
            {event.impact?.direction === "bullish" ? "▲ " : event.impact?.direction === "bearish" ? "▼ " : ""}
            {event.actual ?? "—"}
            {event.impact && <span className={styles.srOnly}>{event.impact.reason}</span>}
          </b> Forecast <b>{event.forecast ?? "—"}</b> Previous <b>{event.previous ?? "—"}</b>
        </div>
      </a>)}
      {calendar?.missing && <span>{calendar.missing} unavailable</span>}
      {!calendar && <span>{pending ? "Loading…" : "Calendar unavailable"}</span>}
      {calendar && !calendar.missing && !calendar.events.length && <span>No major releases scheduled</span>}
    </section>;
}
