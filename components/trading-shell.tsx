"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Activity, Bell, CalendarDays, ChartCandlestick, ChartNoAxesCombined, ChevronDown, CircleGauge,
  ClipboardList, Clock3, Database, Grid2X2, Landmark, Layers3, ListFilter, Menu,
  PanelLeft, ScanSearch, Search, Settings, Signal, X,
} from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { instrumentNames, navigation, marketRanges } from "@/lib/dashboard/navigation";
import { deskThemeCookie, type DeskTheme } from "@/lib/dashboard/model";

const icons = {
  overview: Grid2X2, credit: Landmark, cds: Signal, positioning: Layers3, volatility: Activity,
  macro: Landmark, breadth: ChartNoAxesCombined, rotation: Grid2X2, "ai-risk": ScanSearch,
  screener: ListFilter, correlation: Grid2X2, risk: CircleGauge, backtesting: ChartCandlestick,
  calendar: CalendarDays, alerts: Bell, briefing: ClipboardList, sources: Database, settings: Settings,
};

type Preferences = {
  range: (typeof marketRanges)[number]["label"];
  setRange: (value: Preferences["range"]) => void;
  theme: DeskTheme;
  setTheme: (value: Preferences["theme"]) => void;
  userMode: "local" | "authenticated";
  demo: boolean;
};
const PreferencesContext = createContext<Preferences | null>(null);

export function useDesk() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error("Trading Desk context is required.");
  return context;
}

export function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>;
}

function Clock({ date, zone, city }: { date: Date; zone: string; city: string }) {
  const formatted = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(date);
  return <span className="clock">{city}<time dateTime={date.toISOString()}>{formatted}</time></span>;
}

export function TradingShell({
  children, mode, email, initialTime, initialTheme, demo,
}: { children: ReactNode; mode: Preferences["userMode"]; email?: string | null; initialTime: string; initialTheme: DeskTheme; demo: boolean }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 45_000, retry: false, refetchOnWindowFocus: false } } }));
  const [range, setRange] = useState<Preferences["range"]>("1M");
  const [theme, setThemeState] = useState(initialTheme);
  const [sidebar, setSidebar] = useState<"automatic" | "expanded" | "collapsed">("automatic");
  const [time, setTime] = useState(() => new Date(initialTime));
  const [term, setTerm] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  function setTheme(value: DeskTheme) {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${deskThemeCookie}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    setThemeState(value);
  }

  useEffect(() => {
    const interval = window.setInterval(() => setTime(new Date()), 30_000);
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!dialog.current?.open) dialog.current?.showModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const filtered = Object.entries(instrumentNames).filter(([symbol, name]) => (
    (symbol + " " + name).toLowerCase().includes(term.trim().toLowerCase())
  )).slice(0, 15);
  const closeMobileNav = () => {
    if (window.matchMedia("(max-width: 900px)").matches) setSidebar("automatic");
  };
  const toggleSidebar = () => setSidebar((current) => (
    window.matchMedia("(max-width: 900px)").matches
      ? (current === "expanded" ? "automatic" : "expanded")
      : (current === "collapsed" ? "automatic" : "collapsed")
  ));

  return (
    <QueryClientProvider client={queryClient}>
      <PreferencesContext.Provider value={{ range, setRange, theme, setTheme, userMode: mode, demo }}>
        <div className="shell" data-theme={theme} data-sidebar={sidebar}>
          <aside className="sidebar" aria-label="Workspace navigation" id="workspace-sidebar">
            <Link className="brand" href="/" onClick={closeMobileNav}>
              <BrandMark />
              <span className="brand-copy"><span className="brand-name">MarketPulse</span><span className="brand-desc block">Trading Desk</span></span>
            </Link>
            <nav aria-label="Dashboard sections">
              {navigation.map((group) => <div className="nav-group" key={group.label}>
                <span className="nav-label">{group.label}</span>
                {group.items.map(([href, label, key]) => {
                  const Icon = icons[key];
                  return <Link key={href} href={href} title={label} aria-label={label} aria-current={href === pathname ? "page" : undefined} className={`nav-item${href === pathname ? " active" : ""}`} onClick={closeMobileNav}>
                    <Icon className="nav-icon" size={14} aria-hidden="true" />
                    <span className="nav-text">{label}</span>
                  </Link>;
                })}
              </div>)}
            </nav>
            <div className="sidebar-bottom"><span className="profile" aria-hidden="true">MP</span><span className="profile-label"><b>Personal workspace</b>{email ?? "Local session"}</span></div>
          </aside>
          <div className="workspace">
            <header className="topbar">
              <div className="top-tools">
                <button className="tool-button" type="button" aria-label="Toggle sidebar" aria-controls="workspace-sidebar" onClick={toggleSidebar}>
                  <PanelLeft size={15} className="max-[900px]:hidden" aria-hidden="true" /><Menu size={15} className="mobile-nav" aria-hidden="true" />
                </button>
                <Link className="mobile-brand" href="/">MarketPulse</Link>
                <button className="search" type="button" onClick={() => dialog.current?.showModal()}><Search size={15} aria-hidden="true" /><span>Search instruments</span><kbd>⌘ K</kbd></button>
              </div>
              <div className="top-state">
                <Clock date={time} zone="America/New_York" city="New York" />
                <Clock date={time} zone="Europe/London" city="London" />
                {demo ? <span className="preview">Demo · sample data</span> : mode === "local" ? <span className="preview">Local session</span> : <Link className="preview" href="/settings">Workspace <ChevronDown className="inline" size={12} /></Link>}
              </div>
            </header>
            {children}
          </div>
          <dialog ref={dialog} className="search-dialog" aria-labelledby="instrument-search-heading">
            <form method="dialog" className="dialog-head">
              <h2 id="instrument-search-heading">Find an instrument</h2>
              <button className="tool-button" aria-label="Close search"><X size={15} /></button>
            </form>
            <input className="filter-input" placeholder="Symbol or instrument name" type="search" aria-label="Filter instruments" autoFocus value={term} onChange={(event) => setTerm(event.target.value)} />
            <ul>{filtered.map(([symbol, name]) => <li key={symbol}><button type="button" onClick={() => {
              dialog.current?.close();
              router.push(`/screener?symbol=${encodeURIComponent(symbol)}`);
            }}><strong>{symbol}</strong><span>{name}</span></button></li>)}</ul>
            {filtered.length === 0 && <p className="empty-state">No instruments match this filter.</p>}
          </dialog>
        </div>
      </PreferencesContext.Provider>
    </QueryClientProvider>
  );
}

export function RefreshTime({ time }: { time: string | null }) {
  const label = time ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(new Date(time)) : "No successful refresh";
  return <span className="footer-time"><Clock3 size={11} className="inline mr-1" aria-hidden="true" />{time ? <time dateTime={time}>{label} London</time> : label}</span>;
}
