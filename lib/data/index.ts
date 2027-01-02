/**
 * Single data-access entry point. Swap `sheetsSource` for a database client later
 * without changing the dashboard math or UI.
 */
export type { DataSource, Ledger, CashTransaction, InvestmentActivity, SyncEntry } from "./types";
export { sampleSource, loadSampleLedger, sampleWorkbook } from "./sample";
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
export { SCENARIO_STORAGE_KEY, browserScenarioStore, createScenarioStore, deleteScenario, isBaseScenario, renameScenario, resetScenario } from "./scenarios";
export type { ScenarioBook, ScenarioStore } from "./scenarios";
