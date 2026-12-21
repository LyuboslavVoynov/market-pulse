import { calendarDate } from "../analytics/series";

export const DTCC_MAX_BYTES = 4_000_000;
const MAX_ROWS = 15_000;
const SPREAD_UNAVAILABLE =
  "Market spread unavailable — insufficient pricing information.";

export interface DtccEvent {
  disseminationId: string;
  originalDisseminationId: string | null;
  action: string;
  eventType: string | null;
  executionAt: string | null;
  eventAt: string | null;
  disseminatedAt: string | null;
  effectiveDate: string | null;
  maturityDate: string | null;
  referenceEntity: string | null;
  referenceId: string | null;
  referenceIdSource: string | null;
  productId: string | null;
  productLabel: string | null;
  currency: string | null;
  notional: number | null;
  notionalCapped: boolean;
  reportedPrice: number | null;
  priceNotation: string | null;
  fixedCoupon: number | null;
  upfrontPayment: number | null;
  cleared: string | null;
  seniority: string | null;
  restructuring: string | null;
  spreadBps: number | null;
  spreadMethodology: "explicit market spread" | "unavailable";
}

export interface DtccRow extends DtccEvent {
  raw: Record<string, string>;
}

function readCsv(text: string): string[][] {
  if (new TextEncoder().encode(text).byteLength > DTCC_MAX_BYTES)
    throw new Error("The maximum CSV size is 4 MB.");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let hasField = false;
  const source = text.replace(/^\uFEFF/, "");
  function finishField() {
    row.push(field);
    field = "";
    closedQuote = false;
    hasField = false;
    if (row.length > 256)
      throw new Error("The CSV contains more than 256 columns.");
  }
  function finishRow() {
    finishField();
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    if (rows.length > MAX_ROWS + 1)
      throw new Error("The maximum import is 15,000 rows.");
  }
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = false;
        closedQuote = true;
      }
    } else if (char === ",") finishField();
    else if (char === "\n" || char === "\r") {
      finishRow();
      if (char === "\r" && source[index + 1] === "\n") index++;
    } else if (closedQuote) {
      if (char !== " " && char !== "\t")
        throw new Error("Invalid content after a quoted CSV field.");
    } else if (char === '"' && !hasField) {
      quoted = true;
      hasField = true;
    } else {
      if (char === '"')
        throw new Error("Invalid quote in an unquoted CSV field.");
      field += char;
      hasField = true;
    }
    if (field.length > 32_768)
      throw new Error("A CSV field exceeds the maximum field length.");
  }
  if (quoted) throw new Error("The CSV contains an unclosed quote.");
  if (field || row.length || hasField) finishRow();
  return rows;
}

function headerKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z\d]+/g, " ")
    .trim();
}

function amount(value: string | null, allowCap = false): number | null {
  if (!value || (!allowCap && value.endsWith("+"))) return null;
  const candidate = value.trim();
  if (
    !/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\+?$/.test(candidate)
  )
    return null;
  const asNumber = Number(candidate.replace(/,/g, "").replace(/\+$/, ""));
  return Number.isFinite(asNumber) ? asNumber : null;
}

function timestamp(value: string | null): string | null {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && calendarDate(value)
    ? new Date(time).toISOString()
    : null;
}

export function parseDtccCsv(text: string): {
  rows: DtccRow[];
  skipped: number;
  duplicates: number;
} {
  const [head, ...records] = readCsv(text);
  if (!head) throw new Error("The CSV has no header.");
  const headers = head.map(headerKey);
  if (
    new Set(headers).size !== headers.length ||
    headers.some((header) => !header)
  ) {
    throw new Error("The CSV contains duplicate or blank column names.");
  }
  if (
    !headers.includes("dissemination identifier") ||
    !headers.includes("action type")
  ) {
    throw new Error(
      "Expected a DTCC credit report with Dissemination Identifier and Action Type columns.",
    );
  }
  const rows = new Map<string, DtccRow>();
  let skipped = 0;
  let duplicates = 0;
  for (const values of records) {
    if (values.length !== head.length)
      throw new Error("A CSV row does not match the header column count.");
    const columns = new Map(
      headers.map((header, index) => [header, values[index].trim()]),
    );
    const get = (...keys: string[]) =>
      keys.map((key) => columns.get(key)).find(Boolean) ?? null;
    const disseminationId = get("dissemination identifier");
    const originalDisseminationId = get("original dissemination identifier");
    const action = get("action type")?.toUpperCase();
    const assetClass = get("asset class")?.toUpperCase();
    if (
      !disseminationId ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(disseminationId) ||
      !action ||
      (originalDisseminationId &&
        !/^[A-Za-z0-9_-]{1,64}$/.test(originalDisseminationId)) ||
      (assetClass && !["CR", "CREDIT", "CREDITS"].includes(assetClass))
    ) {
      skipped++;
      continue;
    }
    const notionalText = get("notional amount leg 1", "notional amount");
    const notional = amount(notionalText, true);
    // Raw fixed coupons, package spreads and generic price notations cannot establish an observed CDS market spread.
    const reportedSpread = amount(
      get(
        "explicit market spread bps",
        "market spread bps",
        "market spread bp",
      ),
    );
    const spreadBps =
      reportedSpread !== null && reportedSpread >= 0 ? reportedSpread : null;
    const currency = get(
      "notional currency leg 1",
      "notional currency",
    )?.toUpperCase();
    const raw = Object.fromEntries(
      head.map((header, index) => [header, values[index]]),
    );
    const previous = rows.get(disseminationId);
    if (previous) {
      if (JSON.stringify(previous.raw) !== JSON.stringify(raw))
        throw new Error("Conflicting rows share a dissemination identifier.");
      duplicates++;
      continue;
    }
    rows.set(disseminationId, {
      disseminationId,
      originalDisseminationId,
      action,
      eventType: get("event type"),
      executionAt: timestamp(get("execution timestamp")),
      eventAt: timestamp(get("event timestamp")),
      disseminatedAt: timestamp(get("dissemination timestamp")),
      effectiveDate: calendarDate(get("effective date") ?? ""),
      maturityDate: calendarDate(get("expiration date", "maturity date") ?? ""),
      referenceEntity: get(
        "reference entity",
        "underlying asset name",
        "upi underlier name",
        "unique product identifier underlier name",
      ),
      referenceId: get("underlier id leg 1", "underlier id"),
      referenceIdSource: get(
        "underlier id source leg 1",
        "underlier id source",
      ),
      productId: get("unique product identifier", "upi"),
      productLabel: get(
        "product name",
        "upi fisn",
        "unique product identifier short name",
      ),
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
      notional: notional !== null && notional >= 0 ? notional : null,
      notionalCapped: notionalText?.endsWith("+") ?? false,
      reportedPrice: amount(get("price")),
      priceNotation: get("price notation"),
      fixedCoupon: amount(
        get("fixed rate leg 1", "fixed coupon", "fixed rate leg 2"),
      ),
      upfrontPayment: amount(get("upfront payment", "upfront payment amount")),
      cleared: get("cleared", "clearing status"),
      seniority: get("seniority", "contract seniority"),
      restructuring: get("restructuring", "restructuring convention"),
      spreadBps,
      spreadMethodology:
        spreadBps === null ? "unavailable" : "explicit market spread",
      raw,
    });
  }
  return { rows: [...rows.values()], skipped, duplicates };
}

export function dtccSpreadExplanation(row: DtccEvent): string {
  if (row.spreadBps === null) return SPREAD_UNAVAILABLE;
  return "Explicit basis-point market spread in imported report.";
}

export function isComparableFiveYearCds(
  row: DtccEvent,
  bounds: {
    currency: string;
    seniority: string;
    restructuring: string;
    toleranceYears?: number;
  },
): boolean {
  const tolerance = bounds.toleranceYears ?? 0.5;
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 2)
    return false;
  if (
    !row.executionAt ||
    !row.maturityDate ||
    !row.referenceId ||
    !row.referenceIdSource ||
    !row.currency ||
    !row.seniority ||
    !row.restructuring ||
    row.spreadBps === null
  )
    return false;
  const years =
    (Date.parse(row.maturityDate) - Date.parse(row.executionAt)) /
    (365.2425 * 86_400_000);
  return (
    row.currency === bounds.currency &&
    row.seniority === bounds.seniority &&
    row.restructuring === bounds.restructuring &&
    Math.abs(years - 5) <= tolerance
  );
}

export interface DtccLifecycle {
  original: DtccEvent | null;
  latest: DtccEvent;
  state: "active" | "terminated" | "errored" | "review";
  events: DtccEvent[];
}

export function comparableFiveYearUsdCds(rows: readonly DtccEvent[]) {
  return resolveDtccLifecycles(rows).filter(({ state, latest }) =>
    state === "active" && latest.referenceEntity && isComparableFiveYearCds(latest, {
      currency: "USD", seniority: "SNRFOR", restructuring: "XR14",
    }),
  ).map(({ latest }) => latest);
}

export function resolveDtccLifecycles(
  rows: readonly DtccEvent[],
): DtccLifecycle[] {
  const byId = new Map(rows.map((row) => [row.disseminationId, row]));
  const roots = new Map<string, string | null>();
  const groups = new Map<string, DtccEvent[]>();
  const unresolved: DtccLifecycle[] = [];
  for (const row of byId.values()) {
    const trail = new Set<DtccEvent>();
    let node: DtccEvent | undefined = row;
    let root: string | null = null;
    while (node && !trail.has(node)) {
      const knownRoot = roots.get(node.disseminationId);
      if (knownRoot !== undefined) {
        root = knownRoot;
        break;
      }
      trail.add(node);
      if (!node.originalDisseminationId) {
        root = node.action === "NEWT" ? node.disseminationId : null;
        break;
      }
      node = byId.get(node.originalDisseminationId);
    }
    for (const visited of trail) roots.set(visited.disseminationId, root);
    if (!root) {
      unresolved.push({
        original: null,
        latest: row,
        state: "review",
        events: [row],
      });
      continue;
    }
    const events = groups.get(root) ?? [];
    events.push(row);
    groups.set(root, events);
  }
  const resolved = [];
  for (const [id, events] of groups) {
    const original = byId.get(id)!;
    const primary = (event: DtccEvent) =>
      event.disseminatedAt ?? event.eventAt ?? event.executionAt ?? "";
    const ordered = events.sort((a, b) => primary(a).localeCompare(primary(b)));
    const latest = ordered.at(-1)!;
    const ambiguous =
      events.length > 1 &&
      (ordered[0] !== original ||
        ordered.some(
          (event, index) =>
            !primary(event) ||
            (index > 0 && primary(event) === primary(ordered[index - 1])),
        ));
    let state: DtccLifecycle["state"] = ambiguous ? "review" : "active";
    if (!ambiguous) {
      for (const event of ordered.slice(1)) {
        if (event.action === "TERM") state = "terminated";
        else if (event.action === "EROR") state = "errored";
        else if (
          event.action === "REVI" &&
          (state === "terminated" || state === "errored")
        )
          state = "active";
        else if (event.action !== "CORR" && event.action !== "MODI") {
          state = "review";
          break;
        }
      }
    }
    resolved.push({ original, latest, state, events: ordered });
  }
  return [...resolved, ...unresolved];
}
