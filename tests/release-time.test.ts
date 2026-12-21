import { expect, test } from "vitest";
import { nextRelease, releaseTime } from "../lib/dashboard/release-time";

test.each([
  ["2026-12-23T08:30:00-05:00","13:30 GMT"],
  ["2026-03-18T08:30:00-04:00","12:30 GMT"],
  ["2026-07-15T08:30:00-04:00","13:30 BST"],
  ["2026-10-28T08:30:00-04:00","12:30 GMT"],
])("converts %s to London time", (stamp,expected) => {
  expect(releaseTime(Date.parse(stamp))).toContain(expected);
});

test("counts simultaneous releases, advances at zero and ignores missing times", () => {
  const events = [90000000,null,2000,2000].map(releaseAt => ({releaseAt}));
  expect(nextRelease(events,1001)).toEqual({at:2000,count:2,countdown:"00:00:01"});
  expect(nextRelease(events,2000)).toEqual({at:90000000,count:1,countdown:"1d 00:59:58"});
  expect(nextRelease(events,90000000)).toBeNull();
});
