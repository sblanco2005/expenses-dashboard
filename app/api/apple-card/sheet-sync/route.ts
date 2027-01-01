import type { PreparedStatement } from "../../../../lib/database";
import { database, loadCredential, readSheetValues, requireOwner } from "../../google-credentials/_lib";

const columns = ["Transaction Date", "Clearing Date", "Description", "Merchant", "Category", "Type", "Amount (USD)", "Purchased By"] as const;

function sheetDate(value: unknown) {
  if (typeof value === "number") return new Date(Date.UTC(1899, 11, 30) + value * 86_400_000).toISOString().slice(0, 10);
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Invalid Apple Card date: ${text || "blank"}`);
  return parsed.toISOString().slice(0, 10);
}

function normalizedCategory(value: unknown, type: unknown) {
  const transactionType = String(type ?? "").trim().toUpperCase();
  if (transactionType.includes("PAYMENT")) return "LOAN_PAYMENTS";
  return String(value ?? "OTHER").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "OTHER";
}

async function stableId(parts: unknown[], occurrence: number) {
  const payload = parts.map((part) => String(part ?? "").trim()).join("\u001f") + `\u001f${occurrence}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return "apple-card-" + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function runBatches(statements: PreparedStatement[]) {
  for (let index = 0; index < statements.length; index += 50) await database().batch(statements.slice(index, index + 50));
}

export async function POST(request: Request) {
  try {
    const email = requireOwner(request);
    const credential = await loadCredential(email);
    if (!credential) return Response.json({ configured: false, error: "Connect the private Google Sheet first" }, { status: 503 });
    const values = await readSheetValues(credential, "AppleCard!A:H");
    const header = (values[0] ?? []).map(String);
    if (!columns.every((name, index) => header[index] === name)) {
      return Response.json({ configured: true, error: "The AppleCard tab must use Apple’s Transaction Date through Purchased By columns" }, { status: 422 });
    }

    const rows = values.slice(1).filter((row) => String(row[0] ?? "").trim() && Number.isFinite(Number(row[6])));
    const occurrences = new Map<string, number>();
    const preparedRows = await Promise.all(rows.map(async (row) => {
      const fingerprint = row.slice(0, 8).map((value) => String(value ?? "").trim()).join("\u001f");
      const occurrence = (occurrences.get(fingerprint) ?? 0) + 1;
      occurrences.set(fingerprint, occurrence);
      return { row, transactionId: await stableId(row.slice(0, 8), occurrence) };
    }));
    const existing = await database().prepare("SELECT transaction_id FROM expense_transactions WHERE user_email = ? AND source = 'apple-card-sheet'").bind(email).all<{ transaction_id: string }>();
    const existingIds = new Set(existing.results.map((row) => row.transaction_id));
    await runBatches(preparedRows.map(({ row, transactionId }) => {
      const merchant = String(row[3] ?? "").trim() || null;
      const description = String(row[2] ?? "").trim() || "Apple Card transaction";
      const type = String(row[5] ?? "").trim() || null;
      const category = normalizedCategory(row[4], row[5]);
      return database().prepare(`INSERT INTO expense_transactions
        (transaction_id,user_email,item_id,account_id,account_name,account_mask,date,authorized_date,merchant_name,name,amount,pending,category_primary,category_detailed,payment_channel,currency,source,updated_at)
        VALUES (?,?,'google-sheet-apple-card','apple-card-manual','Apple Card',NULL,?,?,?,?,?,0,?,?,?,'USD','apple-card-sheet',CURRENT_TIMESTAMP)
        ON CONFLICT(transaction_id) DO UPDATE SET date=excluded.date,authorized_date=excluded.authorized_date,merchant_name=excluded.merchant_name,name=excluded.name,amount=excluded.amount,category_primary=excluded.category_primary,category_detailed=excluded.category_detailed,payment_channel=excluded.payment_channel,updated_at=CURRENT_TIMESTAMP`)
        .bind(transactionId,email,sheetDate(row[1]),sheetDate(row[0]),merchant,description,Number(row[6]) || 0,category,category,type);
    }));

    return Response.json({
      configured: true,
      connected: true,
      examined: rows.length,
      unique: preparedRows.length,
      added: preparedRows.filter(({ transactionId }) => !existingIds.has(transactionId)).length,
      updated: preparedRows.filter(({ transactionId }) => existingIds.has(transactionId)).length,
      refreshedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "Apple Card Sheet refresh failed" }, { status: 502 });
  }
}
