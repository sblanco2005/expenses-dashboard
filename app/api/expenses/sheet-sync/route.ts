import type { PreparedStatement } from "../../../../lib/database";
import { database, loadCredential, readSheetValues, requireOwner } from "../../google-credentials/_lib";

const columns = ["provider_transaction_id", "posting_date", "transaction_date", "merchant_name", "description", "amount", "currency", "payment_channel", "category_primary", "category_detailed", "account_last4", "imported_at_et", "reconciliation_status"] as const;

function sheetDate(value: unknown) {
  if (typeof value === "number") {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86_400_000);
    return date.toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid Chase transaction date: ${text || "blank"}`);
  return parsed.toISOString().slice(0, 10);
}

function category(value: unknown) {
  return String(value ?? "OTHER").trim().toUpperCase();
}

async function runBatches(statements: PreparedStatement[]) {
  for (let index = 0; index < statements.length; index += 50) await database().batch(statements.slice(index, index + 50));
}

export async function POST(request: Request) {
  try {
    const email = requireOwner(request);
    const credential = await loadCredential(email);
    if (!credential) return Response.json({ configured: false, error: "Connect the private Google Sheet first" }, { status: 503 });
    const values = await readSheetValues(credential, "Chase!A:M");
    const header = (values[0] ?? []).map(String);
    if (!columns.every((columnName, index) => header[index] === columnName)) return Response.json({ configured: true, error: "The Chase tab headers do not match the expense schema" }, { status: 422 });

    const rows = values.slice(1).filter((row) => String(row[0] ?? "").trim());
    const uniqueRows = [...new Map(rows.map((row) => [String(row[0]).trim(), row])).values()];
    const existing = await database().prepare("SELECT transaction_id FROM expense_transactions WHERE user_email = ? AND source = 'chase-sheet'").bind(email).all<{ transaction_id: string }>();
    const existingIds = new Set(existing.results.map((row) => row.transaction_id));
    const statements = uniqueRows.map((row) => {
      const transactionId = String(row[0]).trim();
      const last4 = String(row[10] ?? "").replace(/\D/g, "").slice(-4) || null;
      return database().prepare(`INSERT INTO expense_transactions
        (transaction_id, user_email, item_id, account_id, account_name, account_mask, date, authorized_date, merchant_name, name, amount, pending, category_primary, category_detailed, payment_channel, currency, source, updated_at)
        VALUES (?, ?, 'google-sheet-chase', ?, 'Chase', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'chase-sheet', CURRENT_TIMESTAMP)
        ON CONFLICT(transaction_id) DO UPDATE SET date=excluded.date, authorized_date=excluded.authorized_date,
          merchant_name=excluded.merchant_name, name=excluded.name, amount=excluded.amount, category_primary=excluded.category_primary,
          category_detailed=excluded.category_detailed, payment_channel=excluded.payment_channel, currency=excluded.currency,
          account_mask=excluded.account_mask, updated_at=CURRENT_TIMESTAMP`)
        .bind(transactionId, email, `chase-${last4 ?? "account"}`, last4, sheetDate(row[2]), String(row[1] ?? "").slice(0, 10) || null,
          String(row[3] ?? "").trim() || null, String(row[4] ?? "").trim() || "Chase transaction", Number(row[5]) || 0,
          category(row[8]), category(row[9]), String(row[7] ?? "").trim() || null, String(row[6] ?? "USD").trim() || "USD");
    });
    await runBatches(statements);
    return Response.json({ configured: true, connected: true, examined: rows.length, unique: uniqueRows.length, added: uniqueRows.filter((row) => !existingIds.has(String(row[0]).trim())).length, updated: uniqueRows.filter((row) => existingIds.has(String(row[0]).trim())).length, duplicatesIgnored: rows.length - uniqueRows.length, refreshedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "Chase Sheet refresh failed" }, { status: 502 });
  }
}
