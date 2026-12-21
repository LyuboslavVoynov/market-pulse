import {expect,test} from "vitest";
import {benchmarks,closeGap,leadership} from "../lib/dashboard/benchmarks";

test("leadership compares the displayed changes, including down markets and missing trades",()=>{
  expect(leadership(.504,-.367).gap).toBe(.87);
  expect(leadership(-1,1).gap).toBe(-2);
  expect(leadership(null,.4).gap).toBeNull();
  expect(leadership(0,0).note).toContain("together");
});
test("previous gap uses returns on matching dates only",()=>{
  const series=[{date:"2026-12-17",value:100},{date:"2026-12-18",value:102}];
  expect(closeGap(series,[series[0],{...series[1],value:101}])?.value).toBeCloseTo(1);
  expect(closeGap(series,[series[0],{...series[1],date:"2026-12-19"}])).toBeUndefined();
});
test("fund positions are signed shares of open contracts and changes are percentage points",()=>{
  const empty={source:"",lines:[]};
  const rows=benchmarks({macro:empty,breadth:empty,credit:empty,volatility:empty,positioning:{
    source:"CFTC",lines:[{color:"blue",name:"Asset managers",points:[
      {date:"2026-12-08",value:35.70},{date:"2026-12-15",value:33.64}]}]}});
  expect(rows[3]).toMatchObject({from:"+35.70%",to:"+33.64%",change:"-2.06 pp",note:"Smaller bet on gains"});
  expect(rows[4].change).toBeUndefined();
});
