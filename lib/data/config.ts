/** Public spreadsheet id. The sheet itself stays private; Google still requires the owner's OAuth token. */
export const DASHBOARD_SHEET_ID = "1McjxF0X4SDuPfaukx-mMDU5XaG3As6ypEKjibh_dIFA";

export const SHEET_TABS = {
  chase: "Chase",
  wellsFargo: "WellsFargo",
  gemini: "Gemini",
  appleCard: "AppleCard",
  fidelity: "Fidelity",
  betterment: "Betterment",
  empower: "Empower",
  vanguard: "Vanguard",
  syncLog: "Sync log",
  holdings: "Holdings",
} as const;

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

export const CLIENT_ID_STORAGE_KEY = "santi.googleClientId";
export const TOKEN_STORAGE_KEY = "santi.googleToken";
export const ALLOWED_EMAIL_STORAGE_KEY = "santi.allowedGoogleEmail";
