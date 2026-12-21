import {afterEach, expect, test, vi} from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("uses today's reading without contacting the archive",async()=>{
  const {sentiment}=await import("../lib/dashboard/pulse");
  const fetch=vi.fn().mockResolvedValue(Response.json({dates:["2026-12-21"],values:[40.6]}));
  vi.stubGlobal("fetch",fetch);
  expect(await sentiment("2026-12-21")).toMatchObject({score:41,cached:false});
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("falls back to a dated valid US score and expires saved readings",async()=>{
  const {sentiment}=await import("../lib/dashboard/pulse");
  vi.stubGlobal("fetch",vi.fn().mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce(new Response("Date,Fear Greed,Rating\n2026-12-18,40.4,fear\n2026-12-20,,fear\n2026-12-21,999,error\n2026-12-22,90,greed"))
    .mockRejectedValue(new Error("offline")));
  expect(await sentiment("2026-12-21")).toEqual({score:40,date:"2026-12-18",source:"Daily archive",cached:false});
  expect(await sentiment("2026-12-21")).toMatchObject({score:40,cached:true});
  expect(await sentiment("2026-12-26")).toBeNull();
});
