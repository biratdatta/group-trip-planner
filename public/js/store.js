// Two stores with the same methods:
//  - RemoteStore talks to the Cloudflare Worker, so the whole group shares one trip.
//  - DemoStore keeps everything in this browser, for trying the app before it is live.
import { SAMPLE_TRIP } from "./sample.js";

async function call(method, path, body) {
  const r = await fetch(`/api/${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "me" && !path.startsWith("auth/")) window.dispatchEvent(new Event("gtp-signed-out"));
  if (!r.ok) { const e = new Error(data.error || `Request failed (${r.status})`); e.status = r.status; throw e; }
  return data;
}

export class RemoteStore {
  constructor(health) { this.demo = false; this.google = !!health?.google; this.auth = health?.auth || null; }
  // Google sign-in (only when the server has a Client ID set)
  me() { return call("GET", "me").then((d) => d.user).catch((e) => { if (e.status === 401) return null; throw e; }); }
  signIn(credential) { return call("POST", "auth/google", { credential }).then((d) => d.user); }
  signOut() { return call("POST", "auth/logout", {}); }
  createTrip(t) { return call("POST", "trips", t); }
  getTrip(id) { return call("GET", `trips/${id}`); }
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
    save(db);
    return { id };
  }
  async getTrip(id) {
    const t = load().trips[id];
    if (!t) throw new Error("Trip not found");
    const out = structuredClone(t);
    out.trip.canDelete = true;
    out.trip.isOrganizer = true;
    out.trip.isOwner = true;
    out.trip.myRole = "owner";
    out.visits ||= [];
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
