import assert from "node:assert/strict";
import test from "node:test";
import { classifyCash } from "../lib/finance/classify.ts";
import {
  adjustedSpendRows,
  averageMonths,
  buildPlanner,
  filteredMonthlySpend,
  completeMonths,
  filterPickerOptions,
  pickerOptions,
  requiredGross,
  requiredTakeHome,
} from "../lib/finance/planner.ts";
import { monthlyTrend } from "../lib/finance/ledger.ts";

function row(overrides) {
  return classifyCash({
    id: overrides.id ?? "r1",
    source: "wells-fargo",
    accountName: "Wells Fargo",
    accountMask: "2208",
    date: overrides.date ?? "2026-01-15",
    postingDate: overrides.date ?? "2026-01-15",
    merchant: overrides.merchant ?? "Harbor Mortgage",
    description: overrides.merchant ?? "Harbor Mortgage",
    amount: overrides.amount ?? 100,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: overrides.category ?? "HOUSING",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  });
}

const scenario = {
  id: "s1",
  name: "Base",
  rules: [],
  savingsRate: 0,
  taxRate: 0.35,
  pretax401k: 0.07,
  roth401k: 0.03,
};

test("monthly averages use complete months and leave a partial current month out", () => {
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 100 }),
    row({ id: "b", date: "2026-02-10", amount: 300 }),
    row({ id: "c", date: "2026-03-02", amount: 900 }),
  ];
  const income = [
    row({ id: "i1", date: "2026-01-01", amount: -1000, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i2", date: "2026-02-01", amount: -1000, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i3", date: "2026-03-01", amount: -1000, category: "INCOME", merchant: "Payroll" }),
  ];
  const points = monthlyTrend(spend, income);
  const split = completeMonths(points, { start: "2026-01-01", end: "2026-03-10", preset: "custom", label: "Custom" }, "2026-03-10");
  assert.deepEqual(split.included.map((point) => point.month), ["2026-01", "2026-02"]);
  assert.deepEqual(split.partial.map((point) => point.month), ["2026-03"]);
  const avg = averageMonths(split.included);
  assert.equal(avg.spend, 200);
  assert.equal(avg.income, 1000);
  assert.equal(avg.gap, 800);
});

test("excluding a merchant and overriding a category change adjusted spend", () => {
  const rows = [
    row({ id: "tax1", merchant: "Harbor Tax Office", category: "FINANCIAL", amount: 20000 }),
    row({ id: "tax2", merchant: "Harbor Tax Office", category: "FINANCIAL", amount: 12000 }),
    row({ id: "food", merchant: "Greenmarket", category: "GROCERIES", amount: 100 }),
  ];
  const excluded = adjustedSpendRows(rows, [{ kind: "merchant", key: "harbortaxoffice", label: "Harbor Tax Office", mode: "exclude", amount: 0 }]);
  assert.equal(excluded.rows.reduce((sum, item) => sum + item.spendAmount, 0), 100);
  const overridden = adjustedSpendRows(rows, [{ kind: "merchant", key: "harbortaxoffice", label: "Harbor Tax Office", mode: "override", amount: 10000 }]);
  assert.equal(overridden.rows.reduce((sum, item) => sum + item.spendAmount, 0) + overridden.estimates.reduce((sum, item) => sum + item.amount, 0), 10100);
  assert.equal(overridden.rows.some((item) => String(item.id).startsWith("override-")), false);
});

test("required take-home and gross-up follow the stated assumptions", () => {
  assert.equal(requiredTakeHome(4000, 0), 4000);
  assert.equal(requiredTakeHome(4000, 0.2), 5000);
  const gross = requiredGross(5000, scenario);
  assert.ok(gross);
  assert.equal(Number(gross.toFixed(2)), Number(((5000 * 12) / (1 - 0.35 - 0.07 - 0.03)).toFixed(2)));
});

test("category filter keeps overall averages and adds that category monthly average", () => {
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 400, category: "FINANCIAL", merchant: "Harbor Tax Office" }),
    row({ id: "b", date: "2026-02-10", amount: 200, category: "FINANCIAL", merchant: "Harbor Tax Office" }),
    row({ id: "c", date: "2026-01-12", amount: 100, category: "GROCERIES", merchant: "Greenmarket" }),
    row({ id: "d", date: "2026-02-12", amount: 100, category: "GROCERIES", merchant: "Greenmarket" }),
  ];
  const income = [
    row({ id: "i1", date: "2026-01-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i2", date: "2026-02-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
  ];
  const range = { start: "2026-01-01", end: "2026-02-28", preset: "custom", label: "Custom" };
  const overall = buildPlanner(spend, income, range, "2026-03-01", scenario);
  const filtered = filteredMonthlySpend(spend, income, range, "2026-03-01", { category: "FINANCIAL" });
  assert.equal(overall.actual.spend, 400);
  assert.equal(filtered?.label, "Financial");
  assert.equal(filtered?.spend, 300);
  assert.equal(filteredMonthlySpend(spend, income, range, "2026-03-01", {}), null);
});

test("a saved scenario missing rules does not throw while building averages", () => {
  const spend = [row({ id: "a", date: "2026-01-10", amount: 100 })];
  const income = [row({ id: "i1", date: "2026-01-01", amount: -500, category: "INCOME", merchant: "Payroll" })];
  const plan = buildPlanner(spend, income, { start: "2026-01-01", end: "2026-01-31", preset: "custom", label: "Custom" }, "2026-02-01", {
    id: "bad",
    name: "Saved plan",
    savingsRate: 0.2,
  });
  assert.equal(plan.actual.spend, 100);
  assert.equal(plan.adjusted.spend, 100);
});

test("overview averages use the same complete-month planner math", () => {
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 400 }),
    row({ id: "b", date: "2026-02-10", amount: 600 }),
    row({ id: "c", date: "2026-03-04", amount: 900 }),
  ];
  const income = [
    row({ id: "i1", date: "2026-01-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i2", date: "2026-02-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
  ];
  const plan = buildPlanner(spend, income, { start: "2026-01-01", end: "2026-03-10", preset: "custom", label: "Custom" }, "2026-03-10", scenario);
  assert.equal(plan.actual.months, 2);
  assert.equal(plan.actual.spend, 500);
  assert.equal(plan.actual.income, 1500);
  assert.equal(plan.actual.gap, 1000);
  assert.deepEqual(plan.partialMonths, ["2026-03"]);
});

test("adjusted monthly gap uses income minus adjusted spend", () => {
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 1000, merchant: "Harbor Tax Office", category: "FINANCIAL" }),
    row({ id: "b", date: "2026-02-10", amount: 1000, merchant: "Harbor Tax Office", category: "FINANCIAL" }),
    row({ id: "c", date: "2026-01-12", amount: 200, merchant: "Greenmarket", category: "GROCERIES" }),
    row({ id: "d", date: "2026-02-12", amount: 200, merchant: "Greenmarket", category: "GROCERIES" }),
  ];
  const income = [
    row({ id: "i1", date: "2026-01-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i2", date: "2026-02-01", amount: -1500, category: "INCOME", merchant: "Payroll" }),
  ];
  const plan = buildPlanner(spend, income, { start: "2026-01-01", end: "2026-02-28", preset: "custom", label: "Custom" }, "2026-03-01", {
    ...scenario,
    rules: [{ kind: "merchant", key: "harbortaxoffice", label: "Harbor Tax Office", mode: "exclude", amount: 0 }],
  });
  assert.equal(plan.actual.gap, 300);
  assert.equal(plan.adjusted.spend, 200);
  assert.equal(plan.adjusted.gap, 1300);
});

test("scenario rows remove excluded spend before KPI totals", async () => {
  const { summarize } = await import("../lib/finance/ledger.ts");
  const { applyScenarioRows } = await import("../lib/finance/planner.ts");
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 800, merchant: "Harbor Tax Office", category: "FINANCIAL" }),
    row({ id: "b", date: "2026-01-12", amount: 200, merchant: "Greenmarket", category: "GROCERIES" }),
  ];
  const income = [row({ id: "i1", date: "2026-01-01", amount: -1500, category: "INCOME", merchant: "Payroll" })];
  const range = { start: "2026-01-01", end: "2026-01-31", preset: "custom", label: "Custom" };
  const adjusted = applyScenarioRows(spend, {
    ...scenario,
    rules: [{ kind: "merchant", key: "harbortaxoffice", label: "Harbor Tax Office", mode: "exclude", amount: 0 }],
  }, range);
  const totals = summarize(adjusted, income);
  assert.equal(totals.spent, 200);
  assert.equal(totals.net, 1300);
});

test("empty exclude search still lists the top merchants and categories by spend", () => {
  const rows = [
    row({ id: "a", merchant: "Harbor Tax Office", category: "FINANCIAL", amount: 900 }),
    row({ id: "b", merchant: "Greenmarket", category: "GROCERIES", amount: 120 }),
    row({ id: "c", merchant: "Corner Cafe", category: "DINING", amount: 40 }),
  ];
  const visible = filterPickerOptions(pickerOptions(rows), "");
  assert.deepEqual(visible.merchants.map((item) => item.label), ["Harbor Tax Office", "Greenmarket", "Corner Cafe"]);
  assert.equal(visible.categories[0].key, "FINANCIAL");
  const searched = filterPickerOptions(pickerOptions(rows), "green");
  assert.deepEqual(searched.merchants.map((item) => item.label), ["Greenmarket"]);
});

test("planner reports adjusted averages after a scenario rule", () => {
  const spend = [
    row({ id: "a", date: "2026-01-10", amount: 1000, merchant: "Harbor Tax Office" }),
    row({ id: "b", date: "2026-02-10", amount: 1000, merchant: "Harbor Tax Office" }),
    row({ id: "c", date: "2026-01-12", amount: 200, merchant: "Greenmarket", category: "GROCERIES" }),
    row({ id: "d", date: "2026-02-12", amount: 200, merchant: "Greenmarket", category: "GROCERIES" }),
  ];
  const income = [
    row({ id: "i1", date: "2026-01-01", amount: -3000, category: "INCOME", merchant: "Payroll" }),
    row({ id: "i2", date: "2026-02-01", amount: -3000, category: "INCOME", merchant: "Payroll" }),
  ];
  const plan = buildPlanner(spend, income, { start: "2026-01-01", end: "2026-02-28", preset: "custom", label: "Custom" }, "2026-03-01", {
    ...scenario,
    rules: [{ kind: "merchant", key: "harbortaxoffice", label: "Harbor Tax Office", mode: "exclude", amount: 0 }],
  });
  assert.equal(plan.actual.spend, 1200);
  assert.equal(plan.adjusted.spend, 200);
  assert.equal(plan.takeHome, 200);
});
