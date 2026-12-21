export const benchmarkSymbols = ["SPY", "QQQ", "SMH", "IWM", "RSP", "HYG", "LQD", "TLT"] as const;
export const sectorSymbols = ["XLK", "XLF", "XLE", "XLI", "XLB", "XLY", "XLP", "XLU", "XLV", "XLC", "XLRE"] as const;
export const instrumentNames: Record<string, string> = {
  SPY: "S&P 500 ETF", QQQ: "Nasdaq 100 ETF", SMH: "Semiconductor ETF", RSP: "Equal-weight S&P 500 ETF", IWM: "Russell 2000 ETF",
  HYG: "High Yield Bond ETF", LQD: "Investment Grade Bond ETF", TLT: "20+ Year Treasury ETF", XLK: "Technology",
  XLF: "Financials", XLE: "Energy", XLI: "Industrials", XLB: "Materials", XLY: "Consumer Discretionary",
  XLP: "Consumer Staples", XLU: "Utilities", XLV: "Health Care", XLC: "Communication Services", XLRE: "Real Estate",
};
