import assert from "node:assert/strict";
import test from "node:test";
import { createScenarioStore, deleteScenario, normalizeBook, renameScenario, resetScenario } from "../lib/data/scenarios.ts";
import { prettyCategory } from "../lib/finance/classify.ts";
import { blankScenario } from "../lib/finance/planner.ts";

test("normalizeBook fills missing scenario rules so a category click cannot blank the board", () => {
  const book = normalizeBook({
    activeId: "bad",
    scenarios: [{ id: "bad", name: "Saved plan", savingsRate: 0.2 }],
  });
  assert.deepEqual(book.scenarios[0].rules, []);
  assert.equal(book.scenarios[0].taxRate, 0.35);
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
  const book = createScenarioStore(storage).read();
  assert.equal(Array.isArray(book.scenarios[0].rules), true);
});

test("prettyCategory accepts a missing category without throwing", () => {
  assert.equal(prettyCategory(undefined), "Other");
  assert.equal(prettyCategory("FINANCIAL"), "Financial");
});

test("base plan can be renamed and reset, and other plans can be deleted", () => {
  const base = { ...blankScenario("Base plan", true), rules: [{ kind: "merchant", key: "irs", label: "IRS", mode: "exclude", amount: 0 }] };
  const extra = { ...blankScenario("Plan 2", false), rules: [{ kind: "category", key: "FINANCIAL", label: "Financial", mode: "exclude", amount: 0 }] };
  const book = normalizeBook({ activeId: extra.id, scenarios: [base, extra] });
  assert.equal(book.scenarios[0].base, true);
  const renamed = renameScenario(book, extra.id, "Tax plan");
  assert.equal(renamed.scenarios.find((item) => item.id === extra.id)?.name, "Tax plan");
  const reset = resetScenario(renamed, base.id);
  assert.deepEqual(reset.scenarios.find((item) => item.id === base.id)?.rules, []);
  const kept = deleteScenario(reset, base.id);
  assert.equal(kept.scenarios.some((item) => item.id === base.id), true);
  const removed = deleteScenario(kept, extra.id);
  assert.equal(removed.scenarios.length, 1);
  assert.equal(removed.activeId, base.id);
});
