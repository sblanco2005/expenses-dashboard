import assert from "node:assert/strict";
import test from "node:test";
import { classifyCash, merchantKey } from "../lib/finance/classify.ts";
import { accountSlices, dailyDetails, detectAlerts, summarize } from "../lib/finance/ledger.ts";
import { applyScenario } from "../lib/finance/planner.ts";

function row(overrides) {
  return classifyCash({
    id: overrides.id,
    source: overrides.source ?? "gemini",
    accountName: overrides.accountName ?? "Gemini",
    accountMask: overrides.accountMask ?? "0453",
    date: overrides.date,
    postingDate: overrides.date,
    merchant: overrides.merchant,
    description: overrides.merchant,
    amount: overrides.amount,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: overrides.category ?? "FINANCIAL",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  });
}

test("an IRS period override stays a scenario estimate and never becomes a Gemini alert", () => {
  const range = { start: "2026-12-01", end: "2026-12-31", preset: "last-month", label: "Last month" };
  const december = [
    row({ id: "g1", date: "2026-12-04", merchant: "Harbor Noodles", category: "DINING_DRINKS", amount: 42 }),
    row({ id: "g2", date: "2026-12-18", merchant: "City Power & Light", category: "BILLS_UTILITIES", amount: 88 }),
  ];
  const history = [
    ...december,
    row({ id: "irs-old", date: "2026-04-15", merchant: "Internal Revenue Service", category: "FINANCIAL", amount: 640, source: "wells-fargo", accountName: "Wells Fargo", accountMask: "5104" }),
  ];
  const scenario = {
    id: "working",
    name: "Scenario",
    rules: [{ kind: "merchant", key: merchantKey("Internal Revenue Service"), label: "Internal Revenue Service", mode: "override", amount: 12000 }],
    savingsRate: 0,
    taxRate: 0.35,
    pretax401k: 0.07,
    roth401k: 0.03,
  };
  const adjusted = applyScenario(december, scenario, range);
  assert.equal(adjusted.rows.some((item) => String(item.id).startsWith("override-")), false);
  assert.equal(adjusted.rows.some((item) => item.date === "2026-12-15" && item.merchant.includes("Internal Revenue")), false);
  assert.equal(adjusted.estimates.length, 1);
  assert.equal(adjusted.estimates[0].amount, 12000);
  assert.equal(adjusted.estimates[0].label, "Internal Revenue Service");

  const alerts = detectAlerts(december, history);
  assert.equal(alerts.some((alert) => alert.merchant.includes("Internal Revenue") || alert.amount === 12000 || Math.abs(alert.amount - 1019.18) < 0.01), false);
  assert.equal(alerts.some((alert) => /gemini/i.test(alert.source) && alert.date === "2026-12-15"), false);

  const days = dailyDetails(december);
  assert.equal(days.some((day) => day.date === "2026-12-15"), false);
  assert.equal(accountSlices(december, []).some((account) => account.spent === 12000 || Math.abs(account.spent - 1019.18) < 0.01), false);

  const actual = summarize(december, []);
  const scenarioSpent = summarize(adjusted.rows, []).spent + adjusted.estimates.reduce((sum, item) => sum + item.amount, 0);
  assert.equal(actual.spent, 130);
  assert.equal(scenarioSpent, 12130);
});
