import assert from "node:assert/strict";
import test from "node:test";
import { classifyCash } from "../lib/finance/classify.ts";
import { incomeBaseline, incomePayMonth, incomeShiftNote, monthlyTrend, summarize } from "../lib/finance/ledger.ts";

function income(id, date, amount) {
  return classifyCash({
    id,
    source: "wells-fargo",
    accountName: "Wells Fargo",
    accountMask: "5104",
    date,
    postingDate: date,
    merchant: "Payroll",
    description: "Payroll",
    amount: -amount,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: "INCOME",
    categoryDetailed: "INCOME",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  });
}

const december = { start: "2026-12-01", end: "2026-12-31", preset: "last-month", label: "Last month" };
const november = { start: "2026-11-01", end: "2026-11-30", preset: "custom", label: "November" };
const january = { start: "2027-01-01", end: "2027-01-02", preset: "month", label: "This month" };

test("a deposit in the last five days of November counts toward December, not both months", () => {
  assert.equal(incomePayMonth("2026-11-28", 5), "2026-12");
  assert.equal(incomePayMonth("2026-11-25", 5), "2026-11");
  assert.equal(incomePayMonth("2026-11-28", 0), "2026-11");
  const rows = [income("nov", "2026-11-28", 5839.51), income("dec", "2026-12-15", 1000)];
  const dec = incomeBaseline(rows, december, 5, "2027-01-02");
  const nov = incomeBaseline(rows, november, 5, "2027-01-02");
  assert.deepEqual(dec.map((row) => row.id), ["nov", "dec"]);
  assert.deepEqual(nov.map((row) => row.id), []);
  assert.equal(summarize([], dec).income, 6839.51);
});

test("a deposit in the last five days of December leaves December and waits for January", () => {
  const rows = [income("late", "2026-12-28", 2000), income("mid", "2026-12-10", 500)];
  assert.deepEqual(incomeBaseline(rows, december, 5, "2027-01-02").map((row) => row.id), ["mid"]);
  const trend = monthlyTrend([], incomeBaseline(rows, { start: "2026-12-01", end: "2027-01-31", preset: "custom", label: "Custom" }, 5, "2027-01-02"), 5);
  assert.equal(trend.find((point) => point.month === "2026-12")?.income, 500);
  assert.equal(trend.find((point) => point.month === "2027-01")?.income, 2000);
});

test("This month keeps a late deposit while the next month has not started", () => {
  const rows = [income("late", "2027-01-28", 900)];
  const thisMonth = { start: "2027-01-01", end: "2027-01-28", preset: "month", label: "This month" };
  assert.deepEqual(incomeBaseline(rows, thisMonth, 5, "2027-01-28").map((row) => row.id), ["late"]);
  assert.deepEqual(incomeBaseline(rows, { ...thisMonth, preset: "ytd", label: "Year to date" }, 5, "2027-01-28").map((row) => row.id), []);
});

test("the income card note names the shifted deposit", () => {
  const rows = [income("nov", "2026-11-28", 5839.51), income("late", "2026-12-28", 120)];
  const note = incomeShiftNote(rows, december, 5, "2027-01-02");
  assert.match(note ?? "", /\+\$5,839\.51 paid Nov 28 counted in Dec/);
  assert.match(note ?? "", /paid Dec 28 counted in Jan/);
});

test("January this month includes the December paycheck that landed early", () => {
  const rows = [income("dec", "2026-12-30", 4000)];
  assert.deepEqual(incomeBaseline(rows, january, 5, "2027-01-02").map((row) => row.id), ["dec"]);
});
