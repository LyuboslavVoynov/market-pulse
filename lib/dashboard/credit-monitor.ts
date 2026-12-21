import type { Metric } from "./model";
import { tradeStatus } from "./freshness";

const eastern = new Intl.DateTimeFormat("sv-SE", {timeZone:"America/New_York"});
const threshold = 0.10;

function leg(row: Metric | undefined, now:number) {
  if (!row?.asOf || !row.previousDate || !row.previousClose || !row.value ||
      row.value <= 0 || row.previousClose <= 0 || !Number.isFinite(row.value + row.previousClose)) return null;
  const status = tradeStatus(row.asOf,now);
  if (status === "Unavailable" || status === "Stale") return null;
  const stamp = Date.parse(row.asOf);
  const session = eastern.format(stamp);
  if (session !== eastern.format(now) || row.previousDate >= session) return null;
  return {stamp,status,close:row.previousClose,previousDate:row.previousDate,price:row.value};
}

export function creditMonitor(quotes:ReadonlyMap<string,Metric>,now:number,failed=false) {
  const treasury = leg(quotes.get("IEF"),now);
  const rows = ["HYG","LQD"].map(symbol=>{
    const bond = leg(quotes.get(symbol),now);
    if (failed || !bond || !treasury || bond.previousDate !== treasury.previousDate ||
        Math.abs(bond.stamp-treasury.stamp)>300_000) {
      return {symbol,ratio:null,change:null,delayed:false};
    }
    const ratio = bond.price / treasury.price;
    const prior = bond.close / treasury.close;
    return {symbol,ratio,prior,change:Number(((ratio/prior-1)*100).toFixed(2)),
      delayed:bond.status==="Delayed" || treasury.status==="Delayed"};
  });
  const [hy,ig]=rows.map(row=>row.change);
  const stale=failed || ["IEF","HYG","LQD"].some(symbol=>tradeStatus(quotes.get(symbol)?.asOf,now)==="Stale");
  if(hy===null || ig===null) return {rows,status:stale?"Stale":"Unavailable",signal:"Waiting for matched trades",tone:"neutral"};
  const status=rows.some(row=>row.delayed)?"Delayed":"Live";
  if(hy<=-threshold && ig<=-threshold) return {rows,status,signal:"Both trail Treasuries · stress rising",tone:"down"};
  if(hy>=threshold && ig>=threshold) return {rows,status,signal:"Both beat Treasuries · stress easing",tone:"up"};
  if(hy<=-threshold) return {rows,status,signal:"High yield trails Treasuries",tone:"down"};
  if(ig<=-threshold) return {rows,status,signal:"Investment grade trails Treasuries",tone:"neutral"};
  return {rows,status,signal:hy>=threshold || ig>=threshold ? "Uneven gains vs Treasuries" : "Little change vs Treasuries",tone:"neutral"};
}
