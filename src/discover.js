// Ideas from other trips and the public trip gallery.
// Ideas: places other groups added near your destination, counted across trips with no names, dates
// or trip details shown. A place only shows when at least 2 other groups picked it, or it's in a trip
// its organizer listed in the gallery. Only places found through map search count (never custom pins
// or stays), and test trips are left out.
// Gallery: a trip shows only after its organizer lists it. Listing turns on the view-only page,
// which never shows people, money or the invite link. Turning the view-only page off unlists it.
export const DISCOVER_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gallery (trip_id TEXT PRIMARY KEY, blurb TEXT, listed_at TEXT NOT NULL)`,
];
export const discoverDeleteTrip = (db, tripId) => [db.prepare("DELETE FROM gallery WHERE trip_id = ?").bind(tripId)];

const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const key = (p) => (p.source_id && /^[NWR]?[a-zA-Z]*\d+$/.test(p.source_id) ? "s:" + p.source_id : `n:${p.name.toLowerCase().replace(/\W+/g, "")}:${p.lat.toFixed(3)}:${p.lon.toFixed(3)}`);

// GET /api/trips/:id/ideas
export async function tripIdeas(db, tripId) {
  const t = await db.prepare("SELECT center_lat, center_lon, bbox FROM trips WHERE id = ?").bind(tripId).first();
  if (!t) return null;
  let box = null;
  try { const b = t.bbox ? JSON.parse(t.bbox) : null; if (b && (b[2] - b[0]) * (b[3] - b[1]) < 4) box = [b[0] - 0.05, b[1] - 0.05, b[2] + 0.05, b[3] + 0.05]; } catch {}
  if (!box && t.center_lat != null) box = [t.center_lon - 0.35, t.center_lat - 0.35, t.center_lon + 0.35, t.center_lat + 0.35];
  if (!box) return { ideas: [] };
  const rows = (await db.prepare(`SELECT p.id, p.trip_id, p.name, p.category, p.lat, p.lon, p.address, p.source_id,
      (SELECT COUNT(*) FROM votes v WHERE v.place_id = p.id AND v.trip_id = p.trip_id AND v.value = 1) AS yes,
      (SELECT COUNT(*) FROM votes v WHERE v.place_id = p.id AND v.trip_id = p.trip_id AND v.value = -1) AS no,
      (SELECT SUM(stars) FROM place_ratings r WHERE r.place_id = p.id AND r.trip_id = p.trip_id) AS stars,
      (SELECT COUNT(*) FROM place_ratings r WHERE r.place_id = p.id AND r.trip_id = p.trip_id) AS rated,
      EXISTS (SELECT 1 FROM gallery g WHERE g.trip_id = p.trip_id) AS pub
    FROM places p
    WHERE p.trip_id != ? AND p.lon BETWEEN ? AND ? AND p.lat BETWEEN ? AND ?
      AND p.category IS NOT 'stay' AND p.source_id IS NOT NULL AND p.source_id NOT LIKE 'test-%' AND p.source_id NOT LIKE 'demo-%'
      AND p.trip_id NOT IN (SELECT trip_id FROM sample_trips)
    LIMIT 4000`).bind(tripId, box[0], box[2], box[1], box[3]).all()).results;
  const mine = (await db.prepare("SELECT name, source_id FROM places WHERE trip_id = ?").bind(tripId).all()).results;
  const have = new Set(mine.flatMap((p) => [p.source_id ? "s:" + p.source_id : null, "x:" + p.name.toLowerCase().replace(/\W+/g, "")]).filter(Boolean));
  const groups = new Map();
  for (const r of rows) {
    const k = key(r);
    const g = groups.get(k) || { name: r.name, category: r.category, lat: r.lat, lon: r.lon, address: r.address, sourceId: r.source_id, trips: new Set(), yes: 0, no: 0, stars: 0, rated: 0, pub: false };
    g.trips.add(r.trip_id); g.yes += r.yes; g.no += r.no; g.stars += r.stars || 0; g.rated += r.rated; g.pub ||= !!r.pub;
    groups.set(k, g);
  }
  const ideas = [...groups.values()]
    .filter((g) => (g.trips.size >= 2 || g.pub) && !have.has("s:" + g.sourceId) && !have.has("x:" + g.name.toLowerCase().replace(/\W+/g, "")) && g.yes >= g.no)
    .map((g) => ({ name: g.name, category: g.category, lat: g.lat, lon: g.lon, address: g.address, sourceId: g.sourceId, groups: g.trips.size, yes: g.yes, rating: g.rated ? Math.round((g.stars / g.rated) * 10) / 10 : null, ratings: g.rated }))
    .sort((a, b) => b.groups - a.groups || (b.rating || 0) - (a.rating || 0) || b.yes - a.yes)
    .slice(0, 20);
  return { ideas };
}

// GET /api/gallery?q=goa -> listed trips, newest first
export async function galleryList(db, q) {
  const like = q ? `%${clean(q, 60).toLowerCase()}%` : null;
  const rows = (await db.prepare(`SELECT t.share_token AS token, t.name, t.destination, t.days, t.plan_json IS NOT NULL AS planned, g.blurb, g.listed_at,
      (SELECT COUNT(*) FROM places p WHERE p.trip_id = t.id AND p.category IS NOT 'stay') AS places,
      (SELECT hash FROM og_images o WHERE o.trip_id = t.id) AS og
    FROM gallery g JOIN trips t ON t.id = g.trip_id
    WHERE t.share_token IS NOT NULL ${like ? "AND (lower(t.destination) LIKE ? OR lower(t.name) LIKE ?)" : ""}
    ORDER BY g.listed_at DESC LIMIT 60`).bind(...(like ? [like, like] : [])).all()).results;
  return { trips: rows.map((r) => ({ ...r, planned: !!r.planned })) };
}

// PUT /api/trips/:id/gallery {on, blurb} (organizers). Returns the view-only token when listed.
export async function setGallery(db, tripId, on, blurb, setPublic) {
  if (!on) { await db.prepare("DELETE FROM gallery WHERE trip_id = ?").bind(tripId).run(); return { listed: false }; }
  const test = await db.prepare("SELECT 1 FROM sample_trips WHERE trip_id = ?").bind(tripId).first().catch(() => null);
  if (test) return { error: "Test trips can't go in the gallery." };
  const places = await db.prepare("SELECT COUNT(*) AS n FROM places WHERE trip_id = ? AND category IS NOT 'stay'").bind(tripId).first();
  if ((places?.n || 0) < 3) return { error: "Add at least 3 places before listing the trip." };
  const token = await setPublic(db, tripId, true);
  await db.prepare("INSERT INTO gallery (trip_id, blurb, listed_at) VALUES (?, ?, ?) ON CONFLICT(trip_id) DO UPDATE SET blurb = excluded.blurb")
    .bind(tripId, clean(blurb, 200) || null, new Date().toISOString()).run();
  return { listed: true, token };
}
