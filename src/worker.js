// Group Trip Planner: API Worker.
import { verifyGoogleIdToken, createSession, sessionUser, sessionCookie } from "./auth.js";
import { authUrl, exchangeCode, accessToken, seal, ensureFolder, startUpload, fileInfo, trashFile, fetchMedia, fetchThumb } from "./drive.js";
import { dayFor, placeFor, folderFor } from "../public/js/media.js";
import { DOCS_SCHEMA, readDocs, handleDocs, docsDeleteTrip } from "./docs.js";
import { PREVIEW_SCHEMA, servePage, serveOg, saveOg } from "./preview.js";
import { MORE_SCHEMA, MORE_UPGRADES, recordHit, publicTrip, setPublic, copyTrip, isAdmin, adminStats } from "./more.js";
import { SAMPLE_SCHEMA, makeSample } from "./sample.js";
import { serveGallery, robots, sitemap } from "./seo.js";
import { resolveMapLink, copyGang, canBringGang, travelData } from "./plus.js";
import { GAMES_SCHEMA, handleGames, gamesDeleteTrip } from "./games.js";
import { ERRORS_SCHEMA, logError, cleanReport, serverWhere, errorList, pruneErrors } from "./errors.js";
import { DISCOVER_SCHEMA, discoverDeleteTrip, tripIdeas, galleryList, setGallery } from "./discover.js";
import { EXTRA_SCHEMA, readExtras, handlePush, handleTripExtras, runScheduled, extrasDeleteTrip, extrasDeletePlace, notifyTrip } from "./extras.js";

// Serves the shared trip data (places, votes, day plan) from a D1 database.
// Everything else (the page, map, search, routes, photos) runs in the browser
// against free public services, so this Worker stays tiny and cheap.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS trips (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     destination TEXT NOT NULL,
     center_lat REAL, center_lon REAL,
     bbox TEXT,
     days INTEGER NOT NULL DEFAULT 3,
     start_date TEXT,
     group_size INTEGER,
     base_json TEXT,
     plan_json TEXT,
     version INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS places (
     id TEXT PRIMARY KEY,
     trip_id TEXT NOT NULL,
     name TEXT NOT NULL,
     category TEXT,
     lat REAL NOT NULL, lon REAL NOT NULL,
     address TEXT,
     source_id TEXT,
     note TEXT,
     added_by TEXT,
     created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS places_trip ON places(trip_id)`,
  `CREATE TABLE IF NOT EXISTS votes (
     trip_id TEXT NOT NULL,
     place_id TEXT NOT NULL,
     voter TEXT NOT NULL,
     value INTEGER NOT NULL,
     PRIMARY KEY (place_id, voter))`,
  `CREATE INDEX IF NOT EXISTS votes_trip ON votes(trip_id)`,
  `CREATE TABLE IF NOT EXISTS members (
     trip_id TEXT NOT NULL,
     name TEXT NOT NULL,
     joined_at TEXT NOT NULL,
     PRIMARY KEY (trip_id, name))`,
  `CREATE TABLE IF NOT EXISTS expenses (
     id TEXT PRIMARY KEY,
     trip_id TEXT NOT NULL,
     kind TEXT NOT NULL DEFAULT 'expense',
     description TEXT NOT NULL,
     amount INTEGER NOT NULL,
     paid_by TEXT NOT NULL,
     split_json TEXT NOT NULL,
     category TEXT,
     spent_on TEXT,
     created_by TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS expenses_trip ON expenses(trip_id)`,
  `CREATE TABLE IF NOT EXISTS receipts (
     expense_id TEXT PRIMARY KEY,
     trip_id TEXT NOT NULL,
     mime TEXT NOT NULL,
     data BLOB NOT NULL,
     created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS receipts_trip ON receipts(trip_id)`,
  `CREATE TABLE IF NOT EXISTS plan_feedback (
     id TEXT PRIMARY KEY,
     trip_id TEXT NOT NULL,
     day INTEGER NOT NULL,
     author TEXT NOT NULL,
     kind TEXT NOT NULL,
     text TEXT,
     created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS feedback_trip ON plan_feedback(trip_id)`,
  `CREATE TABLE IF NOT EXISTS trip_bans (
     trip_id TEXT NOT NULL,
     user_id TEXT NOT NULL,
     name TEXT,
     created_at TEXT NOT NULL,
     PRIMARY KEY (trip_id, user_id))`,
  // Places someone in the group has been to: each one prints a trip ticket
  `CREATE TABLE IF NOT EXISTS visits (
     trip_id TEXT NOT NULL,
     place_id TEXT NOT NULL,
     member TEXT NOT NULL,
     visited_at TEXT NOT NULL,
     PRIMARY KEY (trip_id, place_id, member))`,
  // Trip photos and videos live in a Google Drive: the trip's (connected by an organizer) or a member's own.
  `CREATE TABLE IF NOT EXISTS drive_links (
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL,
     trip_id TEXT,
     user_id TEXT,
     email TEXT,
     refresh_token TEXT NOT NULL,
     created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS oauth_states (
     state TEXT PRIMARY KEY,
     user_id TEXT NOT NULL,
     trip_id TEXT NOT NULL,
     kind TEXT NOT NULL,
     created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS media (
     id TEXT PRIMARY KEY,
     trip_id TEXT NOT NULL,
     link_id TEXT NOT NULL,
     file_id TEXT,
     uploader TEXT NOT NULL,
     user_id TEXT,
     name TEXT,
     mime TEXT NOT NULL,
     size INTEGER,
     kind TEXT NOT NULL,
     taken_at TEXT,
     lat REAL, lon REAL,
     day TEXT,
     place_id TEXT,
     status TEXT NOT NULL,
     created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS media_trip ON media(trip_id)`,
  `CREATE TABLE IF NOT EXISTS media_folders (
     link_id TEXT NOT NULL,
     trip_id TEXT NOT NULL,
     key TEXT NOT NULL,
     folder_id TEXT NOT NULL,
     PRIMARY KEY (link_id, trip_id, key))`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token TEXT PRIMARY KEY,
     user_id TEXT NOT NULL,
     email TEXT, name TEXT NOT NULL, picture TEXT,
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL)`,
];
SCHEMA.push(...EXTRA_SCHEMA, ...MORE_SCHEMA, ...PREVIEW_SCHEMA, ...DOCS_SCHEMA, ...SAMPLE_SCHEMA, ...DISCOVER_SCHEMA, ...ERRORS_SCHEMA, ...GAMES_SCHEMA);
// Everyone who has ever signed in (sessions are deleted on sign-out; this list stays)
SCHEMA.push(`CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY, email TEXT, name TEXT, picture TEXT,
     first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, sign_ins INTEGER NOT NULL DEFAULT 1)`);
// Columns added after the first version. Each runs once; "duplicate column" errors are expected later.
const UPGRADES = [
  "ALTER TABLE members ADD COLUMN user_id TEXT",
  "ALTER TABLE members ADD COLUMN picture TEXT",
  "ALTER TABLE trips ADD COLUMN owner_id TEXT",
  "ALTER TABLE trips ADD COLUMN currency TEXT",
  "ALTER TABLE members ADD COLUMN upi TEXT",
  "ALTER TABLE trips ADD COLUMN prefs_json TEXT",
  "ALTER TABLE expenses ADD COLUMN orig_amount INTEGER",
  "ALTER TABLE expenses ADD COLUMN orig_currency TEXT",
  "ALTER TABLE expenses ADD COLUMN fx_rate REAL",
  "ALTER TABLE expenses ADD COLUMN split_mode TEXT",
  "ALTER TABLE expenses ADD COLUMN meta_json TEXT",
  "ALTER TABLE expenses ADD COLUMN has_receipt INTEGER",
  // Roles: NULL = member, "co" = co-organizer, "money" = money keeper. The organizer is trips.owner_id.
  "ALTER TABLE members ADD COLUMN role TEXT",
  // Where this member's uploads go: NULL = the trip's Drive, "me" = their own Drive
  "ALTER TABLE members ADD COLUMN media_dest TEXT",
  ...MORE_UPGRADES,
];

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  for (const u of UPGRADES) {
    try { await db.prepare(u).run(); } catch (e) { if (!/duplicate column/i.test(String(e?.message || e))) throw e; }
  }
  // Fill the list from sign-ins that happened before it existed (does nothing once they're in)
  await db.prepare(`INSERT OR IGNORE INTO users (id, email, name, picture, first_seen, last_seen, sign_ins)
    SELECT user_id, email, name, picture, MIN(created_at), MAX(created_at), COUNT(*) FROM sessions GROUP BY user_id`).run().catch(() => {});
  schemaReady = true;
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
// Cloudflare rate limiting; if the binding isn't there (older config) requests pass.
async function allowed(limiter, key) {
  if (!limiter) return true;
  try { return (await limiter.limit({ key })).success; } catch { return true; }
}
const bad = (msg, status = 400) => json({ error: msg }, status);

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
// Unbiased: bytes that would favour some letters are thrown away and redrawn.
function randomId(len = 8) {
  const out = [];
  const cap = 256 - (256 % ALPHABET.length);
  while (out.length < len) {
    for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) {
      if (b < cap && out.length < len) out.push(ALPHABET[b % ALPHABET.length]);
    }
  }
  return out.join("");
}

// ---- input cleaning ---------------------------------------------------------
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const int = (v, min, max, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt;
};
const EXPENSE_CATS = new Set(["food", "stay", "travel", "fun", "shopping", "other"]);
// Checks an expense or a settle-up payment. Amounts are whole cents and the split must add up exactly.
function cleanExpense(b) {
  if (!b || typeof b !== "object") return { error: "Expense is not valid" };
  const kind = b.kind === "payment" ? "payment" : "expense";
  const amount = Math.round(Number(b.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > 10_000_000_000) return { error: "Enter an amount above zero" };
  const paidBy = text(b.paidBy, 40);
  if (!paidBy) return { error: "Say who paid" };
  if (!Array.isArray(b.split) || !b.split.length || b.split.length > 60) return { error: "Pick who it's split between" };
  const split = [], seen = new Set();
  for (const x of b.split) {
    const name = text(x?.name, 40), share = Math.round(Number(x?.share));
    if (!name || seen.has(name) || !Number.isFinite(share) || share < 0) return { error: "Split is not valid" };
    seen.add(name);
    if (share > 0) split.push({ name, share });
  }
  if (!split.length) return { error: "Pick who it's split between" };
  if (split.reduce((a, x) => a + x.share, 0) !== amount) return { error: "The split doesn't add up to the total" };
  const description = text(b.description, 120) || (kind === "payment" ? "Payment" : "");
  if (!description) return { error: "Add a description" };
  const spentOn = /^\d{4}-\d{2}-\d{2}$/.test(b.spentOn || "") ? b.spentOn : null;
  const category = kind === "payment" ? null : EXPENSE_CATS.has(b.category) ? b.category : "other";
  // Paid in another currency: keep what was actually paid and the rate used.
  let origAmount = null, origCurrency = null, fxRate = null;
  if (b.origCurrency && /^[A-Z]{3}$/.test(b.origCurrency)) {
    origAmount = Math.round(Number(b.origAmount));
    fxRate = Number(b.fxRate);
    if (!Number.isFinite(origAmount) || origAmount < 1 || origAmount > 10_000_000_000 || !(fxRate > 0) || fxRate > 1_000_000)
      return { error: "Exchange rate is not valid" };
    origCurrency = b.origCurrency;
  }
  const splitMode = ["equal", "exact", "percent", "shares", "items"].includes(b.splitMode) ? b.splitMode : null;
  // Extra detail for editing later (percentages, shares, bill items). Size-capped; shown only as text.
  let meta = null;
  if (b.meta && typeof b.meta === "object") {
    const m = {};
    if (b.meta.weights && typeof b.meta.weights === "object") {
      m.weights = {};
      for (const [k, v] of Object.entries(b.meta.weights).slice(0, 60)) { const n = Number(v); if (text(k, 40) && Number.isFinite(n) && n >= 0) m.weights[text(k, 40)] = n; }
    }
    if (Array.isArray(b.meta.items)) {
      m.items = b.meta.items.slice(0, 100).map((it) => ({
        name: text(it?.name, 60), amount: Math.max(0, Math.round(Number(it?.amount) || 0)),
        people: Array.isArray(it?.people) ? it.people.slice(0, 60).map((x) => text(x, 40)).filter(Boolean) : [],
      }));
      m.extra = Math.max(0, Math.round(Number(b.meta.extra) || 0));
    }
    meta = JSON.stringify(m);
    if (meta.length > 20000) return { error: "Too many bill items" };
  }
  return { kind, amount, paidBy, split, description, spentOn, category, origAmount, origCurrency, fxRate, splitMode, meta };
}

const CATEGORIES = new Set(["food", "sight", "beach", "nature", "nightlife", "shopping", "stay", "other"]);

function cleanBase(b) {
  if (!b || typeof b !== "object") return null;
  const lat = num(b.lat, -90, 90), lon = num(b.lon, -180, 180);
  if (lat === null || lon === null) return null;
  return { name: text(b.name, 120) || "Our stay", lat, lon };
}

const ITEM_KINDS = new Set(["flight", "train", "checkin", "transport", "meal", "free", "other"]);
const names = (a, max = 60) => (Array.isArray(a) ? [...new Set(a.slice(0, max).map((x) => text(x, 40)).filter(Boolean))] : null);
function cleanItem(it) {
  if (!it || typeof it !== "object") return null;
  const type = it.type === "custom" ? "custom" : "place";
  const out = {
    id: text(it.id, 40) || null, type,
    start: int(it.start, 0, 2880, 540), dur: int(it.dur, 0, 1440, 60), travel: int(it.travel, 0, 1440, 0),
    locked: !!it.locked, note: text(it.note, 200) || "",
  };
  if (type === "place") { out.placeId = text(it.placeId, 20); if (!out.placeId) return null; const e = int(it.earliest, 0, 1440, 0); if (e) out.earliest = e; }
  else { out.title = text(it.title, 80) || "Plan"; out.kind = ITEM_KINDS.has(it.kind) ? it.kind : "other"; if (it.auto) out.auto = true; }
  const w = names(it.with); if (w && w.length) out.with = w;
  return out;
}
function cleanPlan(p, days) {
  if (!p || typeof p !== "object" || !Array.isArray(p.days)) return null;
  const out = {
    version: p.version === 2 ? 2 : 1,
    builtAt: text(p.builtAt, 40),
    builtBy: text(p.builtBy, 40),
    includeUndecided: !!p.includeUndecided,
    unplaced: Array.isArray(p.unplaced) ? p.unplaced.slice(0, 300).map((s) => text(s, 20)).filter(Boolean) : [],
    days: p.days.slice(0, days).map((d) => ({
      items: Array.isArray(d?.items) ? d.items.slice(0, 60).map(cleanItem).filter(Boolean) : undefined,
      theme: ["beach", "sight", "nature", "food", "shopping", "nightlife"].includes(d?.theme) ? d.theme : null,
      attendees: names(d?.attendees, 200),
      stops: Array.isArray(d?.stops) ? d.stops.slice(0, 40).map((s) => text(s, 20)).filter(Boolean) : [],
      km: num(d?.km, 0, 100000) ?? 0,
      minutes: num(d?.minutes, 0, 100000) ?? 0,
      geometry: Array.isArray(d?.geometry)
        ? d.geometry.slice(0, 4000).filter((pt) => Array.isArray(pt) && pt.length === 2).map(([a, b]) => [Number(a), Number(b)])
        : [],
      estimated: !!d?.estimated,
    })),
  };
  const size = JSON.stringify(out).length;
  return size > 450_000 ? null : out;
}
function cleanPrefs(b) {
  if (!b || typeof b !== "object") return null;
  const hhmm = (v, d) => (/^\d{2}:\d{2}$/.test(v || "") ? v : d);
  const out = {
    pace: ["relaxed", "normal", "packed"].includes(b.pace) ? b.pace : "normal",
    start: hhmm(b.start, "09:00"), end: hhmm(b.end, "21:30"),
    mode: ["drive", "walk", "transit"].includes(b.mode) ? b.mode : "drive",
    breakAfternoon: !!b.breakAfternoon, shortEnds: b.shortEnds !== false,
    pins: {}, themes: {}, stays: {},
  };
  // Where you sleep on particular nights (day index -> place). Other nights use the main stay.
  if (b.stays && typeof b.stays === "object") for (const [k, v] of Object.entries(b.stays).slice(0, 30)) {
    const d = int(k, 0, 29, null), st = cleanBase(v);
    if (d != null && st) out.stays[d] = st;
  }
  if (b.pins && typeof b.pins === "object") for (const [k, v] of Object.entries(b.pins).slice(0, 300)) { const d = int(v, 0, 29, null); if (text(k, 20) && d != null) out.pins[text(k, 20)] = d; }
  if (b.themes && typeof b.themes === "object") for (const [k, v] of Object.entries(b.themes).slice(0, 30)) { const d = int(k, 0, 29, null); if (d != null && ["beach", "sight", "nature", "food", "shopping", "nightlife"].includes(v)) out.themes[d] = v; }
  return out;
}

const ROLES = ["co", "money"];

// ---- trip read ---------------------------------------------------------------
async function readTrip(db, id, user = null, authOn = false) {
  const banRows = await db.prepare("SELECT user_id, name, created_at FROM trip_bans WHERE trip_id = ? ORDER BY created_at").bind(id).all().catch(() => ({ results: [] }));
  const trip = await db.prepare("SELECT * FROM trips WHERE id = ?").bind(id).first();
  if (!trip) return null;
  const [places, votes, members, expenses, org, feedback, visits] = await db.batch([
    db.prepare("SELECT id, name, category, lat, lon, address, source_id, note, added_by, created_at FROM places WHERE trip_id = ? ORDER BY created_at").bind(id),
    db.prepare("SELECT place_id, voter, value FROM votes WHERE trip_id = ?").bind(id),
    db.prepare("SELECT name, joined_at, picture, upi, role, user_id IS NOT NULL AS signed_in FROM members WHERE trip_id = ? ORDER BY joined_at").bind(id),
    db.prepare("SELECT id, kind, description, amount, paid_by, split_json, category, spent_on, created_by, created_at, orig_amount, orig_currency, fx_rate, split_mode, meta_json, has_receipt FROM expenses WHERE trip_id = ? ORDER BY COALESCE(spent_on, substr(created_at, 1, 10)) DESC, created_at DESC").bind(id),
    db.prepare("SELECT name FROM members WHERE trip_id = ? AND user_id = ?").bind(id, trip.owner_id || ""),
    db.prepare("SELECT id, day, author, kind, text, created_at FROM plan_feedback WHERE trip_id = ? ORDER BY created_at DESC LIMIT 500").bind(id),
    db.prepare("SELECT place_id, member, visited_at FROM visits WHERE trip_id = ? ORDER BY visited_at").bind(id),
  ]);
  const organizer = org.results[0];
  const isOwner = !authOn || !trip.owner_id || (!!user && trip.owner_id === user.id);
  const mine = user ? await db.prepare("SELECT role FROM members WHERE trip_id = ? AND user_id = ?").bind(id, user.id).first() : null;
  const myRole = isOwner ? "owner" : (ROLES.includes(mine?.role) ? mine.role : "member");
  const canRun = myRole === "owner" || myRole === "co";
  const extras = await readExtras(db, id);
  const docs = await readDocs(db, id, user?.id || null, canRun);
  const tripDrive = !!(await db.prepare("SELECT 1 FROM drive_links WHERE kind = 'trip' AND trip_id = ?").bind(id).first().catch(() => null));
  return {
    ...extras,
    docs,
    trip: {
      id: trip.id,
      name: trip.name,
      destination: trip.destination,
      center: trip.center_lat == null ? null : [trip.center_lat, trip.center_lon],
      bbox: trip.bbox ? JSON.parse(trip.bbox) : null,
      days: trip.days,
      startDate: trip.start_date,
      groupSize: trip.group_size,
      base: trip.base_json ? JSON.parse(trip.base_json) : null,
      plan: trip.plan_json ? JSON.parse(trip.plan_json) : null,
      version: trip.version,
      currency: trip.currency || "INR",
      prefs: trip.prefs_json ? JSON.parse(trip.prefs_json) : null,
      // Who may delete it: the creator. Trips made before sign-in existed have no owner, so any member may.
      canDelete: !authOn || !trip.owner_id || (!!user && trip.owner_id === user.id),
      // The organizer (creator) and co-organizers run the plan and settings. Trips with no owner let anyone do it.
      isOrganizer: canRun,
      isOwner,
      myRole,
      organizer: trip.owner_id ? (organizer?.name || null) : null,
      shareToken: canRun ? (trip.share_token || null) : undefined,
      gallery: canRun ? ((await db.prepare("SELECT blurb, listed_at FROM gallery WHERE trip_id = ?").bind(id).first().catch(() => null)) || null) : undefined,
      tripDrive,
      ogHash: (await db.prepare("SELECT hash FROM og_images WHERE trip_id = ?").bind(id).first().catch(() => null))?.hash || null,
    },
    places: places.results,
    votes: votes.results,
    members: members.results.map(({ role, signed_in, ...m }) => {
      const owner = !!organizer && m.name === organizer.name;
      return { ...m, organizer: owner, role: owner ? "owner" : (ROLES.includes(role) ? role : "member"), signedIn: !!signed_in };
    }),
    feedback: feedback.results,
    visits: visits.results,
    removed: canRun ? banRows.results.map((b) => ({ userId: b.user_id, name: b.name, at: b.created_at })) : [],
    expenses: expenses.results.map(({ split_json, meta_json, ...e }) => ({ ...e, split: JSON.parse(split_json), meta: meta_json ? JSON.parse(meta_json) : null })),
  };
}

const bump = (db, id) => db.prepare("UPDATE trips SET version = version + 1 WHERE id = ?").bind(id);



// ---- optional Google Places ratings/photos (only if a key is set) -----------
async function googleLookup(env, url) {
  const name = text(url.searchParams.get("name"), 160);
  const lat = num(url.searchParams.get("lat"), -90, 90);
  const lon = num(url.searchParams.get("lon"), -180, 180);
  if (!name || lat === null || lon === null) return bad("name, lat and lon are needed");

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.local/g?n=${encodeURIComponent(name)}&a=${lat.toFixed(4)}&o=${lon.toFixed(4)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": env.GOOGLE_PLACES_KEY,
      "X-Goog-FieldMask": "places.id,places.displayName,places.rating,places.userRatingCount,places.googleMapsUri,places.photos",
    },
    body: JSON.stringify({
      textQuery: name,
      pageSize: 1,
      locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: 1500 } },
    }),
  });
  if (!r.ok) return bad("Google lookup failed", 502);
  const data = await r.json();
  const p = data.places?.[0];
  let photo = null;
  if (p?.photos?.[0]?.name) {
    const m = await fetch(
      `https://places.googleapis.com/v1/${p.photos[0].name}/media?maxWidthPx=640&skipHttpRedirect=true&key=${encodeURIComponent(env.GOOGLE_PLACES_KEY)}`
    );
    if (m.ok) photo = (await m.json()).photoUri || null;
  }
  const out = json(
    p
      ? { found: true, rating: p.rating ?? null, count: p.userRatingCount ?? null, mapsUrl: p.googleMapsUri ?? null, photo }
      : { found: false }
  );
  out.headers.set("cache-control", "public, max-age=21600");
  await cache.put(cacheKey, out.clone());
  return out;
}

// ---- exchange rates ------------------------------------------------------------
const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,63}$/;
async function fxRate(from, to, date) {
  const cache = caches.default;
  const key = new Request(`https://cache.local/fx/${from}/${to}/${date}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const tries = [
    // ECB reference rates (has history, most major currencies)
    [`https://api.frankfurter.dev/v1/${date}?base=${from}&symbols=${to}`, (d) => d?.rates?.[to], "ECB rate", (d) => d?.date],
    [`https://api.frankfurter.app/${date}?from=${from}&to=${to}`, (d) => d?.rates?.[to], "ECB rate", (d) => d?.date],
    // Wider coverage (AED, LKR, NPR, VND...), latest only
    [`https://open.er-api.com/v6/latest/${from}`, (d) => (d?.result === "success" ? d.rates?.[to] : undefined), "Market rate", () => "latest"],
  ];
  for (const [u, pick, source, day] of tries) {
    try {
      const r = await fetch(u, { headers: { accept: "application/json" } });
      if (!r.ok) continue;
      const d = await r.json();
      const rate = Number(pick(d));
      if (rate > 0) {
        const out = json({ rate, source, date: day(d) || date });
        out.headers.set("cache-control", "public, max-age=43200");
        await cache.put(key, out.clone());
        return out;
      }
    } catch {}
  }
  return bad("Couldn't get an exchange rate right now. Type the rate yourself.", 502);
}

// ---- signed-in members -------------------------------------------------------
// With Google sign-in on, a person's name in a trip comes from their Google
// account, not from what the browser sends. Returns the name to use in this trip.
async function memberName(db, tripId, user) {
  const mine = await db.prepare("SELECT name FROM members WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first();
  if (mine) {
    await db.prepare("UPDATE members SET picture = ? WHERE trip_id = ? AND user_id = ?").bind(user.picture || null, tripId, user.id).run();
    return mine.name;
  }
  const base = text(user.name, 40) || "Friend";
  const handle = (user.email || "").split("@")[0];
  const tries = [base, handle ? `${base} (${handle})`.slice(0, 40) : null, `${base.slice(0, 34)} ${randomId(4)}`].filter(Boolean);
  for (const name of tries) {
    const taken = await db.prepare("SELECT user_id FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name).first();
    if (taken && taken.user_id) continue; // someone else's account
    if (taken) {
      // A name typed before sign-in was turned on: claim it, so earlier votes stay yours.
      await db.prepare("UPDATE members SET user_id = ?, picture = ? WHERE trip_id = ? AND name = ?").bind(user.id, user.picture || null, tripId, name).run();
    } else {
      await db.prepare("INSERT INTO members (trip_id, name, joined_at, user_id, picture) VALUES (?, ?, ?, ?, ?)")
        .bind(tripId, name, new Date().toISOString(), user.id, user.picture || null).run();
    }
    return name;
  }
  throw new Error("Couldn't pick a name");
}

// ---- router ------------------------------------------------------------------
async function handleApi(request, env) {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = request.method;
  const db = env.DB;

  const authOn = !!env.GOOGLE_CLIENT_ID;
  if (parts[0] === "health") return json({ ok: true, google: !!env.GOOGLE_PLACES_KEY, auth: authOn ? { google: env.GOOGLE_CLIENT_ID } : null });
  if (parts[0] === "google") {
    if (!env.GOOGLE_PLACES_KEY) return bad("No Google key set", 404);
    if (authOn) {
      await ensureSchema(db);
      if (!(await sessionUser(db, request))) return bad("Sign in first", 401);
    }
    return googleLookup(env, url);
  }

  if (!db) return bad("Database not configured", 500);
  await ensureSchema(db);

  // With sign-in on, writes must come from this site's own pages.
  if (authOn && method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return bad("Not allowed", 403);
  }

  // POST /api/errors -> the app reports something that broke (no sign-in needed; capped per visitor)
  if (parts[0] === "errors" && method === "POST") {
    const raw = await request.text();
    if (raw.length > 8000) return bad("Too large", 413);
    let b = {}; try { b = JSON.parse(raw); } catch {}
    if (typeof b.message === "string" && b.message.trim() && await allowed(env.WRITE_LIMITER, "err:" + (request.headers.get("cf-connecting-ip") || "local"))) await logError(env, cleanReport(b, request.headers.get("user-agent") || ""));
    return json({ ok: true });
  }

  // ---- sign-in -----------------------------------------------------------
  if (parts[0] === "auth" && parts[1] === "google" && method === "POST") {
    if (!authOn) return bad("Google sign-in is not set up", 404);
    if (!(await allowed(env.AUTH_LIMITER, request.headers.get("cf-connecting-ip") || "local"))) return bad("Too many sign-in attempts. Wait a minute.", 429);
    let body = {};
    try { body = await request.json(); } catch {}
    let claims;
    try { claims = await verifyGoogleIdToken(body.credential, env.GOOGLE_CLIENT_ID); }
    catch (e) { return bad(e.message || "Sign-in failed", 401); }
    const token = await createSession(db, claims);
    const res = json({ user: { name: claims.name || claims.email, email: claims.email || null, picture: claims.picture || null, admin: isAdmin(env, { email: claims.email }) } });
    res.headers.append("set-cookie", sessionCookie(url, token));
    return res;
  }
  const user = authOn ? await sessionUser(db, request) : null;
  if (parts[0] === "auth" && parts[1] === "logout" && method === "POST") {
    if (user) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(user.token).run();
    const res = json({ ok: true });
    res.headers.append("set-cookie", sessionCookie(url, "", 0));
    return res;
  }
  if (parts[0] === "me" && !parts[1] && method === "GET") {
    if (!authOn) return json({ auth: false, user: null });
    return user ? json({ auth: true, user: { name: user.name, email: user.email, picture: user.picture, admin: isAdmin(env, user) } }) : bad("Sign in first", 401);
  }
  // GET /api/og/<trip>.jpg, /api/og/v/<link>.jpg -> link preview picture (no sign-in: chat apps fetch it)
  if (parts[0] === "og" && method === "GET") return serveOg(db, url, parts);
  // POST /api/hit {p: "landing" | "app" | "view"} -> visitor counter (no cookies, no sign-in needed)
  if (parts[0] === "hit" && method === "POST") {
    if (await allowed(env.WRITE_LIMITER, "hit:" + (request.headers.get("cf-connecting-ip") || "local"))) await recordHit(db, env, request, await request.json().catch(() => ({})));
    return json({ ok: true });
  }
  // GET /api/public/:token -> a trip's view-only page (only if the organizer turned the link on)
  if (parts[0] === "public" && parts[1] && !parts[2] && method === "GET") {
    const data = await publicTrip(db, parts[1]);
    if (data) return json(data);
    return (await allowed(env.AUTH_LIMITER, "pubmiss:" + (request.headers.get("cf-connecting-ip") || "local"))) ? bad("This link isn't shared any more", 404) : bad("Too many wrong links. Wait a minute.", 429);
  }
  // GET /api/gallery?q= -> trips their organizers listed publicly
  if (parts[0] === "gallery" && !parts[1] && method === "GET") return json(await galleryList(db, url.searchParams.get("q")));
  if (authOn && !user) return bad("Sign in first", 401);
  // POST /api/public/:token/copy -> make my own trip from a shared plan
  if (parts[0] === "public" && parts[2] === "copy" && method === "POST") {
    if (!user) return bad("Sign in first", 401);
    const src = /^[a-z0-9]{16}$/.test(parts[1]) && await db.prepare("SELECT id FROM trips WHERE share_token = ?").bind(parts[1]).first();
    if (!src) return bad("This link isn't shared any more", 404);
    const made = await copyTrip(db, src.id, user, memberName, randomId(12));
    return json(made, 201);
  }
  // GET /api/maplink?u=<Google Maps short link> -> the full address, so the app can read the place from it
  if (parts[0] === "maplink" && method === "GET") {
    if (!user) return bad("Sign in first", 401);
    if (!(await allowed(env.AUTH_LIMITER, "ml:" + user.id))) return bad("Too many links at once. Wait a minute.", 429);
    const r = await resolveMapLink(url.searchParams.get("u"));
    return r.error ? bad(r.error, 400) : json(r);
  }
  // GET /api/me/travel -> my trips and their places, for the travel map
  if (parts[0] === "me" && parts[1] === "travel" && method === "GET") {
    if (!user) return bad("Sign in first", 401);
    return json(await travelData(db, user));
  }
  // GET /api/admin -> numbers for the app's owner (emails in ADMIN_EMAILS)
  if (parts[0] === "admin" && !parts[1] && method === "GET") {
    if (!isAdmin(env, user)) return bad("Not found", 404);
    return json({ ...(await adminStats(db)), errors: await errorList(db) });
  }
  // DELETE /api/admin/errors[/:sig] -> mark one error (or all) as fixed
  if (parts[0] === "admin" && parts[1] === "errors" && method === "DELETE") {
    if (!isAdmin(env, user)) return bad("Not found", 404);
    if (parts[2]) await db.prepare("DELETE FROM error_log WHERE sig = ?").bind(String(parts[2]).slice(0, 40)).run();
    else await db.prepare("DELETE FROM error_log").run();
    return json({ ok: true });
  }
  if (method !== "GET" && !(await allowed(env.WRITE_LIMITER, user?.id || request.headers.get("cf-connecting-ip") || "local")))
    return bad("You're making changes very fast. Wait a minute and try again.", 429);

  // ---- Google Drive for trip photos ---------------------------------------
  if (parts[0] === "drive") {
    if (!authOn || !user) return bad("Sign in first", 401);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const redirectUri = (local ? url.origin : "https://" + url.host) + "/api/drive/callback";
    // GET /api/drive/connect?trip=ID&kind=trip|user -> Google's account picker
    if (parts[1] === "connect" && method === "GET") {
      if (!env.GOOGLE_CLIENT_SECRET) return bad("Google Drive isn't set up on the server yet", 503);
      const tripId = text(url.searchParams.get("trip"), 12), kind = url.searchParams.get("kind") === "user" ? "user" : "trip";
      const trip = /^[a-z0-9]{6,12}$/.test(tripId) && await db.prepare("SELECT owner_id FROM trips WHERE id = ?").bind(tripId).first();
      if (!trip) return bad("Trip not found", 404);
      if (await db.prepare("SELECT 1 FROM trip_bans WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first()) return bad("The organizer removed you from this trip", 403);
      if (kind === "trip") {
        const role = trip.owner_id === user.id ? "owner" : (await db.prepare("SELECT role FROM members WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first())?.role;
        if (trip.owner_id && role !== "owner" && role !== "co") return bad("Only the trip's organizers can connect the trip's Drive", 403);
      }
      const state = randomId(24);
      await db.batch([
        db.prepare("DELETE FROM oauth_states WHERE created_at < ?").bind(new Date(Date.now() - 3600_000).toISOString()),
        db.prepare("INSERT INTO oauth_states (state, user_id, trip_id, kind, created_at) VALUES (?, ?, ?, ?, ?)").bind(state, user.id, tripId, kind, new Date().toISOString()),
      ]);
      return Response.redirect(authUrl(env, redirectUri, state), 302);
    }
    // GET /api/drive/callback?state&code -> save the connection, back to the trip
    if (parts[1] === "callback" && method === "GET") {
      const st = await db.prepare("SELECT * FROM oauth_states WHERE state = ?").bind(text(url.searchParams.get("state"), 40)).first();
      if (st) await db.prepare("DELETE FROM oauth_states WHERE state = ?").bind(st.state).run();
      const back = (msg, why) => Response.redirect(url.origin + "/?drive=" + encodeURIComponent(msg) + (why ? "&why=" + encodeURIComponent(String(why).slice(0, 40)) : "") + (st ? "#" + st.trip_id : ""), 302);
      if (!st || st.user_id !== user.id || Date.parse(st.created_at) < Date.now() - 3600_000) return back("expired");
      if (url.searchParams.get("error")) return back("cancelled");
      let got;
      try { got = await exchangeCode(env, text(url.searchParams.get("code"), 512), redirectUri); }
      catch (e) { console.warn("drive connect", e.code, e.message); return back(e.message.includes("Tick") ? "noscope" : "failed", e.code); }
      if (!got.refresh) { console.warn("drive connect: no refresh token"); return back("failed", "no_refresh"); }
      const id = randomId(12), sealed = await seal(env, got.refresh), now = new Date().toISOString();
      const old = st.kind === "trip"
        ? await db.prepare("SELECT id FROM drive_links WHERE kind = 'trip' AND trip_id = ?").bind(st.trip_id).first()
        : await db.prepare("SELECT id FROM drive_links WHERE kind = 'user' AND user_id = ?").bind(user.id).first();
      const stmts = [db.prepare("INSERT INTO drive_links (id, kind, trip_id, user_id, email, refresh_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, st.kind, st.kind === "trip" ? st.trip_id : null, user.id, got.email, sealed, now), bump(db, st.trip_id)];
      if (old) stmts.unshift(db.prepare("DELETE FROM drive_links WHERE id = ?").bind(old.id), db.prepare("DELETE FROM media_folders WHERE link_id = ?").bind(old.id));
      if (st.kind === "user") stmts.push(db.prepare("UPDATE members SET media_dest = 'me' WHERE trip_id = ? AND user_id = ?").bind(st.trip_id, user.id));
      await db.batch(stmts);
      return back("ok");
    }
    // DELETE /api/drive/me -> forget my own Drive (files stay in it)
    if (parts[1] === "me" && method === "DELETE") {
      const old = await db.prepare("SELECT id FROM drive_links WHERE kind = 'user' AND user_id = ?").bind(user.id).first();
      if (old) await db.batch([db.prepare("DELETE FROM drive_links WHERE id = ?").bind(old.id), db.prepare("DELETE FROM media_folders WHERE link_id = ?").bind(old.id), db.prepare("UPDATE members SET media_dest = NULL WHERE user_id = ?").bind(user.id)]);
      return json({ ok: true });
    }
    return bad("Not found", 404);
  }

  let body = {};
  const isReceipt = (parts[0] === "trips" && parts[2] === "expenses" && parts[4] === "receipt") || (parts[0] === "trips" && parts[2] === "og");
  if ((method === "POST" || method === "PUT") && !isReceipt) {
    const raw = await request.text();
    if (raw.length > 500_000) return bad("Too large", 413);
    try { body = raw ? JSON.parse(raw) : {}; } catch { return bad("Bad JSON"); }
  }

  // POST /api/admin/sample {when: "now" | "soon"} -> a filled-in test trip for the app's owner
  if (parts[0] === "admin" && parts[1] === "sample" && method === "POST") {
    if (!user || !isAdmin(env, user)) return bad("Not found", 404);
    const r = await makeSample(db, user, memberName, body?.when === "soon" ? "soon" : "now");
    return r.error ? bad(r.error, 409) : json(r, 201);
  }
  // Phone notifications: /api/push/key, subscribe, unsubscribe, test
  if (parts[0] === "push") return handlePush({ env, db, parts, method, body, user: authOn ? user : null, json, bad });

  // GET /api/fx?from=USD&to=INR&date=2027-01-15 -> exchange rate for that day (or latest)
  if (parts[0] === "fx" && method === "GET") {
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") || "") ? url.searchParams.get("date") : "latest";
    if (!/^[A-Z]{3}$/.test(from || "") || !/^[A-Z]{3}$/.test(to || "")) return bad("Pick two currencies");
    if (from === to) return json({ rate: 1, source: "same" });
    return fxRate(from, to, date);
  }

  // GET /api/trips -> the trips I'm in (signed-in only)
  if (parts[0] === "trips" && parts.length === 1 && method === "GET") {
    if (!user) return json({ trips: [] });
    const rows = await db.prepare(
      `SELECT t.id, t.name, t.destination, t.days, t.start_date, t.owner_id FROM members m JOIN trips t ON t.id = m.trip_id
       WHERE m.user_id = ? ORDER BY m.joined_at DESC LIMIT 100`
    ).bind(user.id).all();
    return json({ trips: rows.results.map((r) => ({ id: r.id, name: r.name, destination: r.destination, days: r.days,
      startDate: r.start_date, canDelete: !r.owner_id || r.owner_id === user.id })) });
  }

  // POST /api/trips  -> create a trip
  if (parts[0] === "trips" && parts.length === 1 && method === "POST") {
    const name = text(body.name, 80);
    const destination = text(body.destination, 120);
    if (!name || !destination) return bad("A trip name and a destination are needed");
    const center = Array.isArray(body.center) ? [num(body.center[0], -90, 90), num(body.center[1], -180, 180)] : [null, null];
    const bbox = Array.isArray(body.bbox) && body.bbox.length === 4 && body.bbox.every((v) => Number.isFinite(Number(v)))
      ? JSON.stringify(body.bbox.map(Number)) : null;
    if (user && typeof body.sameGangFrom === "string") {
      const chk = /^[a-z0-9]{6,12}$/.test(body.sameGangFrom) ? await canBringGang(db, user, body.sameGangFrom) : { error: "That trip wasn't found." };
      if (chk.error) return bad(chk.error, 403);
    }
    const id = randomId(12);
    await db.prepare(
      `INSERT INTO trips (id, name, destination, center_lat, center_lon, bbox, days, start_date, group_size, created_at, owner_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, name, destination, center[0], center[1], bbox, int(body.days, 1, 30, 3),
      text(body.startDate, 10) || null, int(body.groupSize, 1, 200, null), new Date().toISOString(), user?.id || null).run();
    if (user) {
      const myName = await memberName(db, id, user);
      // "Same gang again": bring the people (and roles) from another trip, and tell them
      let gang = null;
      if (typeof body.sameGangFrom === "string" && /^[a-z0-9]{6,12}$/.test(body.sameGangFrom)) {
        gang = await copyGang(db, user, body.sameGangFrom, id);
        if (gang.copied) await notifyTrip(env, db, id, { title: `New trip: ${name}`, body: `${myName} started a new trip with the same group. Add places and vote.`, url: `/#${id}` }, user.id).catch(() => {});
      }
      return json({ id, name: myName, ...(gang ? { gang } : {}) }, 201);
    }
    const creator = text(body.creator, 40);
    if (creator) await db.prepare("INSERT OR IGNORE INTO members (trip_id, name, joined_at) VALUES (?, ?, ?)").bind(id, creator, new Date().toISOString()).run();
    return json({ id }, 201);
  }

  if (parts[0] !== "trips" || !parts[1]) return bad("Not found", 404);
  const tripId = parts[1];
  // Asking for trips that don't exist is how someone would guess links, so those misses are capped per person.
  const missing = async () => (await allowed(env.AUTH_LIMITER, `miss:${user?.id || request.headers.get("cf-connecting-ip") || "local"}`))
    ? bad("Trip not found", 404) : bad("Too many wrong trip links. Wait a minute.", 429);
  if (!/^[a-z0-9]{6,12}$/.test(tripId)) return missing();
  if (user && (await db.prepare("SELECT 1 FROM trip_bans WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first()))
    return bad("The organizer removed you from this trip", 403);

  // GET /api/trips/:id/version -> cheap change check for polling
  if (parts[2] === "version" && method === "GET") {
    const row = await db.prepare("SELECT version FROM trips WHERE id = ?").bind(tripId).first();
    return row ? json({ version: row.version }) : missing();
  }

  // GET /api/trips/:id
  if (parts.length === 2 && method === "GET") {
    const data = await readTrip(db, tripId, user, authOn);
    return data ? json(data) : missing();
  }

  const tripRow = await db.prepare("SELECT owner_id FROM trips WHERE id = ?").bind(tripId).first();
  if (!tripRow) return missing();
  const isOwner = !authOn || !tripRow.owner_id || tripRow.owner_id === user.id;
  const myRow = user && !isOwner ? await db.prepare("SELECT role FROM members WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first() : null;
  const myRole = isOwner ? "owner" : (ROLES.includes(myRow?.role) ? myRow.role : "member");
  // Organizer or co-organizer: plan, settings, places, people.
  const isOrganizer = myRole === "owner" || myRole === "co";
  // Money keeper (or an organizer): any expense.
  const canMoney = isOrganizer || myRole === "money";
  const organizerOnly = () => bad("Only the trip's organizers can do this", 403);
  const ownerOnly = () => bad("Only the person who runs this trip can do this", 403);
  const now = new Date().toISOString();
  // The signed-in person's name in this trip (joins them if needed). Null when sign-in is off.
  const me = user ? await memberName(db, tripId, user) : null;

  // DELETE /api/trips/:id -> delete the whole trip for everyone (creator only)
  if (parts.length === 2 && method === "DELETE") {
    if (!isOwner) return bad("Only the person who made this trip can delete it", 403);
    await db.batch([
      db.prepare("DELETE FROM votes WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM expenses WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM receipts WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM plan_feedback WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM visits WHERE trip_id = ?").bind(tripId),
      ...extrasDeleteTrip(db, tripId),
      ...docsDeleteTrip(db, tripId),
      ...discoverDeleteTrip(db, tripId),
      ...gamesDeleteTrip(db, tripId),
      db.prepare("DELETE FROM sample_trips WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM og_images WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM media WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM media_folders WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM drive_links WHERE kind = 'trip' AND trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM trip_bans WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM places WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM members WHERE trip_id = ?").bind(tripId),
      db.prepare("DELETE FROM trips WHERE id = ?").bind(tripId),
    ]);
    return json({ ok: true });
  }

  // ---- trip photos and videos (members only) --------------------------------
  if (parts[2] === "media" || parts[2] === "drive" || parts[2] === "media-dest") {
    if (!authOn || !user) return bad("Sign in first", 401);
    const tripLink = await db.prepare("SELECT * FROM drive_links WHERE kind = 'trip' AND trip_id = ?").bind(tripId).first();
    const myLink = await db.prepare("SELECT * FROM drive_links WHERE kind = 'user' AND user_id = ?").bind(user.id).first();
    const myRow = await db.prepare("SELECT media_dest FROM members WHERE trip_id = ? AND user_id = ?").bind(tripId, user.id).first();
    const wantsMine = myRow?.media_dest === "me" && !!myLink;
    const driveErr = (e) => e.code === "revoked" ? bad("The Google Drive connection stopped working. Connect it again.", 409) : (console.warn("drive", e.message), bad("Couldn't reach Google Drive. Try again in a moment.", 502));

    // GET /api/trips/:id/media -> where uploads go, and everything uploaded
    if (parts[2] === "media" && parts.length === 3 && method === "GET") {
      const rows = await db.prepare("SELECT id, uploader, name, mime, size, kind, taken_at, lat, lon, day, place_id, created_at, user_id FROM media WHERE trip_id = ? AND status = 'done' ORDER BY COALESCE(taken_at, created_at)").bind(tripId).all();
      return json({
        drive: { trip: tripLink ? { email: tripLink.email } : null, me: myLink ? { email: myLink.email } : null, dest: wantsMine ? "me" : "trip", configured: !!env.GOOGLE_CLIENT_SECRET },
        items: rows.results.map(({ user_id, ...r }) => ({ ...r, mine: user_id === user.id })),
      });
    }
    // PUT /api/trips/:id/media-dest {dest: "trip" | "me"}
    if (parts[2] === "media-dest" && method === "PUT") {
      const dest = body.dest === "me" ? "me" : null;
      if (dest && !myLink) return bad("Connect your own Google Drive first");
      await db.prepare("UPDATE members SET media_dest = ? WHERE trip_id = ? AND user_id = ?").bind(dest, tripId, user.id).run();
      return json({ ok: true });
    }
    // DELETE /api/trips/:id/drive -> an organizer disconnects the trip's Drive (files stay in it)
    if (parts[2] === "drive" && method === "DELETE") {
      if (!isOrganizer) return organizerOnly();
      if (tripLink) await db.batch([db.prepare("DELETE FROM drive_links WHERE id = ?").bind(tripLink.id), db.prepare("DELETE FROM media_folders WHERE link_id = ?").bind(tripLink.id), bump(db, tripId)]);
      return json({ ok: true });
    }
    // POST /api/trips/:id/media {name, mime, size, taken, lat, lon} -> an address to upload the file straight to Drive
    if (parts[2] === "media" && parts.length === 3 && method === "POST") {
      const mime = text(body.mime, 100).toLowerCase(), size = Math.round(Number(body.size));
      const kind = mime.startsWith("image/") ? "photo" : mime.startsWith("video/") ? "video" : null;
      if (!kind) return bad("Only photos and videos can be uploaded");
      if (!(size > 0) || size > (kind === "photo" ? 50 : 2048) * 1048576) return bad(kind === "photo" ? "Photos can be up to 50 MB" : "Videos can be up to 2 GB");
      const link = wantsMine ? myLink : tripLink;
      if (!link) return bad("No Google Drive is connected for this trip yet", 409);
      const tr = await db.prepare("SELECT name, start_date, days FROM trips WHERE id = ?").bind(tripId).first();
      const taken = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z?$/.test(body.taken || "") ? body.taken : null;
      const lat = body.lat == null || body.lon == null ? null : num(body.lat, -90, 90), lon = lat == null ? null : num(body.lon, -180, 180);
      const day = dayFor(taken, tr.start_date, tr.days);
      const places = (await db.prepare("SELECT id, name, lat, lon FROM places WHERE trip_id = ?").bind(tripId).all()).results;
      const place = placeFor(lat, lon, places);
      let uploadUrl;
      try {
        const token = await accessToken(env, link);
        const folder = async (key, name, parent) => {
          const hit = await db.prepare("SELECT folder_id FROM media_folders WHERE link_id = ? AND trip_id = ? AND key = ?").bind(link.id, tripId, key).first();
          if (hit) return hit.folder_id;
          const id = await ensureFolder(token, name, parent);
          await db.prepare("INSERT OR REPLACE INTO media_folders (link_id, trip_id, key, folder_id) VALUES (?, ?, ?, ?)").bind(link.id, tripId, key, id).run();
          return id;
        };
        const root = await folder("root", "Roamies - " + (tr.name || "Trip"), null);
        const sub = await folder("day:" + (day ?? "none"), folderFor(day, tr.start_date), root);
        const name = text(body.name, 120).replace(/[\\/:*?"<>|]/g, "_") || (kind + "-" + Date.now());
        uploadUrl = await startUpload(token, { name, mime, size, parent: sub, origin: url.origin, description: [place ? place.name : null, "Uploaded by " + me + " with Roamies"].filter(Boolean).join(" · ") });
      } catch (e) { return driveErr(e); }
      const id = randomId(12);
      await db.prepare("INSERT INTO media (id, trip_id, link_id, uploader, user_id, name, mime, size, kind, taken_at, lat, lon, day, place_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)")
        .bind(id, tripId, link.id, me, user.id, text(body.name, 120), mime, size, kind, taken, lat, lon, day == null ? null : String(day), place ? place.id : null, now).run();
      return json({ id, uploadUrl, day, placeId: place ? place.id : null }, 201);
    }
    const m = parts[3] && await db.prepare("SELECT * FROM media WHERE id = ? AND trip_id = ?").bind(text(parts[3], 20), tripId).first();
    if (parts[2] === "media" && parts[3] && !m) return bad("Not found", 404);
    const linkOf = async (row) => row && await db.prepare("SELECT * FROM drive_links WHERE id = ?").bind(row.link_id).first();
    // POST /api/trips/:id/media/:mid/done {fileId} -> the upload finished
    if (parts[2] === "media" && parts[4] === "done" && method === "POST") {
      if (m.user_id !== user.id || m.status !== "pending") return bad("Not yours", 403);
      const link = await linkOf(m); if (!link) return bad("That Drive isn't connected any more", 409);
      try {
        const info = await fileInfo(await accessToken(env, link), text(body.fileId, 200));
        if (!info || info.trashed) return bad("The file didn't arrive in Drive");
        await db.batch([db.prepare("UPDATE media SET file_id = ?, status = 'done', size = ? WHERE id = ?").bind(info.id, Number(info.size) || m.size, m.id), bump(db, tripId)]);
      } catch (e) { return driveErr(e); }
      return json({ ok: true });
    }
    // GET /api/trips/:id/media/:mid/thumb and /file -> shown through Roamies, so nothing in Drive is made public
    if (parts[2] === "media" && (parts[4] === "thumb" || parts[4] === "file") && method === "GET") {
      if (m.status !== "done") return bad("Not found", 404);
      const link = await linkOf(m); if (!link) return bad("That Drive isn't connected any more", 410);
      let r;
      try {
        const token = await accessToken(env, link);
        r = parts[4] === "thumb" ? await fetchThumb(token, m.file_id, url.searchParams.get("big") ? 1600 : 480) : await fetchMedia(token, m.file_id, request.headers.get("range"));
      } catch (e) { return driveErr(e); }
      if (!r || !r.ok && r.status !== 206) return bad("Not available", r ? r.status : 404);
      const dl = parts[4] === "file" && url.searchParams.get("dl");
      const fname = String(m.name || (m.kind + "-" + m.id)).replace(/[\r\n"\\/]/g, "_");
      const h = new Headers({ "content-type": parts[4] === "thumb" ? (r.headers.get("content-type") || "image/jpeg") : m.mime, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff",
        "content-disposition": dl ? `attachment; filename="${fname.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fname)}` : "inline" });
      for (const k of ["content-length", "content-range", "accept-ranges"]) if (r.headers.get(k)) h.set(k, r.headers.get(k));
      return new Response(r.body, { status: r.status, headers: h });
    }
    // DELETE /api/trips/:id/media/:mid -> whoever uploaded it, or an organizer (moves it to the Drive's bin)
    if (parts[2] === "media" && parts[3] && !parts[4] && method === "DELETE") {
      if (m.user_id !== user.id && !isOrganizer) return bad("Only whoever uploaded it or an organizer can delete this", 403);
      const link = await linkOf(m);
      if (link && m.file_id) { try { await trashFile(await accessToken(env, link), m.file_id); } catch {} }
      await db.batch([db.prepare("DELETE FROM media WHERE id = ?").bind(m.id), bump(db, tripId)]);
      return json({ ok: true });
    }
    return bad("Not found", 404);
  }

  // PUT /api/trips/:id/og?h= (JPEG) -> the trip's link preview picture, drawn by the app
  if (parts[2] === "og" && method === "PUT") {
    if (!me) return bad("Join the trip first");
    const r = await saveOg(db, tripId, request, url);
    return r.ok ? json({ ok: true }) : bad(r.error, r.status);
  }
  // PUT /api/trips/:id/public {on} -> organizer turns the view-only link on or off
  if (parts[2] === "public" && method === "PUT") {
    if (!isOrganizer) return organizerOnly();
    const token = await setPublic(db, tripId, body.on === true);
    if (!token) await db.prepare("DELETE FROM gallery WHERE trip_id = ?").bind(tripId).run(); // no view-only page, no gallery
    await bump(db, tripId).run();
    return json({ token });
  }
  // PUT /api/trips/:id/gallery {on, blurb} -> organizers list the trip in the public gallery (or take it out)
  if (parts[2] === "gallery" && method === "PUT") {
    if (!isOrganizer) return organizerOnly();
    const r = await setGallery(db, tripId, body.on === true, body.blurb, setPublic);
    if (r.error) return bad(r.error, 409);
    await bump(db, tripId).run();
    return json(r);
  }
  // GET /api/trips/:id/ideas -> places other groups picked near this trip (no names, nothing private)
  if (parts[2] === "ideas" && method === "GET") return json(await tripIdeas(db, tripId));
  // POST /api/trips/:id/copy {name} -> a new trip of my own with the same places and plan
  if (parts[2] === "copy" && method === "POST") {
    if (!user) return bad("Sign in first", 401);
    if (!me) return bad("Join the trip first");
    return json(await copyTrip(db, tripId, user, memberName, randomId(12), text(body.name, 80) || null), 201);
  }

  // Trip documents (tickets, bookings, IDs) in the trip's Drive
  const docRes = await handleDocs({ env, db, parts, method, body, tripId, me, user: authOn ? user : null, isOrganizer, json, bad, bump, url, request, origin: url.origin });
  if (docRes) return docRes;

  // Group games (Fun tab)
  const gameRes = await handleGames({ db, parts, method, body, tripId, me, isOrganizer, json, bad, notify: (msg) => notifyTrip(env, db, tripId, msg, user?.id) });
  if (gameRes) return gameRes;

  // Packing list, polls, place comments, reminders, live location
  const extra = await handleTripExtras({ env, db, parts, method, body, tripId, me, isOrganizer, json, bad, bump });
  if (extra) return extra;

  // DELETE /api/trips/:id/members/:name -> organizer removes someone (they can't rejoin with the link)
  if (parts[2] === "members" && parts[3] && method === "DELETE") {
    if (!isOrganizer) return organizerOnly();
    const name = text(decodeURIComponent(parts[3]), 40);
    const m = await db.prepare("SELECT user_id, role FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name).first();
    if (!m) return bad("Not in this trip", 404);
    if (m.user_id && m.user_id === tripRow.owner_id) return bad("The organizer can't be removed. Make someone else organizer first.");
    if (m.role === "co" && !isOwner) return bad("Only the organizer can remove a co-organizer", 403);
    if (name === me) return bad("Use Leave trip to remove yourself");
    const stmts = [
      db.prepare("DELETE FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name),
      db.prepare("DELETE FROM votes WHERE trip_id = ? AND voter = ?").bind(tripId, name),
      bump(db, tripId),
    ];
    if (m.user_id) stmts.push(db.prepare("INSERT OR REPLACE INTO trip_bans (trip_id, user_id, name, created_at) VALUES (?, ?, ?, ?)").bind(tripId, m.user_id, name, now));
    await db.batch(stmts);
    return json({ ok: true });
  }

  // DELETE /api/trips/:id/removed/:userId -> organizer lets someone back in
  if (parts[2] === "removed" && parts[3] && method === "DELETE") {
    if (!isOrganizer) return organizerOnly();
    await db.batch([db.prepare("DELETE FROM trip_bans WHERE trip_id = ? AND user_id = ?").bind(tripId, text(decodeURIComponent(parts[3]), 100)), bump(db, tripId)]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/organizer {name} -> hand the organizer role to another signed-in member.
  // The old organizer stays on as a co-organizer.
  if (parts[2] === "organizer" && method === "POST") {
    if (!isOwner) return ownerOnly();
    const name = text(body.name, 40);
    const m = await db.prepare("SELECT user_id FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name).first();
    if (!m || !m.user_id) return bad("Pick someone who has signed in to this trip");
    const stmts = [
      db.prepare("UPDATE trips SET owner_id = ?, version = version + 1 WHERE id = ?").bind(m.user_id, tripId),
      db.prepare("UPDATE members SET role = NULL WHERE trip_id = ? AND name = ?").bind(tripId, name),
    ];
    if (tripRow.owner_id) stmts.push(db.prepare("UPDATE members SET role = 'co' WHERE trip_id = ? AND user_id = ?").bind(tripId, tripRow.owner_id));
    await db.batch(stmts);
    return json({ ok: true });
  }

  // POST /api/trips/:id/role {name, role: "co" | "money" | "member"} -> the organizer gives someone a role
  if (parts[2] === "role" && method === "POST") {
    if (!isOwner) return ownerOnly();
    const name = text(body.name, 40);
    const role = ROLES.includes(body.role) ? body.role : body.role === "member" ? null : undefined;
    if (role === undefined) return bad("Pick a role");
    const m = await db.prepare("SELECT user_id FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name).first();
    if (!m) return bad("Not in this trip", 404);
    if (m.user_id && m.user_id === tripRow.owner_id) return bad("That's the organizer");
    if (role && !m.user_id && authOn) return bad("They need to sign in to this trip first");
    await db.batch([db.prepare("UPDATE members SET role = ? WHERE trip_id = ? AND name = ?").bind(role, tripId, name), bump(db, tripId)]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/feedback {day, kind: up|down|comment, text} -> the group reacts to a day
  if (parts[2] === "feedback" && parts.length === 3 && method === "POST") {
    const day = int(body.day, 0, 29, null);
    const kind = ["up", "down", "comment"].includes(body.kind) ? body.kind : null;
    const author = me || text(body.author, 40);
    if (day == null || !kind || !author) return bad("Feedback is not valid");
    const words = text(body.text, 500);
    if (kind === "comment" && !words) return bad("Write a comment");
    const n = await db.prepare("SELECT COUNT(*) AS n FROM plan_feedback WHERE trip_id = ?").bind(tripId).first();
    if (n.n >= 2000) return bad("Too many comments on this trip", 409);
    const stmts = [];
    // one thumbs up/down per person per day; tapping the same again removes it
    if (kind !== "comment") {
      const had = await db.prepare("SELECT kind FROM plan_feedback WHERE trip_id = ? AND day = ? AND author = ? AND kind IN ('up','down')").bind(tripId, day, author).first();
      stmts.push(db.prepare("DELETE FROM plan_feedback WHERE trip_id = ? AND day = ? AND author = ? AND kind IN ('up','down')").bind(tripId, day, author));
      if (had?.kind === kind) { stmts.push(bump(db, tripId)); await db.batch(stmts); return json({ ok: true, removed: true }); }
    }
    stmts.push(db.prepare("INSERT INTO plan_feedback (id, trip_id, day, author, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(randomId(10), tripId, day, author, kind, kind === "comment" ? words : null, now));
    stmts.push(bump(db, tripId));
    await db.batch(stmts);
    return json({ ok: true }, 201);
  }

  // DELETE /api/trips/:id/feedback/:fid -> author or organizer
  if (parts[2] === "feedback" && parts[3] && method === "DELETE") {
    const f = await db.prepare("SELECT author FROM plan_feedback WHERE id = ? AND trip_id = ?").bind(parts[3], tripId).first();
    if (!f) return bad("Not found", 404);
    if (!isOrganizer && f.author !== me) return bad("Only the organizer or whoever wrote it can delete this", 403);
    await db.batch([db.prepare("DELETE FROM plan_feedback WHERE id = ?").bind(parts[3]), bump(db, tripId)]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/attendance {day, coming, name?} -> who's there each day (yourself; organizer can set anyone)
  if (parts[2] === "attendance" && method === "POST") {
    const day = int(body.day, 0, 29, null);
    const who = isOrganizer && body.name ? text(body.name, 40) : me || text(body.name, 40);
    if (day == null || !who) return bad("Attendance is not valid");
    const row = await db.prepare("SELECT plan_json FROM trips WHERE id = ?").bind(tripId).first();
    const plan = row?.plan_json ? JSON.parse(row.plan_json) : null;
    if (!plan?.days?.[day]) return bad("Make the plan first");
    const all = (await db.prepare("SELECT name FROM members WHERE trip_id = ?").bind(tripId).all()).results.map((m) => m.name);
    const set = new Set(plan.days[day].attendees || all);
    if (body.coming) set.add(who); else set.delete(who);
    plan.days[day].attendees = [...set].slice(0, 200);
    await db.prepare("UPDATE trips SET plan_json = ?, version = version + 1 WHERE id = ?").bind(JSON.stringify(plan), tripId).run();
    return json({ ok: true });
  }

  // PUT /api/trips/:id/me {upi} -> how friends can pay me back
  if (parts[2] === "me" && method === "PUT") {
    const upi = text(body.upi, 300);
    if (upi && !UPI_RE.test(upi)) return bad("That doesn't look like a UPI ID (like name@okaxis)");
    const name = me || text(body.name, 40);
    if (!name) return bad("A name is needed");
    await db.batch([
      db.prepare("UPDATE members SET upi = ? WHERE trip_id = ? AND name = ?").bind(upi || null, tripId, name),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/leave -> remove me and my votes from this trip (places I added stay)
  if (parts[2] === "leave" && method === "POST") {
    const name = me || text(body.name, 40);
    if (!name) return bad("A name is needed");
    await db.batch([
      db.prepare("DELETE FROM votes WHERE trip_id = ? AND voter = ?").bind(tripId, name),
      db.prepare("DELETE FROM members WHERE trip_id = ? AND name = ?").bind(tripId, name),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // PUT /api/trips/:id  -> settings (name, days, start date, group size, base)
  if (parts.length === 2 && method === "PUT") {
    if (!isOrganizer) return organizerOnly();
    const sets = [], vals = [];
    if ("name" in body && text(body.name, 80)) { sets.push("name = ?"); vals.push(text(body.name, 80)); }
    if ("days" in body) { sets.push("days = ?"); vals.push(int(body.days, 1, 30, 3)); }
    if ("startDate" in body) { sets.push("start_date = ?"); vals.push(text(body.startDate, 10) || null); }
    if ("groupSize" in body) { sets.push("group_size = ?"); vals.push(int(body.groupSize, 1, 200, null)); }
    if ("currency" in body && /^[A-Z]{3}$/.test(body.currency || "")) { sets.push("currency = ?"); vals.push(body.currency); }
    if ("prefs" in body) { const pr = cleanPrefs(body.prefs); sets.push("prefs_json = ?"); vals.push(pr ? JSON.stringify(pr) : null); }
    if ("base" in body) { sets.push("base_json = ?"); const b = cleanBase(body.base); vals.push(b ? JSON.stringify(b) : null); }
    if (!sets.length) return bad("Nothing to change");
    sets.push("version = version + 1");
    await db.prepare(`UPDATE trips SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, tripId).run();
    return json({ ok: true });
  }

  // POST /api/trips/:id/members {name}
  if (parts[2] === "members" && method === "POST") {
    if (me) { await db.batch([bump(db, tripId)]); return json({ ok: true, name: me }); }
    const name = text(body.name, 40);
    if (!name) return bad("A name is needed");
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO members (trip_id, name, joined_at) VALUES (?, ?, ?)").bind(tripId, name, now),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/places
  if (parts[2] === "places" && parts.length === 3 && method === "POST") {
    const name = text(body.name, 120);
    const lat = num(body.lat, -90, 90), lon = num(body.lon, -180, 180);
    if (!name || lat === null || lon === null) return bad("A place needs a name and a location");
    const count = await db.prepare("SELECT COUNT(*) AS n FROM places WHERE trip_id = ?").bind(tripId).first();
    if (count.n >= 300) return bad("This trip already has 300 places", 409);
    const sourceId = text(body.sourceId, 60) || null;
    if (sourceId) {
      const dupe = await db.prepare("SELECT id FROM places WHERE trip_id = ? AND source_id = ?").bind(tripId, sourceId).first();
      if (dupe) return json({ id: dupe.id, duplicate: true });
    }
    const id = randomId(10);
    const category = CATEGORIES.has(body.category) ? body.category : "other";
    const addedBy = me || text(body.addedBy, 40);
    const stmts = [
      db.prepare(`INSERT INTO places (id, trip_id, name, category, lat, lon, address, source_id, note, added_by, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, tripId, name, category, lat, lon, text(body.address, 200) || null, sourceId, text(body.note, 300) || null, addedBy || null, now),
    ];
    // Adding a place counts as the adder voting for it.
    if (addedBy) stmts.push(db.prepare("INSERT OR REPLACE INTO votes (trip_id, place_id, voter, value) VALUES (?, ?, ?, 1)").bind(tripId, id, addedBy));
    stmts.push(bump(db, tripId));
    await db.batch(stmts);
    return json({ id }, 201);
  }

  // PUT /api/trips/:id/places/:pid {category, note}
  if (parts[2] === "places" && parts[3] && (method === "PUT" || method === "DELETE") && !isOrganizer) {
    const pl = await db.prepare("SELECT added_by FROM places WHERE id = ? AND trip_id = ?").bind(parts[3], tripId).first();
    if (!pl) return bad("Place not found", 404);
    if (!me || pl.added_by !== me) return bad("Only the organizer or the person who added this place can change it", 403);
  }
  if (parts[2] === "places" && parts[3] && method === "PUT") {
    const sets = [], vals = [];
    if ("category" in body && CATEGORIES.has(body.category)) { sets.push("category = ?"); vals.push(body.category); }
    if ("note" in body) { sets.push("note = ?"); vals.push(text(body.note, 300) || null); }
    if (!sets.length) return bad("Nothing to change");
    await db.batch([
      db.prepare(`UPDATE places SET ${sets.join(", ")} WHERE id = ? AND trip_id = ?`).bind(...vals, parts[3], tripId),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // DELETE /api/trips/:id/places/:pid
  if (parts[2] === "places" && parts[3] && method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM places WHERE id = ? AND trip_id = ?").bind(parts[3], tripId),
      db.prepare("DELETE FROM votes WHERE place_id = ? AND trip_id = ?").bind(parts[3], tripId),
      db.prepare("DELETE FROM visits WHERE place_id = ? AND trip_id = ?").bind(parts[3], tripId),
      ...extrasDeletePlace(db, tripId, parts[3]),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/visits {placeId} -> "I've been here": prints my ticket for that place
  // DELETE /api/trips/:id/visits/:placeId -> take my visit back
  if (parts[2] === "visits" && (method === "POST" || (method === "DELETE" && parts[3]))) {
    const placeId = method === "POST" ? text(body.placeId, 40) : text(decodeURIComponent(parts[3]), 40);
    const who = me || text(body.name, 40);
    if (!who) return bad("Join the trip first");
    const pl = await db.prepare("SELECT id FROM places WHERE id = ? AND trip_id = ?").bind(placeId, tripId).first();
    if (!pl) return bad("Place not found", 404);
    if (method === "POST") {
      await db.batch([db.prepare("INSERT OR IGNORE INTO visits (trip_id, place_id, member, visited_at) VALUES (?, ?, ?, ?)").bind(tripId, placeId, who, now), bump(db, tripId)]);
      return json({ ok: true }, 201);
    }
    await db.batch([db.prepare("DELETE FROM visits WHERE trip_id = ? AND place_id = ? AND member = ?").bind(tripId, placeId, who), bump(db, tripId)]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/votes {placeId, voter, value: 1 | -1 | 0}
  if (parts[2] === "votes" && method === "POST") {
    const voter = me || text(body.voter, 40);
    const placeId = text(body.placeId, 20);
    const value = Number(body.value);
    if (!voter || !placeId || ![1, -1, 0].includes(value)) return bad("A vote needs a name, a place and yes or no");
    const place = await db.prepare("SELECT 1 FROM places WHERE id = ? AND trip_id = ?").bind(placeId, tripId).first();
    if (!place) return bad("Place not found", 404);
    const stmt = value === 0
      ? db.prepare("DELETE FROM votes WHERE place_id = ? AND voter = ?").bind(placeId, voter)
      : db.prepare("INSERT OR REPLACE INTO votes (trip_id, place_id, voter, value) VALUES (?, ?, ?, ?)").bind(tripId, placeId, voter, value);
    await db.batch([stmt, bump(db, tripId)]);
    return json({ ok: true });
  }

  // POST /api/trips/:id/expenses -> add an expense or a settle-up payment
  if (parts[2] === "expenses" && parts.length === 3 && method === "POST") {
    const e = cleanExpense(body);
    if (e.error) return bad(e.error);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE trip_id = ?").bind(tripId).first();
    if (count.n >= 3000) return bad("This trip already has 3000 expenses", 409);
    const id = randomId(10);
    await db.batch([
      db.prepare(`INSERT INTO expenses (id, trip_id, kind, description, amount, paid_by, split_json, category, spent_on, created_by, created_at,
                    orig_amount, orig_currency, fx_rate, split_mode, meta_json)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, tripId, e.kind, e.description, e.amount, e.paidBy, JSON.stringify(e.split), e.category, e.spentOn, me || text(body.by, 40) || null, now,
          e.origAmount, e.origCurrency, e.fxRate, e.splitMode, e.meta),
      bump(db, tripId),
    ]);
    return json({ id }, 201);
  }

  if (parts[2] === "expenses" && parts[3] && (method === "PUT" || method === "DELETE") && !canMoney) {
    // (also covers PUT/DELETE of /expenses/:eid/receipt)
    const ex = await db.prepare("SELECT created_by FROM expenses WHERE id = ? AND trip_id = ?").bind(parts[3], tripId).first();
    if (!ex) return bad("Expense not found", 404);
    if (!me || ex.created_by !== me) return bad("Only the organizers, the money keeper or the person who added this can change it", 403);
  }

  // Receipt photo: GET to view (any member), PUT to upload (organizer or whoever added it), DELETE to remove.
  if (parts[2] === "expenses" && parts[3] && parts[4] === "receipt") {
    const ex = await db.prepare("SELECT id FROM expenses WHERE id = ? AND trip_id = ?").bind(parts[3], tripId).first();
    if (!ex) return bad("Expense not found", 404);
    if (method === "GET") {
      const r = await db.prepare("SELECT mime, data FROM receipts WHERE expense_id = ? AND trip_id = ?").bind(parts[3], tripId).first();
      if (!r) return bad("No receipt", 404);
      return new Response(r.data instanceof ArrayBuffer ? r.data : new Uint8Array(r.data), {
        headers: { "content-type": r.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'", "content-disposition": "inline" },
      });
    }
    if (method === "PUT") {
      const mime = (request.headers.get("content-type") || "").split(";")[0].trim();
      if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return bad("Receipts must be a JPG, PNG or WebP photo");
      const len = Number(request.headers.get("content-length") || 0);
      if (len > 900_000) return bad("That photo is too big (max 900 KB)", 413);
      const ab = await request.arrayBuffer();
      const buf = new Uint8Array(ab);
      if (!buf.length || buf.length > 900_000) return bad("That photo is too big (max 900 KB)", 413);
      // Check the file really is the image type it claims to be (magic bytes).
      const isJpg = buf[0] === 0xff && buf[1] === 0xd8, isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45;
      if (!((mime === "image/jpeg" && isJpg) || (mime === "image/png" && isPng) || (mime === "image/webp" && isWebp))) return bad("That file isn't a photo");
      const count = await db.prepare("SELECT COUNT(*) AS n FROM receipts WHERE trip_id = ?").bind(tripId).first();
      const had = await db.prepare("SELECT 1 FROM receipts WHERE expense_id = ?").bind(parts[3]).first();
      if (!had && count.n >= 300) return bad("This trip already has 300 receipts", 409);
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO receipts (expense_id, trip_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)").bind(parts[3], tripId, mime, ab, now),
        db.prepare("UPDATE expenses SET has_receipt = 1 WHERE id = ? AND trip_id = ?").bind(parts[3], tripId),
        bump(db, tripId),
      ]);
      return json({ ok: true });
    }
    if (method === "DELETE") {
      await db.batch([
        db.prepare("DELETE FROM receipts WHERE expense_id = ? AND trip_id = ?").bind(parts[3], tripId),
        db.prepare("UPDATE expenses SET has_receipt = NULL WHERE id = ? AND trip_id = ?").bind(parts[3], tripId),
        bump(db, tripId),
      ]);
      return json({ ok: true });
    }
    return bad("Not found", 404);
  }

  // PUT /api/trips/:id/expenses/:eid -> edit
  if (parts[2] === "expenses" && parts[3] && method === "PUT") {
    const e = cleanExpense(body);
    if (e.error) return bad(e.error);
    const r = await db.prepare(`UPDATE expenses SET kind = ?, description = ?, amount = ?, paid_by = ?, split_json = ?, category = ?, spent_on = ?, updated_at = ?,
                                  orig_amount = ?, orig_currency = ?, fx_rate = ?, split_mode = ?, meta_json = ?
                                WHERE id = ? AND trip_id = ?`)
      .bind(e.kind, e.description, e.amount, e.paidBy, JSON.stringify(e.split), e.category, e.spentOn, now,
        e.origAmount, e.origCurrency, e.fxRate, e.splitMode, e.meta, parts[3], tripId).run();
    if (!r.meta?.changes) return bad("Expense not found", 404);
    await bump(db, tripId).run();
    return json({ ok: true });
  }

  // DELETE /api/trips/:id/expenses/:eid
  if (parts[2] === "expenses" && parts[3] && method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM expenses WHERE id = ? AND trip_id = ?").bind(parts[3], tripId),
      db.prepare("DELETE FROM receipts WHERE expense_id = ? AND trip_id = ?").bind(parts[3], tripId),
      bump(db, tripId),
    ]);
    return json({ ok: true });
  }

  // PUT /api/trips/:id/plan
  if (parts[2] === "plan" && method === "PUT") {
    if (!isOrganizer) return organizerOnly();
    const trip = await db.prepare("SELECT days FROM trips WHERE id = ?").bind(tripId).first();
    const plan = body.plan === null ? null : cleanPlan(body.plan, trip.days);
    if (body.plan !== null && !plan) return bad("Plan is not valid");
    if (plan && me) plan.builtBy = me;
    await db.prepare("UPDATE trips SET plan_json = ?, version = version + 1 WHERE id = ?")
      .bind(plan ? JSON.stringify(plan) : null, tripId).run();
    return json({ ok: true });
  }

  return bad("Not found", 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (err) {
        console.error(err);
        ctx?.waitUntil(logError(env, { kind: "server", message: err?.message || String(err), source: serverWhere(request.method, url.pathname), page: "api" }).catch(() => {}));
        return bad("Something went wrong on the server", 500);
      }
    }
    if (url.pathname === "/robots.txt") return robots(url);
    if (url.pathname === "/sitemap.xml") { await ensureSchema(env.DB).catch(() => {}); return sitemap(env, url); }
    if (url.pathname === "/gallery" || url.pathname === "/gallery/") {
      try { await ensureSchema(env.DB); return await serveGallery(env, request, url); } catch (err) { console.error(err); return env.ASSETS.fetch(request); }
    }
    // /t/<trip> (invite link, opens the app) and /v/<link> (view-only page), with the trip's link preview
    if (/^\/(t|v)\/[a-z0-9]+\/?$/.test(url.pathname)) {
      try { return await servePage(env, request, url, { ensureSchema, allowed }); }
      catch (err) { console.error(err); return env.ASSETS.fetch(new Request(new URL(url.pathname.startsWith("/v/") ? "/view" : "/", url), { headers: request.headers })); }
    }
    return env.ASSETS.fetch(request);
  },
  // Every 5 minutes (see "triggers" in wrangler.jsonc): send due reminders and the morning note
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env).catch((e) => console.error("scheduled", e)));
    ctx.waitUntil(pruneErrors(env.DB));
  },
};
