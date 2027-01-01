import assert from "node:assert/strict";
import test from "node:test";
import { createScenarioStore, normalizeBook } from "../lib/data/scenarios.ts";
import { prettyCategory } from "../lib/finance/classify.ts";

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
