import { expect, test } from "vitest";
import { equityImpact, figures, reported } from "../lib/dashboard/figures";

test("matches only the US core monthly measure and leaves future actual blank", async () => {
  const event = {date:"2026-12-23",title:"PCE inflation"};
  const row = {date:"2026-12-23T08:30:00-05:00",country:"USD",title:"Core PCE Price Index m/m",forecast:"0.2%",previous:"0.3%"};
  const result = await figures(event,"2026-12-21",[
    {...row,country:"CAD",forecast:"8%"},{...row,title:"PCE Price Index m/m",forecast:"9%"},row]);
  expect(result).toMatchObject({forecast:"0.2%",previous:"0.3%",actual:null});
  expect((await figures(event,"2026-12-21",[])).forecast).toBeNull();
});

test("uses the dated release and rejects older claims", () => {
  const data = [{date:"2026-12-12",value:181000}];
  expect(reported("ICSA",data,"2026-12-17","2026-12-17")).toBe("181K");
  expect(reported("ICSA",data,"2026-12-17","2026-12-24")).toBeNull();
  expect(reported("ICSA",data,"2026-12-24","2026-12-24")).toBeNull();
});

test("calculates monthly changes and keeps annualized GDP in percent", () => {
  const day = "2026-12-23";
  const data = [{date:"2026-10-01",value:150},{date:"2026-11-01",value:150.3}];
  expect(reported("PCEPILFE",data,day,day)).toBe("0.2%");
  expect(reported("A191RL1Q225SBEA",[{date:"2026-07-01",value:4.3}],day,day)).toBe("4.3%");
});

test.each([
  ["PCEPILFE","0.1%","0.2%","bullish"],
  ["CPIAUCSL","0.4%","0.2%","bearish"],
  ["PPIFIS","-0.2%","-0.1%","bullish"],
  ["DFEDTARU","4.50%","4.25%","bearish"],
  ["ICSA","180K","190K","bullish"],
  ["PAYEMS","-5K","20K","bearish"],
  ["JTSJOL","7.8M","7.6M","bullish"],
  ["RSAFS","0.0%","0.2%","bearish"],
  ["A191RL1Q225SBEA","4.4%","4.3%","bullish"],
  ["CPIAUCSL","0.20%","0.2%","neutral"],
  ["ICSA",null,"190K",undefined],
  ["ICSA","190K",null,undefined],
  ["ICSA","190K","1.9%",undefined],
])("equity signal for %s actual %s vs %s", (code,actual,forecast,direction) => {
  expect(equityImpact(code,actual,forecast)?.direction).toBe(direction);
});
