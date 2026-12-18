import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAiCompanyFinancials,
  parseAiCompanyFacts,
} from "../lib/intelligence/companyfacts";

const year = {
  start: "2025-06-01",
  end: "2026-05-31",
  filed: "2026-06-22",
  form: "10-K",
  accn: "0000000000-26-000001",
};
const quarter = {
  end: "2026-08-31",
  filed: "2026-09-15",
  form: "10-Q",
  accn: "0000000000-26-000002",
};
const amended = {
  ...quarter,
  filed: "2026-10-01",
  form: "10-Q/A",
  accn: "0000000000-26-000003",
};
const facts = (...rows: unknown[]) => ({ units: { USD: rows } });
const issuer = (tags: Record<string, unknown>) => ({
  cik: 1341439,
  entityName: "Test Oracle fixture",
  facts: { "us-gaap": tags },
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("SEC CompanyFacts", () => {
  it("uses explicit combined debt and aligns independent balance and annual dates", () => {
    const data = parseAiCompanyFacts(
      "ORCL",
      issuer({
        CashAndCashEquivalentsAtCarryingValue: facts({
          ...quarter,
          val: 20_000_000,
        }),
        DebtLongtermAndShorttermCombinedAmount: facts({
          ...quarter,
          val: 50_000_000,
        }),
        LongTermDebtCurrent: facts({ ...quarter, val: 6_000_000 }),
        LongTermDebtNoncurrent: facts({ ...quarter, val: 33_000_000 }),
        ShortTermBorrowings: facts({ ...quarter, val: 11_000_000 }),
        NetCashProvidedByUsedInOperatingActivities: facts({
          ...year,
          val: 30_000_000,
        }),
        PaymentsToAcquirePropertyPlantAndEquipment: facts(
          { ...year, val: 10_000_000 },
          {
            ...quarter,
            start: "2026-06-01",
            val: 2_000_000,
          },
        ),
        RevenueFromContractWithCustomerExcludingAssessedTax: facts({
          ...year,
          val: 42_000_000,
        }),
      }),
    );

    expect(data.balance).toEqual({
      accession: quarter.accn,
      filedAt: quarter.filed,
      periodEnd: quarter.end,
      cashUsd: 20_000_000,
      debtUsd: 50_000_000,
      netDebtUsd: 30_000_000,
      debtBasis: "Reported total short- and long-term debt",
    });
    expect(data.annual).toEqual({
      accession: year.accn,
      filedAt: year.filed,
      periodStart: year.start,
      periodEnd: year.end,
      operatingCashFlowUsd: 30_000_000,
      capexUsd: 10_000_000,
      freeCashFlowUsd: 20_000_000,
      revenueUsd: 42_000_000,
    });
  });

  it("labels long-term-only debt and honors explicit zeros", () => {
    const input = {
      CashAndCashEquivalentsAtCarryingValue: facts({ ...quarter, val: 20 }),
      LongTermDebtCurrent: facts({ ...quarter, val: 0 }),
      LongTermDebtNoncurrent: facts({ ...quarter, val: 11 }),
    };

    expect(parseAiCompanyFacts("ORCL", issuer(input)).balance).toMatchObject({
      debtUsd: 11,
      netDebtUsd: -9,
      debtBasis: "Current and noncurrent long-term debt only",
    });
    expect(
      parseAiCompanyFacts(
        "ORCL",
        issuer({
          ...input,
          ShortTermBorrowings: facts({ ...quarter, val: 12 }),
        }),
      ).balance,
    ).toMatchObject({
      debtUsd: 23,
      netDebtUsd: 3,
      debtBasis:
        "Current and noncurrent long-term debt plus reported short-term borrowings",
    });
  });

  it("does not splice across accessions, fiscal periods, or forms", () => {
    const data = parseAiCompanyFacts(
      "ORCL",
      issuer({
        CashAndCashEquivalentsAtCarryingValue: facts(
          { ...quarter, val: 20 },
          { ...amended, val: 24 },
        ),
        LongTermDebtCurrent: facts({ ...quarter, val: 10 }),
        LongTermDebtNoncurrent: facts({ ...amended, val: 100 }),
        NetCashProvidedByUsedInOperatingActivities: facts({ ...year, val: 30 }),
        PaymentsToAcquirePropertyPlantAndEquipment: facts(
          { ...year, start: "2025-05-31", val: 10 },
          { ...year, form: "10-Q", start: "2025-06-01", val: 5 },
        ),
        Revenues: facts({ ...year, val: 500 }),
      }),
    );
    expect(data.balance).toMatchObject({
      accession: amended.accn,
      cashUsd: 24,
      debtUsd: null,
      netDebtUsd: null,
    });
    expect(data.annual).toMatchObject({
      accession: year.accn,
      operatingCashFlowUsd: 30,
      revenueUsd: 500,
      freeCashFlowUsd: null,
      capexUsd: null,
    });
  });

  it("excludes conflicting tags, mismatched issuers and other currencies", () => {
    const input = issuer({
      CashAndCashEquivalentsAtCarryingValue: facts(
        { ...quarter, val: 11 },
        { ...quarter, val: 12 },
      ),
      DebtLongtermAndShorttermCombinedAmount: {
        units: { EUR: [{ ...quarter, val: 98 }] },
      },
      NetCashProvidedByUsedInOperatingActivities: facts({ ...year, val: -100 }),
      PaymentsToAcquirePropertyPlantAndEquipment: facts({ ...year, val: -10 }),
      SalesRevenueNet: facts({ ...year, val: 0 }),
    });
    expect(parseAiCompanyFacts("ORCL", input)).toMatchObject({
      balance: { cashUsd: null, debtUsd: null, netDebtUsd: null },
      annual: {
        operatingCashFlowUsd: -100,
        capexUsd: null,
        freeCashFlowUsd: null,
        revenueUsd: 0,
      },
    });
    expect(() => parseAiCompanyFacts("MSFT", input)).toThrow(
      "could not verify this issuer",
    );
  });

  it("does not call SEC without the configured contact identity", async () => {
    vi.stubEnv("ENABLE_SEC", "true");
    vi.stubEnv("SEC_USER_AGENT", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(getAiCompanyFinancials()).resolves.toMatchObject({
      state: "unconfigured",
      data: [],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
