# Expenses Dashboard

Standalone household expense and income dashboard extracted from a larger finance board. This repository **contains source code only**. It does not contain live financial records, account identifiers, a private spreadsheet ID, service-account credentials, or investment and retirement data.

## Features

- Combined Chase, Wells Fargo, Gemini and manually imported Apple Card transactions.
- YTD default, month/year presets, and inclusive custom reporting dates from January 1, 2026.
- Category, merchant and transaction drilldowns, source filters, bills and subscriptions, and YTD spending comparison.
- Wells Fargo income remains the comparison baseline even for a different expense source.
- User-editable transfer inclusion/exclusion rules and duplicate-safe Google Sheets refresh.
- Expense-only print/PDF report.

## Run locally

Requires Node.js 22.13+ (Node 24 recommended) and npm.

```bash
npm ci
cp .env.example .env.local
# Set DASHBOARD_USER to your chosen username and DASHBOARD_PASSWORD to a strong password.
npm run dev
```

Open http://127.0.0.1:3000 and sign in with the username/password you configured.
Without a Sheet configuration the dashboard starts with an empty database.

### Connect Google Sheets

1. Enable the Google Sheets API in a Google Cloud project and create a read-only service account.
2. Share the private spreadsheet with that account as a Viewer.
3. In **.env.local**, set **GOOGLE_SHEET_ID** and **GOOGLE_SERVICE_ACCOUNT_JSON** to the spreadsheet ID and the full service account JSON (one line, quoted according to your environment-file syntax). Do not commit either.
4. Restart the server and click **Refresh sources**, then **Import Apple Card** if applicable.

The Chase, WellsFargo and Gemini tabs use these headers in order:

```text
provider_transaction_id,posting_date,transaction_date,merchant_name,description,amount,currency,payment_channel,category_primary,category_detailed,account_last4,imported_at_et,reconciliation_status
```

Amounts follow the existing provider convention: positive is an outflow, negative is a payment/credit or deposit. Wells Fargo deposits categorized INCOME are counted as household income. Pending activity is excluded; the source tabs should contain posted transactions only. AppleCard uses the native Apple Card CSV format (Transaction Date through Purchased By). Existing personal inclusion/exclusion rules are deliberately not copied; recreate them in the dashboard if needed.

## Storage and deployment

The database is SQLite under `.data/expenses.sqlite` by default. It is created automatically and excluded from Git. Keep it on private persistent storage, back it up securely, and never upload it to this public repository.

```bash
npm test
npm run typecheck
npm run build
npm start
```

The provided server defaults to loopback and requires HTTP Basic authentication. Do not expose it to the internet over plain HTTP; put it behind an HTTPS reverse proxy with appropriate private access controls. The app uses this authenticated server, not the original hosted Site's authentication or cloud database. Existing ChatGPT scheduled transaction-to-Sheet jobs are not part of this code; they must be managed separately. Google Sheets credentials and live transactions have not been transferred into this project.
