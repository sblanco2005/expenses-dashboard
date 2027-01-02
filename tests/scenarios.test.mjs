import assert from "node:assert/strict";
import test from "node:test";
import { createScenarioStore, migrateScenario } from "../lib/data/scenarios.ts";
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
  const scenario = createScenarioStore(storage).read();
  assert.equal(Array.isArray(scenario.rules), true);
  assert.equal(scenario.rules.length, 0);
});

test("prettyCategory accepts a missing category without throwing", () => {
  assert.equal(prettyCategory(undefined), "Other");
  assert.equal(prettyCategory("FINANCIAL"), "Financial");
});
