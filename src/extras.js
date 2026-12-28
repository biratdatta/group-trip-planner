// Packing list, quick polls, comments on places, reminders (with phone notifications)
// and live location. Tables are only ever added, never changed.
import { sendPush, vapidPublic, pushHostOk } from "./push.js";
import { rainHours, rainText, OUTDOOR } from "./more.js";
import { sampleIds } from "./sample.js";

export const EXTRA_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS packing (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, text TEXT NOT NULL,
     claimed_by TEXT, done INTEGER NOT NULL DEFAULT 0, added_by TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS packing_trip ON packing(trip_id)`,
  `CREATE TABLE IF NOT EXISTS polls (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, question TEXT NOT NULL, options_json TEXT NOT NULL,
     closes_at TEXT, closed INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS polls_trip ON polls(trip_id)`,
  `CREATE TABLE IF NOT EXISTS poll_votes (
     poll_id TEXT NOT NULL, trip_id TEXT NOT NULL, member TEXT NOT NULL, choice INTEGER NOT NULL, voted_at TEXT NOT NULL,
     PRIMARY KEY (poll_id, member))`,
  `CREATE TABLE IF NOT EXISTS place_comments (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, place_id TEXT NOT NULL, member TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS comments_trip ON place_comments(trip_id)`,
  `CREATE TABLE IF NOT EXISTS trip_notes (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, member TEXT NOT NULL, text TEXT NOT NULL,
     pinned INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS notes_trip ON trip_notes(trip_id)`,
  `CREATE TABLE IF NOT EXISTS place_ratings (
     trip_id TEXT NOT NULL, place_id TEXT NOT NULL, member TEXT NOT NULL, stars INTEGER NOT NULL, updated_at TEXT NOT NULL,
     PRIMARY KEY (trip_id, place_id, member))`,
  `CREATE TABLE IF NOT EXISTS reminders (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, text TEXT NOT NULL, fire_at TEXT NOT NULL,
     created_by TEXT, created_at TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS reminders_due ON reminders(sent, fire_at)`,
  `CREATE TABLE IF NOT EXISTS push_subs (
     endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
     tz_offset INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS push_user ON push_subs(user_id)`,
  `CREATE TABLE IF NOT EXISTS digest_sent (trip_id TEXT NOT NULL, user_id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (trip_id, user_id, day))`,
  `CREATE TABLE IF NOT EXISTS live_locs (
     trip_id TEXT NOT NULL, member TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, acc REAL,
     updated_at TEXT NOT NULL, until TEXT NOT NULL, PRIMARY KEY (trip_id, member))`,
];
// Removed together with the trip (files in Drive and phones' settings stay as they are).
export const extrasDeleteTrip = (db, tripId) => ["packing", "polls", "poll_votes", "place_comments", "place_ratings", "trip_notes", "reminders", "live_locs", "digest_sent"]
  .map((t) => db.prepare(`DELETE FROM ${t} WHERE trip_id = ?`).bind(tripId));
export const extrasDeletePlace = (db, tripId, placeId) => [db.prepare("DELETE FROM place_comments WHERE trip_id = ? AND place_id = ?").bind(tripId, placeId), db.prepare("DELETE FROM place_ratings WHERE trip_id = ? AND place_id = ?").bind(tripId, placeId)];

export async function readExtras(db, tripId) {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const [packing, polls, votes, comments, reminders, notes, ratings] = await db.batch([
    db.prepare("SELECT id, text, claimed_by, done, added_by, created_at FROM packing WHERE trip_id = ? ORDER BY created_at").bind(tripId),
    db.prepare("SELECT id, question, options_json, closes_at, closed, created_by, created_at FROM polls WHERE trip_id = ? ORDER BY created_at DESC LIMIT 50").bind(tripId),
    db.prepare("SELECT poll_id, member, choice FROM poll_votes WHERE trip_id = ?").bind(tripId),
    db.prepare("SELECT id, place_id, member, text, created_at FROM place_comments WHERE trip_id = ? ORDER BY created_at LIMIT 2000").bind(tripId),
    db.prepare("SELECT id, text, fire_at, created_by, sent FROM reminders WHERE trip_id = ? AND (sent = 0 OR fire_at > ?) ORDER BY fire_at").bind(tripId, weekAgo),
    db.prepare("SELECT id, member, text, pinned, created_at, updated_at FROM trip_notes WHERE trip_id = ? ORDER BY pinned DESC, created_at DESC LIMIT 500").bind(tripId),
    db.prepare("SELECT place_id, member, stars FROM place_ratings WHERE trip_id = ?").bind(tripId),
  ]);
  const now = new Date().toISOString();
  return {
    packing: packing.results.map((p) => ({ ...p, done: !!p.done })),
    polls: polls.results.map(({ options_json, closed, ...p }) => ({ ...p, options: JSON.parse(options_json), closed: !!closed || (!!p.closes_at && p.closes_at <= now), votes: votes.results.filter((v) => v.poll_id === p.id).map(({ member, choice }) => ({ member, choice })) })),
    comments: comments.results,
    reminders: reminders.results.map((r) => ({ ...r, sent: !!r.sent })),
    notes: notes.results.map((n) => ({ ...n, pinned: !!n.pinned })),
    ratings: ratings.results,
  };
}

const rid = (n = 10) => { const a = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of b) s += a[x % 32]; return s; };
const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const isoOk = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(s) && !isNaN(Date.parse(s));

// ---- /api/push/* (needs sign-in) ----------------------------------------------------
export async function handlePush({ env, db, parts, method, body, user, json, bad }) {
  if (parts[1] === "key" && method === "GET") return json({ key: vapidPublic(env) });
  if (!user) return bad("Sign in first", 401);
  if (parts[1] === "subscribe" && method === "POST") {
    const endpoint = String(body.endpoint || "").slice(0, 800), p256dh = clean(body.keys?.p256dh, 200), auth = clean(body.keys?.auth, 60);
    if (!pushHostOk(endpoint) || !/^[\w-]{80,100}$/.test(p256dh) || !/^[\w-]{16,30}$/.test(auth)) return bad("That browser's notification details don't look right");
    const tz = Math.max(-840, Math.min(840, Math.round(Number(body.tz) || 0)));
    const count = await db.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?").bind(user.id).first();
    if ((count?.n || 0) >= 10) await db.prepare("DELETE FROM push_subs WHERE user_id = ? AND endpoint = (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created_at LIMIT 1)").bind(user.id, user.id).run();
    await db.prepare("INSERT OR REPLACE INTO push_subs (endpoint, user_id, p256dh, auth, tz_offset, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(endpoint, user.id, p256dh, auth, tz, new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (parts[1] === "unsubscribe" && method === "POST") {
    await db.prepare("DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?").bind(String(body.endpoint || "").slice(0, 800), user.id).run();
    return json({ ok: true });
  }
  if (parts[1] === "test" && method === "POST") {
    const subs = (await db.prepare("SELECT * FROM push_subs WHERE user_id = ?").bind(user.id).all()).results;
    if (!subs.length) return bad("Turn on notifications on this device first");
    let ok = 0;
    for (const s of subs) { const r = await sendPush(env, s, { title: "Roamies", body: "Notifications work on this device. 🎉", url: "/" }); if (r === "ok") ok++; if (r === "gone") await db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(s.endpoint).run(); }
    return ok ? json({ ok }) : bad("The notification couldn't be sent. Try turning notifications off and on again.", 502);
  }
  return bad("Not found", 404);
}

// ---- /api/trips/:id/{packing,polls,comments,reminders,location,locations} --------------
export async function handleTripExtras(c) {
  const { db, parts, method, body, tripId, me, isOrganizer, json, bad, bump, env, tripName } = c;
  const area = parts[2];
  if (!["packing", "polls", "comments", "notes", "ratings", "reminders", "location", "locations"].includes(area)) return null;
  const who = me || clean(body.name, 40);
  const now = new Date().toISOString();
  const sub = parts[3] ? clean(decodeURIComponent(parts[3]), 20) : null;
  const mine = (row, field) => row && who && row[field] === who;

  if (area === "locations" && method === "GET") {
    const rows = (await db.prepare("SELECT member, lat, lon, acc, updated_at, until FROM live_locs WHERE trip_id = ? AND until > ? AND updated_at > ?").bind(tripId, now, new Date(Date.now() - 2 * 3600000).toISOString()).all()).results;
    return json({ locations: rows });
  }
  if (method !== "GET" && !who) return bad("Join the trip first");

  // Packing list: anyone adds, claims and ticks; whoever added it or an organizer removes it.
  if (area === "packing") {
    if (method === "POST" && !sub) {
      const t = clean(body.text, 80); if (!t) return bad("Write what to pack");
      const n = await db.prepare("SELECT COUNT(*) AS n FROM packing WHERE trip_id = ?").bind(tripId).first();
      if ((n?.n || 0) >= 300) return bad("The list is full (300 items)");
      const id = rid();
      await db.batch([db.prepare("INSERT INTO packing (id, trip_id, text, claimed_by, done, added_by, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)").bind(id, tripId, t, body.claim ? who : null, who, now), bump(db, tripId)]);
      return json({ id }, 201);
    }
    const row = sub && await db.prepare("SELECT * FROM packing WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
    if (!row) return bad("Not found", 404);
    if (method === "PUT") {
      let claimed = row.claimed_by, done = row.done;
      if (body.claim === true) { if (row.claimed_by && row.claimed_by !== who) return bad(`${row.claimed_by} is already bringing this`, 409); claimed = who; }
      if (body.claim === false) { if (row.claimed_by && row.claimed_by !== who && !isOrganizer) return bad("Only they can drop it", 403); claimed = null; done = 0; }
      if (typeof body.done === "boolean") done = body.done ? 1 : 0;
      await db.batch([db.prepare("UPDATE packing SET claimed_by = ?, done = ? WHERE id = ?").bind(claimed, done, row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
    if (method === "DELETE") {
      if (!mine(row, "added_by") && !isOrganizer) return bad("Only whoever added it or an organizer can remove it", 403);
      await db.batch([db.prepare("DELETE FROM packing WHERE id = ?").bind(row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
  }

  // Quick polls: one vote each (you can change it); whoever asked or an organizer closes or deletes it.
  if (area === "polls") {
    if (method === "POST" && !sub) {
      const q = clean(body.question, 140);
      const opts = (Array.isArray(body.options) ? body.options : []).map((o) => clean(o, 60)).filter(Boolean);
      if (!q) return bad("Write the question");
      if (opts.length < 2 || opts.length > 6 || new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return bad("Give 2 to 6 different choices");
      const closes = body.closesAt == null || body.closesAt === "" ? null : isoOk(body.closesAt) && Date.parse(body.closesAt) > Date.now() ? body.closesAt : undefined;
      if (closes === undefined) return bad("Pick a deadline in the future");
      const open = await db.prepare("SELECT COUNT(*) AS n FROM polls WHERE trip_id = ? AND closed = 0").bind(tripId).first();
      if ((open?.n || 0) >= 20) return bad("Close some polls first (20 open at most)");
      const id = rid();
      await db.batch([db.prepare("INSERT INTO polls (id, trip_id, question, options_json, closes_at, closed, created_by, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)").bind(id, tripId, q, JSON.stringify(opts), closes, who, now), bump(db, tripId)]);
      return json({ id }, 201);
    }
    const poll = sub && await db.prepare("SELECT * FROM polls WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
    if (!poll) return bad("Not found", 404);
    if (parts[4] === "vote" && method === "POST") {
      if (poll.closed || (poll.closes_at && poll.closes_at <= now)) return bad("This poll is closed");
      const choice = Number(body.choice), n = JSON.parse(poll.options_json).length;
      if (choice === -1) await db.batch([db.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND member = ?").bind(poll.id, who), bump(db, tripId)]);
      else if (Number.isInteger(choice) && choice >= 0 && choice < n) await db.batch([db.prepare("INSERT OR REPLACE INTO poll_votes (poll_id, trip_id, member, choice, voted_at) VALUES (?, ?, ?, ?, ?)").bind(poll.id, tripId, who, choice, now), bump(db, tripId)]);
      else return bad("Pick one of the choices");
      return json({ ok: true });
    }
    if (!parts[4] && (method === "PUT" || method === "DELETE")) {
      if (!mine(poll, "created_by") && !isOrganizer) return bad("Only whoever asked or an organizer can do this", 403);
      if (method === "PUT") await db.batch([db.prepare("UPDATE polls SET closed = ? WHERE id = ?").bind(body.closed === false ? 0 : 1, poll.id), bump(db, tripId)]);
      else await db.batch([db.prepare("DELETE FROM poll_votes WHERE poll_id = ?").bind(poll.id), db.prepare("DELETE FROM polls WHERE id = ?").bind(poll.id), bump(db, tripId)]);
      return json({ ok: true });
    }
  }

  // Comments on a place
  if (area === "comments") {
    if (method === "POST" && !sub) {
      const t = clean(body.text, 400), placeId = clean(body.placeId, 40);
      if (!t) return bad("Write something first");
      if (!await db.prepare("SELECT 1 FROM places WHERE id = ? AND trip_id = ?").bind(placeId, tripId).first()) return bad("Place not found", 404);
      const n = await db.prepare("SELECT COUNT(*) AS n FROM place_comments WHERE trip_id = ? AND place_id = ?").bind(tripId, placeId).first();
      if ((n?.n || 0) >= 200) return bad("This place has lots of notes already");
      const id = rid();
      await db.batch([db.prepare("INSERT INTO place_comments (id, trip_id, place_id, member, text, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, tripId, placeId, who, t, now), bump(db, tripId)]);
      return json({ id }, 201);
    }
    if (method === "DELETE" && sub) {
      const row = await db.prepare("SELECT * FROM place_comments WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
      if (!row) return bad("Not found", 404);
      if (!mine(row, "member") && !isOrganizer) return bad("Only whoever wrote it or an organizer can delete it", 403);
      await db.batch([db.prepare("DELETE FROM place_comments WHERE id = ?").bind(row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
  }

  // Ratings: 1 to 5 stars for a place, one per person (0 takes yours back)
  if (area === "ratings" && method === "PUT" && sub) {
    const stars = Number(body.stars);
    if (!Number.isInteger(stars) || stars < 0 || stars > 5) return bad("Pick 1 to 5 stars");
    const pl = await db.prepare("SELECT category FROM places WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
    if (!pl) return bad("Place not found", 404);
    if (pl.category === "stay" && stars) return bad("Stays can't be rated");
    await db.batch([stars
      ? db.prepare("INSERT INTO place_ratings (trip_id, place_id, member, stars, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(trip_id, place_id, member) DO UPDATE SET stars = excluded.stars, updated_at = excluded.updated_at").bind(tripId, sub, who, stars, now)
      : db.prepare("DELETE FROM place_ratings WHERE trip_id = ? AND place_id = ? AND member = ?").bind(tripId, sub, who), bump(db, tripId)]);
    return json({ ok: true });
  }

  // Trip notes: a shared board. Anyone posts; whoever wrote it edits; organizers pin or remove.
  if (area === "notes") {
    if (method === "POST" && !sub) {
      const t = typeof body.text === "string" ? body.text.replace(/\r/g, "").trim().slice(0, 1000) : "";
      if (!t) return bad("Write something first");
      const n = await db.prepare("SELECT COUNT(*) AS n FROM trip_notes WHERE trip_id = ?").bind(tripId).first();
      if ((n?.n || 0) >= 500) return bad("This trip has lots of notes. Delete some first.");
      const id = rid();
      await db.batch([db.prepare("INSERT INTO trip_notes (id, trip_id, member, text, pinned, created_at) VALUES (?, ?, ?, ?, 0, ?)").bind(id, tripId, who, t, now), bump(db, tripId)]);
      return json({ id }, 201);
    }
    const row = sub && await db.prepare("SELECT * FROM trip_notes WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
    if (!row) return bad("Not found", 404);
    if (method === "PUT") {
      let text = row.text, pinned = row.pinned;
      if (typeof body.text === "string") {
        if (!mine(row, "member")) return bad("Only whoever wrote it can edit it", 403);
        text = body.text.replace(/\r/g, "").trim().slice(0, 1000);
        if (!text) return bad("Write something first");
      }
      if (typeof body.pinned === "boolean") { if (!isOrganizer) return bad("Only organizers can pin notes", 403); pinned = body.pinned ? 1 : 0; }
      await db.batch([db.prepare("UPDATE trip_notes SET text = ?, pinned = ?, updated_at = ? WHERE id = ?").bind(text, pinned, text !== row.text ? now : row.updated_at, row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
    if (method === "DELETE") {
      if (!mine(row, "member") && !isOrganizer) return bad("Only whoever wrote it or an organizer can delete it", 403);
      await db.batch([db.prepare("DELETE FROM trip_notes WHERE id = ?").bind(row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
  }

  // Reminders: a note that pops up on everyone's phone at a set time
  if (area === "reminders") {
    if (method === "POST" && !sub) {
      const t = clean(body.text, 140);
      if (!t) return bad("Write the reminder");
      if (!isoOk(body.fireAt)) return bad("Pick a date and time");
      const at = Date.parse(body.fireAt);
      if (at < Date.now() - 60000) return bad("Pick a time in the future");
      if (at > Date.now() + 400 * 86400000) return bad("Pick a time within the next year");
      const n = await db.prepare("SELECT COUNT(*) AS n FROM reminders WHERE trip_id = ? AND sent = 0").bind(tripId).first();
      if ((n?.n || 0) >= 50) return bad("That's a lot of reminders. Delete some first.");
      const id = rid();
      await db.batch([db.prepare("INSERT INTO reminders (id, trip_id, text, fire_at, created_by, created_at, sent) VALUES (?, ?, ?, ?, ?, ?, 0)").bind(id, tripId, t, new Date(at).toISOString(), who, now), bump(db, tripId)]);
      return json({ id }, 201);
    }
    if (method === "DELETE" && sub) {
      const row = await db.prepare("SELECT * FROM reminders WHERE id = ? AND trip_id = ?").bind(sub, tripId).first();
      if (!row) return bad("Not found", 404);
      if (!mine(row, "created_by") && !isOrganizer) return bad("Only whoever set it or an organizer can delete it", 403);
      await db.batch([db.prepare("DELETE FROM reminders WHERE id = ?").bind(row.id), bump(db, tripId)]);
      return json({ ok: true });
    }
  }

  // Live location: only while you choose to share, for a time you pick (no version bump: it changes often)
  if (area === "location") {
    if (method === "PUT") {
      const lat = Number(body.lat), lon = Number(body.lon), acc = Number(body.acc);
      if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return bad("That location doesn't look right");
      const old = await db.prepare("SELECT until FROM live_locs WHERE trip_id = ? AND member = ?").bind(tripId, who).first();
      const mins = Number(body.minutes);
      const until = Number.isFinite(mins) && mins > 0 ? new Date(Date.now() + Math.min(mins, 24 * 60) * 60000).toISOString() : old && old.until > now ? old.until : null;
      if (!until) return bad("Pick how long to share for");
      await db.prepare("INSERT OR REPLACE INTO live_locs (trip_id, member, lat, lon, acc, updated_at, until) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(tripId, who, Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, Number.isFinite(acc) ? Math.min(Math.round(acc), 5000) : null, now, until).run();
      return json({ ok: true, until });
    }
    if (method === "DELETE") {
      await db.prepare("DELETE FROM live_locs WHERE trip_id = ? AND member = ?").bind(tripId, who).run();
      return json({ ok: true });
    }
  }
  return bad("Not found", 404);
}

// ---- every 5 minutes: due reminders, and a morning note during the trip -------------------
async function subsForTrip(db, tripId) {
  return (await db.prepare("SELECT s.* FROM push_subs s JOIN members m ON m.user_id = s.user_id WHERE m.trip_id = ? AND s.user_id NOT IN (SELECT user_id FROM trip_bans WHERE trip_id = ?)").bind(tripId, tripId).all()).results;
}
// Tell everyone in a trip (except one person, usually whoever did it)
export async function notifyTrip(env, db, tripId, message, exceptUserId = null) {
  if (!vapidPublic(env)) return 0;
  const subs = (await subsForTrip(db, tripId)).filter((s) => s.user_id !== exceptUserId);
  await deliver(env, db, subs, message);
  return subs.length;
}
async function deliver(env, db, subs, message) {
  for (const s of subs) {
    const r = await sendPush(env, s, message);
    if (r === "gone") await db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(s.endpoint).run();
  }
}
export function morningNote(trip, places, dayIndex, rain = []) {
  const plan = trip.plan_json ? JSON.parse(trip.plan_json) : null;
  const d = plan?.days?.[dayIndex];
  const names = (d?.stops || []).map((id) => places.find((p) => p.id === id)?.name).filter(Boolean);
  const body = names.length
    ? `Today: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}.`
    : "No places planned for today yet. Open the trip to pick some.";
  const outdoor = (d?.stops || []).map((id) => places.find((p) => p.id === id)).filter((p) => p && OUTDOOR.includes(p.category)).map((p) => p.name);
  return { title: `Day ${dayIndex + 1} of ${trip.name}`, body: body + rainText(rain, outdoor), url: `/#${trip.id}` };
}
export async function runScheduled(env) {
  const db = env.DB;
  if (!vapidPublic(env)) return;
  const now = new Date();
  // 1) reminders that are due (skip any more than 6 hours late, e.g. after an outage)
  const due = (await db.prepare("SELECT r.*, t.name AS trip_name FROM reminders r JOIN trips t ON t.id = r.trip_id WHERE r.sent = 0 AND r.fire_at <= ? LIMIT 100").bind(now.toISOString()).all()).results;
  const tests = await sampleIds(db); // test trips never send notifications
  for (const r of due) {
    await db.prepare("UPDATE reminders SET sent = 1 WHERE id = ?").bind(r.id).run();
    if (tests.has(r.trip_id)) continue;
    if (Date.parse(r.fire_at) < now.getTime() - 6 * 3600000) continue;
    await deliver(env, db, await subsForTrip(db, r.trip_id), { title: r.trip_name, body: r.text, url: `/#${r.trip_id}` });
  }
  // 2) at about 8 am on each phone's own clock, on trip days: what's planned today
  const rainCache = new Map();
  const rows = (await db.prepare(`SELECT s.endpoint, s.p256dh, s.auth, s.tz_offset, s.user_id, t.id AS trip_id, t.name, t.start_date, t.days, t.plan_json, t.center_lat, t.center_lon
      FROM push_subs s JOIN members m ON m.user_id = s.user_id JOIN trips t ON t.id = m.trip_id
      WHERE t.start_date IS NOT NULL AND t.plan_json IS NOT NULL`).all()).results;
  for (const row of rows) {
    if (tests.has(row.trip_id)) continue;
    const local = new Date(now.getTime() - row.tz_offset * 60000); // tz_offset is the browser's getTimezoneOffset()
    if (local.getUTCHours() !== 8) continue;
    const day = local.toISOString().slice(0, 10);
    const idx = Math.round((Date.parse(day) - Date.parse(row.start_date)) / 86400000);
    if (!(idx >= 0 && idx < row.days)) continue;
    const fresh = await db.prepare("INSERT OR IGNORE INTO digest_sent (trip_id, user_id, day) VALUES (?, ?, ?)").bind(row.trip_id, row.user_id, day).run();
    if (!fresh.meta?.changes) continue;
    const places = (await db.prepare("SELECT id, name, category FROM places WHERE trip_id = ?").bind(row.trip_id).all()).results;
    const rk = `${row.trip_id}|${day}`;
    if (!rainCache.has(rk)) rainCache.set(rk, await rainHours(row.center_lat, row.center_lon, day));
    const note = morningNote({ id: row.trip_id, name: row.name, plan_json: row.plan_json }, places, idx, rainCache.get(rk));
    const others = rows.filter((x) => x.user_id === row.user_id && x.trip_id === row.trip_id);
    await deliver(env, db, others, note);
  }
}
