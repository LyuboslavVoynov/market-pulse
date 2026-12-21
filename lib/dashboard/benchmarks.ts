import type {ChartPoint,MarketSummaryData} from "./model";

export function closeGap(spy:ChartPoint[],rsp:ChartPoint[]) {
  const a=spy.at(-2), b=spy.at(-1), c=rsp.at(-2), d=rsp.at(-1);
  if (!a || !b || !c || !d || a.date!==c.date || b.date!==d.date || a.value<=0 || c.value<=0) return;
  return {date:b.date,value:100*(b.value/a.value-d.value/c.value)};
}

const signed = (n:number, digits=2) => (n>0?"+":"")+n.toFixed(digits);
const date = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
const short = (day:string)=>date.format(new Date(day));
type Row={name:string;from?:string;to?:string;change?:string;period?:string;note:string;direction?:number};

export function benchmarks(data:MarketSummaryData):Row[] {
  function pair(name:string,points:ChartPoint[]|undefined,kind:"stock"|"credit"|"fund"|"vix"|"cash",week=false):Row{
    const series=points ?? [];
    const start=week ? series.find(p=>p.date===data.regime?.start) : series.at(-2);
    const end=week ? series.find(p=>p.date===data.regime?.date) : series.at(-1);
    if(!start || !end || start.date>=end.date) return {name,note:"No matched readings"};
    const delta=end.value-start.value;
    const pct=start.value ? delta/start.value*100 : 0;
    const format=(v:number)=>kind==="fund"?signed(v)+"%":kind==="credit"?v.toFixed(0)+" bp":
      kind==="cash"?"$"+v.toFixed(1):kind==="stock"?"$"+v.toFixed(2):v.toFixed(2);
    const base={name,from:format(start.value),to:format(end.value),period:short(start.date)+" → "+short(end.date)};
    if(kind==="fund")return {...base,change:signed(delta)+" pp",note:delta===0?"Position unchanged":
      end.value===0?"Evenly balanced":end.value>0?(delta>0?"Larger bet on gains":"Smaller bet on gains"):(delta<0?"Larger bet on declines":"Smaller bet on declines")};
    if(kind==="cash")return {...base,change:signed(pct)+"%",direction:Math.abs(pct)>=0.5?pct:0,note:signed(delta,1)+"bn · "+(Math.abs(pct)<0.5?"little change":pct>0?"more cash":"less cash")};
    if(kind==="stock")return {...base,change:signed(pct)+"%",direction:delta,note:delta>0?"US stocks rose":delta<0?"US stocks fell":"Flat"};
    if(kind==="vix")return {...base,change:signed(delta),direction:-delta,note:delta>0?"More expected swings":delta<0?"Calmer outlook":"Unchanged"};
    return {...base,change:signed(delta,0)+" bp",direction:-delta,note:delta>0?"Credit risk rising":delta<0?"Risk premium fell":"Unchanged"};
  }
  const liq=data.liquidity;
  const cash=liq?.start && liq.date && liq.prior!=null && liq.latest!=null ?
    [{date:liq.start,value:liq.prior},{date:liq.date,value:liq.latest}] : [];
  return [
    pair("S&P 500 ETF",data.spy,"stock",true),
    pair("High yield",data.credit.lines[0]?.points,"credit",true),
    pair("Investment grade",data.credit.lines[1]?.points,"credit"),
    pair("Asset managers",data.positioning.lines[0]?.points,"fund"),
    pair("Leveraged funds",data.positioning.lines[1]?.points,"fund"),
    pair("Liquidity · $bn",cash,"cash"),
    pair("VIX",data.volatility.lines[0]?.points,"vix",true),
  ];
}

export function leadership(spy:number|null,rsp:number|null) {
  if(spy===null || rsp===null || !Number.isFinite(spy+rsp)) return {gap:null,note:"Waiting for current trades in both ETFs"};
  const gap=Number((Number(spy.toFixed(2))-Number(rsp.toFixed(2))).toFixed(2));
  const note=spy>0 && rsp<0 ? "Big companies are lifting the index while equal weight falls." :
    spy<0 && rsp>0 ? "Big companies are pulling the index down while equal weight rises." :
    Math.abs(gap)<0.1 ? "The two versions of the index are moving together." :
    gap>0 ? "The biggest companies are outperforming the rest." : "Giving every company equal weight is doing better.";
  return {gap,note};
}
