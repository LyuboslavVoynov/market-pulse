import { describe, expect, it } from "vitest";
import {
  analyzeMarket,
  buildLiquidityProxy,
  calculateCorrelationMatrix,
  calculateRisk,
  evaluateBacktest,
  evaluateMarketAlerts,
  impliedDefaultProbability,
  spreadToBasisPoints,
  visibleSeries,
} from "../lib/analytics";
import type { SeriesPoint } from "../lib/analytics";
import {
  compareSecHoldings,
  parseCftcRows,
  parseDtccCsv,
  parseSecHoldings,
  parseSecSubmissions,
  resolveDtccLifecycles,
} from "../lib/intelligence";

const sequence = (
  count: number,
  transform: (index: number) => number,
): SeriesPoint[] =>
  Array.from({ length: count }, (_, index) => ({
    date: new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10),
    value: transform(index),
  }));

describe("MarketPulse analytics", () => {
  it("converts percentage points exactly once and preserves basis points", () => {
    expect(spreadToBasisPoints(3.75, "percent")).toBe(375);
    expect(spreadToBasisPoints(375, "bp")).toBe(375);
    expect(spreadToBasisPoints(NaN, "bp")).toBeNull();
    const result = analyzeMarket({
      macro: { BAMLH0A0HYM2: [{ date: "2025-01-02", value: 375 }] },
      spreadUnits: { BAMLH0A0HYM2: "bp" },
      asOf: "2025-01-03",
    });
    expect(result.credit[0].basisPoints).toBe(375);
    expect(result.credit[1].basisPoints).toBeNull();
  });

  it("enforces publication and vintage dates in historical views", () => {
    const points = [
      { date: "2025-01-01", value: 2, publicationDate: "2025-01-04" },
      {
        date: "2025-01-01",
        value: 3,
        vintageDate: "2025-01-10",
        publicationDate: "2025-01-04",
      },
      { date: "2025-01-02", value: 6 },
      { date: "2025-02-30", value: 7 },
    ];
    expect(
      visibleSeries(points, {
        asOf: "2025-01-05",
        requirePublication: true,
      }).map((point) => point.value),
    ).toEqual([2]);
    expect(
      visibleSeries(points, {
        asOf: "2025-01-10",
        requirePublication: true,
      }).map((point) => point.value),
    ).toEqual([3]);
  });

  it("aligns liquidity on common dates and normalizes millions and billions", () => {
    const macro = {
      WALCL: [
        { date: "2025-01-01", value: 7_000_000, publicationDate: "2025-01-02" },
      ],
      WTREGEN: [
        { date: "2025-01-01", value: 600_000, publicationDate: "2025-01-03" },
      ],
      RRPONTSYD: [
        { date: "2024-12-31", value: 100, publicationDate: "2024-12-31" },
        { date: "2025-01-02", value: 300 },
      ],
    };
    expect(buildLiquidityProxy(macro, { asOf: "2025-01-02" })).toEqual([]);
    expect(buildLiquidityProxy(macro, { asOf: "2025-01-03" })).toMatchObject([
      { date: "2025-01-01", value: 6300, publicationDate: "2025-01-03" },
    ]);
  });

  it("returns unavailable for missing and stale data and discloses what contributes", () => {
    const missing = calculateRisk({ macro: {}, asOf: "2025-01-31" });
    expect(missing).toMatchObject({
      score: null,
      regime: "Unavailable",
      coverage: 0,
    });
    const macro = {
      BAMLH0A0HYM2: sequence(
        31,
        (index) => index / 10 + (index === 30 ? 3 : 0),
      ),
      BAMLC0A0CM: sequence(31, (index) => index / 30),
      VIXCLS: sequence(31, (index) => index + 10),
      NFCI: sequence(31, (index) => index / 20),
    };
    const result = calculateRisk(
      { macro, asOf: "2025-01-31" },
      { minCoverage: 45 },
    );
    expect(result).toMatchObject({
      score: expect.any(Number),
      regime: "High stress",
      coverage: 50,
    });
    expect(
      result.components.find((component) => component.key === "positioning"),
    ).toMatchObject({ score: null, contribution: null });
    expect(calculateRisk({ macro, asOf: "2025-04-01" }).score).toBeNull();
  });

  it("does not estimate volatility or correlation from insufficient histories", () => {
    const prices = {
      SPY: sequence(25, (index) => (index + 20) ** 2),
      QQQ: sequence(25, (index) => (index + 20) ** 2 * 2),
    };
    expect(calculateCorrelationMatrix(prices).matrix[0][1]).toEqual({
      coefficient: 1,
      count: 24,
    });
    expect(
      calculateCorrelationMatrix(prices, { minReturns: 25 }).matrix[0][1]
        .coefficient,
    ).toBeNull();
    expect(
      analyzeMarket({ macro: {}, prices }).volatility.realized60d,
    ).toBeNull();
  });

  it("calculates risk-neutral implied default probability using the recovery assumption", () => {
    expect(impliedDefaultProbability(100, 5)).toBeCloseTo(
      1 - Math.exp((-0.01 / 0.6) * 5),
    );
    expect(impliedDefaultProbability(100, 5, 1)).toBeNull();
  });

  it("evaluates signals from the close after publication and omits incomplete periods", () => {
    const result = evaluateBacktest(
      [
        { id: "valid", observedAt: "2025-01-01", availableAt: "2025-01-03" },
        { id: "invalid", observedAt: "2025-01-05", availableAt: "2025-01-02" },
      ],
      sequence(20, (index) => 100 + index),
      { dateTo: "2025-01-20" },
    );
    expect(result.records).toHaveLength(1);
    expect(result.records[0].entryDate).toBe("2025-01-04");
    expect(result.summary[0].sampleSize).toBe(1);
    expect(result.summary[0].averageReturnPct).toBeCloseTo(
      100 * (108 / 103 - 1),
    );
    expect(result.summary[1]).toMatchObject({
      sampleSize: 0,
      averageReturnPct: null,
    });
  });

  it("does not re-trigger unchanged or stale threshold alerts", () => {
    const macro = {
      VIXCLS: [
        { date: "2025-01-27", value: 24 },
        { date: "2025-01-29", value: 26 },
      ],
    };
    const alerts = evaluateMarketAlerts({ macro, asOf: "2025-01-29" });
    expect(alerts).toMatchObject([
      { id: "vix-25:2025-01-29", source: "FRED", current: 26, previous: 24 },
    ]);
    expect(
      evaluateMarketAlerts({ macro, asOf: "2025-01-30", recentAlerts: alerts }),
    ).toEqual([]);
    expect(evaluateMarketAlerts({ macro, asOf: "2025-02-08" })).toEqual([]);
  });
});

describe("official positioning and credit report adapters", () => {
  it("parses CFTC positioning without implying publication on observation day", () => {
    const payload = [
      {
        report_date_as_yyyy_mm_dd: "2025-03-04T00:00:00.000",
        cftc_contract_market_code: "13874A",
        open_interest_all: "4000",
        lev_money_positions_long: "900",
        lev_money_positions_short: "1600",
      },
      {
        report_date_as_yyyy_mm_dd: "2025-02-25T00:00:00.000",
        cftc_contract_market_code: "13874A",
        open_interest_all: "4000",
        lev_money_positions_long: "800",
        lev_money_positions_short: "1700",
      },
    ];
    expect(parseCftcRows(payload)[0]).toMatchObject({
      observationDate: "2025-03-04",
      publicationDate: null,
      category: "Leveraged money",
      net: -700,
      netPercent: -17.5,
      change1w: 200,
      percentile52w: null,
    });
  });

  it("keeps original SEC report dates, publication timestamps and valuation units", () => {
    const data = {
      name: "Sample Manager",
      filings: {
        recent: {
          accessionNumber: ["0001193125-26-463399"],
          form: ["13F-HR"],
          reportDate: ["2026-09-30"],
          filingDate: ["2026-11-16"],
          acceptanceDateTime: ["2026-11-16T21:00:04Z"],
        },
      },
    };
    expect(parseSecSubmissions("1067983", data)[0]).toMatchObject({
      reportDate: "2026-09-30",
      filedAt: "2026-11-16",
      acceptedAt: "2026-11-16T21:00:04.000Z",
    });
    const xml =
      "<ns:infoTable><ns:nameOfIssuer>Sample &amp; Co</ns:nameOfIssuer><ns:cusip>123456789</ns:cusip>" +
      "<ns:value>250</ns:value><ns:shrsOrPrnAmt><ns:sshPrnamt>200</ns:sshPrnamt>" +
      "<ns:sshPrnamtType>SH</ns:sshPrnamtType></ns:shrsOrPrnAmt></ns:infoTable>";
    expect(parseSecHoldings(xml, "2022-12-31")[0]).toMatchObject({
      issuer: "Sample & Co",
      valueUsd: 250_000,
      sharesOrPrincipal: 200,
    });
    expect(parseSecHoldings(xml, "2023-01-03")[0].valueUsd).toBe(250);
  });

  it("preserves long dissemination IDs and never treats fixed coupons or price as market spread", () => {
    const columns =
      "Dissemination Identifier,Original Dissemination Identifier,Action type,Asset Class,Execution Timestamp,Expiration Date,Underlying Asset Name,Notional amount-Leg 1,Fixed rate-Leg 1,Price,Price notation";
    const sample =
      '90071992547409930001,,NEWT,CR,2025-12-13T10:01:00Z,2030-12-20,"Sample, Inc.","5,000,000+",0.01,0.023,1';
    const parsed = parseDtccCsv(columns + "\r\n" + sample + "\r\n" + sample);
    expect(parsed.duplicates).toBe(1);
    expect(parsed.rows[0]).toMatchObject({
      disseminationId: "90071992547409930001",
      referenceEntity: "Sample, Inc.",
      notional: 5_000_000,
      notionalCapped: true,
      fixedCoupon: 0.01,
      reportedPrice: 0.023,
      spreadBps: null,
      spreadMethodology: "unavailable",
    });
    const amendment =
      '90071992547409930002,90071992547409930001,CORR,CR,2025-12-13T10:01:00Z,2030-12-20,"Sample, Inc.",5000000,0.01,0.023,1';
    expect(
      parseDtccCsv(
        columns + ",Explicit Market Spread BPS\n" + amendment + ",127.3",
      ).rows[0].spreadBps,
    ).toBe(127.3);
  });

  it("keeps DTCC state separate from new executions and marks orphan corrections for review", () => {
    const source = [
      "Dissemination Identifier,Original Dissemination Identifier,Action Type,Execution Timestamp,Event timestamp",
      "1,,NEWT,2025-12-13T10:01:00Z,2025-12-13T10:01:00Z",
      "2,1,CORR,2025-12-13T10:01:00Z,2025-12-13T13:00:00Z",
      "3,2,EROR,2025-12-13T10:01:00Z,2025-12-13T15:00:00Z",
      "4,999,CORR,2025-12-13T10:01:00Z,2025-12-13T17:00:00Z",
    ].join("\n");
    expect(resolveDtccLifecycles(parseDtccCsv(source).rows)).toMatchObject([
      {
        original: { disseminationId: "1" },
        latest: { disseminationId: "3" },
        state: "errored",
      },
      { original: null, latest: { disseminationId: "4" }, state: "review" },
    ]);
  });

  it("separates a share-count change from a change in reported market value", () => {
    const filing = {
      cik: "1",
      manager: "Sample",
      accession: "0000000001-25-000001",
      form: "13F-HR",
      reportDate: "2025-03-31",
      filedAt: "2025-05-14",
      acceptedAt: null,
      sourceUrl: "",
    };
    const holding = {
      issuer: "Sample equity",
      cusip: "123456789",
      valueUsd: 100,
      sharesOrPrincipal: 3,
      amountType: "SH" as const,
      option: null,
    };
    const prior = { filing, holdings: [holding] };
    const current = {
      filing: { ...filing, reportDate: "2025-06-30" },
      holdings: [{ ...holding, valueUsd: 110 }],
    };
    expect(compareSecHoldings(prior, current)).toMatchObject([
      {
        change: "unchanged",
        oldAmount: 3,
        newAmount: 3,
        oldValue: 100,
        newValue: 110,
      },
    ]);
    expect(
      compareSecHoldings(prior, {
        ...current,
        filing: { ...current.filing, form: "13F-HR/A" },
      }),
    ).toBeNull();
  });
});
