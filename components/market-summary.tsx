"use client";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { benchmarks, leadership } from "@/lib/dashboard/benchmarks";
import { nextRelease, releaseTime } from "@/lib/dashboard/release-time";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { weeklyCalendar } from "@/lib/dashboard/calendar";
import type { getPrices } from "@/lib/dashboard/prices";
import { calendarDelay, seriesStatus, tradeStatus } from "@/lib/dashboard/freshness";
import type { getPulse } from "@/lib/dashboard/pulse";
import type { ChartLine, MarketSummaryData, Metric } from "@/lib/dashboard/model";
import { sectorSymbols } from "@/lib/dashboard/navigation";
import { creditMonitor } from "@/lib/dashboard/credit-monitor";
import styles from "./snapshot.module.css";

const equity = ["SPY", "QQQ", "DIA", "IWM", "RSP", "SMH", "EFA"];
const assets = ["TLT", "IEF", "LQD", "HYG", "GLD", "USO", "UUP"];
const names: Record<string, string> = {
  IEF: "7–10 yr Treasury", DIA: "Dow 30", EFA: "Developed ex-US", GLD: "Gold", USO: "Oil futures", UUP: "US dollar",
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

function Fresh({label}:{label:string}) {
  return <span className={styles.fresh} data-status={label}>{label}</span>;
}

function Quotes({ title, rows, now, failed }: { title: string; rows: Metric[]; now:number; failed:boolean }) {
  return <section><h2>{title}<small>IEX · USD · 15s</small></h2>
    <table><thead><tr><th>Instrument</th><th>Last</th><th>vs close</th><th>ET</th></tr></thead>
      <tbody>{rows.map(row => {
        const stamp = row.asOf && new Date(row.asOf);
        const status = failed ? "Stale" : tradeStatus(row.asOf,now);
        return <tr key={row.symbol}>
          <td><b>{row.symbol}</b> {names[row.symbol] ?? row.name}</td>
          <td>{row.value === null ? "—" : number.format(row.value)}</td>
          <td><Change value={row.change} unit="%" /></td>
          <td title={[row.provider, row.asOf, row.freshness].join(" · ")}>{stamp ? status === "Stale" ? date.format(stamp) : time.format(stamp) : "—"} <Fresh label={status} /></td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}

function Series({ title, source, rows, now }: { now:number; title: string; source: string; rows: {line: ChartLine; unit: string}[] }) {
  return <section><h2>{title}<small>{source}</small></h2>
    <table><thead><tr><th>Indicator</th><th>Latest</th><th>Δ prior</th><th>As of</th></tr></thead>
      <tbody>{rows.map(({line, unit}) => {
        const last = line.points.at(-1);
        const prior = line.points.at(-2);
        const change = last && prior ? (last.value - prior.value) * (unit === "%" ? 100 : 1) : null;
        return <tr key={line.name}><td>{line.name}</td>
          <td>{last ? number.format(last.value) + unit : "—"}</td>
          <td><Change value={change} unit={unit === "%" ? " bp" : unit === "% OI" ? " pp" : unit} /></td>
          <td>{last ? date.format(new Date(last.date + "T12:00:00Z")) : "—"} <Fresh label={seriesStatus(last?.date,now,source === "CFTC")} /></td>
        </tr>;
      })}</tbody>
    </table>
  </section>;
}


export function MarketSummary() {
  const [client] = useState(() => new QueryClient({defaultOptions: {queries: {
    retry: false,
    staleTime: 300_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  }}}));
  return <QueryClientProvider client={client}><Snapshot /></QueryClientProvider>;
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

function Snapshot() {
  const enabled = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible", () => false);
  const prices = useQuery({
    enabled, queryKey:["prices"], staleTime:15_000, refetchInterval:15_000,
    queryFn:({signal}) => requestJson<Awaited<ReturnType<typeof getPrices>>>("/api/market/prices",signal),
  });
  const releases = useQuery({
    enabled, queryKey:["calendar"], staleTime:0,
    queryFn:({signal}) => requestJson<Awaited<ReturnType<typeof weeklyCalendar>>>("/api/market/calendar",signal),
    refetchInterval:q => calendarDelay(q.state.data?.events ?? [],q.state.dataUpdatedAt),
  });
  const pulse = useQuery({
    staleTime:120_000, refetchInterval:120_000,
    enabled,
    queryKey: ["pulse"],
    queryFn: ({ signal }) => requestJson<Awaited<ReturnType<typeof getPulse>>>("/api/market/pulse", signal),
  });
  const index = pulse.data?.index;
  const calendar = releases.data;
  const stories = pulse.data?.stories ?? [];
  const query = useQuery({
    queryKey: ["market-summary", 31],
    enabled,
    queryFn: ({ signal }) => requestJson<MarketSummaryData>("/api/market/summary", signal),
  });
  const data = query.data;
  const feeds = [prices,query,pulse,releases];
  const busy = feeds.some(feed => feed.isFetching);
  const [clock,setClock] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => setClock(Date.now());
    const initial = window.setTimeout(tick,0);
    const timer = window.setInterval(tick,15_000);
    return () => { window.clearInterval(timer); window.clearTimeout(initial); };
  },[enabled]);
  const now = Math.max(clock,...feeds.flatMap(feed=>[feed.dataUpdatedAt,feed.errorUpdatedAt]));
  const instruments = prices.data?.instruments;
  const failed = prices.isError || prices.isPaused;
  const updated = prices.data?.checkedAt;
  const regime = query.isError ? null : data?.regime;
  const drivers = regime?.factors.filter(f => f.vote !== 0).sort((a,b) => (b.vote-a.vote)*regime.score);
  const explanation = regime && drivers?.length
    ? (regime.label === "Neutral" && drivers.length > 1
      ? [drivers.find(f => f.vote > 0), drivers.find(f => f.vote < 0)].filter(Boolean)
      : drivers.slice(0,2)).map(f => f?.reason).join(" · ")
    : "Little change";
  const quotes = new Map(instruments?.map(row => [row.symbol, row]));
  const select = (symbols: readonly string[]) => symbols.flatMap(symbol => quotes.get(symbol) ?? []);
  const sectors = select(sectorSymbols).sort((a,b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
  const timely = (row:Metric) => !failed && row.change !== null && ["Live","Delayed"].includes(tradeStatus(row.asOf,now));
  const current = sectors.filter(timely);
  const advancing = current.filter(row => row.change! > 0).length;
  const covered = current.length;
  const leaders = [["SPY","S&P 500"],["RSP","Equal weight"],["IWM","Small caps"],["QQQ","Nasdaq 100"]].map(([symbol,name])=>{
    const row = quotes.get(symbol);
    return {name,value:row && timely(row) ? row.change : null};
  });
  const scale=Math.max(0.01,...leaders.map(row=>Math.abs(row.value ?? 0)));
  const credit=creditMonitor(quotes,now,failed);
  const lead=leadership(leaders[0].value,leaders[1].value);
  const providers = [...new Set(instruments?.map(row => row.provider).filter(Boolean))];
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
      <span>{prices.isPaused ? "Offline" : updated ? "IEX checked "+new Date(updated).toISOString().slice(11,19)+" UTC" : prices.isPending ? "Loading…" : "IEX unavailable"}</span>
      <button type="button" onClick={() => feeds.forEach(feed=>void feed.refetch())} disabled={busy}>{busy ? "Updating…" : "Refresh"}</button>
    </header>
    {feeds.some(feed=>feed.isError) && <p role="alert">Update failed · {["Prices","Daily data","News","Calendar"].filter((_,i)=>feeds[i].isError).join(", ")} may be stale</p>}
    <div className={styles.overview}>
      <section className={styles.bench} aria-label="Market benchmarks">
        <h2>Market benchmarks <small title="Long contracts minus short contracts, divided by all open contracts. Futures can also hedge other investments.">S&amp;P futures · positive bets on gains, negative on declines</small></h2>
        <table>
          <thead><tr><th>Indicator</th><th>Prior</th><th>Latest</th><th>Change</th><th>Period</th><th>What it means</th></tr></thead>
          <tbody>
          {data && !query.isError && benchmarks(data).map(row=><tr key={row.name}>
            <td title={row.name==="High yield" || row.name==="Investment grade" ? "Extra yield on corporate bonds over US Treasuries. 100 bp = 1 percentage point." : undefined}>{row.name}</td><td>{row.from ?? "—"}</td><td>{row.to ?? "—"}</td>
            <td className={row.direction ? row.direction>0?styles.up:styles.down : undefined}>{row.change ?? "—"}</td>
            <td>{row.period ?? "—"}</td><td>{row.note}</td></tr>)}
          {!data && <tr><td colSpan={6}>Loading benchmarks…</td></tr>}
          <tr><td title="Five-year North American credit default swap indices, investment grade and high yield. No live feed connected.">CDX IG / HY · 5Y</td><td>—</td><td>—</td><td>—</td><td>No feed</td><td><a href="https://www.ice.com/cds-settlement-prices/icc/index-instruments" target="_blank" rel="noreferrer">ICE settlements ↗</a></td></tr>
          </tbody>
        </table>
      </section>
      <div className={styles.lead}>
      <section><h2>Fear &amp; Greed <small>{index ? <Fresh label={seriesStatus(index.date,now)} /> : "US equities"}</small></h2>
        {index ? <a className={styles.gauge} href="https://feargreedflow.com/data" target="_blank" rel="noreferrer">
          <div><strong>{index.score}</strong> / 100 · {index.score < 25 ? "Extreme fear" : index.score < 45 ? "Fear" : index.score <= 55 ? "Neutral" : index.score <= 75 ? "Greed" : "Extreme greed"}</div>
          <div className={styles.scale}><i style={{left: index.score + "%"}} /></div>
          <small>Feargreedflow · {index.date} ↗</small>
        </a> : <p>{pulse.isPending ? "Loading…" : "Index unavailable"}</p>}
      </section>
      <section><h2>Market drivers <small title="Ranked by US market relevance and recency, with priority for distinct topics">ET · checks every 2 min</small></h2>
        {stories.map(story => <a className={styles.story} key={story.link} href={story.link} target="_blank" rel="noreferrer">
          <small>{time.format(story.stamp)}</small><b>{story.topic}</b><span title={story.title}>{story.title}</span><small>{story.source} ↗</small>
        </a>)}
        {!stories.length && <p>{pulse.isPending ? "Loading…" : "No current market stories available."}</p>}
      </section>
    </div>
    </div>
    <ReleaseCalendar calendar={calendar} active={enabled} pending={releases.isPending} />
    <section className={styles.leadership} aria-label="Leadership gap">
      <div className={styles.bars}>
        {leaders.map(({name,value})=>{
          const width=50*Math.abs(value ?? 0)/scale;
          return <div key={name}><b>{name}</b><Change value={value} unit="%"/>
            <span className={styles.axis}><i className={(value ?? 0)<0?styles.down:styles.up}
              style={{left:((value ?? 0)<0?50-width:50)+"%",width:width+"%"}} /></span>
          </div>;
        })}
      </div>
      <div className={styles.gap}>
        <div><b>Leadership gap</b> <strong>{lead.gap===null?"—":(lead.gap>0?"+":"")+lead.gap.toFixed(2)+" pp"}</strong> <small>S&amp;P minus equal weight · since close</small></div>
        <span>{lead.note}</span>
        {data?.previousGap && <small>Previous gap · {date.format(new Date(data.previousGap.date+"T12:00Z"))} · {data.previousGap.value>0?"+":""}{data.previousGap.value.toFixed(2)} pp</small>}
      </div>
      <div className={styles.creditMonitor} aria-label="Intraday credit stress" role="group">
        <div><b>Credit stress · ETF proxy</b> <Fresh label={credit.status} /></div>
        {credit.rows.map(row=><div className={styles.creditPair} key={row.symbol}
          title={row.prior ? "Prior ratio "+row.prior.toFixed(4)+" · change since previous close" : "Needs trades within five minutes of each other and matching prior closes"}>
          <span>{row.symbol} / IEF</span><span>{row.ratio?.toFixed(4) ?? "—"}</span>
          <Change value={row.change} unit="%" /><small>vs close</small>
        </div>)}
        <span className={credit.tone==="down" ? styles.down : credit.tone==="up" ? styles.up : undefined}
          title="Both ratios must move at least 0.10% in the same direction for a broad stress signal. Interest rates and distributions also affect ETF prices.">{credit.signal}</span>
      </div>
    </section>
    {data && <>
      <div className={styles.grid}>
        <div>
          <Quotes now={now} failed={failed} title="Equity benchmarks" rows={select(equity)} />
          <Quotes now={now} failed={failed} title="Bonds, commodities & FX" rows={select(assets)} />
        </div>
        <div>
          <Series now={now} title="Rates & funding" source="FRED" rows={data.macro.lines.map(line => ({line, unit:"%"}))} />
          <Series now={now} title="Credit & volatility" source="FRED" rows={[
            ...data.credit.lines.map(line => ({line, unit:" bp"})),
            ...data.volatility.lines.map(line => ({line, unit:""})),
          ]} />
          <Series now={now} title="S&P futures positioning" source="CFTC" rows={data.positioning.lines.map(line => ({line, unit:"% OI"}))} />
        </div>
        <div>
          <Quotes now={now} failed={failed} title="US sectors" rows={sectors} />
          <section><h2>Market breadth<small>Sectors · 15s</small></h2>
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
      <footer>{providers.join(" / ")} · Trades: Live ≤1 min · Delayed ≤20 min · Stale &gt;20 min · bp = basis points · pp = percentage points · OI = open interest</footer>
      <footer>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</footer>
    </>}
  </main>;
}


function ReleaseCalendar({calendar,active,pending}: {
  calendar: Awaited<ReturnType<typeof weeklyCalendar>> | undefined;
  active: boolean;
  pending: boolean;
}) {
  const [now,setNow] = useState(Date.now);
  const next = nextRelease(calendar?.events ?? [],now);
  const awaiting = calendar?.events.some(e => e.releaseAt && !e.actual && now >= e.releaseAt && now-e.releaseAt < 3_600_000);
  const ticking = active && (!!next || !!awaiting);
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
          {awaiting ? "Awaiting actual · 30s" : next ? (next.count > 1 ? "Next "+next.count+" in " : "Next in ")+next.countdown :
            calendar.events.some(e => !e.releaseAt && !e.actual) ? "Time unavailable" : calendar.events.some(e => !e.actual) ? "Awaiting actual" : "Week complete"}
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
            {event.actual ?? (event.releaseAt && now >= event.releaseAt ? "Pending" : "—")}
            {event.impact && <span className={styles.srOnly}>{event.impact.reason}</span>}
          </b> Forecast <b>{event.forecast ?? "—"}</b> Previous <b>{event.previous ?? "—"}</b>
        </div>
      </a>)}
      {calendar?.missing && <span>{calendar.missing} unavailable</span>}
      {!calendar && <span>{pending ? "Loading…" : "Calendar unavailable"}</span>}
      {calendar && !calendar.missing && !calendar.events.length && <span>No major releases scheduled</span>}
    </section>;
}
