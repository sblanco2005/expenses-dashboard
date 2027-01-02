import assert from "node:assert/strict";
import test from "node:test";
import { merchantKey } from "../lib/finance/classify.ts";
import { merchantTooltip, normalizeMerchant, shortMerchant } from "../lib/data/merchants.ts";
import { migrateScenarioBook } from "../lib/data/scenarios.ts";
import { merchantBreakdown, prepareLedger } from "../lib/finance/ledger.ts";

test("Zelle payees collapse across months and keep the raw description", () => {
  const june = normalizeMerchant(
    "ZELLE TO CARMEN CLEANING SERVICE ON 06/04 REF # WFCT128GMXWV 10 SHIREWOOD DR",
    "Carmen Cleaning Service",
  );
  const may = normalizeMerchant(
    "ZELLE TO CARMEN CLEANING SERVICE ON 05/07 REF # WFCT1257LMJH 10 SHIREWOOD",
    "Carmen Cleaning Service",
  );
  assert.equal(june, "Carmen Cleaning Service (Zelle)");
  assert.equal(may, june);
  assert.equal(merchantKey(june), merchantKey(may));
});

test("sheet descriptions drop processors, dates, refs, store numbers, and addresses", () => {
  assert.equal(normalizeMerchant("CVS/PHARMACY #01956 514 PARK AVE SCOTCH PLAINS CT SCOTCH PLAINS07076 NJ USA", "CVS Pharmacy"), "CVS Pharmacy");
  assert.equal(normalizeMerchant("SPOTIFY P3A2499241 4 WORLD TRADE CENTER 150 GREENWICH STREET NEW YORK 10007 NY U", "Spotify P3a2499241"), "Spotify");
  assert.equal(normalizeMerchant("SQ *CORNER BAKERY", "SQ *CORNER BAKERY"), "Corner Bakery");
  assert.equal(normalizeMerchant("PENDING TST* HARBOR NOODLES", "PENDING TST* HARBOR NOODLES"), "Harbor Noodles");
  assert.equal(normalizeMerchant("SQ *Corner Bakery (STORE 1029, JERSEY CITY NJ)", "SQ *Corner Bakery (STORE 1029, JERSEY CITY NJ) purchase"), "Corner Bakery");
  assert.equal(normalizeMerchant("Corner Bakery", "Corner Bakery purchase"), "Corner Bakery");
  assert.match(merchantTooltip("Carmen Cleaning Service (Zelle)", "ZELLE TO CARMEN CLEANING SERVICE ON 06/04 REF # WFCT128GMXWV 10 SHIREWOOD DR"), /WFCT128GMXWV/);
  assert.equal(shortMerchant("Carmen Cleaning Service (Zelle)").endsWith("…"), false);
  assert.ok(shortMerchant("A".repeat(50)).endsWith("…"));
  assert.ok(shortMerchant("A".repeat(50)).length <= 40);
});

test("prepared ledger groups repeated Zelle payments into one merchant", () => {
  const ledger = {
    cash: [
      cash("a", "2026-05-07", "ZELLE TO CARMEN CLEANING SERVICE ON 05/07 REF # WFCT1257LMJH 10 SHIREWOOD", "Carmen Cleaning Service", 180),
      cash("b", "2026-06-04", "ZELLE TO CARMEN CLEANING SERVICE ON 06/04 REF # WFCT128GMXWV 10 SHIREWOOD DR", "Carmen Cleaning Service", 180),
    ],
    investments: [],
    syncLog: [],
    holdings: [],
    mode: "sample",
    loadedAt: "2027-01-02T00:00:00Z",
  };
  const rows = prepareLedger(ledger);
  const grouped = merchantBreakdown(rows);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].name, "Carmen Cleaning Service (Zelle)");
  assert.equal(grouped[0].count, 2);
  assert.equal(grouped[0].amount, 360);
  assert.equal(rows[0].rawMerchant.includes("WFCT1257LMJH"), true);
  assert.equal(rows[0].description, "Carmen Cleaning Service");
});

test("saved Zelle scenario keys migrate to the normalized merchant", () => {
  const book = migrateScenarioBook({
    rules: [{
      kind: "merchant",
      key: "zelletocarmencleaningserviceon0604refwfct128gmxwv10shirewooddr",
      label: "ZELLE TO CARMEN CLEANING SERVICE ON 06/04 REF # WFCT128GMXWV 10 SHIREWOOD DR",
      mode: "exclude",
      amount: 0,
    }],
    enabled: true,
  });
  const rule = book.periods["last-year|2026-01-01|2026-12-31"].rules[0];
  assert.equal(rule.label, "Carmen Cleaning Service (Zelle)");
  assert.equal(rule.key, merchantKey("Carmen Cleaning Service (Zelle)"));
});

function cash(id, date, merchant, description, amount) {
  return {
    id,
    source: "wells-fargo",
    accountName: "Wells Fargo",
    accountMask: "5104",
    date,
    postingDate: date,
    merchant,
    description,
    amount,
    currency: "USD",
    paymentChannel: null,
    categoryPrimary: "HOME",
    categoryDetailed: "",
    importedAt: null,
    reconciliationStatus: "imported",
    purchasedBy: null,
    appleType: null,
  };
}
