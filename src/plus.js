// Google Maps short links, "same gang again", and the travel map.

// GET /api/maplink?u=<short link> -> { url } with the full Google Maps address.
// Only Google's own short-link hosts are followed (never anything else), at most 4 hops.
const SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.co)\//i;
const GOOGLE = /^https:\/\/(www\.|maps\.)?google\.[a-z.]+\/(maps|url)|^https:\/\/(maps\.app\.goo\.gl|goo\.gl|g\.co|consent\.google\.com)\//i;
export async function resolveMapLink(raw) {
  let url = String(raw || "").trim();
  if (!SHORT.test(url)) return { error: "That isn't a Google Maps short link." };
  for (let hop = 0; hop < 4; hop++) {
    let r;
    try { r = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (Roamies link reader)" }, cf: { cacheTtl: 3600 } }); } catch { return { error: "Couldn't open that link." }; }
    const loc = r.headers.get("location");
    if (!loc || r.status < 300 || r.status >= 400) return /google\.[a-z.]+\/maps/i.test(url) ? { url } : { error: "That link doesn't lead to a place on Google Maps." };
    const next = new URL(loc, url).toString();
    // Google's cookie page wraps the real address in ?continue=
    const cont = /consent\.google\.com/i.test(next) ? new URL(next).searchParams.get("continue") : null;
    url = cont || next;
    if (!GOOGLE.test(url)) return { error: "That link doesn't lead to a place on Google Maps." };
    if (/google\.[a-z.]+\/maps/i.test(url)) return { url };
  }
  return { error: "That link goes round in circles." };
}

// When a new trip is made "with the same group": copy the people (and their roles) from the old trip.
// Only the old trip's organizers can do this, and people removed from it aren't brought along.
// Checked before the new trip is made, so a refusal leaves nothing behind.
export async function canBringGang(db, user, fromId) {
  const old = await db.prepare("SELECT id, owner_id, name FROM trips WHERE id = ?").bind(fromId).first();
  if (!old) return { error: "That trip wasn't found." };
  const mine = old.owner_id === user.id ? "owner" : (await db.prepare("SELECT role FROM members WHERE trip_id = ? AND user_id = ?").bind(fromId, user.id).first())?.role;
  if (mine !== "owner" && mine !== "co") return { error: "Only the trip's organizers can bring the same group along." };
  return { old };
}
export async function copyGang(db, user, fromId, newId) {
  const chk = await canBringGang(db, user, fromId);
  if (chk.error) return chk;
  const old = chk.old;
  const people = (await db.prepare(`SELECT name, user_id, picture, role, upi FROM members WHERE trip_id = ? AND (user_id IS NULL OR user_id != ?)
      AND (user_id IS NULL OR user_id NOT IN (SELECT user_id FROM trip_bans WHERE trip_id = ?))`).bind(fromId, user.id, fromId).all()).results;
  const now = new Date().toISOString();
  if (people.length) await db.batch(people.slice(0, 200).map((m) => db.prepare("INSERT OR IGNORE INTO members (trip_id, name, joined_at, user_id, picture, role, upi) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(newId, m.name, now, m.user_id, m.picture, m.user_id && m.user_id === old.owner_id ? "co" : m.role === "co" || m.role === "money" ? m.role : null, m.upi)));
  return { copied: people.length, from: old.name };
}

// GET /api/me/travel -> every trip I'm in with its places, for the travel map
export async function travelData(db, user) {
  const trips = (await db.prepare(`SELECT t.id, t.name, t.destination, t.start_date, t.days, t.plan_json, t.center_lat, t.center_lon FROM members m JOIN trips t ON t.id = m.trip_id
      WHERE m.user_id = ? AND t.id NOT IN (SELECT trip_id FROM sample_trips) ORDER BY COALESCE(t.start_date, t.created_at) DESC LIMIT 200`).bind(user.id).all()).results;
  const out = [];
  for (const t of trips) {
    let plan = null; try { plan = t.plan_json ? JSON.parse(t.plan_json) : null; } catch {}
    const planned = new Set((plan?.days || []).flatMap((d) => d.stops || []));
    const km = Math.round((plan?.days || []).reduce((a, d) => a + (Number(d.km) || 0), 0));
    const places = (await db.prepare(`SELECT p.id, p.name, p.category, p.lat, p.lon, EXISTS (SELECT 1 FROM visits v JOIN members me ON me.trip_id = v.trip_id AND me.name = v.member AND me.user_id = ? WHERE v.trip_id = p.trip_id AND v.place_id = p.id) AS been
        FROM places p WHERE p.trip_id = ? AND p.category IS NOT 'stay' LIMIT 300`).bind(user.id, t.id).all()).results;
    out.push({ id: t.id, name: t.name, destination: t.destination, startDate: t.start_date, days: t.days, km, center: t.center_lat == null ? null : [t.center_lat, t.center_lon],
      places: places.filter((p) => p.been || planned.has(p.id) || !plan).map((p) => ({ name: p.name, category: p.category, lat: p.lat, lon: p.lon, been: !!p.been })) });
  }
  return { trips: out };
}
