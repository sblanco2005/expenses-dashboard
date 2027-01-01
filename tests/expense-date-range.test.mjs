import assert from "node:assert/strict";
import test from "node:test";
import { expenseToday, parseCustomExpenseRange, validCustomExpenseRange } from "../app/expense-date-range.ts";

const today = "2027-01-01";
test("allows the entire 2026 calendar year and cross-year date ranges", () => {
  assert.deepEqual(parseCustomExpenseRange("custom:2026-01-01:2026-12-31", today), { from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual(parseCustomExpenseRange("custom:2026-01-01:2027-01-01", today), { from: "2026-01-01", to: "2027-01-01" });
  assert.equal(validCustomExpenseRange("2026-01-01", "2026-01-01", today), true);
});
test("rejects dates before the minimum, after today, reversed, malformed or nonexistent", () => {
  for (const range of ["custom:2025-12-31:2026-01-01", "custom:2026-12-31:2026-01-01", "custom:2026-01-01:2027-01-02", "custom:2026-02-30:2026-12-31", "custom:2026-1-1:2026-12-31", "custom:2026-01-01:2026-12-31:extra", "custom", "ytd"]) {
    assert.equal(parseCustomExpenseRange(range, today), null, range);
  }
});
test("date limit follows New York's calendar, including UTC midnight", () => {
  assert.equal(expenseToday(new Date("2027-01-01T02:00:00Z")), "2026-12-31");
  assert.equal(expenseToday(new Date("2027-01-01T05:00:00Z")), "2027-01-01");
});
