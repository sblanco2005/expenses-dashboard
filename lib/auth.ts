import { timingSafeEqual, createHash } from "node:crypto";

export function viewerEmail(request: Request) {
  const user = process.env.DASHBOARD_USER;
  const password = process.env.DASHBOARD_PASSWORD;
  if (!user || !password) return null;
  const supplied = request.headers.get("authorization") || "";
  const expected = "Basic " + Buffer.from(user + ":" + password, "utf8").toString("base64");
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(supplied), hash(expected)) ? user : null;
}
