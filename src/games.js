// Group games for a trip. The rules live in public/js/gamecore.js (shared with the demo and tests);
// this file stores each game as one row and makes sure people only see what they may.
// Tables are only ever added, never changed.
import { create, act, view, board, SHARED } from "../public/js/gamecore.js";

export const GAMES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS games (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, kind TEXT NOT NULL, state_json TEXT NOT NULL,
     status TEXT NOT NULL, points_json TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS games_trip ON games(trip_id, updated_at)`,
];
export const gamesDeleteTrip = (db, tripId) => [db.prepare("DELETE FROM games WHERE trip_id = ?").bind(tripId)];

const rid = (n = 10) => { const a = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of b) s += a[x % 32]; return s; };
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const NOTIFY = { likely: "asks Who's most likely to…", truths: "started Two truths and a lie", bill: "started Guess the bill", awards: "started the trip awards", mafia: "started a game of Mafia. Join in!" };
const rowToGame = (r) => ({ id: r.id, kind: r.kind, status: r.status, by: r.created_by, created_at: r.created_at, updated_at: r.updated_at, state: JSON.parse(r.state_json), points: JSON.parse(r.points_json) });

// Score board for the whole trip, for Trip Wrapped and the Games page
export async function tripBoard(db, tripId) {
  const rows = (await db.prepare("SELECT status, points_json FROM games WHERE trip_id = ? AND status = 'done'").bind(tripId).all()).results;
  return board(rows.map((r) => ({ status: r.status, points: JSON.parse(r.points_json) })));
}

// /api/trips/:id/games[/:gid]
export async function handleGames(c) {
  const { db, parts, method, body, tripId, me, isOrganizer, json, bad, notify } = c;
  if (parts[2] !== "games") return null;
  const members = (await db.prepare("SELECT name FROM members WHERE trip_id = ?").bind(tripId).all()).results.map((r) => r.name);
  const ctx = { members, isOrganizer, rand };
  const gid = parts[3] && /^[a-z0-9]{6,14}$/.test(parts[3]) ? parts[3] : null;

  if (method === "GET" && !gid) {
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const rows = (await db.prepare("SELECT * FROM games WHERE trip_id = ? AND (status = 'open' OR updated_at > ?) ORDER BY updated_at DESC LIMIT 40").bind(tripId, since).all()).results;
    return json({ games: rows.map((r) => view(rowToGame(r), me)), board: await tripBoard(db, tripId), me });
  }
  if (!me) return bad("Join the trip first");
  const now = new Date().toISOString();

  if (method === "POST" && !gid) {
    const kind = String(body.kind || "");
    if (![...SHARED, "score"].includes(kind)) return bad("Unknown game");
    const open = await db.prepare("SELECT COUNT(*) AS n FROM games WHERE trip_id = ? AND status = 'open'").bind(tripId).first();
    if ((open?.n || 0) >= 15) return bad("Finish some games first (15 open at most)");
    const recent = await db.prepare("SELECT COUNT(*) AS n FROM games WHERE trip_id = ? AND created_by = ? AND created_at > ?").bind(tripId, me, new Date(Date.now() - 3600000).toISOString()).first();
    if ((recent?.n || 0) >= 60) return bad("That's a lot of games! Try again in a bit", 429);
    const g = create(kind, body, me, ctx);
    if (g.error) return bad(g.error);
    const id = rid(12);
    await db.prepare("INSERT INTO games (id, trip_id, kind, state_json, status, points_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, tripId, kind, JSON.stringify(g.state), g.status, JSON.stringify(g.points || {}), me, now, now).run();
    if (NOTIFY[kind] && notify) await notify(`${me} ${NOTIFY[kind]}`).catch(() => {});
    return json({ id, game: view({ ...g, id, by: me, created_at: now, updated_at: now }, me) }, 201);
  }
  if (!gid) return bad("Not found", 404);

  // A move. Two people can move at the same moment, so write only if nobody changed it in between.
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await db.prepare("SELECT * FROM games WHERE id = ? AND trip_id = ?").bind(gid, tripId).first();
    if (!row) return bad("That game is gone", 404);
    const game = rowToGame(row);
    if (method === "DELETE") {
      if (game.by !== me && !isOrganizer) return bad("Only whoever started it or an organizer can remove it", 403);
      await db.prepare("DELETE FROM games WHERE id = ?").bind(gid).run();
      return json({ ok: true });
    }
    if (method !== "POST") return bad("Not found", 404);
    const next = act(game, me, body, ctx);
    if (next.error) return bad(next.error);
    const stamp = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString();
    const res = await db.prepare("UPDATE games SET state_json = ?, status = ?, points_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?")
      .bind(JSON.stringify(next.state), next.status, JSON.stringify(next.points || {}), stamp, gid, row.updated_at).run();
    if (res.meta?.changes) return json({ game: view({ ...next, id: gid, updated_at: stamp }, me) });
  }
  return bad("Lots happening at once. Try again", 409);
}
