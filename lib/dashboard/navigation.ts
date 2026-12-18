export const navigation = [
  { label: "Markets", items: [
    ["/", "Overview", "overview"], ["/credit", "Credit Intelligence", "credit"],
    ["/cds", "Corporate CDS", "cds"], ["/positioning", "Smart Money", "positioning"],
    ["/volatility", "Volatility", "volatility"], ["/macro", "Macro & Liquidity", "macro"],
    ["/breadth", "Market Breadth", "breadth"], ["/rotation", "Sector Rotation", "rotation"],
    ["/ai-risk", "AI Infrastructure Risk", "ai-risk"],
  ] },
  { label: "Analysis", items: [
    ["/screener", "Market Screener", "screener"], ["/correlation", "Correlation Matrix", "correlation"],
    ["/risk", "Risk Model", "risk"], ["/backtesting", "Historical Backtesting", "backtesting"],
    ["/calendar", "Economic Calendar", "calendar"],
  ] },
  { label: "Workspace", items: [
    ["/alerts", "Alerts", "alerts"], ["/briefing", "Daily Market Briefing", "briefing"],
    ["/sources", "Data Sources & Health", "sources"], ["/settings", "Settings", "settings"],
  ] },
] as const;

export type Section = (typeof navigation)[number]["items"][number][2];

export const watchlist = ["SPY", "QQQ", "SMH", "IWM", "RSP", "HYG", "LQD", "TLT"] as const;
export const sectorSymbols = ["XLK", "XLF", "XLE", "XLI", "XLB", "XLY", "XLP", "XLU", "XLV", "XLC", "XLRE"] as const;
export const aiSymbols = ["NVDA", "ORCL", "MSFT", "AMZN", "GOOGL", "META", "AVGO", "AMD", "CRWV", "INTC", "DELL", "SMCI", "VRT", "ANET", "MU", "TSM", "ASML"] as const;
export const instrumentNames: Record<string, string> = {
  SPY: "S&P 500 ETF", QQQ: "Nasdaq 100 ETF", SMH: "Semiconductor ETF", RSP: "Equal-weight S&P 500 ETF", IWM: "Russell 2000 ETF",
  HYG: "High Yield Bond ETF", LQD: "Investment Grade Bond ETF", TLT: "20+ Year Treasury ETF", XLK: "Technology",
  XLF: "Financials", XLE: "Energy", XLI: "Industrials", XLB: "Materials", XLY: "Consumer Discretionary",
  XLP: "Consumer Staples", XLU: "Utilities", XLV: "Health Care", XLC: "Communication Services", XLRE: "Real Estate",
  NVDA: "NVIDIA", ORCL: "Oracle", MSFT: "Microsoft", AMZN: "Amazon", GOOGL: "Alphabet", META: "Meta Platforms",
  AVGO: "Broadcom", AMD: "Advanced Micro Devices", CRWV: "CoreWeave", INTC: "Intel", DELL: "Dell Technologies",
  SMCI: "Super Micro Computer", VRT: "Vertiv", ANET: "Arista Networks", MU: "Micron", TSM: "Taiwan Semiconductor",
  ASML: "ASML Holding",
};

export const marketRanges = [
  { label: "1D", days: 1 }, { label: "5D", days: 7 }, { label: "1M", days: 31 },
  { label: "3M", days: 93 }, { label: "1Y", days: 366 },
] as const;

export const creditIndicators = [
  { code: "BAMLH0A0HYM2", name: "US high yield OAS", unit: "bp" },
  { code: "BAMLC0A0CM", name: "US investment grade OAS", unit: "bp" },
  { code: "BAMLC0A4CBBB", name: "US BBB OAS", unit: "bp" },
  { code: "BAMLH0A3HYC", name: "US CCC OAS", unit: "bp" },
] as const;

export const macroIndicators = [
  { code: "DGS2", name: "US 2Y Treasury", unit: "%" }, { code: "DGS10", name: "US 10Y Treasury", unit: "%" },
  { code: "DGS30", name: "US 30Y Treasury", unit: "%" }, { code: "T10Y2Y", name: "10Y–2Y Treasury spread", unit: "bp" },
  { code: "SOFR", name: "Secured Overnight Financing Rate", unit: "%" },
  { code: "WALCL", name: "Federal Reserve assets", unit: "$mn" }, { code: "WTREGEN", name: "Treasury General Account", unit: "$mn" },
  { code: "RRPONTSYD", name: "Overnight reverse repo", unit: "$bn" }, { code: "WRESBAL", name: "Reserve balances", unit: "$mn" },
] as const;
