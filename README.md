# Santi Expense Monitor

Private household expense monitor for Santiago Blanco. The app reads the Google Sheet **Dashboard** live. It does not upload CSVs, keep snapshots, or refresh Apple Card / Gemini from a separate import job.

## What it does

- Flexible dates: This month, Last month, YTD, last year (2026 when today is in 2027), Last 12 months, All time, and a custom from/to.
- Early January defaults to last year so the board is not stuck on a one-day YTD window.
- Combined Chase, Wells Fargo, Gemini, and Apple Card activity already present on the sheet.
- Transfer, card-payment, and internal-move exclusion; refunds net against spending; Target card payments counted as estimated spend.
- Income, net cash flow, savings rate, category drill-down, merchants, monthly trend, calendar heatmap, accounts, subscriptions, bills, alerts, investments, and Sync log freshness.
- Google Sign-In with a read-only Sheets token. Sample data is used until the live sheet is connected.

## Amount signs

Bank and card tabs use the provider convention: **positive = money out / charge**, **negative = money in / credit / payment**. This was verified against the live Dashboard sheet.

## Run locally

```bash
npm ci
npm test
npm run dev
```

Open http://127.0.0.1:3000. The first load uses fictional sample data. To read the live sheet:

1. Create a Google Cloud OAuth client of type **Web application**.
2. Enable the Google Sheets API.
3. Add authorized JavaScript origins for the deployed URL and `http://127.0.0.1:3000`.
4. Paste the client ID in **Setup**, optionally restrict to Santi's Google email, then **Connect Google**.

The spreadsheet id is public in the client because the sheet itself is private and still requires the owner's token. Never commit tokens, client secrets, or exported transactions.

## Data layer

All reads go through `lib/data`. Swap `sheetsSource` for a database client later without rewriting the dashboard math.
