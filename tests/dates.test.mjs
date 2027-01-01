import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPreset,
  inRange,
  priorRange,
  resolveRange,
  todayEt,
  validCustomRange,
} from "../lib/finance/dates.ts";
import { filterCash, prepareLedger } from "../lib/finance/ledger.ts";
import { loadSampleLedger } from "../lib/data/sample.ts";

test("early January defaults to last year so 2026 stays reachable", () => {
  assert.equal(defaultPreset("2027-01-01"), "last-year");
  assert.equal(defaultPreset("2027-01-15"), "last-year");
  assert.equal(defaultPreset("2027-01-16"), "last-12");
});

test("presets cover this month, last month, YTD, last year, last 12 months, and all time", () => {
  const today = "2027-01-01";
  assert.deepEqual(resolveRange("month", today), { start: "2027-01-01", end: "2027-01-01", preset: "month", label: "This month" });
  assert.deepEqual(resolveRange("last-month", today), { start: "2026-12-01", end: "2026-12-31", preset: "last-month", label: "Last month" });
  assert.deepEqual(resolveRange("ytd", today), { start: "2027-01-01", end: "2027-01-01", preset: "ytd", label: "Year to date" });
  assert.deepEqual(resolveRange("last-year", today), { start: "2026-01-01", end: "2026-12-31", preset: "last-year", label: "2026" });
  assert.equal(resolveRange("last-12", today).start, "2026-01-01");
  assert.equal(resolveRange("last-12", today).end, "2027-01-01");
  assert.equal(resolveRange("all", today, undefined, "2024-08-26").start, "2024-08-26");
});

test("custom ranges can include all of 2026 and reject inverted or future dates", () => {
  assert.equal(validCustomRange("2026-01-01", "2026-12-31", "2027-01-01"), true);
  assert.equal(validCustomRange("2026-12-31", "2026-01-01", "2027-01-01"), false);
  assert.equal(validCustomRange("2026-01-01", "2027-01-02", "2027-01-01"), false);
  const custom = resolveRange("custom", "2027-01-01", { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(custom.start, "2026-03-01");
  assert.equal(custom.end, "2026-03-31");
});

test("date filtering is inclusive and uses America/New_York for today", () => {
  assert.equal(inRange("2026-01-01", "2026-01-01", "2026-12-31"), true);
  assert.equal(inRange("2026-12-31", "2026-01-01", "2026-12-31"), true);
  assert.equal(inRange("2025-12-31", "2026-01-01", "2026-12-31"), false);
  assert.equal(todayEt(new Date("2027-01-01T02:00:00Z")), "2026-12-31");
  assert.equal(todayEt(new Date("2027-01-01T05:00:00Z")), "2027-01-01");
});

test("sample ledger date filter keeps only rows inside the selected window", async () => {
  const ledger = await loadSampleLedger();
  const classified = prepareLedger(ledger);
  const range = resolveRange("last-year", "2027-01-01");
  const rows = filterCash(classified, range, "all");
  assert.ok(rows.length > 0);
  assert.ok(rows.every((row) => row.date >= "2026-01-01" && row.date <= "2026-12-31"));
  assert.ok(classified.some((row) => row.date.startsWith("2025-") || row.date.startsWith("2027-")));
});

test("prior period for last year is the previous calendar year", () => {
  const prior = priorRange(resolveRange("last-year", "2027-01-01"));
  assert.equal(prior.start, "2025-01-01");
  assert.equal(prior.end, "2025-12-31");
});

test("prior period for last month is the month before that", () => {
  const prior = priorRange(resolveRange("last-month", "2027-01-01"));
  assert.equal(prior.start, "2026-11-01");
  assert.equal(prior.end, "2026-11-30");
  assert.equal(prior.label, "Previous month");
});
