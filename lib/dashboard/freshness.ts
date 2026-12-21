export function tradeStatus(asOf:string | undefined, now:number) {
  const age = now - Date.parse(asOf ?? "");
  if (!Number.isFinite(age) || age < -5_000) return "Unavailable";
  if (age > 1_200_000) return "Stale";
  return age <= 60_000 ? "Live" : "Delayed";
}

export function seriesStatus(date:string | undefined, now:number, weekly=false) {
  if (!date) return "Unavailable";
  const age = now - Date.parse(date+"T00:00:00Z");
  if (!Number.isFinite(age)) return "Unavailable";
  if (age >= (weekly ? 11 : 5)*86_400_000) return "Stale";
  return weekly ? "Weekly" : "Daily";
}

type Scheduled = {releaseAt:number|null; actual:string|null};
export function calendarDelay(events:Scheduled[], now:number) {
  let delay = 300_000;
  for (const event of events) {
    if (!event.releaseAt || event.actual != null) continue;
    const until = event.releaseAt-now;
    if (until > 0) delay = Math.min(delay,until+1_000);
    else if (until > -3_600_000) delay = Math.min(delay,30_000);
  }
  return delay;
}
