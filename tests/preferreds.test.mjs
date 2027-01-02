import assert from "node:assert/strict";
import test from "node:test";
import {
  capitalNeeded,
  coverage,
  monthlyIncomeFromProceeds,
  netProceeds,
  saleSequence,
  saleSplit,
} from "../lib/finance/preferreds.ts";
import { normalizePreferreds } from "../lib/data/preferreds.ts";

test("capital needed grosses up required take-home for yield and distribution tax", () => {
  assert.equal(capitalNeeded(1000, 0.12, 0), 100000);
  assert.equal(capitalNeeded(1000, 0.15, 0), 80000);
  assert.equal(Number(capitalNeeded(1000, 0.12, 0.2).toFixed(2)), Number((12000 / (0.12 * 0.8)).toFixed(2)));
  assert.equal(capitalNeeded(1000, 0, 0), null);
});

test("selling all shares taxes only positive gains", () => {
  const gain = netProceeds({ shares: 10, price: 20, basis: 10 }, 0.35);
  assert.equal(gain, 200 - 35);
  const loss = netProceeds({ shares: 10, price: 8, basis: 10 }, 0.35);
  assert.equal(loss, 80);
  const unknownBasis = netProceeds({ shares: 10, price: 20, basis: null }, 0.35);
  assert.equal(unknownBasis, 200);
});

test("sale order funds the target and reports shares kept", () => {
  const asst = { shares: 100, price: 10, basis: 10 };
  const mstr = { shares: 10, price: 50, basis: 50 };
  const asstFirst = saleSequence(1200, asst, mstr, 0.35);
  assert.equal(asstFirst.first.sell, 100);
  assert.equal(asstFirst.second.sell, 4);
  assert.equal(asstFirst.second.keep, 6);
  assert.equal(asstFirst.shortfall, 0);
  const mstrFirst = saleSequence(1200, mstr, asst, 0.35);
  assert.equal(mstrFirst.first.sell, 10);
  assert.equal(mstrFirst.second.sell, 70);
  const split = saleSplit(1000, asst, mstr, 0.5, 0.35);
  assert.equal(split.asst.sell, 50);
  assert.equal(split.mstr.sell, 10);
});

test("coverage and monthly income follow the stated formulas", () => {
  const covered = coverage(120000, 100000);
  assert.equal(covered.ratio, 1.2);
  assert.equal(covered.gap, 20000);
  assert.equal(monthlyIncomeFromProceeds(100000, 0.12, 0), 1000);
});

test("preferreds assumptions default the instrument label to SATA", () => {
  const saved = normalizePreferreds({ instrument: "  ", gainsTaxRate: 2 });
  assert.equal(saved.instrument, "SATA");
  assert.equal(saved.gainsTaxRate, 0.95);
});
