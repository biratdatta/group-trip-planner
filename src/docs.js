// Trip documents: tickets, bookings, ID copies. The files live in a "Documents" folder in the trip's Google Drive.
// Anyone in the trip can add one. A private document is seen only by whoever added it and the organizers.
import { accessToken, ensureFolder, startUpload, fileInfo, trashFile, fetchMedia, fetchThumb } from "./drive.js";

export const DOCS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS trip_docs (
     id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, link_id TEXT NOT NULL, file_id TEXT,
     title TEXT NOT NULL, category TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER,
     uploader TEXT NOT NULL, user_id TEXT, private INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS docs_trip ON trip_docs(trip_id)`,
];
export const DOC_CATS = ["tickets", "stay", "ids", "other"];
const OK_MIME = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif))$/;
const MAX = 25 * 1048576;
const rid = (n = 12) => { const a = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of b) s += a[x % 32]; return s; };
const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const canSee = (d, userId, isOrganizer) => !d.private || isOrganizer || (userId && d.user_id === userId);

// For readTrip: the documents this person may see
export async function readDocs(db, tripId, userId, isOrganizer) {
  const rows = (await db.prepare("SELECT id, title, category, mime, size, uploader, user_id, private, created_at FROM trip_docs WHERE trip_id = ? AND status = 'done' ORDER BY created_at DESC").bind(tripId).all().catch(() => ({ results: [] }))).results;
  return rows.filter((d) => canSee(d, userId, isOrganizer)).map(({ user_id, private: p, ...d }) => ({ ...d, private: !!p, mine: !!userId && user_id === userId }));
}
export const docsDeleteTrip = (db, tripId) => [db.prepare("DELETE FROM trip_docs WHERE trip_id = ?").bind(tripId)];

export async function handleDocs(c) {
  const { env, db, parts, method, body, tripId, me, user, isOrganizer, json, bad, bump, url, request, origin } = c;
  if (parts[2] !== "docs") return null;
  if (!user) return bad("Sign in first", 401);
  if (!me) return bad("Join the trip first");
  const link = await db.prepare("SELECT * FROM drive_links WHERE kind = 'trip' AND trip_id = ?").bind(tripId).first();
  const driveErr = (e) => e.code === "revoked" ? bad("The trip's Google Drive stopped working. An organizer needs to connect it again in Photos.", 409) : (console.warn("docs", e.message), bad("Couldn't reach Google Drive. Try again in a moment.", 502));
  const now = new Date().toISOString();

  // POST /api/trips/:id/docs {name, mime, size, title, category, private} -> an address to upload straight to Drive
  if (!parts[3] && method === "POST") {
    if (!link) return bad("Connect the trip's Google Drive first (in Photos)", 409);
    const mime = clean(body.mime, 80).toLowerCase(), size = Math.round(Number(body.size));
    if (!OK_MIME.test(mime)) return bad("Add a PDF or a photo");
    if (!(size > 0) || size > MAX) return bad("Documents can be up to 25 MB");
    const category = DOC_CATS.includes(body.category) ? body.category : "other";
    const title = clean(body.title, 100) || clean(body.name, 100) || "Document";
    const n = await db.prepare("SELECT COUNT(*) AS n FROM trip_docs WHERE trip_id = ?").bind(tripId).first();
    if ((n?.n || 0) >= 500) return bad("This trip has 500 documents already");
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
      const tr = await db.prepare("SELECT name FROM trips WHERE id = ?").bind(tripId).first();
      const root = await folder("root", "Roamies - " + (tr?.name || "Trip"), null);
      const docs = await folder("docs", "Documents", root);
      const name = (clean(body.name, 120) || title).replace(/[\\/:*?"<>|]/g, "_");
      uploadUrl = await startUpload(token, { name, mime, size, parent: docs, origin, description: `${title} · added by ${me} with Roamies` });
    } catch (e) { return driveErr(e); }
    const id = rid();
    await db.prepare("INSERT INTO trip_docs (id, trip_id, link_id, uploader, user_id, title, category, mime, size, private, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)")
      .bind(id, tripId, link.id, me, user.id, title, category, mime, size, body.private ? 1 : 0, now).run();
    return json({ id, uploadUrl }, 201);
  }

  const d = parts[3] && await db.prepare("SELECT * FROM trip_docs WHERE id = ? AND trip_id = ?").bind(clean(parts[3], 20), tripId).first();
  if (!d || (d.status === "done" && !canSee(d, user.id, isOrganizer))) return bad("Not found", 404);
  const dLink = async () => db.prepare("SELECT * FROM drive_links WHERE id = ?").bind(d.link_id).first();

  // POST /api/trips/:id/docs/:did/done {fileId}
  if (parts[4] === "done" && method === "POST") {
    if (d.user_id !== user.id || d.status !== "pending") return bad("Not yours", 403);
    const l = await dLink(); if (!l) return bad("The trip's Drive isn't connected any more", 409);
    try {
      const info = await fileInfo(await accessToken(env, l), clean(body.fileId, 200));
      if (!info || info.trashed) return bad("The file didn't arrive in Drive");
      await db.batch([db.prepare("UPDATE trip_docs SET file_id = ?, status = 'done', size = ? WHERE id = ?").bind(info.id, Number(info.size) || d.size, d.id), bump(db, tripId)]);
    } catch (e) { return driveErr(e); }
    return json({ ok: true });
  }
  // GET /api/trips/:id/docs/:did/file (?dl=1 to download) and /thumb
  if ((parts[4] === "file" || parts[4] === "thumb") && method === "GET") {
    if (d.status !== "done") return bad("Not found", 404);
    const l = await dLink(); if (!l) return bad("The trip's Drive isn't connected any more", 410);
    let r;
    try {
      const token = await accessToken(env, l);
      r = parts[4] === "thumb" ? await fetchThumb(token, d.file_id, 400) : await fetchMedia(token, d.file_id, request.headers.get("range"));
    } catch (e) { return driveErr(e); }
    if (!r || (!r.ok && r.status !== 206)) return bad("Not available", r ? r.status : 404);
    const ext = d.mime === "application/pdf" ? ".pdf" : "";
    const fname = (d.title.replace(/[\r\n"\\/]/g, "_") + (ext && !d.title.toLowerCase().endsWith(ext) ? ext : "")).slice(0, 120);
    const h = new Headers({ "content-type": parts[4] === "thumb" ? (r.headers.get("content-type") || "image/jpeg") : d.mime, "cache-control": "private, max-age=600", "x-content-type-options": "nosniff",
      "content-disposition": parts[4] === "file" && url.searchParams.get("dl") ? `attachment; filename="${fname.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fname)}` : "inline" });
    // Photos open with nothing else allowed; PDFs need the browser's own viewer, so they get no page rules
    if (d.mime !== "application/pdf" || parts[4] === "thumb") h.set("content-security-policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
    for (const k of ["content-length", "content-range", "accept-ranges"]) if (r.headers.get(k)) h.set(k, r.headers.get(k));
    return new Response(r.body, { status: r.status, headers: h });
  }
  const mayEdit = d.user_id === user.id || isOrganizer;
  // PUT /api/trips/:id/docs/:did {title, category, private}
  if (!parts[4] && method === "PUT") {
    if (!mayEdit) return bad("Only whoever added it or an organizer can change this", 403);
    const title = clean(body.title, 100) || d.title;
    const category = DOC_CATS.includes(body.category) ? body.category : d.category;
    const priv = typeof body.private === "boolean" ? (body.private ? 1 : 0) : d.private;
    await db.batch([db.prepare("UPDATE trip_docs SET title = ?, category = ?, private = ? WHERE id = ?").bind(title, category, priv, d.id), bump(db, tripId)]);
    return json({ ok: true });
  }
  // DELETE /api/trips/:id/docs/:did -> moves the file to the Drive's bin
  if (!parts[4] && method === "DELETE") {
    if (!mayEdit) return bad("Only whoever added it or an organizer can delete this", 403);
    const l = await dLink();
    if (l && d.file_id) { try { await trashFile(await accessToken(env, l), d.file_id); } catch {} }
    await db.batch([db.prepare("DELETE FROM trip_docs WHERE id = ?").bind(d.id), bump(db, tripId)]);
    return json({ ok: true });
  }
  return bad("Not found", 404);
}
