import assert from "node:assert/strict";
import test from "node:test";
import { latestHoldingsByInstitution, parseHoldings, tableFromValues } from "../lib/finance/parse.ts";
import { loadSampleLedger } from "../lib/data/sample.ts";

test("missing Holdings tab produces no snapshot rows", () => {
  assert.deepEqual(parseHoldings(null), []);
  assert.deepEqual(parseHoldings(tableFromValues([["not", "holdings"]])), []);
});

test("latest Holdings snapshot is kept per institution and names are title case", async () => {
  const ledger = await loadSampleLedger();
  const latest = latestHoldingsByInstitution(ledger.holdings);
  const empower = latest.find((row) => row.institution === "Empower");
  assert.equal(empower?.snapshotDate, "2026-12-31");
  assert.equal(empower?.value, 17640);
  assert.ok(latest.every((row) => row.institution[0] === row.institution[0].toUpperCase()));
});
