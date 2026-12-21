import { afterEach, describe, expect, it, vi } from "vitest";
import { fredBasisPointScale, getEconomicCalendar, getMacroSeries, parseFredObservations } from "../lib/providers/fred";
import { getMarketHistory } from "../lib/providers/history";
import { getAlpacaQuotes as getConfiguredQuotes } from "../lib/providers/alpaca";
import { createTransport } from "../lib/providers/transport";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Alpaca IEX quote normalization", () => {
  function configureAlpaca() {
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

  it("flags authorization failures when Alpaca denies access", async () => {
    configureAlpaca();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 403 })));

    expect(await getConfiguredQuotes(["SPY"])).toMatchObject({
      state: "unavailable", data: [], authorizationDeniedSymbols: ["SPY"],
    });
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

  it("loads only Alpaca IEX daily bars and omits invalid prices",async()=>{
    vi.stubEnv("ALPACA_API_KEY_ID","test");
    vi.stubEnv("ALPACA_API_SECRET_KEY","test");
    vi.stubGlobal("fetch",vi.fn(async()=>Response.json({bars:{SPY:[
      {t:"2024-12-16T05:00:00Z",o:100,h:103,l:99,c:101,v:5},
      {t:"2024-12-17T05:00:00Z",o:100,h:103,l:99,c:108,v:5}
    ]}})));
    const result=await getMarketHistory("SPY",{start:"2024-12-15",end:"2024-12-18"});
    expect(result.data).toMatchObject([{symbol:"SPY",date:"2024-12-16",close:101}]);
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
