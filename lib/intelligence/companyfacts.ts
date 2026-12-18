import { z } from "zod";
import {
  createTransport,
  failureMessage,
  ProviderError,
} from "../providers/transport";
import { isIsoDate, type ProviderResult } from "../providers/types";

export const AI_COMPANY_CIKS = {
  ORCL: "0001341439",
  NVDA: "0001045810",
  MSFT: "0000789019",
} as const;

type AiCompanySymbol = keyof typeof AI_COMPANY_CIKS;

const concepts = {
  cash: "CashAndCashEquivalentsAtCarryingValue",
  combinedDebt: "DebtLongtermAndShorttermCombinedAmount",
  shortTerm: "ShortTermBorrowings",
  longTermCurrent: "LongTermDebtCurrent",
  longTermNoncurrent: "LongTermDebtNoncurrent",
  operatingCashFlow: "NetCashProvidedByUsedInOperatingActivities",
  capex: "PaymentsToAcquirePropertyPlantAndEquipment",
  contractRevenue: "RevenueFromContractWithCustomerExcludingAssessedTax",
  salesRevenue: "SalesRevenueNet",
  revenue: "Revenues",
} as const;

const balanceConcepts = [
  concepts.cash,
  concepts.combinedDebt,
  concepts.shortTerm,
  concepts.longTermCurrent,
  concepts.longTermNoncurrent,
] as const;
const annualConcepts = [
  concepts.operatingCashFlow,
  concepts.capex,
  concepts.contractRevenue,
  concepts.salesRevenue,
  concepts.revenue,
] as const;

const companySchema = z.object({
  cik: z.union([
    z.number().int().nonnegative(),
    z.string().regex(/^\d{1,10}$/),
  ]),
  entityName: z.string().trim().min(1),
  facts: z.object({ "us-gaap": z.record(z.string(), z.unknown()) }),
});
const factListSchema = z.object({
  units: z.object({ USD: z.array(z.unknown()) }),
});
const factSchema = z.object({
  start: z.string().refine(isIsoDate).optional(),
  end: z.string().refine(isIsoDate),
  val: z.number().finite(),
  accn: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
  form: z.enum(["10-K", "10-K/A", "10-Q", "10-Q/A"]),
  filed: z.string().refine(isIsoDate),
});

type Concept = (typeof concepts)[keyof typeof concepts];
type FilingFact = z.infer<typeof factSchema>;
interface FactGroup {
  start?: string;
  end: string;
  filed: string;
  accession: string;
  facts: Map<Concept, number | null>;
}

interface FilingPeriod {
  periodEnd: string;
  filedAt: string;
  accession: string;
}

export interface AiCompanyFinancials {
  symbol: AiCompanySymbol;
  company: string;
  cik: string;
  sourceUrl: string;
  balance:
    | (FilingPeriod & {
        cashUsd: number | null;
        debtUsd: number | null;
        debtBasis:
          | "Reported total short- and long-term debt"
          | "Current and noncurrent long-term debt plus reported short-term borrowings"
          | "Current and noncurrent long-term debt only"
          | null;
        netDebtUsd: number | null;
      })
    | null;
  annual:
    | (FilingPeriod & {
        periodStart: string;
        operatingCashFlowUsd: number | null;
        capexUsd: number | null;
        freeCashFlowUsd: number | null;
        revenueUsd: number | null;
      })
    | null;
}

function groupFacts(
  tags: Record<string, unknown>,
  selected: readonly Concept[],
  include: (fact: FilingFact) => boolean,
): FactGroup[] {
  const groups = new Map<string, FactGroup>();
  for (const concept of selected) {
    const list = factListSchema.safeParse(tags[concept]);
    if (!list.success) continue;
    for (const item of list.data.units.USD) {
      const parsed = factSchema.safeParse(item);
      if (
        !parsed.success ||
        parsed.data.end > parsed.data.filed ||
        !include(parsed.data)
      )
        continue;
      const { start, end, val, accn, filed } = parsed.data;
      const key = [accn, filed, start ?? "", end].join(":");
      const group = groups.get(key) ?? {
        start,
        end,
        filed,
        accession: accn,
        facts: new Map<Concept, number | null>(),
      };
      const previous = group.facts.get(concept);
      // Conflicting duplicate facts in the same accession and period are ambiguous.
      group.facts.set(
        concept,
        previous !== undefined && previous !== val ? null : val,
      );
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort(
    (left, right) =>
      right.end.localeCompare(left.end) ||
      right.filed.localeCompare(left.filed) ||
      right.accession.localeCompare(left.accession) ||
      right.facts.size - left.facts.size,
  );
}

function basePeriod(group: FactGroup): FilingPeriod {
  return {
    periodEnd: group.end,
    filedAt: group.filed,
    accession: group.accession,
  };
}

function nonNegative(group: FactGroup, concept: Concept): number | null {
  const value = group.facts.get(concept);
  return typeof value === "number" && value >= 0 ? value : null;
}

function balanceSnapshot(
  group: FactGroup,
): NonNullable<AiCompanyFinancials["balance"]> {
  const cashUsd = nonNegative(group, concepts.cash);
  const combined = nonNegative(group, concepts.combinedDebt);
  const current = nonNegative(group, concepts.longTermCurrent);
  const noncurrent = nonNegative(group, concepts.longTermNoncurrent);
  const shortTerm = nonNegative(group, concepts.shortTerm);
  let debtUsd = combined;
  let debtBasis: NonNullable<AiCompanyFinancials["balance"]>["debtBasis"] =
    combined === null ? null : "Reported total short- and long-term debt";
  if (combined === null && current !== null && noncurrent !== null) {
    debtUsd = current + noncurrent + (shortTerm ?? 0);
    debtBasis =
      shortTerm === null
        ? "Current and noncurrent long-term debt only"
        : "Current and noncurrent long-term debt plus reported short-term borrowings";
  }
  return {
    ...basePeriod(group),
    cashUsd,
    debtUsd,
    debtBasis,
    netDebtUsd: debtUsd === null || cashUsd === null ? null : debtUsd - cashUsd,
  };
}

function annualSnapshot(
  group: FactGroup,
): NonNullable<AiCompanyFinancials["annual"]> {
  const operatingCashFlowUsd =
    group.facts.get(concepts.operatingCashFlow) ?? null;
  const capexUsd = nonNegative(group, concepts.capex);
  return {
    ...basePeriod(group),
    periodStart: group.start!,
    operatingCashFlowUsd,
    capexUsd,
    freeCashFlowUsd:
      operatingCashFlowUsd === null || capexUsd === null
        ? null
        : operatingCashFlowUsd - capexUsd,
    revenueUsd:
      nonNegative(group, concepts.contractRevenue) ??
      nonNegative(group, concepts.salesRevenue) ??
      nonNegative(group, concepts.revenue),
  };
}

function isAnnual(fact: FilingFact): boolean {
  if (!fact.start || (fact.form !== "10-K" && fact.form !== "10-K/A"))
    return false;
  const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86_400_000 + 1;
  return days >= 350 && days <= 385;
}

export function parseAiCompanyFacts(
  symbol: AiCompanySymbol,
  payload: unknown,
): AiCompanyFinancials {
  const parsed = companySchema.safeParse(payload);
  const cik = AI_COMPANY_CIKS[symbol];
  if (!parsed.success || String(parsed.data.cik).padStart(10, "0") !== cik) {
    throw new ProviderError(
      "response",
      "EDGAR CompanyFacts could not verify this issuer.",
    );
  }
  const tags = parsed.data.facts["us-gaap"];
  const [balance] = groupFacts(tags, balanceConcepts, (fact) => !fact.start);
  const [annual] = groupFacts(tags, annualConcepts, isAnnual);
  return {
    symbol,
    company: parsed.data.entityName,
    cik,
    sourceUrl: `https://www.sec.gov/edgar/browse/?CIK=${cik}`,
    balance: balance ? balanceSnapshot(balance) : null,
    annual: annual ? annualSnapshot(annual) : null,
  };
}

const transport = createTransport({
  provider: "SEC CompanyFacts",
  minuteBudget: 9,
  retries: 1,
  timeoutMs: 8_000,
});
const cached = new Map<
  AiCompanySymbol,
  { data: AiCompanyFinancials; expiresAt: number }
>();
let pending: Promise<ProviderResult<AiCompanyFinancials[]>> | undefined;

export function getAiCompanyFinancials(): Promise<
  ProviderResult<AiCompanyFinancials[]>
> {
  const userAgent = process.env.SEC_USER_AGENT?.trim();
  if (process.env.ENABLE_SEC === "false") {
    return Promise.resolve({
      state: "unconfigured",
      data: [],
      message: "SEC data is disabled.",
    });
  }
  if (!userAgent) {
    return Promise.resolve({
      state: "unconfigured",
      data: [],
      message:
        "Set SEC_USER_AGENT to an identifying name and contact email to enable SEC financials.",
    });
  }
  if (pending) return pending;
  const failures: Record<string, string> = {};
  const symbols = Object.keys(AI_COMPANY_CIKS) as AiCompanySymbol[];
  pending = Promise.all(
    symbols.map(async (symbol) => {
      const prior = cached.get(symbol);
      if (prior && prior.expiresAt > Date.now()) return prior.data;
      const url = new URL(
        `https://data.sec.gov/api/xbrl/companyfacts/CIK${AI_COMPANY_CIKS[symbol]}.json`,
      );
      try {
        const row = await transport.get(
          url,
          (payload) => parseAiCompanyFacts(symbol, payload),
          { "User-Agent": userAgent },
        );
        if (!row.balance && !row.annual) {
          throw new ProviderError(
            "response",
            "This issuer has no qualifying SEC financial periods.",
          );
        }
        cached.set(symbol, { data: row, expiresAt: Date.now() + 60 * 60_000 });
        return row;
      } catch (error) {
        failures[symbol] = failureMessage(error);
        return prior?.data;
      }
    }),
  )
    .then((rows) => {
      const data = rows.filter(
        (row): row is AiCompanyFinancials => row !== undefined,
      );
      if (Object.keys(failures).length) {
        return {
          data,
          failures,
          state: data.length ? ("partial" as const) : ("unavailable" as const),
          message: data.length
            ? "Some SEC financials could not be refreshed."
            : "SEC financials are unavailable.",
        };
      }
      return { state: "ok" as const, data };
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

export function getCompanyFactsHealth() {
  return transport.health(
    Boolean(process.env.SEC_USER_AGENT?.trim()) &&
      process.env.ENABLE_SEC !== "false",
    "Set SEC_USER_AGENT to an identifying name and contact email to enable SEC financials.",
  );
}
