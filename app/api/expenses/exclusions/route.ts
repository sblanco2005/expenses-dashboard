import { database as db } from "../../../../lib/database";
import { viewerEmail } from "../../../../lib/auth";

type Rule = { id: string; phrase: string; source: string; enabled: number };
const defaults = ["transfer", "zelle", "credit card payment"];

async function seedDefaults(email: string) {
  const database = db();
  await database.batch(defaults.map((phrase) => database.prepare(`INSERT OR IGNORE INTO expense_exclusion_rules
    (id,user_email,phrase,source,enabled,created_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP)`)
    .bind(crypto.randomUUID(), email, phrase, "all")));
}

export async function GET(request: Request) {
  const email = viewerEmail(request);
  if (!email) return Response.json({ error: "Sign-in required" }, { status: 401 });
  await seedDefaults(email);
  const rows = await db().prepare(`SELECT id,phrase,source,enabled FROM expense_exclusion_rules
    WHERE user_email=? ORDER BY created_at,id`).bind(email).all<Rule>();
  return Response.json({ rules: rows.results }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const email = viewerEmail(request);
  if (!email) return Response.json({ error: "Sign-in required" }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { phrase?: string; source?: string };
  const phrase = String(body.phrase ?? "").trim().toLowerCase();
  const source = ["all", "chase", "wells-fargo", "gemini", "apple-card"].includes(String(body.source)) ? String(body.source) : "all";
  if (!phrase || phrase.length > 80) return Response.json({ error: "Enter a phrase between 1 and 80 characters" }, { status: 422 });
  await db().prepare(`INSERT OR IGNORE INTO expense_exclusion_rules
    (id,user_email,phrase,source,enabled,created_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP)`)
    .bind(crypto.randomUUID(), email, phrase, source).run();
  return GET(request);
}

export async function PATCH(request: Request) {
  const email = viewerEmail(request);
  if (!email) return Response.json({ error: "Sign-in required" }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { id?: string; enabled?: boolean };
  if (!body.id || typeof body.enabled !== "boolean") return Response.json({ error: "Invalid rule update" }, { status: 422 });
  await db().prepare("UPDATE expense_exclusion_rules SET enabled=? WHERE id=? AND user_email=?").bind(body.enabled ? 1 : 0, body.id, email).run();
  return GET(request);
}

export async function DELETE(request: Request) {
  const email = viewerEmail(request);
  if (!email) return Response.json({ error: "Sign-in required" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "Rule id required" }, { status: 422 });
  await db().prepare("DELETE FROM expense_exclusion_rules WHERE id=? AND user_email=?").bind(id, email).run();
  return GET(request);
}
