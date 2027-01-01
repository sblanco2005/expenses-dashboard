import assert from "node:assert/strict";
import test from "node:test";
import { cleanSyncNotes, foldBlankMasks, institutionLabel, normalizeInstitution } from "../lib/finance/sources.ts";
import { sourceFreshness } from "../lib/finance/ledger.ts";
import { ledgerFromWorkbook } from "../lib/finance/parse.ts";
import { sampleWorkbook } from "../lib/data/sample.ts";
import { createReviewedStore, markReviewed, unmarkReviewed } from "../lib/data/reviewed.ts";
import { summarize, prepareLedger } from "../lib/finance/ledger.ts";
import { loadSampleLedger } from "../lib/data/sample.ts";

test("institution names normalize across case, spaces, and known aliases", () => {
  assert.equal(normalizeInstitution("WellsFargo"), "wells-fargo");
  assert.equal(normalizeInstitution("Wells Fargo"), "wells-fargo");
  assert.equal(normalizeInstitution("wells fargo"), "wells-fargo");
  assert.equal(normalizeInstitution("AppleCard"), "apple-card");
  assert.equal(normalizeInstitution("Apple Card"), "apple-card");
  assert.equal(institutionLabel("WellsFargo"), "Wells Fargo");
  assert.equal(institutionLabel("AppleCard"), "Apple Card");
});

test("blank last4 folds into the only known account, or the latest account when the blank row is older", () => {
  const folded = foldBlankMasks([
    { institution: "Empower", mask: null, at: "2026-08-26" },
    { institution: "Empower", mask: "1201", at: "2026-08-30" },
    { institution: "Chase", mask: null, at: "2026-08-10" },
    { institution: "Chase", mask: "2594", at: "2026-08-01" },
    { institution: "Chase", mask: "7044", at: "2026-08-15" },
  ]);
  assert.equal(folded[0].mask, "1201");
  assert.equal(folded[2].mask, "7044");
});

test("a newer blank last4 stays separate when the institution has more than one account", () => {
  const folded = foldBlankMasks([
    { institution: "Chase", mask: "2594", at: "2026-08-01" },
    { institution: "Chase", mask: "7044", at: "2026-08-15" },
    { institution: "Chase", mask: null, at: "2026-09-01" },
  ]);
  assert.equal(folded[2].mask, null);
});

test("freshness keeps only the latest run per normalized institution and last4", () => {
  const cards = sourceFreshness([
    { runAt: "2026-10-09 12:00:00 ET", source: "WellsFargo", accountMask: "5104", providerUpdatedAt: null, rowsExamined: 0, rowsAppended: 0, status: "failed", notes: "stale" },
    { runAt: "2027-01-01 12:46:33 ET", source: "Wells Fargo", accountMask: "5104", providerUpdatedAt: "2027-01-01 07:28:33 ET", rowsExamined: 1, rowsAppended: 1, status: "success", notes: "latest" },
    { runAt: "2026-08-26 17:47:14 ET", source: "Empower", accountMask: null, providerUpdatedAt: null, rowsExamined: 1, rowsAppended: 1, status: "needs_review", notes: "statement" },
    { runAt: "2027-01-01 12:46:33 ET", source: "Empower", accountMask: "1201", providerUpdatedAt: null, rowsExamined: 1, rowsAppended: 1, status: "success", notes: "ok" },
  ]);
  const wells = cards.filter((card) => card.source.startsWith("Wells Fargo"));
  assert.equal(wells.length, 1);
  assert.equal(wells[0].status, "success");
  assert.equal(wells[0].lastRun, "2027-01-01 12:46:33 ET");
  assert.deepEqual(cards.map((card) => card.source), ["Empower ••1201", "Wells Fargo ••5104"]);
});

test("sync notes collapse repeated object tokens", () => {
  assert.equal(
    cleanSyncNotes("Examined 3; [object Object],[object Object],[object Object] already present"),
    "Examined 3; (3 overlap rows) already present",
  );
});

test("sample workbook merges WellsFargo with Wells Fargo and folds Empower blank last4", async () => {
  const ledger = await ledgerFromWorkbook(sampleWorkbook(), "sample");
  const wells = ledger.syncLog.filter((entry) => entry.source === "Wells Fargo" && entry.accountMask === "2208");
  assert.ok(wells.some((entry) => entry.status === "failed"));
  assert.ok(wells.some((entry) => entry.status === "success"));
  const cards = sourceFreshness(ledger.syncLog);
  assert.equal(cards.filter((card) => card.source === "Wells Fargo ••2208").length, 1);
  assert.equal(cards.find((card) => card.source === "Wells Fargo ••2208")?.status, "success");
  assert.ok(ledger.investments.filter((row) => row.source === "empower").every((row) => row.accountMask === "3003"));
});

test("reviewed rows drop out of the needs_review count and can be undone", async () => {
  const store = createReviewedStore(null);
  const ledger = await loadSampleLedger();
  const classified = prepareLedger(ledger);
  const flagged = classified.find((row) => /needs_review/i.test(row.reconciliationStatus));
  assert.ok(flagged);
  const before = summarize(classified, classified.filter((row) => row.kind === "income"));
  const reviewed = markReviewed(store, [flagged.id]);
  const after = summarize(classified, classified.filter((row) => row.kind === "income"), reviewed);
  assert.equal(after.reviewCount, before.reviewCount - 1);
  const undone = unmarkReviewed(store, [flagged.id]);
  assert.equal(summarize(classified, classified.filter((row) => row.kind === "income"), undone).reviewCount, before.reviewCount);
});

test("freshness card stops looking flagged after every open row for that account is reviewed", () => {
  const cards = sourceFreshness(
    [{ runAt: "2027-01-01 08:10:00 ET", source: "Gemini", accountMask: "7781", providerUpdatedAt: null, rowsExamined: 1, rowsAppended: 1, status: "needs_review", notes: "check" }],
    [{ source: "gemini", accountMask: "7781", id: "gem-credit", reconciliationStatus: "needs_review" }],
    ["gem-credit"],
  );
  assert.equal(cards[0].status, "success");
  assert.equal(cards[0].flaggedOpen, 0);
});
