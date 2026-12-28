// Two stores with the same methods:
//  - RemoteStore talks to the Cloudflare Worker, so the whole group shares one trip.
//  - DemoStore keeps everything in this browser, for trying the app before it is live.
import { SAMPLE_TRIP } from "./sample.js";
import * as GC from "./gamecore.js";

const offlineError = () => Object.assign(new Error("You're offline. Try again when you have signal."), { offline: true });
async function call(method, path, body) {
  if (method !== "GET" && typeof navigator !== "undefined" && navigator.onLine === false) throw offlineError();
  let r;
  try {
    r = await fetch(`/api/${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw offlineError(); } // no signal, or the connection dropped
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "me" && !path.startsWith("auth/")) window.dispatchEvent(new Event("gtp-signed-out"));
  if (!r.ok) { const e = new Error(data.error || `Request failed (${r.status})`); e.status = r.status; throw e; }
  return data;
}

// ---- Changes made without signal ------------------------------------------------------------
// They're kept on this phone, shown right away, and sent in order once there's signal again.
// New things made offline get a temporary id that's swapped for the real one when sent.
const QKEY = "gtp-queue-v1";
const QUEUEABLE = ["vote", "addPlace", "updatePlace", "deletePlace", "addExpense", "updateExpense", "deleteExpense", "addPacking", "updatePacking", "deletePacking",
  "votePoll", "addComment", "deleteComment", "addNote", "updateNote", "deleteNote", "addReminder", "deleteReminder", "visit", "unvisit", "setRating",
  "addFeedback", "deleteFeedback", "setAttendance", "savePlan", "setMyUpi"];
export const QUEUE_LABEL = { vote: "vote", addPlace: "place added", updatePlace: "place changed", deletePlace: "place removed", addExpense: "expense", updateExpense: "expense change",
  deleteExpense: "expense removed", addPacking: "packing item", updatePacking: "packing change", deletePacking: "packing item removed", votePoll: "poll vote", addComment: "note on a place",
  deleteComment: "note removed", addNote: "trip note", updateNote: "trip note change", deleteNote: "trip note removed", addReminder: "reminder", deleteReminder: "reminder removed",
  visit: "ticket", unvisit: "ticket removed", setRating: "rating", addFeedback: "reaction", deleteFeedback: "reaction removed", setAttendance: "who's coming", savePlan: "plan change", setMyUpi: "UPI ID" };
const loadQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch { return []; } };
const saveQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} };
export const pendingCount = (tripId) => loadQ().filter((x) => !tripId || x.tripId === tripId).length;
function saveSnap(id, d) { try { localStorage.setItem("gtp-snap-" + id, JSON.stringify(d)); } catch { try { localStorage.removeItem("gtp-snap-" + id); } catch {} } }
function loadSnap(id) { try { const raw = localStorage.getItem("gtp-snap-" + id); return raw ? JSON.parse(raw) : null; } catch { return null; } }
const ID_LISTS = ["places", "expenses", "packing", "polls", "comments", "notes", "reminders", "feedback"];
const allIds = (d) => new Set(ID_LISTS.flatMap((k) => (d[k] || []).map((x) => x.id)));
function renameId(d, from, to) {
  for (const k of ID_LISTS) for (const x of d[k] || []) if (x.id === from) x.id = to;
  for (const v of d.votes || []) if (v.place_id === from) v.place_id = to;
}

export class RemoteStore {
  constructor(health) { this.demo = false; this.google = !!health?.google; this.auth = health?.auth || null; }
  // Google sign-in (only when the server has a Client ID set)
  me() { return call("GET", "me").then((d) => d.user).catch((e) => { if (e.status === 401) return null; throw e; }); }
  signIn(credential) { return call("POST", "auth/google", { credential }).then((d) => d.user); }
  signOut() { return call("POST", "auth/logout", {}); }
  createTrip(t) { return call("POST", "trips", t); }
  // The trip as the server last sent it, with any changes still waiting to be sent laid on top
  async getTrip(id) {
    let d;
    try { d = await call("GET", `trips/${id}`); saveSnap(id, d); }
    catch (e) { d = e.offline || e.status >= 500 ? loadSnap(id) : null; if (!d) throw e; d.fromSaved = true; }
    return withPending(id, d);
  }
  myTrips() { return call("GET", "trips").then((d) => d.trips); }
  deleteTrip(id) { return call("DELETE", `trips/${id}`); }
  removeMember(id, name) { return call("DELETE", `trips/${id}/members/${encodeURIComponent(name)}`); }
  visit(id, placeId, name) { return call("POST", `trips/${id}/visits`, { placeId, name }); }
  unvisit(id, placeId, name) { return call("DELETE", `trips/${id}/visits/${encodeURIComponent(placeId)}`, { name }); }
  // Trip photos and videos (stored in a Google Drive)
  media(id) { return call("GET", `trips/${id}/media`); }
  startMedia(id, meta) { return call("POST", `trips/${id}/media`, meta); }
  doneMedia(id, mid, fileId) { return call("POST", `trips/${id}/media/${mid}/done`, { fileId }); }
  deleteMedia(id, mid) { return call("DELETE", `trips/${id}/media/${mid}`); }
  setMediaDest(id, dest) { return call("PUT", `trips/${id}/media-dest`, { dest }); }
  disconnectTripDrive(id) { return call("DELETE", `trips/${id}/drive`); }
  disconnectMyDrive() { return call("DELETE", "drive/me"); }
  // Packing list, polls, comments, reminders, live location, phone notifications
  addPacking(id, text, claim) { return call("POST", `trips/${id}/packing`, { text, claim }); }
  updatePacking(id, pid, patch) { return call("PUT", `trips/${id}/packing/${pid}`, patch); }
  deletePacking(id, pid) { return call("DELETE", `trips/${id}/packing/${pid}`); }
  addPoll(id, poll) { return call("POST", `trips/${id}/polls`, poll); }
  listGames(id) { return call("GET", `trips/${id}/games`); }
  newGame(id, setup) { return call("POST", `trips/${id}/games`, setup); }
  gameMove(id, gid, move) { return call("POST", `trips/${id}/games/${gid}`, move); }
  deleteGame(id, gid) { return call("DELETE", `trips/${id}/games/${gid}`); }
  votePoll(id, pid, choice) { return call("POST", `trips/${id}/polls/${pid}/vote`, { choice }); }
  closePoll(id, pid, closed = true) { return call("PUT", `trips/${id}/polls/${pid}`, { closed }); }
  deletePoll(id, pid) { return call("DELETE", `trips/${id}/polls/${pid}`); }
  addComment(id, placeId, text) { return call("POST", `trips/${id}/comments`, { placeId, text }); }
  deleteComment(id, cid) { return call("DELETE", `trips/${id}/comments/${cid}`); }
  addNote(id, text) { return call("POST", `trips/${id}/notes`, { text }); }
  updateNote(id, nid, patch) { return call("PUT", `trips/${id}/notes/${nid}`, patch); }
  deleteNote(id, nid) { return call("DELETE", `trips/${id}/notes/${nid}`); }
  addReminder(id, text, fireAt) { return call("POST", `trips/${id}/reminders`, { text, fireAt }); }
  deleteReminder(id, rid) { return call("DELETE", `trips/${id}/reminders/${rid}`); }
  shareLocation(id, loc) { return call("PUT", `trips/${id}/location`, loc); }
  stopLocation(id) { return call("DELETE", `trips/${id}/location`); }
  locations(id) { return call("GET", `trips/${id}/locations`).then((d) => d.locations); }
  pushKey() { return call("GET", "push/key").then((d) => d.key); }
  pushSubscribe(sub, tz) { return call("POST", "push/subscribe", { ...sub, tz }); }
  pushUnsubscribe(endpoint) { return call("POST", "push/unsubscribe", { endpoint }); }
  pushTest() { return call("POST", "push/test", {}); }
  setPublic(id, on) { return call("PUT", `trips/${id}/public`, { on }).then((d) => d.token); }
  setGallery(id, on, blurb) { return call("PUT", `trips/${id}/gallery`, { on, blurb }); }
  ideas(id) { return call("GET", `trips/${id}/ideas`).then((d) => d.ideas || []); }
  setRating(id, placeId, stars) { return call("PUT", `trips/${id}/ratings/${encodeURIComponent(placeId)}`, { stars }); }
  copyTrip(id, name) { return call("POST", `trips/${id}/copy`, { name }); }
  copyFromPublic(token) { return call("POST", `public/${token}/copy`, {}); }
  adminStats() { return call("GET", "admin"); }
  startDoc(id, meta) { return call("POST", `trips/${id}/docs`, meta); }
  doneDoc(id, did, fileId) { return call("POST", `trips/${id}/docs/${did}/done`, { fileId }); }
  updateDoc(id, did, patch) { return call("PUT", `trips/${id}/docs/${did}`, patch); }
  deleteDoc(id, did) { return call("DELETE", `trips/${id}/docs/${did}`); }
  letBackIn(id, userId) { return call("DELETE", `trips/${id}/removed/${encodeURIComponent(userId)}`); }
  makeOrganizer(id, name) { return call("POST", `trips/${id}/organizer`, { name }); }
  setRole(id, name, role) { return call("POST", `trips/${id}/role`, { name, role }); }
  addFeedback(id, f) { return call("POST", `trips/${id}/feedback`, f); }
  deleteFeedback(id, fid) { return call("DELETE", `trips/${id}/feedback/${fid}`); }
  setAttendance(id, a) { return call("POST", `trips/${id}/attendance`, a); }
  leaveTrip(id, name) { return call("POST", `trips/${id}/leave`, { name }); }
  version(id) { return call("GET", `trips/${id}/version`).then((d) => d.version); }
  updateTrip(id, patch) { return call("PUT", `trips/${id}`, patch); }
  join(id, name) { return call("POST", `trips/${id}/members`, { name }); }
  addPlace(id, place) { return call("POST", `trips/${id}/places`, place); }
  updatePlace(id, pid, patch) { return call("PUT", `trips/${id}/places/${pid}`, patch); }
  deletePlace(id, pid) { return call("DELETE", `trips/${id}/places/${pid}`); }
  vote(id, v) { return call("POST", `trips/${id}/votes`, v); }
  savePlan(id, plan) { return call("PUT", `trips/${id}/plan`, { plan }); }
  addExpense(id, e) { return call("POST", `trips/${id}/expenses`, e); }
  updateExpense(id, eid, e) { return call("PUT", `trips/${id}/expenses/${eid}`, e); }
  deleteExpense(id, eid) { return call("DELETE", `trips/${id}/expenses/${eid}`); }
  receiptUrl(id, e) { return e.has_receipt ? `/api/trips/${id}/expenses/${e.id}/receipt?v=${encodeURIComponent(e.created_at || "")}` : null; }
  async uploadReceipt(id, eid, blob) {
    const r = await fetch(`/api/trips/${id}/expenses/${eid}/receipt`, { method: "PUT", headers: { "content-type": blob.type }, body: blob });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Receipt didn't upload");
  }
  deleteReceipt(id, eid) { return call("DELETE", `trips/${id}/expenses/${eid}/receipt`); }
  setMyUpi(id, upi, name) { return call("PUT", `trips/${id}/me`, { upi, name }); }
  fx(from, to, date) { return call("GET", `fx?from=${from}&to=${to}&date=${date || ""}`); }
}

// Lays waiting changes on top of trip data, using the demo store's on-device logic.
function replayer(data) {
  const r = new DemoStore();
  r._with = (id, fn) => Promise.resolve(fn(data) ?? { ok: true }); // no version bump: the server's version stays the one to compare
  return r;
}
async function withPending(id, d) {
  const q = loadQ().filter((x) => x.tripId === id);
  if (!q.length) return d;
  const out = structuredClone(d), rp = replayer(out);
  for (const it of q) {
    const before = it.localId ? allIds(out) : null;
    try { await rp[it.m](id, ...it.args); } catch {}
    // Something made offline keeps the same temporary id every time it's shown, so later changes can find it
    if (it.localId) { const made = [...allIds(out)].find((x) => !before.has(x)); if (made && made !== it.localId) renameId(out, made, it.localId); }
  }
  out.pending = q.length;
  return out;
}
const ORIG = {};
for (const m of QUEUEABLE) {
  ORIG[m] = RemoteStore.prototype[m];
  RemoteStore.prototype[m] = async function (id, ...args) {
    if (pendingCount(id) && navigator.onLine !== false) await this.flush().catch(() => {}); // older changes go first
    if (!pendingCount(id)) {
      try { return await ORIG[m].call(this, id, ...args); } catch (e) { if (!e.offline) throw e; }
    }
    // Offline: keep it, and work out the temporary id of anything new
    const base = await withPending(id, loadSnap(id) || { trip: {}, places: [], votes: [], members: [] });
    const before = allIds(base);
    try { await replayer(base)[m](id, ...structuredClone(args)); } catch (e) { throw e; }
    const localId = [...allIds(base)].find((x) => !before.has(x)) || null;
    const q = loadQ();
    q.push({ qid: Math.random().toString(36).slice(2), tripId: id, m, args: JSON.parse(JSON.stringify(args)), localId, at: new Date().toISOString() });
    saveQ(q);
    dispatchEvent(new CustomEvent("gtp-queue", { detail: { queued: true, left: pendingCount() } }));
    return { ok: true, queued: true, ...(localId ? { id: localId } : {}) };
  };
}
// Send waiting changes in order. Stops at the first one that can't go yet (still offline, server busy);
// drops ones the server refuses (say, an organizers-only change) and reports them.
RemoteStore.prototype.flush = function () {
  if (this._flushing) return this._flushing;
  this._flushing = (async () => {
    let q = loadQ(); const failed = []; let sent = 0;
    while (q.length) {
      const it = q[0];
      try {
        const res = await ORIG[it.m].call(this, it.tripId, ...it.args);
        if (it.localId && res?.id && res.id !== it.localId) {
          const a = JSON.stringify(it.localId), b = JSON.stringify(res.id);
          q = q.map((x, k) => (k === 0 ? x : JSON.parse(JSON.stringify(x).split(a).join(b))));
        }
        sent++;
      } catch (e) {
        if (e.offline || !e.status || e.status >= 500 || e.status === 429) break; // try again later
        if (!(e.status === 404 && /^(delete|unvisit)/.test(it.m))) failed.push({ what: QUEUE_LABEL[it.m] || it.m, error: e.message });
      }
      q = q.slice(1); saveQ(q);
    }
    if (sent || failed.length) dispatchEvent(new CustomEvent("gtp-queue", { detail: { sent, failed, left: q.length } }));
    return { sent, failed, left: q.length };
  })().finally(() => { this._flushing = null; });
  return this._flushing;
};

// ---- demo store (this browser only) ------------------------------------------------
const KEY = "group-trip-demo-v1";
let memory = null;
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch {}
  return memory || { trips: { [SAMPLE_TRIP.trip.id]: structuredClone(SAMPLE_TRIP) } };
}
function save(db) {
  memory = db;
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {}
}
const rid = (n) => Math.random().toString(36).slice(2, 2 + n).padEnd(n, "x");

export class DemoStore {
  constructor() { this.demo = true; this.google = false; this.auth = null; }
  _with(id, fn) {
    const db = load();
    const t = db.trips[id];
    if (!t) throw new Error("Trip not found");
    const out = fn(t);
    t.trip.version++;
    save(db);
    return Promise.resolve(out ?? { ok: true });
  }
  async createTrip(t) {
    const db = load();
    const id = rid(8);
    db.trips[id] = {
      trip: { id, name: t.name, destination: t.destination, center: t.center || null, bbox: t.bbox || null,
        days: t.days || 3, startDate: t.startDate || null, groupSize: t.groupSize || null, base: null, plan: null, version: 1 },
      places: [], votes: [],
      members: t.creator ? [{ name: t.creator, joined_at: new Date().toISOString() }] : [],
    };
    // "Same gang again": bring the people and roles from another trip
    const from = t.sameGangFrom && db.trips[t.sameGangFrom];
    let gang = null;
    if (from) {
      const more = (from.members || []).filter((m) => m.name !== t.creator).map((m) => ({ name: m.name, joined_at: new Date().toISOString(), role: m.role === "co" || m.role === "money" ? m.role : null, upi: m.upi || null }));
      db.trips[id].members.push(...more); gang = { copied: more.length, from: from.trip.name };
    }
    save(db);
    return { id, ...(gang ? { gang } : {}) };
  }
  async getTrip(id) {
    const t = load().trips[id];
    if (!t) throw new Error("Trip not found");
    const out = structuredClone(t);
    out.trip.canDelete = true;
    out.trip.isOrganizer = true;
    out.trip.isOwner = true;
    out.trip.myRole = "owner";
    out.visits ||= []; out.docs ||= []; out.packing ||= []; out.notes ||= []; out.ratings ||= []; out.polls ||= []; out.comments ||= []; out.reminders ||= [];
    out.members = (out.members || []).map((m) => ({ ...m, role: m.name === out.trip.organizer ? "owner" : m.role || "member", signedIn: true }));
    out.feedback ||= []; out.removed ||= [];
    out.trip.currency ||= "INR";
    out.expenses = (out.expenses || []).slice().sort((a, b) => (b.spent_on || b.created_at).localeCompare(a.spent_on || a.created_at));
    return out;
  }
  async version(id) { return load().trips[id]?.trip.version ?? 0; }
  async myTrips() { return null; } // demo: the list lives in this browser
  async deleteTrip(id) { const db = load(); delete db.trips[id]; save(db); return { ok: true }; }
  visit(id, placeId, name) { return this._with(id, (t) => { t.visits ||= []; if (!t.visits.some((v) => v.place_id === placeId && v.member === name)) t.visits.push({ place_id: placeId, member: name, visited_at: new Date().toISOString() }); }); }
  unvisit(id, placeId, name) { return this._with(id, (t) => { t.visits = (t.visits || []).filter((v) => !(v.place_id === placeId && v.member === name)); }); }
  addPacking(id, text, claim, name) { return this._with(id, (t) => { (t.packing ||= []).push({ id: rid(8), text, claimed_by: claim ? name : null, done: false, added_by: name, created_at: new Date().toISOString() }); }); }
  updatePacking(id, pid, patch, name) { return this._with(id, (t) => { const it = (t.packing || []).find((x) => x.id === pid); if (!it) return; if (patch.claim === true) it.claimed_by = name; if (patch.claim === false) { it.claimed_by = null; it.done = false; } if (typeof patch.done === "boolean") it.done = patch.done; }); }
  deletePacking(id, pid) { return this._with(id, (t) => { t.packing = (t.packing || []).filter((x) => x.id !== pid); }); }
  // Games in the demo: the same rules, with the other people in the trip playing along by themselves.
  _gctx(t, name) { return { members: (t.members || []).map((m) => m.name), isOrganizer: true, rand: Math.random }; }
  _gsave(id, fn) { const db = load(), t = db.trips[id]; if (!t) throw new Error("Trip not found"); t.games ||= []; const out = fn(t); save(db); return out; }
  async listGames(id, name) {
    return this._gsave(id, (t) => {
      const ctx = this._gctx(t, name);
      for (const g of t.games) if (g.status === "open") { const step = demoBotStep(g, name, ctx); if (step) { const n = GC.act(g, step.who, step.move, ctx); if (!n.error) Object.assign(g, n, { updated_at: new Date().toISOString() }); } }
      return { games: t.games.slice(0, 40).map((g) => GC.view(g, name)), board: GC.board(t.games), me: name };
    });
  }
  async newGame(id, setup, name) {
    return this._gsave(id, (t) => {
      const g = GC.create(setup.kind, setup, name, this._gctx(t, name));
      if (g.error) throw new Error(g.error);
      const now = new Date().toISOString();
      Object.assign(g, { id: rid(12), kind: setup.kind, created_at: now, updated_at: now });
      t.games.unshift(g);
      return { id: g.id, game: GC.view(g, name) };
    });
  }
  async gameMove(id, gid, move, name) {
    return this._gsave(id, (t) => {
      const g = t.games.find((x) => x.id === gid); if (!g) throw new Error("That game is gone");
      const n = GC.act(g, name, move, this._gctx(t, name)); if (n.error) throw new Error(n.error);
      Object.assign(g, n, { updated_at: new Date().toISOString() });
      return { game: GC.view(g, name) };
    });
  }
  async deleteGame(id, gid) { return this._gsave(id, (t) => { t.games = t.games.filter((g) => g.id !== gid); return { ok: true }; }); }
  addPoll(id, poll, name) { return this._with(id, (t) => { (t.polls ||= []).unshift({ id: rid(8), question: poll.question, options: poll.options, closes_at: poll.closesAt || null, closed: false, created_by: name, created_at: new Date().toISOString(), votes: [] }); }); }
  votePoll(id, pid, choice, name) { return this._with(id, (t) => { const p = (t.polls || []).find((x) => x.id === pid); if (!p) return; p.votes = p.votes.filter((v) => v.member !== name); if (choice >= 0) p.votes.push({ member: name, choice }); }); }
  closePoll(id, pid, closed = true) { return this._with(id, (t) => { const p = (t.polls || []).find((x) => x.id === pid); if (p) p.closed = closed; }); }
  deletePoll(id, pid) { return this._with(id, (t) => { t.polls = (t.polls || []).filter((x) => x.id !== pid); }); }
  addComment(id, placeId, text, name) { return this._with(id, (t) => { (t.comments ||= []).push({ id: rid(8), place_id: placeId, member: name, text, created_at: new Date().toISOString() }); }); }
  deleteComment(id, cid) { return this._with(id, (t) => { t.comments = (t.comments || []).filter((x) => x.id !== cid); }); }
  addNote(id, text, name) { return this._with(id, (t) => { (t.notes ||= []).unshift({ id: rid(8), member: name, text, pinned: false, created_at: new Date().toISOString() }); }); }
  updateNote(id, nid, patch) { return this._with(id, (t) => { const n = (t.notes || []).find((x) => x.id === nid); if (!n) return; if (typeof patch.text === "string") { n.text = patch.text; n.updated_at = new Date().toISOString(); } if (typeof patch.pinned === "boolean") n.pinned = patch.pinned; t.notes.sort((a, b) => (b.pinned - a.pinned) || b.created_at.localeCompare(a.created_at)); }); }
  deleteNote(id, nid) { return this._with(id, (t) => { t.notes = (t.notes || []).filter((x) => x.id !== nid); }); }
  addReminder(id, text, fireAt, name) { return this._with(id, (t) => { (t.reminders ||= []).push({ id: rid(8), text, fire_at: fireAt, created_by: name, sent: false }); t.reminders.sort((a, b) => a.fire_at.localeCompare(b.fire_at)); }); }
  deleteReminder(id, rid2) { return this._with(id, (t) => { t.reminders = (t.reminders || []).filter((x) => x.id !== rid2); }); }
  async shareLocation(id, loc, name) { this._loc = { member: name, lat: loc.lat, lon: loc.lon, acc: loc.acc, updated_at: new Date().toISOString(), until: loc.minutes ? new Date(Date.now() + loc.minutes * 60000).toISOString() : this._loc?.until }; return { ok: true, until: this._loc.until }; }
  async stopLocation() { this._loc = null; return { ok: true }; }
  async locations() { return this._loc && this._loc.until > new Date().toISOString() ? [this._loc] : []; }
  async startDoc() { throw new Error("Documents are kept in Google Drive, so they work on the live app, not in the demo"); }
  async setPublic() { throw new Error("View-only links work on the live app, not in the demo"); }
  async setGallery() { throw new Error("The gallery works on the live app, not in the demo"); }
  async ideas() { return [{ name: "Calangute Beach", category: "beach", lat: 15.544, lon: 73.755, address: "Calangute, North Goa", sourceId: "demo-calangute-beach", groups: 6, yes: 21, rating: 4.4, ratings: 9 }, { name: "Reis Magos Fort", category: "sight", lat: 15.4965, lon: 73.809, address: "Verem, North Goa", sourceId: "demo-reis-magos-fort", groups: 3, yes: 8, rating: 4.7, ratings: 4 }, { name: "Cafe breakfast, Assagao", category: "food", lat: 15.593, lon: 73.765, address: "Assagao, North Goa", sourceId: "demo-cafe-breakfast-assagao", groups: 2, yes: 6, rating: null, ratings: 0 }]; }
  setRating(id, placeId, stars, name) { return this._with(id, (t) => { t.ratings = (t.ratings || []).filter((r) => !(r.place_id === placeId && r.member === name)); if (stars) t.ratings.push({ place_id: placeId, member: name, stars }); }); }
  async copyTrip() { throw new Error("Copying works on the live app, not in the demo"); }
  async copyFromPublic() { throw new Error("Copying works on the live app, not in the demo"); }
  async media() { return { demo: true, drive: null, items: [] }; }
  removeMember(id, name) { return this._with(id, (t) => { t.members = t.members.filter((m) => m.name !== name); t.votes = t.votes.filter((v) => v.voter !== name); (t.removed ||= []).push({ userId: name, name, at: new Date().toISOString() }); }); }
  letBackIn(id, userId) { return this._with(id, (t) => { t.removed = (t.removed || []).filter((r) => r.userId !== userId); }); }
  makeOrganizer() { return Promise.reject(new Error("Handing over needs the live app with sign-in.")); }
  setRole(id, name, role) { return this._with(id, (t) => { const m = t.members.find((x) => x.name === name); if (m) m.role = role === "member" ? null : role; }); }
  addFeedback(id, { day, kind, text, author }) {
    return this._with(id, (t) => {
      t.feedback ||= [];
      const me = author || "You";
      if (kind !== "comment") {
        const had = t.feedback.find((f) => f.day === day && f.author === me && f.kind !== "comment");
        t.feedback = t.feedback.filter((f) => !(f.day === day && f.author === me && f.kind !== "comment"));
        if (had?.kind === kind) return;
      }
      t.feedback.unshift({ id: rid(10), day, author: me, kind, text: text || null, created_at: new Date().toISOString() });
    });
  }
  deleteFeedback(id, fid) { return this._with(id, (t) => { t.feedback = (t.feedback || []).filter((f) => f.id !== fid); }); }
  setAttendance(id, { day, name, coming }) {
    return this._with(id, (t) => {
      const d = t.trip.plan?.days?.[day]; if (!d) return;
      const set = new Set(d.attendees || t.members.map((m) => m.name));
      coming ? set.add(name) : set.delete(name);
      d.attendees = [...set];
    });
  }
  leaveTrip(id, name) {
    return this._with(id, (t) => { t.members = t.members.filter((m) => m.name !== name); t.votes = t.votes.filter((v) => v.voter !== name); });
  }
  updateTrip(id, patch) { return this._with(id, (t) => { Object.assign(t.trip, patch); }); }
  join(id, name) {
    return this._with(id, (t) => { if (!t.members.some((m) => m.name === name)) t.members.push({ name, joined_at: new Date().toISOString() }); });
  }
  addPlace(id, p) {
    return this._with(id, (t) => {
      const dupe = p.sourceId && t.places.find((x) => x.source_id === p.sourceId);
      if (dupe) return { id: dupe.id, duplicate: true };
      const pid = rid(10);
      t.places.push({ id: pid, name: p.name, category: p.category || "other", lat: p.lat, lon: p.lon, address: p.address || null,
        source_id: p.sourceId || null, note: p.note || null, added_by: p.addedBy || null, created_at: new Date().toISOString() });
      if (p.addedBy) t.votes.push({ place_id: pid, voter: p.addedBy, value: 1 });
      return { id: pid };
    });
  }
  updatePlace(id, pid, patch) { return this._with(id, (t) => { Object.assign(t.places.find((p) => p.id === pid) || {}, patch); }); }
  deletePlace(id, pid) {
    return this._with(id, (t) => { t.places = t.places.filter((p) => p.id !== pid); t.votes = t.votes.filter((v) => v.place_id !== pid); });
  }
  vote(id, { placeId, voter, value }) {
    return this._with(id, (t) => {
      t.votes = t.votes.filter((v) => !(v.place_id === placeId && v.voter === voter));
      if (value) t.votes.push({ place_id: placeId, voter, value });
    });
  }
  savePlan(id, plan) { return this._with(id, (t) => { t.trip.plan = plan; }); }
  _exp(e, by) {
    return { kind: e.kind === "payment" ? "payment" : "expense", description: e.description || "Payment", amount: e.amount, paid_by: e.paidBy,
      split: e.split.filter((x) => x.share > 0), category: e.kind === "payment" ? null : e.category || "other", spent_on: e.spentOn || null, created_by: by || null,
      orig_amount: e.origCurrency ? e.origAmount : null, orig_currency: e.origCurrency || null, fx_rate: e.origCurrency ? e.fxRate : null,
      split_mode: e.splitMode || null, meta: e.meta || null };
  }
  receiptUrl(id, e) { return e.receipt_url || null; }
  async uploadReceipt(id, eid, blob) {
    const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    return this._with(id, (t) => { const x = (t.expenses || []).find((y) => y.id === eid); if (x) { x.receipt_url = url; x.has_receipt = 1; } });
  }
  deleteReceipt(id, eid) { return this._with(id, (t) => { const x = (t.expenses || []).find((y) => y.id === eid); if (x) { delete x.receipt_url; x.has_receipt = null; } }); }
  setMyUpi(id, upi, name) { return this._with(id, (t) => { const m = t.members.find((y) => y.name === name); if (m) m.upi = upi || null; }); }
  async fx() { throw new Error("Exchange rates need the live app. Type the rate yourself."); }
  addExpense(id, e) {
    return this._with(id, (t) => { const eid = rid(10); (t.expenses ||= []).unshift({ id: eid, ...this._exp(e, e.by), created_at: new Date().toISOString() }); return { id: eid }; });
  }
  updateExpense(id, eid, e) {
    return this._with(id, (t) => { const x = (t.expenses || []).find((y) => y.id === eid); if (x) Object.assign(x, this._exp(e, x.created_by), { receipt_url: x.receipt_url, has_receipt: x.has_receipt }); });
  }
  deleteExpense(id, eid) { return this._with(id, (t) => { t.expenses = (t.expenses || []).filter((y) => y.id !== eid); }); }
  reset() { try { localStorage.removeItem(KEY); } catch {} memory = null; }
}

export async function pickStore() {
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch("/api/health", { signal: ctrl.signal });
    if (r.ok) {
      const h = await r.json();
      if (h.ok) return new RemoteStore(h);
    }
  } catch {}
  return new DemoStore();
}

// One move by someone else in the demo trip, so games feel alive when you try them alone.
function demoBotStep(g, me, ctx) {
  const others = ctx.members.filter((m) => m !== me), s = g.state, any = (a) => a[Math.floor(Math.random() * a.length)];
  if (!others.length) return null;
  if (g.kind === "likely") { const w = others.find((m) => !(m in s.votes)); return w && { who: w, move: { type: "vote", target: any(ctx.members) } }; }
  if (g.kind === "truths") { const w = others.find((m) => m !== g.by && !(m in s.votes)); return w && { who: w, move: { type: "vote", choice: Math.floor(Math.random() * 3) } }; }
  if (g.kind === "bill") { const w = others.find((m) => m !== g.by && !(m in s.guesses)); return w && { who: w, move: { type: "guess", amount: 500 + Math.round(Math.random() * 60) * 100 } }; }
  if (g.kind === "awards") { const w = others.find((m) => Object.keys(s.votes[m] || {}).length < s.categories.length); if (!w) return null; const i = s.categories.findIndex((_, k) => !(s.votes[w] || {})[k]); return { who: w, move: { type: "vote", category: i, target: any(ctx.members.filter((m) => m !== w)) } }; }
  if (g.kind === "mafia") {
    if (s.phase === "lobby") { const w = others.find((m) => !s.players.includes(m)); return w && { who: w, move: { type: "join" } }; }
    if (s.phase === "night") {
      const bots = s.alive.filter((p) => p !== me);
      for (const p of bots) {
        const r = s.roles[p], pool = s.alive.filter((x) => x !== p);
        if (r === "mafia" && !s.night.kill && s.alive.some((x) => x === me ? false : true)) { const t = pool.filter((x) => s.roles[x] !== "mafia"); if (t.length) return { who: p, move: { type: "night", target: any(t) } }; }
        if (r === "doctor" && s.night.save === undefined) return { who: p, move: { type: "night", target: any(s.alive) } };
        if (r === "detective" && !s.night.check) return { who: p, move: { type: "night", target: any(pool) } };
      }
    }
    if (s.phase === "day") { const w = s.alive.find((p) => p !== me && !(p in s.votes)); return w && { who: w, move: { type: "vote", target: any(s.alive.filter((x) => x !== w)) } }; }
  }
  return null;
}
