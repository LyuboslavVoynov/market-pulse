import type { AuthenticatedAccess } from "./auth";

export type Watchlist = { id: string; name: string; symbols: string[]; updatedAt: string };

export async function listWatchlists(access: AuthenticatedAccess): Promise<Watchlist[]> {
  const { data, error } = await access.client
    .from("watchlists")
    .select("id,name,updated_at,watchlist_items(symbol,position)")
    .eq("user_id", access.userId)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("Could not read watchlists.");
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    symbols: row.watchlist_items.sort((a, b) => a.position - b.position).map((item) => item.symbol),
    updatedAt: row.updated_at,
  }));
}

export async function saveWatchlist(access: AuthenticatedAccess, input: { name: string; symbols: string[] }) {
  const { data, error } = await access.client.rpc("replace_watchlist", {
    p_name: input.name.trim(),
    p_symbols: input.symbols.map((symbol) => symbol.trim().toUpperCase()),
  });
  if (error) throw new Error("Could not save the watchlist.");
  return data as string;
}

export type AlertRuleInput = {
  name: string;
  indicator: string;
  operator: "gt" | "gte" | "lt" | "lte";
  threshold: number;
  cooldownMinutes?: number;
  enabled?: boolean;
  severity?: "info" | "warning" | "critical";
};

export type AlertRule = Required<AlertRuleInput> & { id: string; createdAt: string };

export async function listAlertRules(access: AuthenticatedAccess): Promise<AlertRule[]> {
  const { data, error } = await access.client
    .from("alert_rules")
    .select("id,name,indicator,operator,threshold,cooldown_minutes,enabled,severity,created_at")
    .eq("user_id", access.userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Could not read alert rules.");
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    indicator: row.indicator,
    operator: row.operator,
    threshold: row.threshold,
    cooldownMinutes: row.cooldown_minutes,
    enabled: row.enabled,
    severity: row.severity,
    createdAt: row.created_at,
  }));
}

export async function saveAlertRule(access: AuthenticatedAccess, input: AlertRuleInput) {
  const { data, error } = await access.client.from("alert_rules").insert({
    user_id: access.userId,
    name: input.name.trim(),
    indicator: input.indicator,
    operator: input.operator,
    threshold: input.threshold,
    cooldown_minutes: input.cooldownMinutes ?? 60,
    enabled: input.enabled ?? true,
    severity: input.severity ?? "warning",
  }).select("id").single();
  if (error) throw new Error("Could not save the alert rule.");
  return data.id as string;
}

export async function setAlertRuleEnabled(access: AuthenticatedAccess, id: string, enabled: boolean) {
  const { error } = await access.client.from("alert_rules").update({ enabled }).eq("id", id).eq("user_id", access.userId);
  if (error) throw new Error("Could not update the alert rule.");
}

export type StoredAlert = {
  id: string;
  ruleId: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  observedAt: string;
  triggeredAt: string;
  acknowledgedAt: string | null;
};

export async function listAlerts(access: AuthenticatedAccess): Promise<StoredAlert[]> {
  const { data, error } = await access.client.from("alerts")
    .select("id,rule_id,severity,title,message,observed_at,triggered_at,acknowledged_at")
    .eq("user_id", access.userId)
    .order("triggered_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Could not read alerts.");
  return data.map((row) => ({
    id: row.id,
    ruleId: row.rule_id,
    severity: row.severity,
    title: row.title,
    message: row.message,
    observedAt: row.observed_at,
    triggeredAt: row.triggered_at,
    acknowledgedAt: row.acknowledged_at,
  }));
}

export async function acknowledgeAlert(access: AuthenticatedAccess, id: string) {
  const { error } = await access.client.from("alerts")
    .update({ acknowledged_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", access.userId)
    .is("acknowledged_at", null);
  if (error) throw new Error("Could not acknowledge the alert.");
}
