import assert from "node:assert/strict";
import test from "node:test";
import { createScenarioStore, migrateScenario, migrateScenarioBook, scenarioPeriodKey, scenarioPeriodLabel } from "../lib/data/scenarios.ts";
import { prettyCategory } from "../lib/finance/classify.ts";
import { adjustedSpendRows } from "../lib/finance/planner.ts";
import { classifyCash } from "../lib/finance/classify.ts";

test("migrateScenario keeps one working scenario from an older multi-scenario book", () => {
  const migrated = migrateScenario({
    activeId: "plan-2",
    scenarios: [
      { id: "base", name: "Base plan", rules: [], savingsRate: 0, taxRate: 0.35, pretax401k: 0.07, roth401k: 0.03 },
      { id: "plan-2", name: "Plan 2", rules: [{ kind: "merchant", key: "irs", label: "IRS", mode: "exclude", amount: 0 }], savingsRate: 0.2, taxRate: 0.35, pretax401k: 0.07, roth401k: 0.03 },
    ],
  });
  assert.equal(migrated.rules.length, 1);
  assert.equal(migrated.rules[0].label, "IRS");
  assert.equal(migrated.savingsRate, 0.2);
  assert.equal(migrated.enabled, true);
});

test("null scenario rules are dropped instead of blanking the board", () => {
  const migrated = migrateScenario({
    activeId: "bad",
    scenarios: [{ id: "bad", name: "Saved", rules: [null, { kind: "merchant", key: "irs", label: "IRS", mode: "exclude", amount: 0 }] }],
  });
  assert.equal(migrated.rules.length, 1);
  const row = classifyCash({
    id: "r1",
    source: "wells-fargo",
    accountName: "Wells Fargo",
    accountMask: "2208",
    date: "2026-01-15",
    postingDate: "2026-01-15",
    merchant: "IRS",
    description: "IRS",
    amount: 100,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: "FINANCIAL",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  });
  const adjusted = adjustedSpendRows([row], [null, migrated.rules[0]]);
  assert.equal(adjusted.rows.length, 0);
});

test("scenario store repairs a saved book that has no rules array", () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  };
  storage.setItem("santi.plannerScenarios", JSON.stringify({
    activeId: "bad",
    scenarios: [{ id: "bad", name: "Saved plan", savingsRate: 0.2 }],
  }));
  const scenario = createScenarioStore(storage).read("last-year|2026-01-01|2026-12-31");
  assert.equal(Array.isArray(scenario.rules), true);
  assert.equal(scenario.rules.length, 0);
});

test("a saved global IRS override attaches to 2026 and stays off other periods", () => {
  const book = migrateScenarioBook({
    rules: [{ kind: "merchant", key: "internalrevenueservice", label: "Internal Revenue Service", mode: "override", amount: 12000 }],
    enabled: true,
    savingsRate: 0,
  });
  assert.equal(book.periods["last-year|2026-01-01|2026-12-31"].rules[0].amount, 12000);
  assert.equal(book.periods["last-month|2026-12-01|2026-12-31"], undefined);
  assert.equal(scenarioPeriodKey({ preset: "last-month", start: "2026-12-01", end: "2026-12-31" }), "last-month|2026-12-01|2026-12-31");
  assert.equal(scenarioPeriodLabel({ start: "2026-12-01", end: "2026-12-31" }), "Dec 2026");
});

test("period scenarios stay separate and reset clears only the current period", () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  };
  const store = createScenarioStore(storage);
  const december = "last-month|2026-12-01|2026-12-31";
  const january = "last-month|2027-01-01|2027-01-31";
  store.write(december, { rules: [{ kind: "merchant", key: "irs", label: "IRS", mode: "override", amount: 12000 }], enabled: true, savingsRate: 0, taxRate: 0.35, pretax401k: 0.07, roth401k: 0.03 });
  assert.equal(store.read(december).rules.length, 1);
  assert.equal(store.read(january).rules.length, 0);
  store.clearPeriod(december);
  assert.equal(store.read(december).rules.length, 0);
});

test("prettyCategory accepts a missing category without throwing", () => {
  assert.equal(prettyCategory(undefined), "Other");
  assert.equal(prettyCategory("FINANCIAL"), "Financial");
});
