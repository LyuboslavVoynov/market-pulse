import { z } from "zod";
import { calendarDate } from "../analytics/series";
import {
  createTransport,
  failureMessage,
  ProviderError,
} from "../providers/transport";
import type { ProviderResult } from "../providers/types";

const SEC = createTransport({
  provider: "SEC EDGAR",
  minuteBudget: 18,
  retries: 1,
  timeoutMs: 6500,
});
export const SEC_MANAGERS = {
  "1067983": "Berkshire Hathaway",
  "1350694": "Bridgewater Associates",
  "1423053": "Citadel Advisors",
  "1273087": "Millennium Management",
  "1037389": "Renaissance Technologies",
  "1603466": "Point72 Asset Management",
  "1336528": "Pershing Square Capital Management",
  "1040273": "Third Point",
} as const;

const submissionsSchema = z.object({
  name: z.string(),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()),
      form: z.array(z.string()),
      reportDate: z.array(z.string()),
      filingDate: z.array(z.string()),
      acceptanceDateTime: z.array(z.string()).optional(),
    }),
  }),
});

export interface SecFiling {
  cik: string;
  manager: string;
  accession: string;
  form: string;
  reportDate: string | null;
  filedAt: string;
  acceptedAt: string | null;
  sourceUrl: string;
}

const allowedForms = new Set([
  "13F-HR",
  "13F-HR/A",
  "13F-NT",
  "13F-NT/A",
  "4",
  "4/A",
  "8-K",
  "8-K/A",
  "10-Q",
  "10-Q/A",
  "10-K",
  "10-K/A",
]);

export function parseSecSubmissions(cik: string, data: unknown): SecFiling[] {
  const {
    name,
    filings: { recent },
  } = submissionsSchema.parse(data);
  const records: SecFiling[] = [];
  for (const [index, accession] of recent.accessionNumber.entries()) {
    const form = recent.form[index];
    const filedAt = calendarDate(recent.filingDate[index] ?? "");
    if (
      !/^\d{10}-\d{2}-\d{6}$/.test(accession) ||
      !allowedForms.has(form) ||
      !filedAt
    )
      continue;
    const timestamp = recent.acceptanceDateTime?.[index];
    records.push({
      cik,
      manager: name,
      accession,
      form,
      reportDate: calendarDate(recent.reportDate[index] ?? ""),
      filedAt,
      acceptedAt:
        timestamp &&
        Number.isFinite(Date.parse(timestamp)) &&
        /(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)
          ? new Date(timestamp).toISOString()
          : null,
      sourceUrl: `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}/${accession}.txt`,
    });
  }
  return records.sort(
    (a, b) =>
      b.filedAt.localeCompare(a.filedAt) ||
      b.accession.localeCompare(a.accession),
  );
}

const cache = new Map<string, { data: SecFiling[]; expiresAt: number }>();
const pending = new Map<string, Promise<SecFiling[]>>();

function loadFilings(cik: string, headers: HeadersInit): Promise<SecFiling[]> {
  const cached = cache.get(cik);
  if (cached && cached.expiresAt > Date.now())
    return Promise.resolve(cached.data);
  const active = pending.get(cik);
  if (active) return active;
  const path = "/submissions/CIK" + cik.padStart(10, "0") + ".json";
  const request = SEC.get(
    new URL(path, "https://data.sec.gov"),
    (body) => parseSecSubmissions(cik, body),
    headers,
  )
    .then((data) => {
      if (cache.size >= 64 && !cache.has(cik)) {
        const earliest = cache.keys().next().value;
        if (earliest) cache.delete(earliest);
      }
      cache.set(cik, { data, expiresAt: Date.now() + 60 * 60 * 1000 });
      return data;
    })
    .finally(() => {
      pending.delete(cik);
    });
  pending.set(cik, request);
  return request;
}

export async function getSecFilings(
  cik?: string,
): Promise<ProviderResult<SecFiling[]>> {
  const userAgent = process.env.SEC_USER_AGENT?.trim();
  if (!userAgent || process.env.ENABLE_SEC === "false") {
    return {
      state: "unconfigured",
      data: [],
      message:
        "Set SEC_USER_AGENT to an identifying name and contact email to enable EDGAR.",
    };
  }
  const identifier = cik?.trim().replace(/^0+/, "");
  if (cik !== undefined && (!identifier || !/^\d{1,10}$/.test(identifier))) {
    return {
      state: "unavailable",
      data: [],
      message: "An SEC CIK must contain 1 to 10 digits and be nonzero.",
    };
  }
  const ids = identifier ? [identifier] : Object.keys(SEC_MANAGERS);
  const failures: Record<string, string> = {};
  const responses = await Promise.all(
    ids.map(async (id) => {
      try {
        return await loadFilings(id, { "User-Agent": userAgent });
      } catch (error) {
        failures[id] = failureMessage(error);
        return cache.get(id)?.data ?? [];
      }
    }),
  );
  const data = responses
    .flat()
    .sort((a, b) => b.filedAt.localeCompare(a.filedAt));
  return Object.keys(failures).length
    ? { state: data.length ? "partial" : "unavailable", data, failures }
    : { state: "ok", data };
}

export interface SecHolding {
  issuer: string;
  cusip: string;
  valueUsd: number;
  sharesOrPrincipal: number;
  amountType: "SH" | "PRN";
  option: "PUT" | "CALL" | null;
}

function decodeXmlText(value: string): string {
  const named: Record<string, string> = {
    lt: "<",
    gt: ">",
    amp: "&",
    quot: '"',
    apos: "'",
  };
  return value.replace(
    /&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g,
    (entity, name: string) => {
      if (name[0] !== "#") return named[name] ?? entity;
      const point =
        name[1] === "x"
          ? Number.parseInt(name.slice(2), 16)
          : Number(name.slice(1));
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : entity;
    },
  );
}

export function parseSecHoldings(text: string, filedAt: string): SecHolding[] {
  if (text.length > 10_000_000 || /<!DOCTYPE|<!ENTITY/i.test(text))
    throw new Error("Unsupported holdings document.");
  const fileDate = calendarDate(filedAt);
  if (!fileDate)
    throw new Error(
      "A valid SEC filing date is required to interpret valuation units.",
    );
  const valueScale = fileDate < "2023-01-03" ? 1000 : 1;
  const rowTags = text.matchAll(/<(\/?)(?:[\w.-]+:)?infoTable(?:\s[^<>]*)?>/gi);
  const read = (row: string, name: string) => {
    const match = row.match(
      new RegExp(
        "<(?:[\\w.-]+:)?" +
          name +
          ">\\s*([^<]*)<\\/(?:[\\w.-]+:)?" +
          name +
          ">",
        "i",
      ),
    );
    return match ? decodeXmlText(match[1].trim()) : "";
  };
  const holdings: SecHolding[] = [];
  let rowStart: number | undefined;
  for (const tag of rowTags) {
    if (!tag[1]) {
      rowStart = tag.index + tag[0].length;
      continue;
    }
    if (rowStart === undefined) continue;
    const row = text.slice(rowStart, tag.index);
    rowStart = undefined;
    const issuer = read(row, "nameOfIssuer");
    const cusip = read(row, "cusip").toUpperCase();
    const rawValue = read(row, "value");
    const shares = read(row, "sshPrnamt");
    const amountType = read(row, "sshPrnamtType").toUpperCase();
    const putCall = read(row, "putCall").toUpperCase();
    if (
      !issuer ||
      !/^[A-Z0-9]{9}$/.test(cusip) ||
      !/^\d+$/.test(rawValue) ||
      !/^\d+$/.test(shares)
    )
      continue;
    if (
      (amountType !== "SH" && amountType !== "PRN") ||
      (putCall && putCall !== "PUT" && putCall !== "CALL")
    )
      continue;
    const valueUsd = Number(rawValue) * valueScale;
    const sharesOrPrincipal = Number(shares);
    if (
      !Number.isSafeInteger(valueUsd) ||
      !Number.isSafeInteger(sharesOrPrincipal)
    )
      continue;
    holdings.push({
      issuer,
      cusip,
      valueUsd,
      sharesOrPrincipal,
      amountType,
      option: putCall === "PUT" || putCall === "CALL" ? putCall : null,
    });
  }
  return holdings;
}

let nextArchiveRequest = 0;

export async function getSecHoldings(
  filing: SecFiling,
): Promise<ProviderResult<SecHolding[]>> {
  const userAgent = process.env.SEC_USER_AGENT?.trim();
  if (!userAgent || process.env.ENABLE_SEC === "false")
    return { state: "unconfigured", data: [] };
  if (
    !/^\d{1,10}$/.test(filing.cik) ||
    !/^\d{10}-\d{2}-\d{6}$/.test(filing.accession) ||
    !/^13F-HR(?:\/A)?$/.test(filing.form)
  ) {
    return {
      state: "unavailable",
      data: [],
      message: "Select a valid SEC Form 13F holdings filing.",
    };
  }
  if (Date.now() < nextArchiveRequest) {
    return {
      state: "unavailable",
      data: [],
      message: "The EDGAR archive request budget is busy. Retry in a moment.",
    };
  }
  nextArchiveRequest = Date.now() + 1000;
  const url = new URL(
    "/Archives/edgar/data/" +
      filing.cik +
      "/" +
      filing.accession.replace(/-/g, "") +
      "/" +
      filing.accession +
      ".txt",
    "https://www.sec.gov",
  );
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": userAgent },
      signal: AbortSignal.timeout(6500),
      redirect: "error",
    });
    if (!response.ok || !response.body)
      throw new ProviderError("server", "SEC filing archive is unavailable.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 10_000_000) {
        await reader.cancel();
        throw new ProviderError(
          "response",
          "SEC filing exceeded the maximum supported size.",
        );
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = parseSecHoldings(text + decoder.decode(), filing.filedAt);
    return data.length
      ? { state: "ok", data }
      : {
          state: "unavailable",
          data,
          message: "No supported holdings rows in this SEC filing.",
        };
  } catch (error) {
    return { state: "unavailable", data: [], message: failureMessage(error) };
  }
}

interface SecHoldingPeriod {
  filing: SecFiling;
  holdings: readonly SecHolding[];
}

export function compareSecHoldings(
  prior: SecHoldingPeriod,
  current: SecHoldingPeriod,
) {
  // Amendments can add records rather than replacing the whole filing.
  // Only compare separate reporting periods on complete, non-amendment forms.
  if (
    prior.filing.cik !== current.filing.cik ||
    prior.filing.form !== "13F-HR" ||
    current.filing.form !== "13F-HR" ||
    !prior.filing.reportDate ||
    !current.filing.reportDate ||
    prior.filing.reportDate >= current.filing.reportDate ||
    !prior.holdings.length ||
    !current.holdings.length
  )
    return null;
  const group = (holdings: readonly SecHolding[]) => {
    const grouped = new Map<string, SecHolding>();
    for (const holding of holdings) {
      const key = [
        holding.cusip,
        holding.amountType,
        holding.option ?? "",
      ].join(":");
      const existing = grouped.get(key);
      grouped.set(
        key,
        existing
          ? {
              ...holding,
              valueUsd: existing.valueUsd + holding.valueUsd,
              sharesOrPrincipal:
                existing.sharesOrPrincipal + holding.sharesOrPrincipal,
            }
          : holding,
      );
    }
    return grouped;
  };
  const before = group(prior.holdings);
  const after = group(current.holdings);
  const total = (grouped: Map<string, SecHolding>) =>
    [...grouped.values()].reduce((sum, item) => sum + item.valueUsd, 0);
  const priorValue = total(before);
  const currentValue = total(after);
  return [...new Set([...before.keys(), ...after.keys()])].map((key) => {
    const previous = before.get(key);
    const latest = after.get(key);
    const oldAmount = previous?.sharesOrPrincipal ?? 0;
    const newAmount = latest?.sharesOrPrincipal ?? 0;
    const oldValue = previous?.valueUsd ?? 0;
    const newValue = latest?.valueUsd ?? 0;
    return {
      key,
      issuer: latest?.issuer ?? previous?.issuer,
      change: !previous
        ? "new"
        : !latest
          ? "closed"
          : newAmount > oldAmount
            ? "increased"
            : newAmount < oldAmount
              ? "reduced"
              : "unchanged",
      oldAmount,
      newAmount,
      oldValue,
      newValue,
      oldWeightPercent: priorValue > 0 ? (100 * oldValue) / priorValue : null,
      newWeightPercent:
        currentValue > 0 ? (100 * newValue) / currentValue : null,
    };
  });
}

export function getSecHealth() {
  return SEC.health(
    Boolean(process.env.SEC_USER_AGENT?.trim()) &&
      process.env.ENABLE_SEC !== "false",
    "Set SEC_USER_AGENT to an identifying name and contact email to enable EDGAR.",
  );
}
