import { NOT_SAMPLE } from "./sample.js";
// View-only trip pages, copying a trip, the admin page and a cookie-free visitor counter.
export const MORE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, page TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, visitors INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, page))`,
  `CREATE TABLE IF NOT EXISTS hit_uniques (day TEXT NOT NULL, page TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, page, h))`,
];
export const MORE_UPGRADES = ["ALTER TABLE trips ADD COLUMN share_token TEXT"];

const PAGES = ["landing", "app", "view", "gallery"];
const today = () => new Date().toISOString().slice(0, 10);
async function sha(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join(""); }
const tok = (n = 16) => { const a = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of b) s += a[x % 32]; return s; };

// POST /api/hit {p} : counts a page view. No cookies; a visitor is a daily hash of IP + browser, so nobody can be tracked across days.
export async function recordHit(db, env, request, body) {
  const page = PAGES.includes(body.p) ? body.p : null;
  if (!page) return;
  const day = today();
  const ip = request.headers.get("cf-connecting-ip") || "local", ua = (request.headers.get("user-agent") || "").slice(0, 200);
  const h = await sha(`${day}|${page}|${ip}|${ua}|${env.DRIVE_TOKEN_KEY || env.GOOGLE_CLIENT_ID || "roamies"}`);
  const fresh = await db.prepare("INSERT OR IGNORE INTO hit_uniques (day, page, h) VALUES (?, ?, ?)").bind(day, page, h).run();
  const isNew = fresh.meta?.changes ? 1 : 0;
  await db.prepare("INSERT INTO hits (day, page, views, visitors) VALUES (?, ?, 1, ?) ON CONFLICT(day, page) DO UPDATE SET views = views + 1, visitors = visitors + ?").bind(day, page, isNew, isNew).run();
  if (Math.random() < 0.02) await db.prepare("DELETE FROM hit_uniques WHERE day < ?").bind(new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)).run();
}

// ---- view-only trip page --------------------------------------------------------------
export async function publicTrip(db, token) {
  if (!/^[a-z0-9]{16}$/.test(token || "")) return null;
  const t = await db.prepare("SELECT id, name, destination, center_lat, center_lon, days, start_date, plan_json FROM trips WHERE share_token = ?").bind(token).first();
  if (!t) return null;
  const places = (await db.prepare("SELECT id, name, category, lat, lon, address, (SELECT COUNT(*) FROM votes v WHERE v.place_id = p.id AND v.trip_id = p.trip_id AND v.value = 1) AS yes FROM places p WHERE trip_id = ? AND category IS NOT 'stay' ORDER BY created_at").bind(t.id).all()).results;
  const plan = t.plan_json ? JSON.parse(t.plan_json) : null;
  const known = new Set(places.map((p) => p.id));
  return {
    trip: { name: t.name, destination: t.destination, days: t.days, startDate: t.start_date, center: t.center_lat == null ? null : [t.center_lat, t.center_lon] },
    places,
    plan: plan ? { days: (plan.days || []).map((d) => ({ stops: (d.stops || []).filter((id) => known.has(id)) })) } : null,
  };
}
export async function setPublic(db, tripId, on) {
  if (!on) { await db.prepare("UPDATE trips SET share_token = NULL WHERE id = ?").bind(tripId).run(); return null; }
  const row = await db.prepare("SELECT share_token FROM trips WHERE id = ?").bind(tripId).first();
  if (row?.share_token) return row.share_token;
  const t = tok();
  await db.prepare("UPDATE trips SET share_token = ? WHERE id = ?").bind(t, tripId).run();
  return t;
}

// ---- copy a trip: same places and day plan, new owner, no votes, money, people or stay ----------
export async function copyTrip(db, srcId, user, memberName, newId, name) {
  const t = await db.prepare("SELECT * FROM trips WHERE id = ?").bind(srcId).first();
  if (!t) return null;
  const places = (await db.prepare("SELECT * FROM places WHERE trip_id = ? AND category IS NOT 'stay'").bind(srcId).all()).results;
  const now = new Date().toISOString();
  const ids = new Map(places.map((p) => [p.id, tok(10)]));
  const remap = (json) => { if (!json) return null; let s = json; for (const [a, b] of ids) s = s.split(`"${a}"`).join(`"${b}"`); return s; };
  let prefs = null;
  if (t.prefs_json) { try { const p = JSON.parse(remap(t.prefs_json)); delete p.stays; prefs = JSON.stringify(p); } catch {} }
  let plan = null;
  if (t.plan_json) { try { const p = JSON.parse(remap(t.plan_json)); const keep = new Set(ids.values()); for (const d of p.days || []) { d.stops = (d.stops || []).filter((id) => keep.has(id)); delete d.geometry; } plan = JSON.stringify(p); } catch {} }
  await db.prepare(`INSERT INTO trips (id, name, destination, center_lat, center_lon, bbox, days, start_date, group_size, created_at, owner_id, currency, prefs_json, plan_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`).bind(newId, name || `${t.name} (copy)`.slice(0, 80), t.destination, t.center_lat, t.center_lon, t.bbox, t.days, now, user.id, t.currency, prefs, plan).run();
  const me = await memberName(db, newId, user);
  if (places.length) await db.batch(places.map((p) => db.prepare("INSERT INTO places (id, trip_id, name, category, lat, lon, address, source_id, note, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(ids.get(p.id), newId, p.name, p.category, p.lat, p.lon, p.address, p.source_id, p.note, me, now)));
  return { id: newId, places: places.length };
}

// ---- admin ---------------------------------------------------------------------------
export const isAdmin = (env, user) => !!user?.email && String(env.ADMIN_EMAILS || "").toLowerCase().split(/[,\s]+/).filter(Boolean).includes(user.email.toLowerCase());
export async function adminStats(db) {
  const X = NOT_SAMPLE, XT = "id NOT IN (SELECT trip_id FROM sample_trips)";
  const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const one = async (sql, ...b) => (await db.prepare(sql).bind(...b).first()) || {};
  const all = async (sql, ...b) => (await db.prepare(sql).bind(...b).all()).results;
  const totals = await one(`SELECT
      (SELECT COUNT(*) FROM users) AS people, (SELECT COUNT(*) FROM trips WHERE ${XT}) AS trips, (SELECT COUNT(*) FROM places WHERE ${X}) AS places,
      (SELECT COUNT(*) FROM votes WHERE ${X}) AS votes, (SELECT COUNT(*) FROM expenses WHERE ${X}) AS expenses, (SELECT COUNT(*) FROM media WHERE status = 'done') AS photos,
      (SELECT COUNT(*) FROM polls WHERE ${X}) AS polls, (SELECT COUNT(*) FROM packing WHERE ${X}) AS packing, (SELECT COUNT(*) FROM reminders WHERE ${X}) AS reminders,
      (SELECT COUNT(*) FROM place_comments WHERE ${X}) AS notes, (SELECT COUNT(*) FROM trip_notes WHERE ${X}) AS trip_notes, (SELECT COUNT(DISTINCT user_id) FROM push_subs) AS notified,
      (SELECT COUNT(*) FROM live_locs WHERE until > ?) AS sharing_now, (SELECT COUNT(*) FROM trips WHERE share_token IS NOT NULL) AS public_trips,
      (SELECT COUNT(*) FROM users WHERE last_seen >= ?) AS active_7d`, new Date().toISOString(), new Date(Date.now() - 7 * 86400000).toISOString());
  const signups = await all("SELECT substr(first_seen, 1, 10) AS day, COUNT(*) AS n FROM users WHERE first_seen >= ? GROUP BY day", since);
  const tripsDaily = await all(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM trips WHERE created_at >= ? AND ${XT} GROUP BY day`, since);
  const visits = await all("SELECT day, SUM(visitors) AS visitors, SUM(views) AS views, SUM(CASE WHEN page = 'landing' THEN visitors ELSE 0 END) AS landing FROM hits WHERE day >= ? GROUP BY day", since);
  const people = await all(`SELECT u.name, u.email, u.picture, u.first_seen, u.last_seen, u.sign_ins,
      (SELECT COUNT(*) FROM members m WHERE m.user_id = u.id AND m.${X}) AS trips, (SELECT COUNT(*) FROM trips t WHERE t.owner_id = u.id AND t.${XT}) AS created
      FROM users u ORDER BY u.last_seen DESC LIMIT 500`);
  const trips = await all(`SELECT t.name, t.destination, t.created_at, t.start_date, t.days, u.name AS creator, u.email AS creator_email,
      (SELECT COUNT(*) FROM members m WHERE m.trip_id = t.id) AS people, (SELECT COUNT(*) FROM places p WHERE p.trip_id = t.id) AS places,
      (SELECT COUNT(*) FROM media x WHERE x.trip_id = t.id AND x.status = 'done') AS photos, (SELECT COUNT(*) FROM expenses e WHERE e.trip_id = t.id) AS expenses,
      t.plan_json IS NOT NULL AS planned FROM trips t LEFT JOIN users u ON u.id = t.owner_id WHERE t.${XT} ORDER BY t.created_at DESC LIMIT 500`);
  const tests = await all("SELECT t.id, t.name, t.start_date, s.created_at FROM sample_trips s JOIN trips t ON t.id = s.trip_id ORDER BY s.created_at DESC");
  // Funnel, last 30 days: who got how far. People who signed up in the window, and what they did next.
  const f = await one(`SELECT
      (SELECT COALESCE(SUM(visitors), 0) FROM hits WHERE day >= ? AND page = 'landing') AS landing,
      (SELECT COALESCE(SUM(visitors), 0) FROM hits WHERE day >= ? AND page = 'app') AS app,
      (SELECT COUNT(*) FROM users WHERE first_seen >= ?) AS signed_up,
      (SELECT COUNT(DISTINCT u.id) FROM users u JOIN trips t ON t.owner_id = u.id AND t.${XT} WHERE u.first_seen >= ?) AS made_trip,
      (SELECT COUNT(DISTINCT u.id) FROM users u JOIN trips t ON t.owner_id = u.id AND t.${XT} WHERE u.first_seen >= ?
         AND EXISTS (SELECT 1 FROM members m WHERE m.trip_id = t.id AND m.user_id IS NOT NULL AND m.user_id != u.id)) AS invited,
      (SELECT COUNT(DISTINCT u.id) FROM users u JOIN trips t ON t.owner_id = u.id AND t.${XT} WHERE u.first_seen >= ? AND t.plan_json IS NOT NULL) AS planned,
      (SELECT COUNT(DISTINCT u.id) FROM users u JOIN members m ON m.user_id = u.id JOIN trips t ON t.id = m.trip_id AND t.${XT}
         WHERE u.first_seen >= ? AND (t.owner_id IS NULL OR t.owner_id != u.id)) AS joined,
      (SELECT COUNT(*) FROM users WHERE first_seen >= ? AND substr(last_seen, 1, 10) > substr(first_seen, 1, 10)) AS came_back`,
    since, since, since + "T00:00:00Z", since + "T00:00:00Z", since + "T00:00:00Z", since + "T00:00:00Z", since + "T00:00:00Z", since + "T00:00:00Z");
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const v = visits.find((x) => x.day === d) || {};
    days.push({ day: d, visitors: v.visitors || 0, views: v.views || 0, landing: v.landing || 0, signups: signups.find((x) => x.day === d)?.n || 0, trips: tripsDaily.find((x) => x.day === d)?.n || 0 });
  }
  return { totals, days, people, trips: trips.map((t) => ({ ...t, planned: !!t.planned })), tests, funnel: f };
}

// ---- weather for the morning note ---------------------------------------------------------
// Hours (local, 9 am to 8 pm) where rain is likely, from Open-Meteo. Returns [] when dry or unknown.
export async function rainHours(lat, lon, day) {
  if (lat == null || lon == null) return [];
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=precipitation_probability&forecast_days=3&timezone=auto`);
    if (!r.ok) return [];
    const d = await r.json();
    const out = [];
    (d.hourly?.time || []).forEach((t, i) => { const h = +t.slice(11, 13); if (t.startsWith(day) && h >= 9 && h <= 20 && (d.hourly.precipitation_probability[i] ?? 0) >= 60) out.push(h); });
    return out;
  } catch { return []; }
}
const hh = (h) => `${h % 12 || 12}${h < 12 ? " am" : " pm"}`;
export function rainText(hours, outdoorNames) {
  if (!hours.length) return "";
  const a = hours[0], b = hours[hours.length - 1] + 1;
  const when = hours.length >= 9 ? "most of the day" : `${hh(a)} to ${hh(b)}`;
  return ` 🌧 Rain likely ${when}${outdoorNames.length ? `, so ${outdoorNames.slice(0, 2).join(" and ")} could get wet. Maybe swap for something indoors.` : "."}`;
}
export const OUTDOOR = ["beach", "nature", "sight"];
