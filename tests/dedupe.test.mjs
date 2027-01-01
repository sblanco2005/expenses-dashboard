import assert from "node:assert/strict";
import test from "node:test";
import { dedupeById, ledgerFromWorkbook, parseCashTable } from "../lib/finance/parse.ts";
import { sampleWorkbook, loadSampleLedger } from "../lib/data/sample.ts";

test("dedupe keeps the first row for each provider_transaction_id", () => {
  const { rows, dropped } = dedupeById([
    { id: "a", amount: 1 },
    { id: "b", amount: 2 },
    { id: "a", amount: 99 },
  ]);
  assert.equal(dropped, 1);
  assert.deepEqual(rows.map((row) => row.amount), [1, 2]);
});

test("cash parser ignores later duplicates of the same provider id", () => {
  const table = {
    headers: ["provider_transaction_id", "posting_date", "transaction_date", "merchant_name", "description", "amount", "currency", "payment_channel", "category_primary", "category_detailed", "account_last4", "imported_at_et", "reconciliation_status"],
    rows: [
      ["dup-1", "2026-06-04", "2026-06-04", "Greenmarket", "Greenmarket", 86, "USD", "", "GROCERIES", "GROCERIES_GROCERIES", "4412", "", "imported"],
      ["dup-1", "2026-06-04", "2026-06-04", "Greenmarket", "Greenmarket", 12, "USD", "", "GROCERIES", "GROCERIES_GROCERIES", "4412", "", "imported"],
    ],
  };
  const parsed = parseCashTable(table, "chase", "Chase");
  const unique = dedupeById(parsed);
  assert.equal(parsed.length, 2);
  assert.equal(unique.rows.length, 1);
  assert.equal(unique.rows[0].amount, 86);
});

test("sample workbook drops the duplicated Chase provider id", async () => {
  const workbook = sampleWorkbook();
  const ledger = await ledgerFromWorkbook(workbook, "sample");
  const ids = ledger.cash.filter((row) => row.id === "chase-dup");
  assert.equal(ids.length, 1);
  assert.ok(ledger.duplicatesDropped >= 1);
});

test("loaded sample ledger has unique cash and investment ids", async () => {
  const ledger = await loadSampleLedger();
  assert.equal(new Set(ledger.cash.map((row) => row.id)).size, ledger.cash.length);
  assert.equal(new Set(ledger.investments.map((row) => row.id)).size, ledger.investments.length);
});
