import { isDeepStrictEqual } from "node:util";
import type { DtccEvent, DtccRow } from "../intelligence/dtcc";
import type { AuthenticatedAccess } from "./auth";
import { administratorDatabaseClient } from "./admin";

function toDatabaseRow(userId: string, row: DtccRow) {
  return {
    user_id: userId,
    dissemination_id: row.disseminationId,
    original_dissemination_id: row.originalDisseminationId,
    action: row.action,
    event_type: row.eventType,
    execution_at: row.executionAt,
    event_at: row.eventAt,
    disseminated_at: row.disseminatedAt,
    effective_date: row.effectiveDate,
    maturity_date: row.maturityDate,
    reference_entity: row.referenceEntity,
    reference_id: row.referenceId,
    reference_id_source: row.referenceIdSource,
    product_id: row.productId,
    product_label: row.productLabel,
    currency: row.currency,
    notional: row.notional,
    notional_capped: row.notionalCapped,
    reported_price: row.reportedPrice,
    price_notation: row.priceNotation,
    fixed_coupon: row.fixedCoupon,
    upfront_payment: row.upfrontPayment,
    cleared: row.cleared,
    seniority: row.seniority,
    restructuring: row.restructuring,
    spread_bps: row.spreadBps,
    spread_methodology: row.spreadMethodology,
    raw: row.raw,
  };
}

type DatabaseCdsEvent = Omit<ReturnType<typeof toDatabaseRow>, "raw" | "user_id">;

function timestamp(value: string | null) {
  return value ? new Date(value).toISOString() : null;
}

function fromDatabaseRow(row: DatabaseCdsEvent): DtccEvent {
  return {
    disseminationId: row.dissemination_id,
    originalDisseminationId: row.original_dissemination_id,
    action: row.action,
    eventType: row.event_type,
    executionAt: timestamp(row.execution_at),
    eventAt: timestamp(row.event_at),
    disseminatedAt: timestamp(row.disseminated_at),
    effectiveDate: row.effective_date,
    maturityDate: row.maturity_date,
    referenceEntity: row.reference_entity,
    referenceId: row.reference_id,
    referenceIdSource: row.reference_id_source,
    productId: row.product_id,
    productLabel: row.product_label,
    currency: row.currency,
    notional: row.notional,
    notionalCapped: row.notional_capped,
    reportedPrice: row.reported_price,
    priceNotation: row.price_notation,
    fixedCoupon: row.fixed_coupon,
    upfrontPayment: row.upfront_payment,
    cleared: row.cleared,
    seniority: row.seniority,
    restructuring: row.restructuring,
    spreadBps: row.spread_bps,
    spreadMethodology: row.spread_methodology,
  };
}

export async function storeCdsTransactions(access: AuthenticatedAccess, rows: readonly DtccRow[]) {
  const client = administratorDatabaseClient();
  if (!client) throw new Error("Configure the Supabase server key to import DTCC reports.");
  let inserted = 0;
  let alreadyStored = 0;
  let conflicts = 0;
  for (let offset = 0; offset < rows.length; offset += 500) {
    const candidates = rows.slice(offset, offset + 500);
    const batch = candidates.map((row) => toDatabaseRow(access.userId, row));
    const { data, error } = await client.from("cds_transactions")
      .upsert(batch, { onConflict: "user_id,dissemination_id", ignoreDuplicates: true })
      .select("dissemination_id");
    if (error) throw new Error("Could not save the DTCC batch. Re-importing the same file is safe.");
    inserted += data.length;
    const insertedIds = new Set(data.map(row => row.dissemination_id));
    const repeated = candidates.filter(row => !insertedIds.has(row.disseminationId));
    for (let index = 0; index < repeated.length; index += 100) {
      const chunk = repeated.slice(index, index + 100);
      const { data: saved, error: readError } = await client.from("cds_transactions")
        .select("dissemination_id,raw")
        .eq("user_id", access.userId)
        .in("dissemination_id", chunk.map(row => row.disseminationId));
      if (readError || saved.length !== chunk.length) throw new Error("Could not check previously saved DTCC records.");
      const byId = new Map(saved.map(row => [row.dissemination_id, row.raw]));
      for (const row of chunk) {
        if (isDeepStrictEqual(row.raw, byId.get(row.disseminationId))) alreadyStored++;
        else conflicts++;
      }
    }
  }

  return { inserted, alreadyStored, conflicts };
}

export async function readCdsTransactions(access: AuthenticatedAccess, { limit = 100, before }: {
  limit?: number;
  before?: string;
} = {}) {
  let query = access.client.from("cds_transactions")
    .select(`dissemination_id,original_dissemination_id,action,event_type,execution_at,event_at,disseminated_at,
      effective_date,maturity_date,reference_entity,reference_id,reference_id_source,product_id,product_label,
      currency,notional,notional_capped,reported_price,price_notation,fixed_coupon,upfront_payment,cleared,
      seniority,restructuring,spread_bps,spread_methodology`)
    .eq("user_id", access.userId)
    .order("event_at", { ascending: false, nullsFirst: false })
    .order("dissemination_id")
    .limit(Math.max(1, Math.min(limit, 1000)));
  if (before) query = query.lt("event_at", before);

  const { data, error } = await query;
  if (error) throw new Error("Could not read saved DTCC transactions.");
  return (data as DatabaseCdsEvent[]).map(fromDatabaseRow);
}
