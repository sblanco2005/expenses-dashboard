import assert from "node:assert/strict";
import test from "node:test";
import { defaultBoardLocation, readBoardLocation, writeBoardSearch } from "../lib/ui/board-location.ts";

test("board location round-trips a merchant drill-down and keeps the fixture flag", () => {
  const fallback = defaultBoardLocation("last-year", "2027-01-02");
  const search = writeBoardSearch({
    ...fallback,
    view: "activity",
    merchant: "Internal Revenue Service",
    query: "Internal Revenue Service",
    category: "FINANCIAL",
    returnView: "overview",
    day: "2026-03-04",
  }, "?fixture=scale");
  assert.match(search, /fixture=scale/);
  assert.match(search, /merchant=Internal/);
  const read = readBoardLocation(search, fallback);
  assert.equal(read.view, "activity");
  assert.equal(read.merchant, "Internal Revenue Service");
  assert.equal(read.category, "FINANCIAL");
  assert.equal(read.returnView, "overview");
  assert.equal(read.query, "Internal Revenue Service");
  assert.equal(read.day, "2026-03-04");
});

test("unknown view and source values fall back instead of blanking the board", () => {
  const fallback = defaultBoardLocation("last-year", "2027-01-02");
  const read = readBoardLocation("?view=planner&source=nope&kind=weird", fallback);
  assert.equal(read.view, "overview");
  assert.equal(read.source, "all");
  assert.equal(read.kind, "all");
});
