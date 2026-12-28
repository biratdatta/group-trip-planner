// Error log for the app's owner: what broke, where, how often. Browser errors come from the app itself
// (one page sends at most a few); server errors are caught in the Worker. Nothing personal is kept:
// emails, long numbers and link codes are blanked out, and only the file and line are stored, never
// trip data. A new kind of error sends a phone notification to the admins (at most one every 10 minutes).
import { sendPush, vapidPublic } from "./push.js";

export const ERRORS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS error_log (
     sig TEXT PRIMARY KEY, kind TEXT NOT NULL, message TEXT NOT NULL, source TEXT, page TEXT, browser TEXT,
     count INTEGER NOT NULL DEFAULT 1, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, alerted_at TEXT)`,
];

const scrub = (s, max) => String(s ?? "")
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
  .replace(/\b[a-z0-9]{12}\b(?=[^a-z0-9]|$)/gi, (m) => (/\d/.test(m) && /[a-z]/i.test(m) ? "[id]" : m))
  .replace(/\b[a-z0-9]{16,}\b/gi, "[code]")
  .replace(/\d{6,}/g, "[n]")
  .replace(/\s+/g, " ").trim().slice(0, max);
// Same-origin file path and line only (no host, no query string)
function where(src, line, col) {
  let path = "";
  if (!src) return null;
  try { const u = new URL(String(src || ""), "https://x.invalid"); path = u.pathname; } catch { path = ""; }
  if (!/^\/[\w./-]{0,120}$/.test(path)) path = "";
  return path ? `${path}${line ? `:${Number(line) | 0}` : ""}${col ? `:${Number(col) | 0}` : ""}` : null;
}
// "Chrome 131 on Android" from the user agent, nothing more
export function browserOf(ua = "") {
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Other";
  const m = ua.match(/(Edg|OPR|SamsungBrowser|Firefox|CriOS|Chrome|Version)\/(\d+)/);
  const name = !m ? "Browser" : { Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung Internet", CriOS: "Chrome", Version: /Safari/.test(ua) ? "Safari" : "Browser" }[m[1]] || m[1];
  return `${name}${m ? " " + m[2] : ""} on ${os}`;
}
async function sha(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join(""); }

export async function logError(env, e) {
  const db = env.DB;
  const kind = e.kind === "server" ? "server" : "browser";
  const message = scrub(e.message, 300) || "Unknown error";
  const source = e.source || null;
  const page = ["app", "landing", "view", "gallery", "admin", "api"].includes(e.page) ? e.page : null;
  const sig = await sha(`${kind}|${message.replace(/\d+/g, "#")}|${(source || "").replace(/:\d+$/, "")}`);
  const now = new Date().toISOString();
  const r = await db.prepare(`INSERT INTO error_log (sig, kind, message, source, page, browser, count, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(sig) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen, browser = excluded.browser, page = COALESCE(excluded.page, page)`)
    .bind(sig, kind, message, source, page, e.browser || null, now, now).run();
  const row = await db.prepare("SELECT count, first_seen, alerted_at FROM error_log WHERE sig = ?").bind(sig).first();
  // keep the list short
  if (Math.random() < 0.05) await db.prepare("DELETE FROM error_log WHERE sig IN (SELECT sig FROM error_log ORDER BY last_seen DESC LIMIT -1 OFFSET 300)").run();
  // A new kind of error (or one back after a quiet week): tell the admins, at most once every 10 minutes
  const fresh = row && (row.count === 1 || (row.alerted_at && Date.now() - Date.parse(row.alerted_at) > 7 * 86400000));
  if (!fresh || !vapidPublic(env)) return { sig, alerted: false };
  const last = await db.prepare("SELECT MAX(alerted_at) AS t FROM error_log").first();
  if (last?.t && Date.now() - Date.parse(last.t) < 10 * 60000) return { sig, alerted: false };
  const emails = String(env.ADMIN_EMAILS || "").toLowerCase().split(/[,\s]+/).filter(Boolean);
  if (!emails.length) return { sig, alerted: false };
  const subs = (await db.prepare(`SELECT s.* FROM push_subs s JOIN users u ON u.id = s.user_id WHERE lower(u.email) IN (${emails.map(() => "?").join(",")})`).bind(...emails).all()).results;
  await db.prepare("UPDATE error_log SET alerted_at = ? WHERE sig = ?").bind(now, sig).run();
  for (const s of subs) await sendPush(env, s, { title: `Roamies: new ${kind} error`, body: message.slice(0, 140), url: "/admin.html#errors" }).catch(() => {});
  return { sig, alerted: subs.length > 0 };
}

// POST /api/errors from the app (sent with fetch keepalive)
export function cleanReport(body, ua) {
  const stackTop = String(body?.stack || "").split("\n").map((l) => l.match(/(\/[\w./-]+\.js)(?:\?[^:\s)]*)?:(\d+):(\d+)/)).find(Boolean);
  return {
    kind: "browser",
    message: body?.message,
    source: where(stackTop?.[1] || body?.source, stackTop?.[2] || body?.line, stackTop?.[3] || body?.col),
    page: body?.page,
    browser: browserOf(ua),
  };
}
// Server errors: the route with ids blanked, e.g. "PUT /api/trips/:id/places/:id"
export const serverWhere = (method, path) => `${method} ${path.replace(/\/[a-z0-9]{6,16}(?=\/|$)/gi, (m) => (/\d/.test(m) ? "/:id" : m))}`;

export async function errorList(db) {
  return (await db.prepare("SELECT sig, kind, message, source, page, browser, count, first_seen, last_seen FROM error_log ORDER BY last_seen DESC LIMIT 60").all().catch(() => ({ results: [] }))).results;
}
export const pruneErrors = (db) => db.prepare("DELETE FROM error_log WHERE last_seen < ?").bind(new Date(Date.now() - 30 * 86400000).toISOString()).run().catch(() => {});
