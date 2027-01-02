import assert from "node:assert/strict";
import test from "node:test";
import { loadScaleLedger } from "../lib/data/scale-fixture.ts";

test("scale fixture matches production row counts and keeps awkward live shapes", async () => {
  const ledger = await loadScaleLedger();
  assert.ok(ledger.cash.length >= 4600 && ledger.cash.length <= 4800);
  assert.ok(ledger.investments.length >= 3700 && ledger.investments.length <= 3900);
  assert.ok(ledger.duplicatesDropped >= 2);
  assert.ok(ledger.cash.some((row) => row.accountMask === null));
  assert.ok(ledger.cash.some((row) => /needs_review/i.test(row.reconciliationStatus)));
  assert.ok(ledger.cash.some((row) => row.amount < 0));
  assert.ok(ledger.cash.some((row) => row.merchant.includes("(") && row.merchant.length > 40));
  assert.ok(ledger.investments.some((row) => /needs_review/i.test(row.reconciliationStatus)));
});
