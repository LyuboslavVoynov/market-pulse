"use client";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { benchmarks, leadership } from "@/lib/dashboard/benchmarks";
import { nextRelease, releaseTime } from "@/lib/dashboard/release-time";
import { funds, indicator, releaseGuide, moveGuide, quoteGuide, storyWatch } from "@/lib/dashboard/explanations";
import { createContext, useContext, useRef, type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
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


type Guide = { label: string; detail: string; takeaway: string; url?: string };
const Explain = createContext<(guide: Guide) => void>(() => {});

function Row({label, detail, takeaway, url, cell, children, ...props}: Guide & {
  cell?: ReactNode; children: ReactNode; className?: string; title?: string;
}) {
  const explain = useContext(Explain);
  const open = () => explain({label, detail, takeaway, url});
  if (cell) return <tr className={styles.interactive} onClick={event => {
    if (!(event.target as Element).closest("a,button")) {
      event.currentTarget.querySelector("button")?.focus();
      open();
    }
  }}>
    <td><button type="button" aria-haspopup="dialog" onClick={open}>{cell}</button></td>
    {children}
  </tr>;
  return <div {...props} className={[styles.interactive, props.className].join(" ")}
    role="button" tabIndex={0} aria-haspopup="dialog" onClick={open}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    }}>{children}</div>;
}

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

function Quotes({ title, rows, now, failed, spy }: { spy:number|null; title: string; rows: Metric[]; now:number; failed:boolean }) {
  return <section><h2>{title}<small>IEX · USD · 15s</small></h2>
    <table><thead><tr><th>Instrument</th><th>Last</th><th>vs close</th><th>ET</th></tr></thead>
      <tbody>{rows.map(row => {
        const stamp = row.asOf && new Date(row.asOf);
        const status = failed ? "Stale" : tradeStatus(row.asOf,now);
        return <Row key={row.symbol} label={row.symbol+" · "+(names[row.symbol] ?? row.name)}
          takeaway={quoteGuide(row.symbol,row.change,spy,!["Live","Delayed"].includes(status))}
          detail={funds[row.symbol]+" Last is the latest IEX trade in dollars. The percentage compares it with the previous close."}
          cell={<><b>{row.symbol}</b> {names[row.symbol] ?? row.name}</>}>
          <td>{row.value === null ? "—" : number.format(row.value)}</td>
          <td><Change value={row.change} unit="%" /></td>
          <td title={[row.provider, row.asOf, row.freshness].join(" · ")}>{stamp ? status === "Stale" ? date.format(stamp) : time.format(stamp) : "—"} <Fresh label={status} /></td>
        </Row>;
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
        return <Row key={line.name} label={line.name} cell={line.name}
          takeaway={moveGuide(line.name, change === null ? undefined :
            (change>0?"+":"")+change.toFixed(2)+(unit==="%"?" bp":unit==="% OI"?" pp":unit),last?.value.toString())}
          detail={indicator(line.name)+(unit === "%" ? " The change is in basis points. 100 bp equals one percentage point." : "")}>
          <td>{last ? number.format(last.value) + unit : "—"}</td>
          <td><Change value={change} unit={unit === "%" ? " bp" : unit === "% OI" ? " pp" : unit} /></td>
          <td>{last ? date.format(new Date(last.date + "T12:00:00Z")) : "—"} <Fresh label={seriesStatus(last?.date,now,source === "CFTC")} /></td>
        </Row>;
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
    return {symbol,name,value:row && timely(row) ? row.change : null};
  });
  const scale=Math.max(0.01,...leaders.map(row=>Math.abs(row.value ?? 0)));
  const credit=creditMonitor(quotes,now,failed);
  const lead=leadership(leaders[0].value,leaders[1].value);
  const providers = [...new Set(instruments?.map(row => row.provider).filter(Boolean))];
  const dialog = useRef<HTMLDialogElement>(null);
  const [guide, setGuide] = useState<Guide>();
  function showGuide(next: Guide) {
    setGuide(next);
  }
  useEffect(() => {
    if (guide) dialog.current?.showModal();
  }, [guide]);
  return <Explain.Provider value={showGuide}><main id="main" className={styles.board}>
    <header><h1>MarketPulse</h1>
      {regime ? <details className={styles.regime}>
        <summary>
          <b className={regime.label === "Risk On" ? styles.up : regime.label === "Risk Off" ? styles.down : undefined}>{regime.label}</b>
          <span>{explanation}</span> · Why?
        </summary>
        <div>
          <strong>Market regime · {regime.label} · {regime.score > 0 ? "+" : ""}{regime.score}</strong>
          <p>5 sessions · {regime.start} → {regime.date} · {regime.factors.length}/4 inputs</p>
          {regime.factors.map(f => <Row label={f.name} takeaway={moveGuide(f.name,f.move)} detail={indicator(f.name)} key={f.name} className={styles.factor}>
            <span>{f.name}</span><span>{f.move}</span><span>{f.reason}</span>
            <b className={f.vote > 0 ? styles.up : f.vote < 0 ? styles.down : undefined}>{f.vote > 0 ? "+1" : f.vote}</b>
          </Row>)}
          <p>Risk On at +2 or higher, Risk Off at −2 or lower. Otherwise Neutral.</p>
          <p>Each signal contributes one point in either direction. Minimum moves are 0.5% for SPY, 0.25 pp for equal-weight outperformance or underperformance, 5 bp for high-yield spreads and 1 point for VIX. Smaller moves count as zero.</p>
          <p>Rising SPY, stronger equal weight, narrower spreads and lower VIX favour Risk On. Missing inputs are excluded. This describes recent conditions, not a forecast.</p>
        </div>
      </details> : data && <span>Regime unavailable · need 3 recent matched inputs</span>}
      <span>{prices.isPaused ? "Offline" : updated ? "IEX checked "+new Date(updated).toISOString().slice(11,19)+" UTC" : prices.isPending ? "Loading…" : "IEX unavailable"}</span>
      <button type="button" onClick={() => feeds.forEach(feed=>void feed.refetch())} disabled={busy}>{busy ? "Updating…" : "Refresh"}</button>
    </header>
    <nav className={styles.shortcuts} aria-label="Dashboard sections">
      <a href="#main">Overview</a><a href="#news">News</a>
      <a href="#calendar">Calendar</a><a href="#markets">Markets</a>
    </nav>
    {feeds.some(feed=>feed.isError) && <p role="alert">Update failed · {["Prices","Daily data","News","Calendar"].filter((_,i)=>feeds[i].isError).join(", ")} may be stale</p>}
    <div className={styles.overview}>
      <section className={styles.bench} aria-label="Market benchmarks">
        <h2>Market benchmarks <small>Select any row to learn what it means</small></h2>
        <table>
          <thead><tr><th>Indicator</th><th>Prior</th><th>Latest</th><th>Change</th><th>Period</th><th>What it means</th></tr></thead>
          <tbody>
          {data && !query.isError && benchmarks(data).map(row=><Row key={row.name} label={row.name} takeaway={moveGuide(row.name,row.change,row.to)} detail={indicator(row.name)} cell={row.name}><td>{row.from ?? "—"}</td><td>{row.to ?? "—"}</td>
            <td className={row.direction ? row.direction>0?styles.up:styles.down : undefined}>{row.change ?? "—"}</td>
            <td>{row.period ?? "—"}</td><td>{row.note}</td></Row>)}
          {!data && <tr><td colSpan={6}>Loading benchmarks…</td></tr>}
          <Row label="CDX IG / HY · 5Y" cell="CDX IG / HY · 5Y" takeaway="No current CDX quote is available. Check the bond spreads above for signs of stress, but they measure a different market." detail="These indices track the cost of five years of default protection on North American companies. IG covers higher-rated borrowers and HY lower-rated ones. More expensive protection suggests greater concern about defaults. No live feed is connected."><td>—</td><td>—</td><td>—</td><td>No feed</td><td><a href="https://www.ice.com/cds-settlement-prices/icc/index-instruments" target="_blank" rel="noreferrer">ICE settlements ↗</a></td></Row>
          </tbody>
        </table>
      </section>
      <div id="news" className={styles.lead}>
      <section><h2>Fear &amp; Greed <small>{index ? <>{index.date.slice(5)} · <Fresh label={index.cached || pulse.isError ? "Stale" : index.source==="Daily archive" ? "Backup" : seriesStatus(index.date,now)} /></> : "US equities"}</small></h2>
        {index ? <Row className={styles.gauge} label="Fear & Greed"
          takeaway={index.source+" · "+index.date+" · "+index.score+"/100 · "+(index.score<45?"Investors appear cautious. Check whether credit spreads are also widening before assuming stress is widespread.":index.score>55?"Investors appear optimistic. If fewer sectors are rising, that confidence may rest on a handful of stocks.":"Sentiment is mixed. Credit spreads and sector breadth may give a clearer read on risk.")}
          detail="This score summarises US stock market sentiment from 0 to 100. Low readings suggest fear, 45–55 is neutral and high readings suggest greed. Extremes do not predict a reversal." url={index.source==="Daily archive" ? "https://github.com/whit3rabbit/fear-greed-data" : "https://feargreedflow.com/data"}>
          <div><strong>{index.score}</strong> / 100 · {index.score < 25 ? "Extreme fear" : index.score < 45 ? "Fear" : index.score <= 55 ? "Neutral" : index.score <= 75 ? "Greed" : "Extreme greed"}</div>
          <div className={styles.scale}><i style={{left: index.score + "%"}} /></div>
          <small>{index.source}</small>
        </Row> : <p>{pulse.isPending ? "Loading…" : "Index unavailable"}</p>}
      </section>
      <section><h2>Market drivers <small title="Ranked by US market relevance and recency, with priority for distinct topics">ET · checks every 2 min</small></h2>
        {stories.map(story => <Row className={styles.story} key={story.link} takeaway={storyWatch[story.topic]} url={story.link} label={story.topic+" · "+story.source} detail={story.title+" — Selected for US market relevance and recency. The time is Eastern. Inclusion does not establish what caused a price move."}>
          <small>{time.format(story.stamp)}</small><b>{story.topic}</b><span title={story.title}>{story.title}</span><small>{story.source}</small>
        </Row>)}
        {!stories.length && <p>{pulse.isPending ? "Loading…" : "No current market stories available."}</p>}
      </section>
    </div>
    </div>
    <ReleaseCalendar calendar={calendar} active={enabled} pending={releases.isPending} />
    <section className={styles.leadership} aria-label="Leadership gap">
      <div className={styles.bars}>
        {leaders.map(({symbol,name,value})=>{
          const width=50*Math.abs(value ?? 0)/scale;
          return <Row key={name} takeaway={quoteGuide(symbol,value,leaders[0].value)} label={name+" · "+symbol} detail={funds[symbol]+" The bar shows the percentage move since the previous close."}><b>{name}</b><Change value={value} unit="%"/>
            <span className={styles.axis}><i className={(value ?? 0)<0?styles.down:styles.up}
              style={{left:((value ?? 0)<0?50-width:50)+"%",width:width+"%"}} /></span>
          </Row>;
        })}
      </div>
      <Row className={styles.gap} label="Leadership gap" takeaway={lead.note} detail="S&P 500 return minus equal-weight return since the previous close. +1 pp means the size-weighted index is ahead by one percentage point. A negative gap means the average stock is doing better.">
        <div><b>Leadership gap</b> <strong>{lead.gap===null?"—":(lead.gap>0?"+":"")+lead.gap.toFixed(2)+" pp"}</strong> <small>S&amp;P minus equal weight · since close</small></div>
        <span>{lead.note}</span>
        {data?.previousGap && <small>Previous gap · {date.format(new Date(data.previousGap.date+"T12:00Z"))} · {data.previousGap.value>0?"+":""}{data.previousGap.value.toFixed(2)} pp</small>}
      </Row>
      <div className={styles.creditMonitor} aria-label="Intraday credit stress" role="group">
        <div><b>Credit stress · ETF proxy</b> <Fresh label={credit.status} /></div>
        {credit.rows.map(row=><Row label={row.symbol+" / IEF"}
          takeaway={row.change===null ? "No matched trades. Wait for both funds to update before drawing conclusions." :
            row.change.toFixed(2)+"% vs close. "+(row.change<0?"Corporate bonds lagged Treasuries. Check whether spreads widened too.":row.change>0?"Corporate bonds beat Treasuries, a sign of firmer demand for credit.":"Neither fund gained ground on the other.")+" "+credit.signal+"."}
          detail={(row.symbol==="HYG" ? "High-yield" : "Investment-grade")+" bond fund price divided by the Treasury fund price. A falling ratio means corporate bonds are lagging. Both ratios must fall at least 0.10% since close to flag broad stress. Interest rates also affect the comparison."} className={styles.creditPair} key={row.symbol}
          title={row.prior ? "Prior ratio "+row.prior.toFixed(4)+" · change since previous close" : "Needs trades within five minutes of each other and matching prior closes"}>
          <span>{row.symbol} / IEF</span><span>{row.ratio?.toFixed(4) ?? "—"}</span>
          <Change value={row.change} unit="%" /><small>vs close</small>
        </Row>)}
        <span className={credit.tone==="down" ? styles.down : credit.tone==="up" ? styles.up : undefined}
          title="Both ratios must move at least 0.10% in the same direction for a broad stress signal. Interest rates and distributions also affect ETF prices.">{credit.signal}</span>
      </div>
    </section>
    {data && <>
      <div id="markets" className={styles.grid}>
        <div>
          <Quotes spy={leaders[0].value} now={now} failed={failed} title="Equity benchmarks" rows={select(equity)} />
          <Quotes spy={leaders[0].value} now={now} failed={failed} title="Bonds, commodities & FX" rows={select(assets)} />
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
          <Quotes spy={leaders[0].value} now={now} failed={failed} title="US sectors" rows={sectors} />
          <section><h2>Market breadth<small>Sectors · 15s</small></h2>
            <div className={styles.breadth}><Row label="Sector breadth"
              takeaway={covered ? advancing+" of "+covered+" reporting sectors rose. "+(advancing>covered/2?"Most participated, so gains extended across industries.":"At most half advanced. A rising index could mask weakness elsewhere."):"No recent sector trades to compare."}
              detail="Counts sector funds above their previous close among those with recent trades. A larger share means gains are more widespread. Each sector counts once, regardless of size.">{covered ? `${advancing} of ${covered} sectors higher` : "Sector moves unavailable"}
              {covered > 0 && <div className={styles.track}><div style={{width: `${100 * advancing / covered}%`}} /></div>}
              </Row>
              {data.breadth.lines.map(line => {
                const last = line.points.at(-1);
                return last && line.points.length > 1 ? <Row label="RSP / SPY · 1M" takeaway={moveGuide("RSP",(last.value-100).toFixed(2)+"%")} detail="The change in the equal-weight fund divided by the regular S&P 500 fund over one month. Positive means the average stock outperformed the size-weighted index." key={line.name}>RSP / SPY · 1M <Change value={last.value - 100} unit="%" /> · {last.date}</Row> : null;
              })}
            </div>
          </section>
        </div>
      </div>
      <footer>{providers.join(" / ")} · Trades: Live ≤1 min · Delayed ≤20 min · Stale &gt;20 min · bp = basis points · pp = percentage points · OI = open interest</footer>
      <footer>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</footer>
    </>}
    <dialog className={styles.guide} ref={dialog} aria-labelledby="guide-title"
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <article>
        <header><strong id="guide-title">{guide?.label}</strong>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <p className={styles.takeaway}>{guide?.takeaway}</p>
        <p>{guide?.detail}</p>
        {guide?.url && <a href={guide.url} target="_blank" rel="noreferrer">Open source ↗</a>}
      </article>
    </dialog>
  </main></Explain.Provider>;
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
  return <section id="calendar" className={styles.calendar} aria-label="US economic calendar">
      <h2>US calendar · UK time <small>{calendar ? calendarDate(calendar.start)+" – "+calendarDate(calendar.end) : "This week"}</small>
        {calendar?.events.length ? <output role="timer" aria-live="off">
          {awaiting ? "Awaiting actual · 30s" : next ? (next.count > 1 ? "Next "+next.count+" in " : "Next in ")+next.countdown :
            calendar.events.some(e => !e.releaseAt && !e.actual) ? "Time unavailable" : calendar.events.some(e => !e.actual) ? "Awaiting actual" : "Week complete"}
        </output> : null}
      </h2>
      {calendar?.events.map(event => <Row label={event.title}
        takeaway={event.impact ? event.actual+" vs "+event.forecast+" expected. "+event.impact.reason :
          event.actual ? "No comparable forecast. The result alone cannot tell us whether investors were surprised." :
          "Result pending. "+(event.forecast ? "Watch for a surprise relative to "+event.forecast+", which investors may already expect." : "There is no forecast to compare against yet.")}
        detail={releaseGuide(event.title)} data-next={!!next && event.releaseAt === next.at} key={event.date+event.title} url={event.url}>
        <time dateTime={event.releaseAt ? new Date(event.releaseAt).toISOString() : event.date}>
          {event.releaseAt ? releaseTime(event.releaseAt) : calendarDate(event.date)+" · Time TBC"}
        </time>
        {event.title}
        <div className={styles.figures} title="Actual from FRED · Forecast and previous from Forex Factory · — pending or unavailable">
          Actual <b data-impact={event.impact?.direction} title={event.impact?.reason}>
            {event.impact?.direction === "bullish" ? "▲ " : event.impact?.direction === "bearish" ? "▼ " : ""}
            {event.actual ?? (event.releaseAt && now >= event.releaseAt ? "Pending" : "—")}
            {event.impact && <span className={styles.srOnly}>{event.impact.reason}</span>}
          </b> Forecast <b>{event.forecast ?? "—"}</b> Previous <b>{event.previous ?? "—"}</b>
        </div>
      </Row>)}
      {calendar?.missing && <span>{calendar.missing} unavailable</span>}
      {!calendar && <span>{pending ? "Loading…" : "Calendar unavailable"}</span>}
      {calendar && !calendar.missing && !calendar.events.length && <span>No major releases scheduled</span>}
    </section>;
}
