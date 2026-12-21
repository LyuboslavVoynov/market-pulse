import { afterEach, describe, expect, it, vi } from "vitest";
import { fredBasisPointScale, getEconomicCalendar, getMacroSeries, parseFredObservations } from "../lib/providers/fred";
import { getMarketQuotes, parseFinnhubQuote } from "../lib/providers/finnhub";
import { getMarketHistory } from "../lib/providers/history";
import { getMarketQuotes as getConfiguredQuotes } from "../lib/providers/market";
import { getNyFedSofr, getTreasuryCashBalance } from "../lib/providers/public-economics";
import { createTransport } from "../lib/providers/transport";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const exampleQuote = {c: 109.25, pc: 110, o: 110.1, h: 110.2, l: 108.8, t: 1_768_410_000};

describe("Alpaca IEX quote normalization", () => {
  function configureAlpaca() {
    vi.stubEnv("FINNHUB_API_KEY", "");
    vi.stubEnv("ALPACA_API_KEY_ID", "test-id");
    vi.stubEnv("ALPACA_API_SECRET_KEY", "test-secret");
  }

  it("batches symbols and compares after-hours trades with the correct New York trading day", async () => {
    configureAlpaca();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-05T00:05:00Z"));
    const fetcher = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>(async () => Response.json({
      AAPL: {
        latestTrade: { t: "2026-06-05T00:00:00.123456Z", p: 201 },
        dailyBar: { t: "2026-06-04T04:00:00Z", c: 200.50, o: 198 },
        prevDailyBar: { t: "2026-06-03T04:00:00Z", c: 200 },
      },
    }));
    vi.stubGlobal("fetch", fetcher);

    expect(await getConfiguredQuotes(["aapl", "MSFT"])).toMatchObject({
      state: "partial",
      data: [{symbol: "AAPL", price: 201, previousClose: 200, open: 198, change: 1,
        provider: "Alpaca IEX", observedAt: "2026-06-05T00:00:00.123Z", freshness: "DELAYED"}],
      failures: { MSFT: expect.any(String) },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [[url, options]] = fetcher.mock.calls;
    expect(url.origin).toBe("https://data.alpaca.markets");
    expect(url.searchParams.toString()).toBe("symbols=AAPL%2CMSFT&feed=iex");
    expect(options.headers).toEqual({ "APCA-API-KEY-ID": "test-id", "APCA-API-SECRET-KEY": "test-secret" });
  });

  it("tells the dashboard to withhold stored results when Alpaca denies access", async () => {
    configureAlpaca();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 403 })));

    expect(await getConfiguredQuotes(["SPY"])).toMatchObject({
      state: "unavailable", data: [], authorizationDeniedSymbols: ["SPY"],
    });
  });
});

describe("Finnhub quote normalization", () => {
  it("uses the source timestamp and does not present a polled snapshot as live", () => {
    const now = exampleQuote.t * 1000 + 10_000;
    const result = parseFinnhubQuote("SPY", exampleQuote, now);
    expect(result).toMatchObject({
      symbol: "SPY", price: 109.25, previousClose: 110, change: -0.75, provider: "Finnhub", freshness: "DELAYED",
    });
    expect(result.changePercent).toBeCloseTo(-0.6818, 4);
    expect(result.observedAt).toBe(new Date(exampleQuote.t * 1000).toISOString());
    expect(result.retrievedAt).toBe(new Date(now).toISOString());
  });

  it("rejects zero quote placeholders and flags old quotes", () => {
    expect(() => parseFinnhubQuote("SPY", {...exampleQuote, c: 0})).toThrow(/No qualifying/);
    expect(parseFinnhubQuote("SPY", exampleQuote, exampleQuote.t * 1000 + 90 * 60_000).freshness).toBe("STALE");
  });

  it("deduplicates concurrent refreshes and retains the validated quote until its sampling window ends", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "test-only");
    const fetcher = vi.fn(async () => Response.json({...exampleQuote, t: Math.floor(Date.now() / 1000)}));
    vi.stubGlobal("fetch", fetcher);
    const [first, second] = await Promise.all([getMarketQuotes(["VT"]), getMarketQuotes(["VT"])]);
    expect(first).toEqual(second);
    expect(first.data[0]).toMatchObject({symbol: "VT", freshness: "DELAYED"});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]).toHaveLength(2);
    const call = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(call[0].searchParams.has("token")).toBe(false);
    expect(call[1].headers).toEqual({"X-Finnhub-Token": "test-only"});
  });

  it("reclassifies a cached quote from its observation time", async () => {
    vi.useFakeTimers({toFake: ["Date"]});
    const now = Date.now();
    vi.stubEnv("FINNHUB_API_KEY", "test-only");
    const fetcher = vi.fn(async () => Response.json({
      ...exampleQuote, t: Math.floor((now - 19 * 60_000 - 45_000) / 1000),
    }));
    vi.stubGlobal("fetch", fetcher);
    const first = await getMarketQuotes(["DIA"]);
    expect(first.data[0]?.freshness).toBe("DELAYED");
    vi.setSystemTime(now + 30_000);
    const second = await getMarketQuotes(["DIA"]);
    expect(second.data[0]?.freshness).toBe("STALE");
    expect(second.data[0]?.retrievedAt).toBe(first.data[0]?.retrievedAt);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retains a labelled stale snapshot for transient errors but removes it after access is denied", async () => {
    vi.useFakeTimers({toFake: ["Date"]});
    const now = Date.now();
    vi.stubEnv("FINNHUB_API_KEY", "test-only");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({...exampleQuote, t: Math.floor(now / 1000)}))
      .mockResolvedValueOnce(new Response(null, {status: 500}))
      .mockResolvedValueOnce(new Response(null, {status: 500}))
      .mockResolvedValueOnce(new Response(null, {status: 403}));
    vi.stubGlobal("fetch", fetcher);
    const first = await getMarketQuotes(["IWM"]);
    expect(first.state).toBe("ok");
    vi.setSystemTime(now + 61_000);
    const outage = await getMarketQuotes(["IWM"]);
    expect(outage.state).toBe("partial");
    expect(outage.data[0]).toMatchObject({freshness: "STALE", retrievedAt: first.data[0]?.retrievedAt});
    const denied = await getMarketQuotes(["IWM"]);
    expect(denied).toMatchObject({state: "unavailable", data: [], authorizationDeniedSymbols: ["IWM"]});
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("FRED observation normalization", () => {
  const example = {
    observations: [
      {date: "2026-01-07", value: "3.75", realtime_start: "2026-01-08"},
      {date: "2026-01-08", value: ".", realtime_start: "2026-01-09"},
      {date: "2026-01-06", value: "-0.18", realtime_start: "2026-01-07"},
    ],
  };

  it("scales percentage-point spread observations exactly once and rejects unknown units", () => {
    for (const units of ["Percent", "Percentage Points", "percentage point", "%"]) {
      expect(fredBasisPointScale(units)).toBe(100);
    }
    for (const units of ["  Basis   Points  ", "Basis Point", "bps", "BP"]) {
      expect(fredBasisPointScale(units)).toBe(1);
    }
    for (const units of [null, undefined, "", "Index", "Percent Change from Year Ago"]) {
      expect(fredBasisPointScale(units)).toBeNull();
    }
  });

  it("keeps original units, omits unavailable observations, and sorts by observation date", () => {
    expect(parseFredObservations(example)).toEqual([
      {date: "2026-01-06", value: -0.18},
      {date: "2026-01-07", value: 3.75},
    ]);
  });

  it("keeps first-availability dates distinct from observation dates", () => {
    const data = parseFredObservations(example, {initialRelease: true, asOf: "2026-01-07"});
    expect(data).toEqual([
      {date: "2026-01-06", value: -0.18, publicationDate: "2026-01-07", vintageDate: "2026-01-07"},
    ]);
    expect(parseFredObservations(example, {asOf: "2026-01-08"})[1]).toEqual({
      date: "2026-01-07", value: 3.75, vintageDate: "2026-01-08",
    });
  });

  it("validates metadata with server requests and requests an ALFRED vintage", async () => {
    vi.stubEnv("FRED_API_KEY", "test-only");
    const requests: [URL, RequestInit][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
      requests.push([url, init]);
      if (url.pathname.endsWith("observations")) return Response.json(example);
      return Response.json({seriess: [{
        id: "BAMLH0A0HYM2",
        units: "Percent",
        frequency_short: "D",
        observation_start: "2026-01-05",
        observation_end: "2026-01-08",
        last_updated: "2026-01-09 09:10:00-06",
      }]});
    }));
    const result = await getMacroSeries("BAMLH0A0HYM2", {asOf: "2026-01-07", initialRelease: true});
    expect(result.series).toMatchObject({units: "Percent", displayUnit: "bp"});
    expect(result.data).toHaveLength(1);
    const observationRequest = requests.find(([url]) => url.pathname.endsWith("observations"));
    expect(observationRequest?.[0].searchParams.get("realtime_end")).toBe("2026-01-07");
    expect(observationRequest?.[0].searchParams.get("output_type")).toBe("4");
    expect(observationRequest?.[1].cache).toBe("no-store");
  });

  it("does not release raw spread data when FRED metadata reports unrecognized units", async () => {
    vi.stubEnv("FRED_API_KEY", "test-only");
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => url.pathname.endsWith("observations")
      ? Response.json(example)
      : Response.json({seriess: [{
        id: "BAMLH0A0HYM2",
        units: "Index",
        frequency_short: "D",
        observation_start: "2026-01-05",
        observation_end: "2026-01-08",
        last_updated: "2026-01-09 09:10:00-06",
      }]})));
    expect(await getMacroSeries("BAMLH0A0HYM2")).toMatchObject({
      state: "unavailable", freshness: "UNAVAILABLE", data: [], series: null,
      message: expect.stringContaining("recognized unit"),
    });
  });

  it("queries published future release dates and does not manufacture release times", async () => {
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
    vi.stubEnv("FRED_API_KEY", "test-only");
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      expect(url.pathname).toBe("/fred/releases/dates");
      expect(url.searchParams.get("include_release_dates_with_no_data")).toBe("true");
      return Response.json({release_dates: [
        {release_id: 10, release_name: "Example price index release", date: "2027-01-19"},
        {release_id: 11, release_name: "Out-of-window release", date: "2027-02-01"},
      ]});
    }));
    const result = await getEconomicCalendar({start: "2027-01-01", end: "2027-01-31"});
    expect(result.state).toBe("ok");
    expect(result.data).toEqual([{
      id: 10, name: "Example price index release", date: "2027-01-19", provider: "FRED",
      sourceUrl: "https://fred.stlouisfed.org/release?rid=10",
    }]);
  });
});

describe("daily history and request limits", () => {
  it("uses compact Alpha Vantage history without inventing adjusted prices or future candles", async () => {
    vi.stubEnv("TWELVE_DATA_API_KEY", "test-only");
    vi.stubEnv("TWELVE_DATA_DISPLAY_AUTHORIZED", "false");
    vi.stubEnv("FMP_API_KEY", "");
    vi.stubEnv("ALPHA_VANTAGE_API_KEY", "test-only");
    const bar = {"1. open": "110", "2. high": "120", "3. low": "100", "4. close": "115", "5. volume": "5"};
    const fetcher = vi.fn(async (url: URL) => {
      expect(url.hostname).toBe("www.alphavantage.co");
      expect(url.searchParams.get("outputsize")).toBe("compact");
      return Response.json({
        "Meta Data": {"2. Symbol": "SPY"},
        "Time Series (Daily)": {"2026-01-07": bar, "2026-01-08": bar, "2999-01-01": bar},
      });
    });
    vi.stubGlobal("fetch", fetcher);
    const result = await getMarketHistory("SPY", {start: "2026-01-07", end: "2026-01-08"});
    expect(result.state).toBe("ok");
    expect(result.data.map(({date, close, adjustedClose}) => [date, close, adjustedClose])).toEqual([
      ["2026-01-07", 115, null], ["2026-01-08", 115, null],
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("respects cooling off after a rate limit without retrying", async () => {
    const transport = createTransport({provider: "Fixture", minuteBudget: 10});
    const fetcher = vi.fn(async () => new Response(null, {status: 429, headers: {"retry-after": "120"}}));
    vi.stubGlobal("fetch", fetcher);
    const url = new URL("https://example.test");
    await expect(transport.get(url, value => value)).rejects.toThrow(/rate limit reached/i);
    await expect(transport.get(url, value => value)).rejects.toThrow(/cooldown/i);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(transport.health(true, "")).toMatchObject({state: "unavailable", requestCount: 1, failedRequests: 1});
  });

  it("preserves the longest active Retry-After across concurrent responses", async () => {
    vi.useFakeTimers({toFake: ["Date"]});
    const now = Date.now();
    const transport = createTransport({provider: "Fixture", minuteBudget: 10});
    let shortResponse: (response: Response) => void = () => {};
    const pending = new Promise<Response>(resolve => { shortResponse = resolve; });
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, {status: 429, headers: {"retry-after": "120"}}))
      .mockReturnValueOnce(pending);
    vi.stubGlobal("fetch", fetcher);
    const url = new URL("https://example.test");
    const long = transport.get(url, value => value);
    const short = transport.get(url, value => value);
    await expect(long).rejects.toThrow(/rate limit reached/i);
    shortResponse(new Response(null, {status: 429, headers: {"retry-after": "30"}}));
    await expect(short).rejects.toThrow(/rate limit reached/i);
    vi.setSystemTime(now + 90_000);
    await expect(transport.get(url, value => value)).rejects.toThrow(/cooldown/i);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("public Treasury and New York Fed data", () => {
  it("returns SOFR percentages with source effective dates and a display notice", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      expect(url.pathname).toBe("/api/rates/secured/sofr/last/2.json");
      return Response.json({refRates: [
        {effectiveDate: "2026-01-07", type: "SOFR", percentRate: 4.61},
        {effectiveDate: "2026-01-06", type: "SOFR", percentRate: 4.60},
      ]});
    }));
    const result = await getNyFedSofr(2);
    expect(result.data).toEqual([{date: "2026-01-06", value: 4.6}, {date: "2026-01-07", value: 4.61}]);
    expect(result.series).toMatchObject({unit: "%", provider: "New York Fed"});
    expect(result.series.notice).toContain("Terms of Use");
    expect(result.freshness).toBe("STALE");
  });

  it("uses the reported post-2022 TGA closing row, distinguishing it from opening cash and missing values", async () => {
    const closing = "Treasury General Account (TGA) Closing Balance";
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      expect(url.pathname).toMatch(/accounting\/dts\/operating_cash_balance$/);
      expect(url.searchParams.get("filter")).toContain(`account_type:eq:${closing}`);
      return Response.json({data: [
        {record_date: "2026-01-08", account_type: closing, open_today_bal: "810000"},
        {record_date: "2026-01-08", account_type: "Treasury General Account (TGA) Opening Balance", open_today_bal: "834000"},
        {record_date: "2026-01-07", account_type: closing, open_today_bal: "null"},
        {record_date: "2026-01-06", account_type: closing, open_today_bal: "800000"},
      ]});
    }));
    const result = await getTreasuryCashBalance({start: "2026-01-06", end: "2026-01-08"});
    expect(result.data).toEqual([{date: "2026-01-06", value: 800_000}, {date: "2026-01-08", value: 810_000}]);
    expect(result.series).toMatchObject({unit: "USD millions", provider: "U.S. Treasury Fiscal Data"});
  });

  it("keeps unavailable public data empty after an upstream error or empty release", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: URL) =>
      url.hostname === "markets.newyorkfed.org"
        ? new Response(null, {status: 429})
        : Response.json({data: []}),
    ));
    for (const result of await Promise.all([getNyFedSofr(2), getTreasuryCashBalance({limit: 2})])) {
      expect(result).toMatchObject({data: [], state: "unavailable", freshness: "UNAVAILABLE"});
      expect(result.message).toBeTruthy();
    }
  });
});

it("reports missing market-provider configuration without contacting upstream", async () => {
  for (const key of ["FRED_API_KEY", "FINNHUB_API_KEY", "TWELVE_DATA_API_KEY", "FMP_API_KEY", "ALPHA_VANTAGE_API_KEY"]) {
    vi.stubEnv(key, "");
  }
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const result of await Promise.all([getMacroSeries("VIXCLS"), getMarketQuotes(["SPY"]), getMarketHistory("SPY")])) {
    expect(result).toMatchObject({data: [], state: "unconfigured"});
  }
  expect(fetcher).not.toHaveBeenCalled();
});
