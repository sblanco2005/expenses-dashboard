import assert from "node:assert/strict";
import test from "node:test";
import { classifyCash } from "../lib/finance/classify.ts";
import { dailyDetails } from "../lib/finance/ledger.ts";

function row(id, merchant, amount) {
  return classifyCash({
    id,
    source: "chase",
    accountName: "Chase",
    accountMask: "4412",
    date: "2026-03-04",
    postingDate: "2026-03-04",
    merchant,
    description: merchant,
    amount,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: "SHOPPING",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  });
}

test("daily details include spend, transaction count, and the top merchants", () => {
  const details = dailyDetails([
    row("a", "Greenmarket", 40),
    row("b", "Harbor Noodles", 25),
    row("c", "Greenmarket", 10),
    row("d", "Corner Bakery", 8),
    row("e", "Orbit Music", 4),
  ]);
  assert.equal(details.length, 1);
  assert.equal(details[0].expenses, 87);
  assert.equal(details[0].count, 5);
  assert.deepEqual(details[0].merchants.map((item) => item.name), ["Greenmarket", "Harbor Noodles", "Corner Bakery"]);
});
