import {expect,test} from "vitest";
import {moveGuide,quoteGuide} from "../lib/dashboard/explanations";

test("compares credit with Treasuries and distinguishes levels from moves",()=>{
  expect(moveGuide("High yield","-15 bp","365 bp")).toContain("3.65 percentage points");
  expect(moveGuide("High yield","+5 bp","365 bp")).toContain("widened");
  expect(moveGuide("Asset managers","-2.06 pp","+33.64%")).toContain("net long");
  expect(moveGuide("Leveraged funds","+1 pp","-2%")).toContain("net short");
});

test("separates absolute gains from performance relative to SPY",()=>{
  expect(quoteGuide("XLK",1,2)).toContain("Trailed");
  expect(quoteGuide("XLK",-1,-2)).toContain("losing less");
  expect(quoteGuide("XLK",1,2,true)).toContain("unavailable");
  expect(quoteGuide("XLK",null,2)).toContain("missing");
  expect(moveGuide("VIX","0.00")).toContain("no directional signal");
});
