const london = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  hourCycle: "h23", timeZoneName: "shortOffset",
});

export function releaseTime(stamp: number) {
  const parts = Object.fromEntries(london.formatToParts(stamp).map(p => [p.type,p.value]));
  return [parts.weekday, parts.day, parts.hour + ":" + parts.minute, parts.timeZoneName === "GMT+1" ? "BST" : "GMT"].join(" ");
}

export function nextRelease(events: {releaseAt: number | null}[], now: number) {
  const stamps = events.flatMap(e => e.releaseAt != null && e.releaseAt > now ? [e.releaseAt] : []);
  if (!stamps.length) return null;
  const at = Math.min(...stamps);
  const seconds = Math.ceil((at-now)/1000);
  const days = Math.floor(seconds/86400);
  const clock = [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
    .map(n => String(n).padStart(2,"0")).join(":");
  return {at, countdown: (days ? days+"d " : "") + clock, count: stamps.filter(t => t === at).length};
}
