/**
 * Single data-access entry point. Swap `sheetsSource` for a database client later
 * without changing the dashboard math or UI.
 */
export type { DataSource, Ledger, CashTransaction, InvestmentActivity, SyncEntry } from "./types";
export { sampleSource, loadSampleLedger, sampleWorkbook } from "./sample";
export { loadScaleLedger, scaleWorkbook } from "./scale-fixture";
export { sheetsSource, fetchDashboardWorkbook, fetchGoogleEmail } from "./sheets";
export { DASHBOARD_SHEET_ID, GOOGLE_SCOPES, CLIENT_ID_STORAGE_KEY, TOKEN_STORAGE_KEY, ALLOWED_EMAIL_STORAGE_KEY } from "./config";
export {
  REVIEWED_STORAGE_KEY,
  browserReviewedStore,
  createReviewedStore,
  markReviewed,
  unmarkReviewed,
  isReviewed,
  reviewKey,
} from "./reviewed";
export type { ReviewedStore } from "./reviewed";
export { SCENARIO_STORAGE_KEY, browserScenarioStore, createScenarioStore, migrateScenario, migrateScenarioBook, blankWorkingScenario, asPlannerScenario, scenarioPeriodKey, scenarioPeriodLabel } from "./scenarios";
export type { WorkingScenario, ScenarioStore } from "./scenarios";
export { rememberLedger, cachedLedger, restoreLedger } from "./ledger-cache";
export { normalizeMerchant, shortMerchant, merchantTooltip, cleanMerchantText } from "./merchants";
export { PREFERREDS_STORAGE_KEY, readPreferreds, writePreferreds, chosenYield, DEFAULT_PREFERREDS } from "./preferreds";
export type { PreferredsAssumptions } from "./preferreds";
