import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import next from "next";
try { process.loadEnvFile(".env.local"); } catch (error) { if (error.code !== "ENOENT") throw error; }
const user = process.env.DASHBOARD_USER, password = process.env.DASHBOARD_PASSWORD;
if (!user || !password || password.length < 16 || user.includes(":")) throw new Error("Configure DASHBOARD_USER and a strong DASHBOARD_PASSWORD (at least 16 characters) in .env.local.");
const port = Number(process.env.PORT || 3000);
const hostname = process.env.HOST || "127.0.0.1";
const dev = !process.argv.includes("--production");
const app = next({ dev, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
const hash = (s) => createHash("sha256").update(s).digest();
const expected = hash("Basic " + Buffer.from(user + ":" + password).toString("base64"));
createServer((req,res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!timingSafeEqual(hash(req.headers.authorization || ""), expected)) {
    res.writeHead(401, {"WWW-Authenticate": 'Basic realm="Private Expenses", charset="UTF-8"'});
    return res.end("Authentication required");
  }
  // Reject cross-site state-changing requests made by browsers with cached Basic auth.
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method || "") && req.headers["sec-fetch-site"] === "cross-site") {
    res.writeHead(403); return res.end("Cross-site request denied");
  }
  handle(req,res);
}).listen(port,hostname,()=>console.log(`Private Expenses at http://${hostname}:${port}`));
