import "./report.js";
import { ti, tiInner } from "./icons.js";
import { looksLikeMapsLink, isShortMapsLink, parseMapsLink, parseOpeningHours, hoursCheck, weekdayOf, DAY_NAMES, hhmm, sunTimes, isSunsetSpot, emergencyFor, parseSplitwise, splitwiseCsv } from "./tools.js";
import { pickStore, pendingCount } from "./store.js";
import { readExif, readVideoMeta, groupMedia } from "./media.js";
import { drawOgCard } from "./ogcard.js";
import { SAMPLE_CATALOG, SAMPLE_TRIP } from "./sample.js";
import {
  CATEGORIES, searchPlaces, routeThrough, travelMatrix, photosNear, ideasNear, ideasInArea,
  googleInfo, googleSearchLink, googleDirectionsLink, weatherAt, distancesFrom, placeAt, openingHoursFor, hospitalsNear,
} from "./providers.js";
import { haversineKm, estimateDrive, tally } from "./planner.js";
import { sceneSvg, placeArt, sceneKey } from "./art.js";
import { DURATION, THEMES, CUSTOM_KINDS, cleanPrefs, dayWindow, travelMinutes, recomputeTimes, dayWarnings, planItineraryMulti, dayEnds, stayForNight, weatherSwaps, itineraryText, toMin, fromMin, fmtDur } from "./itinerary.js";
import { initGames, loadGames, renderGames, syncGamePoll, waitingForMe, challengeCardHtml, wireChallenge, newBill, playTrivia, startGame, openGame, tripPoints, awardWinners, GAMES } from "./games.js";
import { EXPENSE_CATS, splitEqual, balances, settleUp, myShare, toCents, fmtMoney, expensesCsv, splitByWeights, splitByPercent, itemizedSplit, convertSplit, pairwiseDebts, spendingStats, upiLink, UPI_RE } from "./money.js";

const APP = "Roamies";
// The map library (Leaflet) loads after the first screen is up, or right away when a map is opened.
let L = window.L || null, leafletP = null;
function loadLeaflet() {
  if (L) return Promise.resolve(L);
  return (leafletP ||= new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/vendor/leaflet.css";
    const ours = document.querySelector('link[href$="style.css"]');
    ours ? ours.before(css) : document.head.append(css); // our styles keep the last word
    const s = document.createElement("script"); s.src = "/vendor/leaflet.js";
    s.onload = () => { L = window.L; res(L); onLeaflet(); };
    s.onerror = () => { leafletP = null; rej(new Error("The map didn't load. Check your connection.")); };
    document.head.append(s);
  }));
}
function onLeaflet() {
  if (!S.tripId || !S.data) return;
  if (S.tab === "map") { ensureBigMap(); setTimeout(() => { bigMap?.invalidateSize(); drawBigMap(true); }, 30); }
  if (S.page?.type === "place") renderPlacePage(S.page.id, false);
  if (S.page?.type === "day") renderDayPage(S.page.day, false);
}
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY_COLORS = ["#e8772e", "#2f6fe4", "#8e44ad", "#2f9e5b", "#d4a017", "#e84393", "#00939c", "#6d4c41", "#5c6bc0", "#c0392b"];
const AV_COLORS = ["#e8772e", "#2b8a9a", "#8e5bb5", "#2f9e5b", "#c9574a", "#4a6fd1", "#b8862b"];
const I = {
  ticket: ti("ticket"),
  pin: ti("pin"),
  star: ti("star", "c-orange"),
  heartFill: ti("heart-fill", "c-red"),
  heart: ti("heart"),
  cal: ti("calendar"),
  people: ti("users"),
  route: ti("route"),
  review: ti("star-o"),
  spark: ti("sparkles"),
};
const CAT_ICON = {
  all: ti("category"),
};

const S = {
  store: null, data: null, tripId: null, me: null, filter: "all", cat: "all", tab: "home",
  version: 0, poll: null, photos: new Map(), google: new Map(), weather: new Map(), page: null,
  user: null, // the Google account, when sign-in is on
};
const authOn = () => !!S.store?.auth;

// ---- helpers --------------------------------------------------------------------------
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const memMe = {};
const getMe = (id) => ls.get(`gtp-me-${id}`, null) || memMe[id] || ls.get("gtp-me", null);
const setMe = (id, n) => { memMe[id] = n; ls.set(`gtp-me-${id}`, n); ls.set("gtp-me", n); };
function toast(msg, ms = 2600) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
const fmtMin = (m) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
const fmtKm = (k) => (k < 10 ? k.toFixed(1) : Math.round(k)) + " km";
const hashStr = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 3);
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const picOf = (n) => S.data?.members?.find((m) => m.name === n)?.picture || null;
const avatar = (n, cls = "", pic = picOf(n)) => pic
  ? `<img class="avatar ${cls}" src="${esc(pic)}" alt="" referrerpolicy="no-referrer">`
  : `<span class="avatar ${cls}" style="background:${AV_COLORS[hashStr(n) % AV_COLORS.length]}">${esc(initials(n))}</span>`;
function dayDate(i, opts = { weekday: "short", day: "numeric", month: "short" }) {
  const sd = S.data?.trip.startDate;
  if (!sd) return "";
  const [y, m, d] = sd.split("-").map(Number);
  return new Date(y, m - 1, d + i).toLocaleDateString(undefined, opts);
}
function tripDates() {
  const t = S.data.trip;
  if (!t.startDate) return `${t.days} day${t.days > 1 ? "s" : ""}`;
  const o = { day: "numeric", month: "short" };
  return t.days > 1 ? `${dayDate(0, o)} – ${dayDate(t.days - 1, o)}` : dayDate(0, o);
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { console.warn(e); toast(e.message || "Something went wrong"); } finally { if (btn) btn.disabled = false; }
}
const myVote = (pid) => S.data.votes.find((v) => v.place_id === pid && v.voter === S.me)?.value || 0;
const placeById = (id) => S.data.places.find((p) => p.id === id);
const art = (p) => `<div class="art">${placeArt(p)}</div>`;
function planDayOf(pid) {
  const plan = S.data.trip.plan;
  if (!plan) return null;
  const i = plan.days.findIndex((d) => d.stops.includes(pid));
  return i < 0 ? null : i;
}
const statusWord = (s) => (s === "in" ? "In" : s === "out" ? "Out" : "Undecided");
function placeDesc(p) {
  const kind = CATEGORIES[p.category] || "Place";
  return `${kind}${p.added_by ? `, added by ${p.added_by}` : ""}.`;
}

// ---- dialogs ----------------------------------------------------------------------------
let dlgOpener = null;
function dialog(html, wire) {
  if ($("dialog").hidden) dlgOpener = document.activeElement;
  $("dialogBody").innerHTML = html;
  const head = $("dialogBody").querySelector("h1, h2, h3");
  if (head) { head.id ||= "dlgTitle"; $("dialogBody").setAttribute("aria-labelledby", head.id); $("dialogBody").removeAttribute("aria-label"); }
  else { $("dialogBody").removeAttribute("aria-labelledby"); $("dialogBody").setAttribute("aria-label", "Dialog"); }
  $("dialog").hidden = false;
  setTimeout(() => { if (!$("dialogBody").contains(document.activeElement)) { $("dialogBody").setAttribute("tabindex", "-1"); $("dialogBody").focus({ preventScroll: true }); } }, 0);
  const close = () => ($("dialog").hidden = true);
  $("dialog").onclick = (e) => { if (e.target === $("dialog")) close(); };
  wire?.(close);
  return close;
}
// ---- small helpers for the features below ----
const nowIso = () => new Date().toISOString();
function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
const whenText = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const canEditOwn = (by) => (by && by === S.me) || isOrg();
const X_ICON = ti("x");
const XI = {
  bag: ti("luggage"),
  bell: ti("bell"),
  poll: ti("chart-bar"),
  send: ti("send"),
  live: ti("broadcast"),
  check: ti("check"),
};
const dots = (id, attrs = "") => `<button class="round sm xmenu" ${attrs} aria-label="More" data-menu="${esc(id)}">${ti("dots")}</button>`;

// ---- Plan tab: Days | Packing | Reminders ----
S.planPart = "days";
function setPlanPart(part) {
  S.planPart = part;
  $("planSwitch").querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.part === part); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(b.dataset.part === part)); });
  { // bring the chosen tab into view by sliding the strip sideways (never scrolls the page)
    const ps = $("planSwitch"), on = ps.querySelector("button.on");
    if (on) { const l = on.offsetLeft - 12, r = on.offsetLeft + on.offsetWidth + 12 - ps.clientWidth; if (ps.scrollLeft > l) ps.scrollLeft = l; else if (ps.scrollLeft < r) ps.scrollLeft = r; }
  }
  $("planDays").hidden = part !== "days";
  $("planPacking").hidden = part !== "packing";
  $("planReminders").hidden = part !== "reminders";
  $("planDocs").hidden = part !== "docs";
  $("planNotes").hidden = part !== "notes";
  if (part === "notes") renderTripNotes();
  if (part === "packing") renderPacking();
  if (part === "reminders") renderReminders();
  if (part === "docs") renderDocs();
}
function renderPlanParts() {
  const pk = S.data.packing || [], rm = (S.data.reminders || []).filter((r) => !r.sent);
  const unclaimed = pk.filter((x) => !x.claimed_by).length;
  $("planSwitch").innerHTML = `<button role="tab" aria-selected="false" data-part="days">Days</button><button role="tab" aria-selected="false" data-part="packing">Packing${pk.length ? `<i class="pill-n${unclaimed ? " warn" : ""}">${unclaimed || pk.length}</i>` : ""}</button><button role="tab" aria-selected="false" data-part="notes">Notes${(S.data.notes || []).length ? `<i class="pill-n">${S.data.notes.length}</i>` : ""}</button><button role="tab" aria-selected="false" data-part="reminders">Reminders${rm.length ? `<i class="pill-n">${rm.length}</i>` : ""}</button><button role="tab" aria-selected="false" data-part="docs">Docs${(S.data.docs || []).length ? `<i class="pill-n">${S.data.docs.length}</i>` : ""}</button>`;
  setPlanPart(S.planPart);
}

// ---- Packing list ----
S.pkFilter = "all";
const PK_IDEAS = ["Sunscreen", "Power bank", "Speaker", "First aid kit", "Snacks", "Playing cards", "Chargers", "Umbrella", "Towels", "Mosquito spray"];
function renderPacking() {
  const all = S.data.packing || [];
  const list = all.filter((x) => S.pkFilter === "mine" ? x.claimed_by === S.me : S.pkFilter === "nobody" ? !x.claimed_by : true);
  const done = all.filter((x) => x.done).length, nobody = all.filter((x) => !x.claimed_by).length;
  const have = new Set(all.map((x) => x.text.toLowerCase()));
  const ideas = PK_IDEAS.filter((i) => !have.has(i.toLowerCase())).slice(0, 6);
  $("planPacking").innerHTML = `
    <div class="card-soft pk-head">
      <div class="pk-top"><span class="x-ico">${XI.bag}</span><div class="grow"><h2 class="h2">Packing list</h2><p class="hint">Say what you'll bring, so nothing's forgotten and nothing's packed twice.</p></div></div>
      <form id="pkForm" class="pk-form" autocomplete="off">
        <input id="pkText" class="pill-input plain" placeholder="Add something, like a speaker" maxlength="80">
        <button class="btn orange" type="submit">Add</button>
      </form>
      <label class="pk-claim"><input type="checkbox" id="pkMine" checked> I'll bring it</label>
      ${ideas.length ? `<div class="pk-ideas">${ideas.map((i) => `<button class="chip xs" data-idea="${esc(i)}">+ ${esc(i)}</button>`).join("")}</div>` : ""}
    </div>
    ${all.length ? `
    <div class="pk-bar"><div class="pk-progress"><i style="width:${Math.round((done / all.length) * 100)}%"></i></div><span>${done} of ${all.length} packed${nobody ? ` · <b>${nobody} still need someone</b>` : ""}</span></div>
    <div class="seg pk-filter" id="pkFilter"><button data-f="all">All</button><button data-f="mine">Mine</button><button data-f="nobody">Nobody yet</button></div>
    <ul class="pk-list">${list.map(pkRow).join("") || `<li class="pk-empty">${S.pkFilter === "mine" ? "You haven't said you'll bring anything yet." : "Everything has someone bringing it. 🎉"}</li>`}</ul>`
    : `<div class="empty-state slim"><b>Nothing on the list yet</b>Add what the group needs, then everyone picks what they'll bring.</div>`}`;
  $("pkFilter")?.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.f === S.pkFilter));
}
function pkRow(x) {
  const mine = x.claimed_by === S.me;
  return `<li class="pk-row${x.done ? " done" : ""}" data-pk="${esc(x.id)}">
    <button class="pk-check${x.done ? " on" : ""}" data-act="done" aria-label="${x.done ? "Not packed" : "Packed"}" ${x.claimed_by && !mine && !isOrg() ? "disabled" : ""}>${XI.check}</button>
    <div class="grow"><b>${esc(x.text)}</b>${x.claimed_by
      ? `<span class="pk-who">${avatar(x.claimed_by, "xs")}${mine ? "You're bringing it" : `${esc(x.claimed_by)} is bringing it`}</span>`
      : `<button class="pk-take" data-act="claim">Nobody yet · I'll bring it</button>`}</div>
    ${mine || canEditOwn(x.added_by) ? dots(x.id, 'data-kind="pk"') : ""}
  </li>`;
}
function wirePacking() {
  const box = $("planPacking");
  box.addEventListener("submit", async (e) => {
    if (e.target.id !== "pkForm") return;
    e.preventDefault();
    const t = $("pkText").value.trim(); if (!t) return;
    await busy(e.target.querySelector("button"), async () => { await S.store.addPacking(S.tripId, t, $("pkMine").checked, S.me); await reload(); setTimeout(() => $("pkText")?.focus(), 50); });
  });
  box.addEventListener("click", async (e) => {
    const idea = e.target.closest("[data-idea]");
    if (idea) return busy(idea, async () => { await S.store.addPacking(S.tripId, idea.dataset.idea, $("pkMine")?.checked, S.me); await reload(); });
    const f = e.target.closest("[data-f]");
    if (f) { S.pkFilter = f.dataset.f; return renderPacking(); }
    const row = e.target.closest("[data-pk]"); if (!row) return;
    const x = (S.data.packing || []).find((i) => i.id === row.dataset.pk); if (!x) return;
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "claim") return busy(null, async () => { await S.store.updatePacking(S.tripId, x.id, { claim: true }, S.me); await reload(); });
    if (act === "done") return busy(null, async () => { await S.store.updatePacking(S.tripId, x.id, x.claimed_by ? { done: !x.done } : { claim: true, done: true }, S.me); await reload(); });
    if (e.target.closest("[data-menu]")) {
      const opts = [];
      if (x.claimed_by === S.me || (x.claimed_by && isOrg())) opts.push(["drop", x.claimed_by === S.me ? "I can't bring it after all" : `Take it off ${x.claimed_by}`]);
      if (canEditOwn(x.added_by)) opts.push(["del", "Remove from the list", true]);
      const pick = await menuBox(x.text, opts);
      if (pick === "drop") await busy(null, async () => { await S.store.updatePacking(S.tripId, x.id, { claim: false }, S.me); await reload(); });
      if (pick === "del") await busy(null, async () => { await S.store.deletePacking(S.tripId, x.id); await reload(); });
    }
  });
}
// A simple list of choices in the bottom sheet. Resolves with the chosen key, or null.
function menuBox(title, options) {
  return new Promise((resolve) => {
    let done = false;
    const close = dialog(`<h2 class="h2 menu-title">${esc(title)}</h2><div class="menu-list">${options.map(([k, label, danger]) => `<button class="menu-item${danger ? " danger" : ""}" data-k="${esc(k)}">${esc(label)}</button>`).join("")}<button class="menu-item ghost" data-k="">Cancel</button></div>`, (c) => {
      $("dialogBody").querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => { done = true; c(); resolve(b.dataset.k || null); }));
    });
    const obs = new MutationObserver(() => { if ($("dialog").hidden) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe($("dialog"), { attributes: true, attributeFilter: ["hidden"] });
    void close;
  });
}

// ---- Weather strip, "plan from where I am", and one-tap rain swaps ----
const WX_KIND = (c) => (c <= 1 ? "sun" : c <= 3 ? "cloud" : c <= 48 ? "fog" : c <= 67 || (c >= 80 && c <= 82) ? "rain" : c <= 86 ? "snow" : "storm");
const WX_WORD = { sun: "Sunny", cloud: "Cloudy", fog: "Foggy", rain: "Rain", snow: "Snow", storm: "Storms" };
const OUTDOOR_CATS = ["beach", "nature"];
// Outdoors: beaches and nature, plus sights like forts, viewpoints, falls and parks
const isOutdoor = (p) => OUTDOOR_CATS.includes(p.category) || /\b(fort|viewpoint|view point|falls|waterfall|lake|park|garden|hill|trek|island|point|lighthouse|cliff|dam)\b/i.test(p.name);
// Good to move into a rainy slot: indoor sights, shops, other. Never meals or nightlife (they're tied to their time).
const swappableIndoor = (p) => !isOutdoor(p) && ["sight", "shopping", "other"].includes(p.category || "other");
const DAYLIGHT_END = 18 * 60 + 30;
const isoDay = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
function tripDayIso(i) { const [y, m, d] = S.data.trip.startDate.split("-").map(Number); return isoDay(new Date(y, m - 1, d + i)); }
const wxLoc = () => { const t = S.data.trip; return t.base || (t.center && { lat: t.center[0], lon: t.center[1] }) || null; };
const hh12 = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });

// Forecasts, one per area, kept for 30 minutes: the destination, each day's area, and where you are
const fcKey = (loc) => `${loc.lat.toFixed(1)},${loc.lon.toFixed(1)}`;
async function forecastAt(loc) {
  if (!loc || (S.store.demo && !window.WX_TEST)) return null;
  const key = fcKey(loc);
  S.fcm ||= {};
  const c = S.fcm[key];
  if (c && "data" in c && Date.now() - c.at < 30 * 60000) return c.data;
  if (c?.p) return c.p;
  const p = (async () => {
    try {
      const [la, lo] = key.split(",");
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max&hourly=temperature_2m,precipitation_probability,weather_code&forecast_days=16&timezone=auto`);
      if (!r.ok) throw new Error("weather");
      const d = await r.json();
      const data = {
        offset: Number.isFinite(d.utc_offset_seconds) ? d.utc_offset_seconds / 60 : null,
        now: d.current ? { temp: Math.round(d.current.temperature_2m), kind: WX_KIND(d.current.weather_code), time: d.current.time } : null,
        days: (d.daily?.time || []).map((t, i) => ({ date: t, kind: WX_KIND(d.daily.weather_code[i]), max: Math.round(d.daily.temperature_2m_max[i]), min: Math.round(d.daily.temperature_2m_min[i]), rain: d.daily.precipitation_probability_max[i] ?? null,
          sunrise: d.daily.sunrise?.[i]?.slice(11, 16) || null, sunset: d.daily.sunset?.[i]?.slice(11, 16) || null, uv: d.daily.uv_index_max?.[i] ?? null, wind: d.daily.wind_speed_10m_max?.[i] != null ? Math.round(d.daily.wind_speed_10m_max[i]) : null })),
        hours: (d.hourly?.time || []).map((t, i) => ({ date: t.slice(0, 10), h: +t.slice(11, 13), temp: Math.round(d.hourly.temperature_2m[i]), rain: d.hourly.precipitation_probability[i] ?? 0, kind: WX_KIND(d.hourly.weather_code[i]) })),
      };
      S.fcm[key] = { at: Date.now(), data };
      return data;
    } catch { S.fcm[key] = { at: Date.now() - 25 * 60000, data: null }; return null; }
  })();
  S.fcm[key] = { ...(c || {}), p };
  return p;
}
const fcCached = (loc) => (loc ? S.fcm?.[fcKey(loc)]?.data || null : null);
// Older callers: the destination's forecast
async function loadForecast() { const d = await forecastAt(wxLoc()); S.fc = { data: d }; await loadDayForecasts(); return d; }
// Where each trip day is spent: around that day's planned places, else that night's stay, else the destination
function dayArea(di) {
  const t = S.data.trip;
  const d = t.plan?.days?.[di];
  const stops = d ? dayItems(d, di).filter((i) => i.type === "place").map((i) => placeById(i.placeId)).filter((p) => p && p.category !== "stay") : [];
  if (stops.length) {
    const lat = stops.reduce((a, p) => a + p.lat, 0) / stops.length, lon = stops.reduce((a, p) => a + p.lon, 0) / stops.length;
    return { loc: { lat, lon }, label: `around ${stops.slice(0, 2).map((p) => p.name).join(" & ")}${stops.length > 2 ? " and more" : ""}` };
  }
  const st = stayForNight(di, t.base, prefsNow());
  if (st) return { loc: st, label: `near ${st.name}` };
  const l = wxLoc();
  return l ? { loc: l, label: `in ${t.destination.split(",")[0]}` } : null;
}
async function loadDayForecasts() {
  const t = S.data?.trip; if (!t?.startDate) return;
  await Promise.all(Array.from({ length: t.days }, (_, i) => forecastAt(dayArea(i)?.loc)));
}
const onTripDay = () => tripDayIndex() != null;
const hereFc = () => (S.here && onTripDay() ? fcCached(S.here) : null);
// The days the strip shows: the trip's days (each from its own area) if they're in the forecast, else the next few days
function wxDays(fc) {
  const t = S.data.trip;
  if (t.startDate) {
    const today = isoDay(qp.get("today") ? new Date(qp.get("today") + "T12:00:00") : new Date());
    const trip = Array.from({ length: t.days }, (_, i) => ({ i, date: tripDayIso(i) }));
    if (trip[trip.length - 1].date < today) return { mode: "over", list: [] };
    const have = trip.map((x) => { const ar = dayArea(x.i); const dfc = fcCached(ar?.loc) || fc; return { ...x, area: ar?.label || "", fc: dfc, f: dfc?.days.find((d) => d.date === x.date) }; }).filter((x) => x.f && x.date >= today);
    if (have.length) return { mode: "trip", list: have };
    return { mode: "later", list: [], first: trip[0].date };
  }
  return { mode: "next", list: fc.days.slice(0, 5).map((f) => ({ date: f.date, f, fc })) };
}
const dayShort = (iso) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
function renderWxStrip() {
  const box = $("wxStrip"); if (!box) return;
  const fc = fcCached(wxLoc());
  if (!fc) {
    box.innerHTML = "";
    if (!S.wxLoading) { S.wxLoading = true; loadForecast().then((d) => { S.wxLoading = false; if (d && S.tab === "home") { renderWxStrip(); renderRainSwaps(); } }); }
    return;
  }
  const v = wxDays(fc);
  const here = hereFc();
  const now = here?.now || fc.now;
  if (v.mode === "over" || !now) { box.innerHTML = ""; return; }
  const chips = v.list.slice(0, 7).map((x) => `<span class="wx-chip${(x.f.rain ?? 0) >= 60 ? " wet" : ""}" data-wxday="${x.date}">${x.i != null ? `<small>Day ${x.i + 1}</small>` : ""}<small>${esc(dayShort(x.date))}</small>${WX_ICON[x.f.kind] || WX_ICON.sun}<b>${x.f.max}°</b><small>${(x.f.rain ?? 0) >= 30 ? `${x.f.rain}% rain` : `${x.f.min}° low`}</small></span>`).join("");
  box.innerHTML = `<button class="wx-strip" id="wxOpen" aria-label="Weather forecast">
    <span class="wx-now" ${here ? 'data-wxday="here"' : ""}>${WX_ICON[now.kind] || WX_ICON.sun}<span><b>${now.temp}° ${WX_WORD[now.kind]}</b><small>${here ? "where you are" : `in ${esc(S.data.trip.destination.split(",")[0])} now`}</small></span></span>
    ${chips ? `<span class="wx-chips">${chips}</span>` : `<span class="wx-later">${v.mode === "later" ? `Forecast for your trip shows about 2 weeks before ${esc(new Date(v.first + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }))}` : ""}</span>`}
  </button>`;
  $("wxOpen").onclick = (e) => { const c = e.target.closest("[data-wxday]"); openForecast(c ? c.dataset.wxday : null); };
  if (S.here && onTripDay() && !here) forecastAt(S.here).then((d) => d && renderWxStrip());
}
// One weather card: pick a day (or "Here, now" during the trip), see it hour by hour
function openForecast(pick) {
  const fc = fcCached(wxLoc()); if (!fc) return;
  const v = wxDays(fc);
  const list = v.list.length ? v.list : fc.days.slice(0, 7).map((f) => ({ date: f.date, f, fc }));
  const here = hereFc();
  let sel = pick === "here" && here ? "here" : list.find((x) => x.date === pick)?.date || (here ? "here" : list[0]?.date);
  const uvWord = (u) => (u == null ? "" : u < 3 ? "low" : u < 6 ? "moderate" : u < 8 ? "high" : "very high");
  const hourRow = (hours, label) => hours.length ? `<p class="fs-lbl">${label}</p><div class="wx-hours">${hours.map((h) => `<span class="${h.rain >= 60 ? "wet" : ""}"><small>${esc(hh12(h.h))}</small>${WX_ICON[h.kind] || WX_ICON.sun}<b>${h.temp}°</b><small>${h.rain}% rain</small></span>`).join("")}</div>` : `<p class="hint">Hour-by-hour shows closer to the day.</p>`;
  const draw = () => {
    let main, hoursHtml;
    if (sel === "here") {
      const [d0, t0] = (here.now.time || "").split("T"), h0 = +(t0 || "0").slice(0, 2);
      const next = here.hours.filter((h) => (h.date === d0 && h.h >= h0) || h.date > d0).slice(0, 12);
      const today = here.days.find((d) => d.date === d0);
      const wet = next.filter((h) => h.rain >= 60);
      main = `<div class="wxc-main${wet.length ? " wet" : ""}"><div class="wxc-big">${WX_ICON[here.now.kind] || WX_ICON.sun}<div><span class="wxc-temp">${here.now.temp}°${today ? `<small> / ${today.max}° high</small>` : ""}</span><b>Where you are · ${WX_WORD[here.now.kind]}</b><small>Right now</small></div></div>
        ${wet.length ? `<p class="wxc-note">🌧 Rain likely around ${esc(hh12(wet[0].h))}. Have a covered plan ready.</p>` : `<p class="wxc-note">No rain expected in the next few hours.</p>`}</div>`;
      hoursHtml = hourRow(next, "Next 12 hours");
    } else {
      const day = list.find((x) => x.date === sel), f = day.f, dfc = day.fc || fc;
      const nowIso = isoDay(new Date()), nowH = new Date().getHours();
      const hours = dfc.hours.filter((h) => h.date === sel && h.h >= 6 && h.h <= 23 && (sel !== nowIso || h.h >= nowH));
      const wetHours = hours.filter((h) => h.rain >= 60).map((h) => h.h);
      const title = day.i != null ? `Day ${day.i + 1}` : new Date(sel + "T12:00:00").toLocaleDateString(undefined, { weekday: "long" });
      main = `<div class="wxc-main${(f.rain ?? 0) >= 60 ? " wet" : ""}">
        <div class="wxc-big">${WX_ICON[f.kind] || WX_ICON.sun}<div><span class="wxc-temp">${f.max}°<small> / ${f.min}°</small></span><b>${title} · ${WX_WORD[f.kind]}</b><small>${esc(new Date(sel + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))}${day.area ? ` · ${esc(day.area)}` : ""}</small></div></div>
        <div class="wxc-facts">
          <div><small>Rain</small><b>${f.rain ?? "–"}%</b></div>
          ${f.wind != null ? `<div><small>Wind</small><b>${f.wind} km/h</b></div>` : ""}
          ${f.uv != null ? `<div><small>UV</small><b>${Math.round(f.uv)} <span>${uvWord(f.uv)}</span></b></div>` : ""}
          ${f.sunrise ? `<div><small>Sunrise</small><b>${esc(fromMin(toMin(f.sunrise)))}</b></div>` : ""}
          ${f.sunset ? `<div><small>Sunset</small><b>${esc(fromMin(toMin(f.sunset)))}</b></div>` : ""}
        </div>
        ${wetHours.length ? `<p class="wxc-note">🌧 Rain likely around ${esc(hh12(wetHours[0]))}–${esc(hh12(wetHours[wetHours.length - 1] + 1))}. Keep outdoor plans for the dry hours.</p>` : (f.uv ?? 0) >= 8 ? `<p class="wxc-note">☀️ Strong sun. Sunscreen and water for the beach.</p>` : ""}
      </div>`;
      hoursHtml = hourRow(hours, sel === nowIso ? "Rest of today" : "Hour by hour");
    }
    $("dialogBody").innerHTML = `<div class="wxc">
      <div class="wxc-head"><h2 class="h2">Weather in ${esc(S.data.trip.destination.split(",")[0])}</h2><button class="round sm" id="wxClose" aria-label="Close">${X_ICON}</button></div>
      <div class="wxc-days" role="tablist">${here ? `<button role="tab" aria-selected="${sel === "here"}" class="wxc-day here${sel === "here" ? " on" : ""}" data-sel="here"><small>Here</small><small>now</small>${WX_ICON[here.now.kind] || WX_ICON.sun}<b>${here.now.temp}°</b><small>you</small></button>` : ""}${list.map((x) => `<button role="tab" aria-selected="${x.date === sel}" class="wxc-day${x.date === sel ? " on" : ""}${(x.f.rain ?? 0) >= 60 ? " wet" : ""}" data-sel="${x.date}">
        <small>${x.i != null ? `Day ${x.i + 1}` : esc(new Date(x.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" }))}</small><small>${esc(new Date(x.date + "T12:00:00").toLocaleDateString(undefined, { weekday: x.i != null ? "short" : undefined, day: "numeric", month: x.i != null ? undefined : "short" }))}</small>
        ${WX_ICON[x.f.kind] || WX_ICON.sun}<b>${x.f.max}°</b><small>${x.f.min}°</small></button>`).join("")}</div>
      ${main}
      ${hoursHtml}
    </div>`;
    $("wxClose").onclick = () => ($("dialog").hidden = true);
    $("dialogBody").querySelectorAll("[data-sel]").forEach((b) => (b.onclick = () => { sel = b.dataset.sel; draw(); }));
    $("dialogBody").querySelector(".wxc-day.on")?.scrollIntoView({ inline: "center", block: "nearest" });
  };
  dialog("", () => {}); draw();
}

// ---- One-tap rain swaps within a day: an outdoor stop in rainy hours trades places with an indoor one ----
const rainKeepKey = () => `gtp-rainkeep-${S.tripId}`;
function rainIn(fcHours, date, startMin, dur) {
  const from = Math.floor(startMin / 60), to = Math.floor((startMin + Math.max(dur || 60, 30) - 1) / 60);
  let max = 0; for (const h of fcHours) if (h.date === date && h.h >= from && h.h <= to) max = Math.max(max, h.rain);
  return max;
}
function rainBlock(fcHours, date, aroundMin) {
  const wet = fcHours.filter((h) => h.date === date && h.rain >= 60 && h.h >= 7 && h.h <= 22).map((h) => h.h);
  if (!wet.length) return null;
  const h0 = Math.floor(aroundMin / 60); let a = h0, b = h0;
  while (wet.includes(a - 1)) a--; while (wet.includes(b + 1)) b++;
  if (!wet.includes(h0)) { a = wet[0]; b = wet[wet.length - 1]; }
  return `${hh12(a)}–${hh12(b + 1)}`;
}
function rainSwaps() {
  const fc0 = fcCached(wxLoc()), t = S.data.trip;
  if (!fc0 || !t.plan || !t.startDate) return [];
  const keep = new Set(ls.get(rainKeepKey(), []) || []);
  const today = isoDay(qp.get("today") ? new Date(qp.get("today") + "T12:00:00") : new Date());
  const out = [];
  t.plan.days.forEach((d, di) => {
    const date = tripDayIso(di);
    const fc = fcCached(dayArea(di)?.loc) || fc0;
    if (date < today || !fc.hours.some((h) => h.date === date)) return;
    const items = dayItems(d, di);
    const opts = { base: endsFor(di).start, window: winFor(di), prefs: prefsNow(), locOf: placeById, travel: travelFn() };
    const nowM = date === today ? nowMin() : -1;
    items.forEach((w, wi) => {
      const wp = w.type === "place" && placeById(w.placeId);
      if (!wp || w.locked || !isOutdoor(wp) || w.start <= nowM) return;
      const r = rainIn(fc.hours, date, w.start, w.dur);
      if (r < 60 || keep.has(`${date}|${w.placeId}`)) return;
      let best = null;
      items.forEach((c, ci) => {
        const cp = c.type === "place" && placeById(c.placeId);
        if (!cp || ci === wi || c.locked || !swappableIndoor(cp) || c.start <= nowM) return;
        const arr = items.map((x) => ({ ...x }));
        [arr[wi], arr[ci]] = [arr[ci], arr[wi]];
        const re = recomputeTimes(arr, opts);
        const nw = re.find((x) => x.placeId === w.placeId), nc = re.find((x) => x.placeId === c.placeId);
        const nr = rainIn(fc.hours, date, nw.start, nw.dur);
        if (nr >= 40 || nw.start < 7 * 60 || nw.start + (nw.dur || 60) > DAYLIGHT_END) return;
        if (!best || nr < best.nr) best = { c, cp, nr, newItems: re, nw, nc };
      });
      // No good swap? Try moving the outdoor stop earlier or later, as long as meals barely move
      if (!best) {
        const mealsOk = (re) => items.every((x) => { const p0 = x.type === "place" && placeById(x.placeId); if (!p0 || p0.category !== "food") return true; const y = re.find((z) => z.id === x.id); return !y || Math.abs(y.start - x.start) <= 60; });
        items.forEach((_, ti) => {
          if (ti === wi || items[ti].locked || items[ti].start <= nowM) return;
          const arr = items.map((x) => ({ ...x })); const [mv] = arr.splice(wi, 1); arr.splice(ti, 0, mv);
          const re = recomputeTimes(arr, opts);
          const nw = re.find((x) => x.id === w.id);
          const nr = rainIn(fc.hours, date, nw.start, nw.dur);
          if (nr >= 40 || nw.start < 7 * 60 || nw.start + (nw.dur || 60) > DAYLIGHT_END || !mealsOk(re)) return;
          if (!best || nr < best.nr || (nr === best.nr && Math.abs(nw.start - w.start) < Math.abs(best.nw.start - w.start))) best = { move: true, nr, newItems: re, nw };
        });
      }
      out.push({ di, date, w, wp, r, block: rainBlock(fc.hours, date, w.start), ...(best || { none: true }) });
    });
  });
  return out.slice(0, 2);
}
function rainSwapHtml(s) {
  if (s.move || s.none) {
    const dayW = s.date === isoDay(qp.get("today") ? new Date(qp.get("today") + "T12:00:00") : new Date()) ? "today" : `on Day ${s.di + 1}`;
    return `<div class="rain-card" data-rs="${s.di}|${esc(s.w.placeId)}|${s.move ? "move" : "none"}">
      <div class="rain-top"><span class="rain-ic">${WX_ICON.rain}</span><div class="grow"><b>Rain likely ${esc(s.block || "")} ${dayW}</b>
      <span>${esc(s.wp.name)} is planned at ${fromMin(s.w.start)} (${s.r}% rain). ${s.move ? `Move it to ${fromMin(s.nw.start)}, when it looks dry?` : "Think about going earlier, or keep an indoor backup in mind."}</span></div></div>
      <div class="rain-acts">${s.move && isOrg() ? `<button class="btn orange" data-rsgo>Move it to ${fromMin(s.nw.start)}</button><button class="btn ghost" data-rskeep>Keep it</button>` : `${s.move ? `<span class="hint">An organizer can move it.</span>` : ""}<button class="btn ghost" data-rskeep>Got it</button>`}</div>
    </div>`;
  }
  const day = `${s.date === isoDay(qp.get("today") ? new Date(qp.get("today") + "T12:00:00") : new Date()) ? "today" : `on Day ${s.di + 1}`}`;
  return `<div class="rain-card" data-rs="${s.di}|${esc(s.w.placeId)}|${esc(s.c.placeId)}">
    <div class="rain-top"><span class="rain-ic">${WX_ICON.rain}</span><div class="grow"><b>Rain likely ${esc(s.block || "")} ${day}</b>
    <span>${esc(s.wp.name)} is planned at ${fromMin(s.w.start)} (${s.r}% rain). Swap it with ${esc(s.cp.name)}? Then ${esc(s.wp.name)} is at ${fromMin(s.nw.start)} and ${esc(s.cp.name)} at ${fromMin(s.nc.start)}.</span></div></div>
    <div class="rain-acts">${isOrg() ? `<button class="btn orange" data-rsgo>Swap them</button><button class="btn ghost" data-rskeep>Keep it</button>` : `<span class="hint">An organizer can swap them.</span><button class="btn ghost" data-rskeep>Got it</button>`}</div>
  </div>`;
}
function renderRainSwaps() {
  const list = rainSwaps();
  for (const id of ["wxAlert", "wxSwapPlan"]) {
    const box = $(id); if (!box) continue;
    box.innerHTML = list.map(rainSwapHtml).join("");
    box.querySelectorAll("[data-rs]").forEach((card) => {
      const [di, wid, cid] = card.dataset.rs.split("|");
      const s = list.find((x) => x.di === +di && x.w.placeId === wid && (x.c ? x.c.placeId === cid : (x.move ? "move" : "none") === cid));
      if (!s) return;
      card.querySelector("[data-rsgo]")?.addEventListener("click", () => {
        const plan = structuredClone(S.data.trip.plan);
        plan.days[s.di].items = s.newItems;
        savePlan(plan, s.move ? `Moved ${s.wp.name} to ${fromMin(s.nw.start)}` : `Swapped ${s.wp.name} and ${s.cp.name}`);
      });
      card.querySelector("[data-rskeep]")?.addEventListener("click", () => {
        const k = new Set(ls.get(rainKeepKey(), []) || []); k.add(`${s.date}|${s.w.placeId}`); ls.set(rainKeepKey(), [...k]);
        renderRainSwaps();
      });
    });
  }
}

// ---- Plan from where I am (only on trip days; your location stays on this phone) ----
function hereLine(next) {
  if (!S.here) return "";
  const p = next?.type === "place" ? placeById(next.placeId) : null;
  if (!p) return "";
  const km = haversineKm(S.here, p) * (prefsNow().mode === "walk" ? 1.25 : 1.35);
  const min = travelMinutes(S.here, p, prefsNow().mode);
  return `<p class="here-line">${I.pin}You're <b>${km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`}</b> from ${esc(p.name)}, about <b>${fmtDur(Math.max(min, 1))}</b> away.</p>`;
}
function getHere() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error("This browser can't find your location"));
    navigator.geolocation.getCurrentPosition((pos) => { S.here = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now(), name: "Where you are" }; res(S.here); },
      (e) => rej(new Error(e.code === 1 ? "Location is blocked for Roamies. Allow it in your browser settings." : "Couldn't find your location. Try again outside or with Wi-Fi on.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
async function useHere(btn) {
  await busy(btn, async () => { await getHere(); renderHome(); renderPlan(); toast("Got your location. It stays on this phone."); });
}
function nearMe() {
  if (!S.here) return;
  const rows = S.data.places.filter((p) => p.category !== "stay").map((p) => ({ p, t: tally(p.id, S.data.votes), km: haversineKm(S.here, p) * 1.3, min: travelMinutes(S.here, p, prefsNow().mode) })).sort((a, b) => a.km - b.km).slice(0, 10);
  dialog(`<h2 class="h2">Near you now</h2><p class="hint">The trip's places, closest first.</p>
    <ul class="pd-list">${rows.map(({ p, t, km, min }) => { const di = planDayOf(p.id); return `<li><button class="pd-row" data-near="${esc(p.id)}"><span class="pd-art">${placeArt(p)}</span><span class="grow"><b>${esc(p.name)}</b><small>${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 1 : 0)} km`} · ${fmtDur(Math.max(min, 1))}${di != null ? ` · Day ${di + 1}` : ""}</small></span><span class="pill ${t.status}">${statusWord(t.status)}</span></button></li>`; }).join("")}</ul>
    <div class="dlg-actions"><button class="btn ghost" id="nmClose">Done</button></div>`, (close) => {
    $("nmClose").onclick = close;
    $("dialogBody").querySelectorAll("[data-near]").forEach((b) => (b.onclick = () => { close(); openPlace(b.dataset.near); }));
  });
}
// Re-order what's left of today so it starts from where you are, with short hops
function replanFromHere() {
  const di = tripDayIndex(); if (di == null || !S.here) return;
  const plan = structuredClone(S.data.trip.plan);
  const items = dayItems(plan.days[di], di).map((x) => ({ ...x }));
  const now = nowMin();
  const idx = items.findIndex((i) => i.start > now);
  if (idx < 0) return toast("Nothing left to re-plan today.");
  const head = items.slice(0, idx), rest = items.slice(idx);
  // Meals, your own items and locked times stay where they are; the places between them are re-ordered,
  // nearest next stop each time, starting from you (then from each meal stop)
  const movableAt = (x) => x.type === "place" && !x.locked && placeById(x.placeId) && placeById(x.placeId).category !== "food";
  if (!rest.some(movableAt)) return toast("Nothing left to re-plan today.");
  const newRest = []; let from = S.here, seg = [];
  const flush = () => { while (seg.length) { seg.sort((a, b) => haversineKm(from, placeById(a.placeId)) - haversineKm(from, placeById(b.placeId))); const n = seg.shift(); newRest.push(n); from = placeById(n.placeId); } };
  for (const x of rest) { if (movableAt(x)) seg.push(x); else { flush(); newRest.push(x); if (x.type === "place" && placeById(x.placeId)) from = placeById(x.placeId); } }
  flush();
  const timed = recomputeTimes(newRest, { base: S.here, window: { start: now, end: winFor(di).end }, prefs: prefsNow(), locOf: placeById, travel: travelFn() });
  const all = head.concat(timed);
  const before = dayEnd(items), after = dayEnd(all);
  dialog(`<h2 class="h2">Rest of today, from where you are</h2>
    <p class="hint">Closest stop first, then the next closest. Meals, your own items and locked times stay put.</p>
    <ol class="replan-list">${timed.map((it) => `<li><span class="rp-t">${fromMin(it.start)}</span><span class="grow"><b>${esc(itemName(it))}</b>${it.travel ? `<small>${fmtDur(it.travel)} to get there</small>` : ""}</span></li>`).join("")}</ol>
    <p class="hint">Back by ${fromMin(after)}${after < before ? ` · ${fmtDur(before - after)} sooner than now` : after > before ? ` · ${fmtDur(after - before)} later than planned` : ""}.</p>
    <div class="dlg-actions"><button class="btn ghost" id="rpCancel">Cancel</button><button class="btn orange" id="rpGo">Use this order</button></div>`, (close) => {
    $("rpCancel").onclick = close;
    $("rpGo").onclick = () => { close(); plan.days[di].items = all; savePlan(plan, "Today now starts from where you are"); };
  });
}

// ---- Opening hours (from OpenStreetMap, for places found through search) ----
S.oh = {};
let ohBusy = false;
async function loadHours() {
  if (ohBusy || S.store.demo && !window.OH_TEST) return;
  const ids = (S.data?.places || []).map((p) => p.source_id).filter((x) => /^[NWR]\d+$/.test(x || "") && !(x in S.oh));
  if (!ids.length) return;
  ohBusy = true;
  try {
    const raw = await openingHoursFor(ids);
    for (const [id, str] of Object.entries(raw)) S.oh[id] = str ? { str, week: parseOpeningHours(str) } : null;
    if (S.page?.type === "day") renderDayPage(S.page.day, true);
    if (S.page?.type === "place") renderPlacePage(S.page.id, true);
    if (S.tab === "plan") renderPlan();
  } catch {} finally { ohBusy = false; }
}
const hoursOf = (p) => (p?.source_id && S.oh[p.source_id]?.week) || null;
function hoursWarnings(di, items) {
  if (!S.data.trip.startDate) return [];
  const wd = weekdayOf(tripDayIso(di)), out = [];
  for (const it of items) {
    const p = it.type === "place" && placeById(it.placeId), wk = hoursOf(p);
    const c = wk && hoursCheck(wk, wd, it.start, it.dur);
    if (!c || c.ok) continue;
    if (c.closed) out.push(`${p.name} is closed on ${DAY_NAMES[wd]}`);
    else if (c.opensAt != null) out.push(`${p.name} opens at ${hhmm(c.opensAt)}, after you get there`);
    else if (c.closesAt != null) out.push(`${p.name} closes at ${hhmm(c.closesAt)}, before you're done`);
    else if (c.closedBy != null) out.push(`${p.name} closes at ${hhmm(c.closedBy)}, before you get there`);
  }
  return out;
}
const allWarnings = (di, items) => [...dayWarnings(items, winFor(di), { placeOf: placeOfForWarn }), ...hoursWarnings(di, items), ...sunsetWarnings(di)];
function hoursLine(p) {
  const wk = hoursOf(p); if (!wk) return "";
  const di = planDayOf(p.id), t = S.data.trip;
  const iso = di != null && t.startDate ? tripDayIso(di) : isoDay(new Date());
  const wd = weekdayOf(iso), spans = wk[wd];
  const when = di != null && t.startDate ? `on Day ${di + 1} (${dayDate(di, { weekday: "short" })})` : "today";
  const txt = spans.length ? `Open ${spans.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(", ")} ${when}` : `Closed ${when}`;
  return `<p class="hours-line${spans.length ? "" : " closed"}">${ti("clock")}${esc(txt)}</p>`;
}

// ---- Sunset: worked out on the phone for each trip day ----
// Minutes ahead of UTC, when no forecast has told us yet. Countries whose clocks sit far from their longitude first,
// then the phone's own zone if it's close to the place's longitude (you're probably there), else the longitude.
const ZONES = { india: 330, "sri lanka": 330, nepal: 345, bhutan: 360, bangladesh: 360, myanmar: 390, china: 480, spain: 60, france: 60, iceland: 0, argentina: -180 };
function guessOffset(destination, lon) {
  const c = String(destination || "").split(",").pop().trim().toLowerCase();
  if (ZONES[c] != null) return ZONES[c];
  const byLon = Math.round((lon / 15) * 2) * 30, mine = -new Date().getTimezoneOffset();
  return Math.abs(mine - byLon) <= 90 ? mine : byLon;
}
function sunsetFor(di) {
  const t = S.data.trip; if (!t.startDate) return null;
  const loc = dayArea(di)?.loc || wxLoc(); if (!loc) return null;
  const off = fcCached(loc)?.offset ?? fcCached(wxLoc())?.offset ?? guessOffset(t.destination, loc.lon); // the forecast knows the time zone; else a good guess
  return sunTimes(tripDayIso(di), loc.lat, loc.lon, off)?.sunset ?? null;
}
const sunKeepKey = () => `gtp-sunkeep-${S.tripId}`;
// A viewpoint or beach that would be lovely at golden hour but is planned at another time: offer to move it.
function sunsetMove(di) {
  const t = S.data.trip; if (!t.plan?.days?.[di]) return null;
  const ss = sunsetFor(di); if (ss == null) return null;
  const items = dayItems(t.plan.days[di], di);
  const golden = (it) => it.start < ss + 10 && it.start + (it.dur || 60) > ss - 40;
  if (items.some((it) => it.type === "place" && isSunsetSpot(placeById(it.placeId)) && golden(it))) return null;
  const keep = new Set(ls.get(sunKeepKey(), []) || []);
  const opts = { base: endsFor(di).start, window: winFor(di), prefs: prefsNow(), locOf: placeById, travel: travelFn() };
  const mealAt = (arr) => Object.fromEntries(arr.filter((x) => x.type === "place" && placeById(x.placeId)?.category === "food" || x.kind === "meal").map((x) => [x.id, x.start]));
  const before = mealAt(items);
  let best = null;
  items.forEach((w, wi) => {
    const wp = w.type === "place" && placeById(w.placeId);
    if (!wp || w.locked || !isSunsetSpot(wp) || keep.has(`${di}|${w.placeId}`)) return;
    items.forEach((_, ti) => {
      if (ti === wi) return;
      const arr = items.map((x) => ({ ...x })); const [mv] = arr.splice(wi, 1); arr.splice(ti, 0, mv);
      const re = recomputeTimes(arr, opts);
      const nw = re.find((x) => x.id === w.id);
      if (!golden(nw)) return;
      const after = mealAt(re);
      if (Object.entries(before).some(([id, st]) => after[id] != null && Math.abs(after[id] - st) > 75)) return;
      const end = re[re.length - 1]; if (end.start + (end.dur || 0) > opts.window.end + 30) return;
      const score = Math.abs(nw.start + (nw.dur || 60) / 2 - (ss - 15));
      if (!best || score < best.score) best = { di, w, wp, nw, newItems: re, ss, score };
    });
  });
  return best;
}
function sunsetWarnings() { return []; }
function sunsetCardHtml(di) {
  const m = sunsetMove(di), ss = sunsetFor(di);
  if (!m) return "";
  return `<div class="sun-card" data-sun="${di}|${esc(m.w.placeId)}"><div class="sun-top">${ti("sun", "sun-ic")}<div><b>Sunset is at ${fromMin(ss)}</b>
    <span>${esc(m.wp.name)} is planned at ${fromMin(m.w.start)}. ${isOrg() ? `Move it to ${fromMin(m.nw.start)} for the golden hour?` : "It's nicer at golden hour. An organizer can move it."}</span></div></div>
    <div class="rain-acts">${isOrg() ? `<button class="btn orange" data-sungo>Move it to ${fromMin(m.nw.start)}</button>` : ""}<button class="btn ghost" data-sunkeep>${isOrg() ? "Keep it" : "Got it"}</button></div></div>`;
}
function wireSunCard(root, di) {
  const card = root.querySelector(".sun-card"); if (!card) return;
  card.querySelector("[data-sungo]")?.addEventListener("click", () => {
    const m = sunsetMove(di); if (!m) return;
    const plan = structuredClone(S.data.trip.plan);
    plan.days[di].items = m.newItems.map(({ lat, lon, ...x }) => x);
    savePlan(plan, `Moved ${m.wp.name} to ${fromMin(m.nw.start)}, for the sunset`);
  });
  card.querySelector("[data-sunkeep]")?.addEventListener("click", () => { const k = ls.get(sunKeepKey(), []) || []; k.push(card.dataset.sun); ls.set(sunKeepKey(), k); card.remove(); });
}

// ---- Emergency: the local numbers and the nearest hospitals ----
function emergencyHtml(full = true) {
  const t = S.data.trip, em = emergencyFor(t.destination);
  const key = `gtp-hosp-${S.tripId}`, saved = ls.get(key, null);
  const hosp = saved?.list || null;
  return `<div class="card-soft sos-card">
    <div class="pk-top"><span class="x-ico sos-ico">${ti("alert")}</span><div class="grow"><h2 class="h2">Emergency</h2><p class="hint">${em.known ? `Numbers for ${esc(em.country)}.` : "We don't have this country's numbers yet. 112 works from most mobile phones."} They work offline once this page has loaded.</p></div></div>
    <ul class="sos-nums">${em.numbers.map(([label, num]) => `<li><a href="tel:${esc(num)}"><b>${esc(num)}</b><span>${esc(label)}</span></a></li>`).join("")}</ul>
    ${full ? `<div class="sos-hosp"><h3 class="list-title">Nearest hospitals</h3>
      ${hosp ? (hosp.length ? `<ul class="sos-hlist">${hosp.map((h) => `<li><div class="grow"><b>${esc(h.name)}</b><small>${h.km < 1 ? `${Math.round(h.km * 1000)} m` : `${h.km.toFixed(1)} km`} from ${esc(saved.from)}${h.emergency ? " · has an emergency room" : ""}</small></div>
          ${h.phone ? `<a class="btn ghost" href="tel:${esc(h.phone.split(/[;,]/)[0].trim())}">Call</a>` : ""}<a class="btn ghost" target="_blank" rel="noopener" href="${esc(googleDirectionsLink(null, [h]))}">Directions</a></li>`).join("")}</ul>`
          : `<p class="hint">No hospitals found within 15 km on OpenStreetMap.</p>`)
        : `<button class="btn ghost" data-findhosp>Find the nearest hospitals</button>`}</div>` : ""}
  </div>`;
}
async function findHospitals(btn) {
  const t = S.data.trip, from = t.base || wxLoc();
  if (!from) return toast("Set where you're staying first, so we can look nearby.");
  if (S.store.demo) return toast("Hospital search works on the live app.");
  await busy(btn, async () => {
    try { const list = await hospitalsNear(from.lat, from.lon); ls.set(`gtp-hosp-${S.tripId}`, { list, from: t.base ? "your stay" : t.destination.split(",")[0], at: Date.now() }); renderSosCard(); }
    catch { toast("Couldn't look up hospitals right now. Try again in a minute."); }
  });
}
function renderSosCard() {
  const box = $("sosCard"); if (!box || !S.data) return;
  box.innerHTML = emergencyHtml(true);
  box.querySelector("[data-findhosp]")?.addEventListener("click", (e) => findHospitals(e.currentTarget));
}

// ---- QR code for the invite link ----
async function showQr() {
  const url = shareUrl();
  let svg = "";
  try { const { default: qrcode } = await import("/vendor/qrcode.js"); const q = qrcode(0, "M"); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 6, margin: 3, scalable: true }); }
  catch { return toast("Couldn't make the QR code. Copy the link instead."); }
  dialog(`<h2 class="h2">Scan to join ${esc(S.data.trip.name)}</h2><p class="dlg-text">Friends point their phone camera at this, then tap the link that pops up.</p>
    <div class="qr-box" role="img" aria-label="QR code for the invite link">${svg}</div><p class="qr-url">${esc(url)}</p>
    <button class="btn ghost big" id="qrClose">Done</button>`, (close) => { $("qrClose").onclick = close; });
}

// ---- Share one day as a page (the view-only link, opened at that day) ----
async function shareDayPage(di) {
  let token = S.data.trip.shareToken;
  await busy(null, async () => {
    if (!token) { token = await S.store.setPublic(S.tripId, true); await reload(); }
    const url = `${location.origin}/v/${token}?day=${di + 1}`;
    const title = `Day ${di + 1} of ${S.data.trip.name}`;
    if (navigator.share) { try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === "AbortError") return; } }
    await copy(url);
    toast("Link copied. Anyone with it sees this day's plan and map, without names or money.", 4200);
  });
}

// ---- Same gang again: a new trip with the same people and roles ----
function gangDialog() {
  const t = S.data.trip;
  dialog(`<h2 class="h2">New trip with this group</h2><p class="dlg-text">Everyone from ${esc(t.name)} comes along with the same roles, and gets a notification. They can leave the new trip any time.</p>
    <form id="gangForm" class="gang-form" autocomplete="off">
      <label>Trip name <input id="gName" class="pill-input plain" required maxlength="80" placeholder="Manali in March"></label>
      <label>Where to? <div class="search-wrap"><input id="gDest" class="pill-input plain" required maxlength="120" placeholder="Manali"><ul class="suggest" id="gDestList" hidden></ul></div></label>
      <div class="row2"><label>Days <input id="gDays" class="pill-input plain" type="number" min="1" max="30" value="${t.days}"></label><label>Start date <span class="opt-l">optional</span><input id="gStart" class="pill-input plain" type="date"></label></div>
      <div class="dlg-actions"><button type="button" class="btn ghost" id="gCancel">Cancel</button><button class="btn orange" type="submit">Make the trip</button></div>
    </form>`, (close) => {
    let pick = null;
    wireSearch($("gDest"), $("gDestList"), { layer: DEST_LAYERS, demoFallback: false, onPick: (r) => { pick = r; $("gDest").value = r.address ? `${r.name}, ${r.address.split(", ").slice(-1)[0]}` : r.name; } });
    $("gDest").addEventListener("input", () => (pick = null));
    $("gCancel").onclick = close;
    $("gangForm").onsubmit = (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const dest = $("gDest").value.trim();
        if (!pick) { try { pick = (await searchPlaces(dest, { limit: 1, layer: DEST_LAYERS }))[0]; } catch {} }
        const r = await S.store.createTrip({ name: $("gName").value.trim(), destination: dest, center: pick ? [pick.lat, pick.lon] : null, bbox: pick?.bbox || null,
          days: +$("gDays").value || 3, startDate: $("gStart").value || null, creator: S.me, sameGangFrom: S.tripId });
        setMe(r.id, r.name || S.me);
        close(); S.tab = "home"; location.hash = r.id;
        setTimeout(() => toast(r.gang?.copied ? `New trip made with ${r.gang.copied} ${r.gang.copied === 1 ? "person" : "people"} from ${t.name}.` : "New trip made."), 600);
      });
    };
  });
}
function renderGangCard() {
  const box = $("gangCard"); if (!box) return;
  box.innerHTML = `<div class="card-soft gang-card"><div class="pk-top"><span class="x-ico">${ti("users-group")}</span><div class="grow"><h2 class="h2">Travel again</h2><p class="hint">Start another trip with the same group, or see every place you've been on your travel map.</p></div></div>
    <div class="gang-acts">${isOrg() ? `<button class="btn orange" data-gang>New trip with this group</button>` : ""}<a class="btn ghost" href="/travel">Your travel map</a></div></div>`;
  box.querySelector("[data-gang]")?.addEventListener("click", gangDialog);
}

// ---- Splitwise: import a group's export, or download ours in its layout ----
function exportMenu() {
  menuBox("Expenses", [["csv", "Download as a spreadsheet (CSV)"], ["sw", "Download in Splitwise's layout"], ...(canMoney() ? [["imp", "Import from Splitwise"]] : [])]).then((k) => {
    if (k === "csv") exportCsv();
    if (k === "sw") exportSplitwise();
    if (k === "imp") importSplitwisePick();
  });
}
function exportSplitwise() {
  const { trip, expenses = [], members = [] } = S.data;
  if (!expenses.length) return toast("No expenses to download yet.");
  const people = [...new Set([...members.map((m) => m.name), ...expenses.flatMap((e) => [e.paid_by, ...e.split.map((x) => x.name)])])];
  const blob = new Blob(["\ufeff" + splitwiseCsv(expenses, trip.currency || "INR", people)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `${trip.name.replace(/[^\w\- ]+/g, "").trim() || "trip"} for Splitwise.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importSplitwisePick() {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".csv,text/csv";
  inp.onchange = async () => { const f = inp.files?.[0]; if (!f) return; importSplitwise(parseSplitwise(await f.text())); };
  inp.click();
}
function importSplitwise(res) {
  if (res.error) return dialog(`<h2 class="h2">Couldn't read that file</h2><p class="dlg-text">${esc(res.error)}</p><button class="btn orange big" id="swOk">OK</button>`, (c) => { $("swOk").onclick = c; });
  const cur = S.data.trip.currency || "INR";
  const rows = res.rows.filter((x) => !x.currency || x.currency === cur), other = res.rows.length - rows.length;
  if (!rows.length) return dialog(`<h2 class="h2">Nothing to import</h2><p class="dlg-text">${other ? `All the expenses are in another currency than this trip's (${esc(cur)}).` : "No expenses were found in that file."}</p><button class="btn orange big" id="swOk">OK</button>`, (c) => { $("swOk").onclick = c; });
  const members = S.data.members.map((m) => m.name);
  const guess = (n) => members.find((m) => m.toLowerCase() === n.toLowerCase()) || members.find((m) => m.split(" ")[0].toLowerCase() === n.split(" ")[0].toLowerCase()) || "";
  const total = rows.filter((x) => x.kind === "expense").reduce((a, x) => a + x.amount, 0);
  dialog(`<h2 class="h2">Import from Splitwise</h2><p class="dlg-text">${rows.length} line${rows.length === 1 ? "" : "s"}, ${fmtMoney(total, cur)} in expenses.${other ? ` ${other} in other currencies will be left out.` : ""}${res.skipped.length ? ` ${res.skipped.length} line${res.skipped.length === 1 ? "" : "s"} can't be brought over (${esc([...new Set(res.skipped.map((x) => x.why))].join(", "))}).` : ""} Match each Splitwise name to someone in this trip:</p>
    <ul class="sw-map">${res.people.map((n, i) => `<li><span>${esc(n)}</span><select data-swi="${i}" aria-label="Who is ${esc(n)} here?"><option value="">Keep as ${esc(n)} (not on Roamies)</option>${members.map((m) => `<option ${guess(n) === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></li>`).join("")}</ul>
    <div class="dlg-actions"><button type="button" class="btn ghost" id="swCancel">Cancel</button><button class="btn orange" id="swGo">Import ${rows.length}</button></div>`, (close) => {
    $("swCancel").onclick = close;
    $("swGo").onclick = (e) => busy(e.currentTarget, async () => {
      const map = Object.fromEntries(res.people.map((n, i) => [n, document.querySelector(`[data-swi="${i}"]`).value || n]));
      let done = 0;
      for (const x of rows) {
        const merged = new Map();
        for (const sp of x.split) { const nm = map[sp.name] || sp.name; merged.set(nm, (merged.get(nm) || 0) + sp.share); }
        await S.store.addExpense(S.tripId, { kind: x.kind, description: x.description, category: x.category, amount: x.amount, paidBy: map[x.paidBy] || x.paidBy,
          split: [...merged].map(([name, share]) => ({ name, share })), spentOn: x.date, splitMode: x.kind === "payment" ? null : "exact", by: S.me });
        done++; e.currentTarget.textContent = `Importing ${done} of ${rows.length}…`;
      }
      close(); await reload(); toast(`Imported ${done} from Splitwise`);
    });
  });
}

// ---- Ratings: stars for places you've been ----
const STAR_SVG = ti("star");
const ratingsOf = (pid) => (S.data.ratings || []).filter((x) => x.place_id === pid);
function groupRating(pid) { const rs = ratingsOf(pid); return rs.length ? { avg: rs.reduce((a, x) => a + x.stars, 0) / rs.length, n: rs.length } : null; }
const myStars = (pid) => ratingsOf(pid).find((x) => x.member === S.me)?.stars || 0;
const tripStarted = () => !!S.data.trip.startDate && S.data.trip.startDate <= (qp.get("today") || todayISO());
function ratingHtml(p) {
  if (p.category === "stay" || !(tripStarted() || visitedByMe(p.id) || ratingsOf(p.id).length)) return "";
  const g = groupRating(p.id), mine = myStars(p.id);
  return `<div class="rate-row"><div class="grow"><b>${mine ? "Your rating" : "How was it?"}</b><small>${g ? `Group: ★ ${g.avg.toFixed(1)} from ${g.n} ${g.n === 1 ? "person" : "people"}` : "Rate it for your trip recap."}</small></div>
    <div class="rate-stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((n) => `<button class="rs${n <= mine ? " on" : ""}" data-stars="${n}" role="radio" aria-checked="${n === mine}" aria-label="${n} star${n > 1 ? "s" : ""}">${STAR_SVG}</button>`).join("")}</div></div>`;
}

// ---- Send a day's plan to WhatsApp ----
const WA_IC = ti("whatsapp", "c-wa");
const waHref = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
function dayShareText(di) {
  const t = S.data.trip, items = dayItems(t.plan.days[di], di);
  const lines = [`*${t.name}* · Day ${di + 1}${dayDate(di) ? `, ${dayDate(di, { weekday: "short", day: "numeric", month: "short" })}` : ""}`, ""];
  for (const it of items) lines.push(`${fromMin(it.start)}  ${itemName(it)}${it.note ? ` (${it.note})` : ""}`);
  if (!items.length) lines.push("Nothing planned yet.");
  const stops = items.filter((i) => i.type === "place").map((i) => placeById(i.placeId)).filter(Boolean);
  const ends = endsFor(di);
  if (stops.length) lines.push("", `Route: ${ends.start ? googleDirectionsLink(ends.start, [...stops, ...(ends.end ? [ends.end] : [])]) : googleDirectionsLink(null, stops)}`);
  if (!S.store.demo) lines.push(`Trip: ${location.origin}/t/${S.tripId}`);
  return lines.join("\n");
}

// ---- Scan a bill, gallery ----
const SCAN_IC = ti("scan");
const GAL_IC = ti("grid");

// ---- Trip Wrapped: a story-style recap to save or share ----
const tripOver = () => { const t = S.data.trip; if (!t.startDate || !t.plan) return false; const last = new Date(t.startDate + "T12:00:00"); last.setDate(last.getDate() + t.days - 1); return last.toISOString().slice(0, 10) <= (qp.get("today") || todayISO()); };
function renderWrapCard() {
  const box = $("wrapCard"), home = $("wrapHome");
  const ok = S.data.places.filter((p) => p.category !== "stay").length >= 3;
  if (box) box.innerHTML = ok ? `<div class="card-soft wrap-card"><div class="pk-top"><span class="x-ico">${I.spark}</span><div class="grow"><h2 class="h2">Trip recap</h2><p class="hint">Story-sized slides of your trip: the numbers, the route, the favourite place, the money and the crew awards. Save them or share them.</p></div></div><button class="btn orange" data-wrap>See the recap</button></div>` : "";
  if (home) home.innerHTML = ok && tripOver() ? `<button class="wrap-home" data-wrap><span class="wrap-home-art" aria-hidden="true"><i></i><i></i><i></i></span><span class="grow"><b>Your trip, wrapped</b><small>Your recap is ready to share.</small></span><span class="btn orange">Open</span></button>` : "";
  document.querySelectorAll("[data-wrap]").forEach((b) => (b.onclick = openWrapped));
}
function wrappedData() {
  const t = S.data.trip, plan = t.plan, cur = t.currency || "INR";
  const color = (n) => AV_COLORS[hashStr(n) % AV_COLORS.length];
  const places = S.data.places.filter((p) => p.category !== "stay");
  const visited = new Set((S.data.visits || []).map((v) => v.place_id));
  const days = plan?.days || [];
  const km = Math.round(days.reduce((a, d) => a + (d.km || 0), 0));
  const stops = days.flatMap((d, i) => (d.stops || []).map((id) => placeById(id)).filter(Boolean).map((p) => ({ lat: p.lat, lon: p.lon, color: DAY_COLORS[i % DAY_COLORS.length] })));
  const numbers = [
    { value: String(t.days), label: t.days === 1 ? "day together" : "days together" },
    { value: String(places.length), label: "places on the list" },
    visited.size ? { value: String(visited.size), label: visited.size === 1 ? "place you went to" : "places you went to" } : stops.length ? { value: String(stops.length), label: "stops in the plan" } : null,
    km ? { value: String(km), label: "km on the road" } : null,
    S.data.votes.length ? { value: String(S.data.votes.length), label: "votes cast" } : null,
  ].filter(Boolean);
  const scored = places.map((p) => ({ p, yes: tally(p.id, S.data.votes).yes, g: groupRating(p.id) }));
  const fav = scored.filter((x) => x.yes > 0 || x.g).sort((a, b) => (b.yes + (b.g?.avg || 0)) - (a.yes + (a.g?.avg || 0)))[0];
  const topRated = scored.filter((x) => x.g).sort((a, b) => b.g.avg - a.g.avg || b.g.n - a.g.n).slice(0, 3).map((x) => ({ name: x.p.name, rating: x.g.avg }));
  const real = (S.data.expenses || []).filter((e) => e.kind !== "payment");
  let money = null;
  if (real.length) {
    const st = spendingStats(S.data.expenses);
    const top = [...st.paid].sort((a, b) => b[1] - a[1])[0];
    const big = [...real].sort((a, b) => b.amount - a.amount)[0];
    money = {
      total: fmtMoney(st.total, cur), perPerson: fmtMoney(Math.round(st.total / Math.max(1, S.data.members.length)), cur),
      cats: st.byCat.map(([k, v]) => ({ label: EXPENSE_CATS[k] || "Other", share: v / st.total })),
      topPayer: top ? { name: top[0], amount: fmtMoney(top[1], cur) } : null, biggest: { desc: big.description, amount: fmtMoney(big.amount, cur) },
    };
  }
  // Each award goes to the leader, but nobody takes more than 2, so more of the crew gets a moment
  const ranked = (keys) => { const m = new Map(); for (const k of keys) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  const wins = new Map(), awards = [];
  const add = (title, list, one, many, fmt) => {
    const hit = list.find(([n, v]) => v > 0 && (wins.get(n) || 0) < 2);
    if (!hit) return;
    wins.set(hit[0], (wins.get(hit[0]) || 0) + 1);
    awards.push({ title, name: hit[0], detail: fmt ? fmt(hit[1]) : `${hit[1]} ${hit[1] === 1 ? one : many}`, color: color(hit[0]) });
  };
  add("Found the most places", ranked(places.map((p) => p.added_by)), "place added", "places added");
  add("Voted the most", ranked(S.data.votes.map((v) => v.voter)), "vote", "votes");
  add("Most trip tickets", ranked((S.data.visits || []).map((v) => v.member)), "ticket", "tickets");
  add("Top critic", ranked((S.data.ratings || []).map((x) => x.member)), "rating", "ratings");
  const pts = Object.entries(tripPoints()).sort((a, b) => b[1] - a[1]);
  if (pts[0] && pts[0][1] > (pts[1]?.[1] || 0)) { awards.unshift({ title: "Games champion", name: pts[0][0], detail: `${pts[0][1]} points`, color: color(pts[0][0]) }); wins.set(pts[0][0], 1); }
  const voted = awardWinners().map((r) => ({ title: r.category, name: r.winners.join(" & "), detail: `${r.votes} vote${r.votes === 1 ? "" : "s"}`, color: color(r.winners[0]) }));
  if (money) add("Paid the most", [...spendingStats(S.data.expenses).paid].sort((a, b) => b[1] - a[1]), "", "", (v) => fmtMoney(v, cur));
  return {
    trip: { name: t.name, destination: t.destination, dates: t.startDate ? `${tripDates()} ${new Date(t.startDate + "T12:00:00").getFullYear()}` : `${t.days} days` },
    crew: S.data.members.map((m) => ({ name: m.name, color: color(m.name) })),
    numbers, route: days.map((d, i) => ({ color: DAY_COLORS[i % DAY_COLORS.length], pts: d.geometry || [] })), stops, base: t.base,
    routeTitle: km ? `${km} km` : `${stops.length} stops`, routeSub: `${stops.length} stops over ${days.length || t.days} day${(days.length || t.days) === 1 ? "" : "s"}`,
    loved: fav ? { name: fav.p.name, yes: fav.yes, rating: fav.g?.avg || null } : null, topRated, money, awards, voted,
    endLine: `That's a wrap on ${t.destination.split(",")[0]}.`, url: location.host,
  };
}
async function openWrapped() {
  toast("Making your recap…", 1200);
  await loadGames(true).catch(() => {});
  try { await Promise.all([document.fonts.load("800 100px Inter"), document.fonts.load("600 50px Inter"), document.fonts.load("500 40px Inter")]); } catch {}
  const { drawWrapped } = await import("./wrapped.js");
  const slides = drawWrapped(wrappedData());
  const blobs = await Promise.all(slides.map((c) => new Promise((res) => c.toBlob(res, "image/png"))));
  const urls = blobs.map((b) => URL.createObjectURL(b));
  const slug = S.data.trip.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "trip";
  const files = blobs.map((b, k) => new File([b], `${slug}-recap-${k + 1}.png`, { type: "image/png" }));
  let i = 0;
  dialog(`<div class="wrap-view"><div class="wrap-bars">${urls.map((_, k) => `<i data-k="${k}"><b></b></i>`).join("")}</div>
    <div class="wrap-stage"><img id="wrapImg" alt=""><button class="wrap-nav prev" aria-label="Previous slide"></button><button class="wrap-nav next" aria-label="Next slide"></button></div>
    <div class="wrap-acts"><button class="btn orange" id="wrapShare">Share</button><button class="btn ghost" id="wrapSave">Save this one</button><button class="btn ghost" id="wrapAll">Save all ${urls.length}</button></div></div>`, (close) => {
    const show = (k) => {
      i = Math.max(0, Math.min(urls.length - 1, k));
      $("wrapImg").src = urls[i]; $("wrapImg").alt = `Trip recap, slide ${i + 1} of ${urls.length}`;
      document.querySelectorAll(".wrap-bars i").forEach((el, n) => el.classList.toggle("done", n <= i));
    };
    const save = (k) => { const a = document.createElement("a"); a.href = urls[k]; a.download = files[k].name; document.body.append(a); a.click(); a.remove(); };
    document.querySelector(".wrap-nav.prev").onclick = () => show(i - 1);
    document.querySelector(".wrap-nav.next").onclick = () => show(i + 1);
    document.querySelectorAll(".wrap-bars i").forEach((el) => (el.onclick = () => show(+el.dataset.k)));
    const key = (e) => { if (!$("wrapImg")) return removeEventListener("keydown", key); if (e.key === "ArrowRight") show(i + 1); if (e.key === "ArrowLeft") show(i - 1); };
    addEventListener("keydown", key);
    $("wrapSave").onclick = () => save(i);
    $("wrapAll").onclick = () => urls.forEach((_, k) => setTimeout(() => save(k), k * 250));
    $("wrapShare").onclick = async () => {
      if (navigator.canShare?.({ files })) { try { await navigator.share({ files, title: `${S.data.trip.name}, wrapped`, text: `Our trip, wrapped. Planned with Roamies: ${location.origin}` }); } catch {} }
      else { urls.forEach((_, k) => setTimeout(() => save(k), k * 250)); toast("This browser can't share pictures, so they were saved instead."); }
    };
    show(0);
  });
}

// ---- Trip notes: a shared board for anything the group should know ----
const NOTE_IDEAS = [["Wi-Fi", "Wi-Fi password: "], ["Meeting point", "Meeting point: "], ["Emergency contacts", "Emergency contacts: "], ["Buy there", "Things to buy there: "], ["House rules", "House rules: "]];
const linkify = (escaped) => escaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (u) => `<a href="${u}" target="_blank" rel="noopener nofollow">${u.length > 48 ? u.slice(0, 45) + "…" : u}</a>`);
function renderTripNotes() {
  const notes = S.data.notes || [];
  const draft = $("tnText")?.value || "";
  $("planNotes").innerHTML = `
    <div class="card-soft pk-head">
      <div class="pk-top"><span class="x-ico">${DOC_ICON.other}</span><div class="grow"><h2 class="h2">Trip notes</h2><p class="hint">Anything the group should know: the villa's Wi-Fi, where to meet, who to call. Everyone in the trip can read and add.</p></div></div>
      <form id="tnForm" class="tn-form" autocomplete="off"><textarea id="tnText" class="tn-text" rows="3" maxlength="1000" placeholder="Write a note for the group">${esc(draft)}</textarea>
        <div class="tn-row"><div class="pk-ideas tn-ideas">${NOTE_IDEAS.map(([k, v]) => `<button type="button" class="chip xs" data-tnidea="${esc(v)}">+ ${esc(k)}</button>`).join("")}</div><button class="btn orange" type="submit">Post</button></div></form>
    </div>
    ${notes.length ? `<ul class="tn-list">${notes.map((n) => `<li class="tn${n.pinned ? " pinned" : ""}" data-tn="${esc(n.id)}">
        <div class="tn-head">${avatar(n.member, "xs")}<b>${esc(n.member)}${n.member === S.me ? " (you)" : ""}</b><small>${esc(ago(n.created_at))}${n.updated_at ? " · edited" : ""}</small>${n.pinned ? `<span class="tn-pin">📌 Pinned</span>` : ""}${dots(n.id, 'data-kind="note"')}</div>
        <p class="tn-body">${linkify(esc(n.text)).replace(/\n/g, "<br>")}</p></li>`).join("")}</ul>`
      : `<div class="empty-state slim"><b>No notes yet</b>Start with the Wi-Fi password or where everyone meets.</div>`}`;
}
function wireTripNotes() {
  const box = $("planNotes");
  box.addEventListener("submit", (e) => {
    if (e.target.id !== "tnForm") return;
    e.preventDefault();
    const t = $("tnText").value.trim(); if (!t) return toast("Write something first");
    busy(e.target.querySelector("[type=submit]"), async () => { await S.store.addNote(S.tripId, t, S.me); $("tnText").value = ""; await reload(); toast("Note posted"); });
  });
  box.addEventListener("click", async (e) => {
    const idea = e.target.closest("[data-tnidea]");
    if (idea) { const ta = $("tnText"); ta.value = idea.dataset.tnidea + (ta.value ? "\n" + ta.value : ""); ta.focus(); ta.setSelectionRange(idea.dataset.tnidea.length, idea.dataset.tnidea.length); return; }
    if (!e.target.closest("[data-menu]")) return;
    const n = (S.data.notes || []).find((x) => x.id === e.target.closest("[data-tn]")?.dataset.tn); if (!n) return;
    const mineN = n.member === S.me;
    const opts = [["copy", "Copy text"], ...(mineN ? [["edit", "Edit"]] : []), ...(isOrg() ? [[n.pinned ? "unpin" : "pin", n.pinned ? "Unpin" : "Pin to the top"]] : []), ...(mineN || isOrg() ? [["del", "Delete", true]] : [])];
    const pick = await menuBox("Note", opts);
    if (pick === "copy") { try { await navigator.clipboard.writeText(n.text); toast("Copied"); } catch { toast("Couldn't copy"); } }
    if (pick === "pin" || pick === "unpin") busy(null, async () => { await S.store.updateNote(S.tripId, n.id, { pinned: pick === "pin" }); await reload(); });
    if (pick === "del") busy(null, async () => { await S.store.deleteNote(S.tripId, n.id); await reload(); toast("Note deleted"); });
    if (pick === "edit") dialog(`<h2 class="h2">Edit note</h2><form id="tnEdit" autocomplete="off"><textarea id="tnEditText" class="tn-text" rows="5" maxlength="1000">${esc(n.text)}</textarea><div class="dlg-actions"><button type="button" class="btn ghost" id="tnCancel">Cancel</button><button class="btn orange" type="submit">Save</button></div></form>`, (close) => {
      $("tnCancel").onclick = close;
      $("tnEdit").onsubmit = (ev) => { ev.preventDefault(); const t = $("tnEditText").value.trim(); if (!t) return toast("Write something first"); busy(ev.target.querySelector("[type=submit]"), async () => { await S.store.updateNote(S.tripId, n.id, { text: t }, S.me); close(); await reload(); toast("Saved"); }); };
    });
  });
}

// ---- Trip documents (in the trip's Google Drive) ----
const DOC_ICON = {
  tickets: ti("ticket"),
  stay: ti("bed"),
  ids: ti("id"),
  other: ti("file-text"),
};
const DOC_CAT = { tickets: "Tickets", stay: "Stay", ids: "IDs & visas", other: "Other" };
const LOCK = ti("lock");
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const docUrl = (d, what, dl) => `/api/trips/${S.tripId}/docs/${d.id}/${what}${dl ? "?dl=1" : ""}`;
function renderDocs() {
  const docs = S.data.docs || [], t = S.data.trip;
  const head = `<div class="card-soft pk-head"><div class="pk-top"><span class="x-ico">${DOC_ICON.other}</span><div class="grow"><h2 class="h2">Trip documents</h2><p class="hint">Tickets, hotel bookings and ID copies in one place, kept in the trip's Google Drive. Mark a document private and only you and the organizers can open it.</p></div></div>
    ${S.store.demo ? `<p class="org-note">Documents are kept in Google Drive, so they work on the live app, not in the demo.</p>`
      : !t.tripDrive ? (isOrg() ? `<p class="hint doc-need">Connect a Google Drive for the trip first. Photos use it too.</p><a class="btn orange" href="/api/drive/connect?trip=${S.tripId}&kind=trip">Connect the trip's Drive</a>` : `<p class="org-note">An organizer needs to connect the trip's Google Drive first (in Photos).</p>`)
      : `<button class="btn orange doc-add" id="docAdd">${PH_ICON.up}Add a document</button>`}
  </div>`;
  const groups = Object.keys(DOC_CAT).map((k) => [k, docs.filter((d) => d.category === k)]).filter(([, l]) => l.length);
  $("planDocs").innerHTML = head + (docs.length ? groups.map(([k, l]) => `<div class="doc-group"><h3 class="trip-sub">${DOC_CAT[k]} <span class="adm-n">${l.length}</span></h3><ul class="doc-list">${l.map((d) => `
    <li class="doc-row" data-doc="${esc(d.id)}">
      <button class="doc-open" data-act="open" aria-label="Open ${esc(d.title)}">
        <span class="doc-thumb">${DOC_ICON[d.category] || DOC_ICON.other}${/^image\/(jpeg|png|webp|gif)$|^application\/pdf$/.test(d.mime) ? `<img src="${docUrl(d, "thumb")}" alt="" loading="lazy">` : ""}</span>
        <span class="grow"><b>${esc(d.title)}${d.private ? `<i class="doc-lock" title="Only the person who added it and the organizers can open it">${LOCK}</i>` : ""}</b><small>${esc(d.uploader)} · ${esc(new Date(d.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }))} · ${d.mime === "application/pdf" ? "PDF" : "Photo"}${d.size ? ` · ${fmtSize(d.size)}` : ""}</small></span>
      </button>
      ${dots(d.id, 'data-kind="doc"')}
    </li>`).join("")}</ul></div>`).join("")
    : t.tripDrive && !S.store.demo ? `<div class="empty-state slim"><b>No documents yet</b>Add train tickets, the hotel booking or anything the group needs on the trip.</div>` : "");
  // No preview from Drive? Show the icon instead (inline onerror is blocked by the page's security rules)
  $("planDocs").querySelectorAll(".doc-thumb img").forEach((img) => img.addEventListener("error", () => img.remove(), { once: true }));
}
function docDialog(file) {
  const base = file.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 100);
  const guess = /ticket|boarding|pnr|flight|train|bus|irctc/i.test(file.name) ? "tickets" : /hotel|booking|airbnb|stay|resort|hostel/i.test(file.name) ? "stay" : /passport|aadhaar|aadhar|visa|licen[cs]e|\bid\b|pan card/i.test(file.name) ? "ids" : "other";
  dialog(`<h2 class="h2">Add a document</h2>
    <form id="docForm" autocomplete="off" class="doc-form">
      <div class="doc-file">${DOC_ICON.other}<span class="grow"><b>${esc(file.name)}</b><small>${fmtSize(file.size)}</small></span></div>
      <label>Name <input id="docTitle" class="pill-input plain" maxlength="100" value="${esc(base)}"></label>
      <div><span class="doc-lbl">What is it?</span><div class="seg wide doc-cats" id="docCats">${Object.entries(DOC_CAT).map(([k, v]) => `<button type="button" data-c="${k}" class="${k === guess ? "on" : ""}">${v}</button>`).join("")}</div></div>
      <label class="switch"><input type="checkbox" id="docPrivate" ${guess === "ids" ? "checked" : ""}><span></span>Private: only me and the organizers can open it</label>
      <div class="doc-progress" id="docProg" hidden><i></i></div>
      <div class="dlg-actions"><button type="button" class="btn ghost" id="docCancel">Cancel</button><button class="btn orange" type="submit">Upload</button></div>
    </form>`, (close) => {
    let cat = guess, busyUp = false;
    $("docCancel").onclick = () => { if (!busyUp) close(); };
    $("docCats").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; cat = b.dataset.c; $("docCats").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); if (cat === "ids") $("docPrivate").checked = true; };
    $("docForm").onsubmit = async (e) => {
      e.preventDefault(); if (busyUp) return;
      const btn = e.target.querySelector("[type=submit]"); busyUp = true; btn.disabled = true; btn.textContent = "Uploading…";
      $("docProg").hidden = false;
      try {
        const mime = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "image/jpeg");
        const { id, uploadUrl } = await S.store.startDoc(S.tripId, { name: file.name, mime, size: file.size, title: $("docTitle").value.trim(), category: cat, private: $("docPrivate").checked });
        const f = await putFile(uploadUrl, file, (p) => { const bar = $("docProg")?.querySelector("i"); if (bar) bar.style.width = `${Math.round(p * 100)}%`; });
        await S.store.doneDoc(S.tripId, id, f.id);
        close(); await reload(); toast("Document added");
      } catch (err) { toast(err.message || "Upload failed"); busyUp = false; btn.disabled = false; btn.textContent = "Upload"; }
    };
  });
}
function docEditDialog(d) {
  dialog(`<h2 class="h2">Edit document</h2><form id="docEdit" class="doc-form" autocomplete="off">
      <label>Name <input id="deTitle" class="pill-input plain" maxlength="100" value="${esc(d.title)}"></label>
      <div><span class="doc-lbl">What is it?</span><div class="seg wide doc-cats" id="deCats">${Object.entries(DOC_CAT).map(([k, v]) => `<button type="button" data-c="${k}" class="${k === d.category ? "on" : ""}">${v}</button>`).join("")}</div></div>
      <label class="switch"><input type="checkbox" id="dePrivate" ${d.private ? "checked" : ""}><span></span>Private: only the person who added it and the organizers</label>
      <div class="dlg-actions"><button type="button" class="btn ghost" id="deCancel">Cancel</button><button class="btn orange" type="submit">Save</button></div></form>`, (close) => {
    let cat = d.category;
    $("deCancel").onclick = close;
    $("deCats").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; cat = b.dataset.c; $("deCats").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); };
    $("docEdit").onsubmit = (e) => { e.preventDefault(); busy(e.target.querySelector("[type=submit]"), async () => { await S.store.updateDoc(S.tripId, d.id, { title: $("deTitle").value.trim(), category: cat, private: $("dePrivate").checked }); close(); await reload(); toast("Saved"); }); };
  });
}
function docOpen(d) {
  if (d.mime === "application/pdf" || !/^image\/(jpeg|png|webp|gif)$/.test(d.mime)) { window.open(docUrl(d, "file", !/^application\/pdf$/.test(d.mime)), "_blank", "noopener"); return; }
  dialog(`<div class="ph-view"><div class="ph-stage"><img src="${docUrl(d, "file")}" alt="${esc(d.title)}"></div>
    <div class="ph-info"><div><b>${esc(d.title)}</b><span>${esc(d.uploader)} · ${esc(DOC_CAT[d.category] || "Other")}</span></div><div class="ph-tools"><a class="btn ghost" href="${docUrl(d, "file", true)}">Download</a></div></div></div>`, () => {});
  $("dialog").classList.add("ph-dialog");
  const obs = new MutationObserver(() => { if ($("dialog").hidden) { $("dialog").classList.remove("ph-dialog"); obs.disconnect(); } });
  obs.observe($("dialog"), { attributes: true, attributeFilter: ["hidden"] });
}
function wireDocs() {
  const pick = document.createElement("input"); pick.type = "file"; pick.accept = "application/pdf,image/*"; pick.hidden = true; document.body.appendChild(pick);
  pick.onchange = () => { const f = pick.files[0]; pick.value = ""; if (!f) return; if (f.size > 25 * 1048576) return toast("Documents can be up to 25 MB"); docDialog(f); };
  $("planDocs").addEventListener("click", async (e) => {
    if (e.target.closest("#docAdd")) return pick.click();
    const row = e.target.closest("[data-doc]"); if (!row) return;
    const d = (S.data.docs || []).find((x) => x.id === row.dataset.doc); if (!d) return;
    if (e.target.closest("[data-act=open]")) return docOpen(d);
    if (e.target.closest("[data-menu]")) {
      const can = d.mine || isOrg();
      const pickd = await menuBox(d.title, [["open", "Open"], ["dl", "Download"], ...(can ? [["edit", "Rename or change"], ["del", "Delete", true]] : [])]);
      if (pickd === "open") docOpen(d);
      if (pickd === "dl") { const a = document.createElement("a"); a.href = docUrl(d, "file", true); document.body.appendChild(a); a.click(); a.remove(); }
      if (pickd === "edit") docEditDialog(d);
      if (pickd === "del") { if (await confirmBox(`${d.title} is moved to the trip Drive's bin and removed for everyone.`, "Delete", { title: "Delete this document?", danger: true })) await busy(null, async () => { await S.store.deleteDoc(S.tripId, d.id); await reload(); toast("Deleted"); }); }
    }
  });
}

// ---- Reminders (and phone notifications) ----
function defaultReminderTime() {
  const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function renderReminders() {
  const all = S.data.reminders || [];
  const up = all.filter((r) => !r.sent), past = all.filter((r) => r.sent).reverse().slice(0, 10);
  $("planReminders").innerHTML = `
    <div id="notifSlot"></div>
    <div class="card-soft">
      <div class="pk-top"><span class="x-ico">${XI.bell}</span><div class="grow"><h2 class="h2">Remind the group</h2><p class="hint">Pops up on everyone's phone at the time you pick. Good for checkout times, early starts and bookings.</p></div></div>
      <form id="rmForm" class="rm-form" autocomplete="off">
        <input id="rmText" class="pill-input plain" placeholder="Checkout at 11, bags in the lobby" maxlength="140">
        <div class="rm-row"><input id="rmAt" type="datetime-local" class="pill-input plain" value="${defaultReminderTime()}"><button class="btn orange" type="submit">Set reminder</button></div>
      </form>
    </div>
    <div class="sec-head"><h2 class="h1">Coming up</h2></div>
    ${up.length ? `<ul class="rm-list">${up.map((r) => `<li class="rm-item"><span class="rm-when"><b>${esc(new Date(r.fire_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</b><small>${esc(new Date(r.fire_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }))}</small></span><div class="grow"><b>${esc(r.text)}</b><small>Set by ${esc(r.created_by || "someone")}</small></div>${canEditOwn(r.created_by) ? `<button class="round sm" data-rmdel="${esc(r.id)}" aria-label="Delete reminder">${X_ICON}</button>` : ""}</li>`).join("")}</ul>`
      : `<div class="empty-state slim"><b>No reminders yet</b>Set one above. On trip days, Roamies also sends a morning note with what's planned.</div>`}
    ${past.length ? `<details class="rm-past"><summary>Sent recently (${past.length})</summary><ul class="rm-list">${past.map((r) => `<li class="rm-item sent"><span class="rm-when"><b>${esc(new Date(r.fire_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</b><small>${esc(new Date(r.fire_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }))}</small></span><div class="grow"><b>${esc(r.text)}</b></div></li>`).join("")}</ul></details>` : ""}`;
  renderNotifCard($("notifSlot"));
}
function wireReminders() {
  const box = $("planReminders");
  box.addEventListener("submit", async (e) => {
    if (e.target.id !== "rmForm") return;
    e.preventDefault();
    const t = $("rmText").value.trim(), at = $("rmAt").value;
    if (!t) return toast("Write the reminder first");
    if (!at) return toast("Pick a date and time");
    const when = new Date(at);
    if (when < new Date()) return toast("Pick a time in the future");
    await busy(e.target.querySelector("button[type=submit]"), async () => {
      await S.store.addReminder(S.tripId, t, when.toISOString(), S.me); await reload();
      toast(`Set for ${whenText(when.toISOString())}`);
      if ((await pushStatus()) === "off") setTimeout(() => toast("Turn on notifications on this phone to get it too.", 3600), 2700);
    });
  });
  box.addEventListener("click", (e) => {
    const d = e.target.closest("[data-rmdel]");
    if (d) busy(d, async () => { await S.store.deleteReminder(S.tripId, d.dataset.rmdel); await reload(); toast("Reminder deleted"); });
  });
}
// Phone notifications on this device
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
async function pushStatus() {
  if (S.store.demo) return "demo";
  if (!("serviceWorker" in navigator) || !("Notification" in window)) return isIOS() && !standalone() ? "ios-install" : "unsupported";
  if (!("PushManager" in window)) return isIOS() && !standalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub ? "on" : "off";
}
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function pushOn() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for Roamies in this browser's settings" : "Notifications weren't allowed");
  const key = await S.store.pushKey();
  if (!key) throw new Error("Notifications aren't switched on on the server yet");
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await S.store.pushSubscribe(sub.toJSON(), new Date().getTimezoneOffset());
}
async function pushOff() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await S.store.pushUnsubscribe(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}
// Keep the phone's time zone up to date (it changes when you travel)
async function pushRefresh() {
  try { if ((await pushStatus()) !== "on") return; const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) await S.store.pushSubscribe(sub.toJSON(), new Date().getTimezoneOffset()); } catch {}
}
async function renderNotifCard(slot) {
  if (!slot) return;
  const st = await pushStatus();
  const msg = {
    demo: ["Notifications", "Reminders reach phones on the live app, not in the demo.", ""],
    "ios-install": ["Get reminders on your iPhone", "First add Roamies to your Home Screen: tap Share, then “Add to Home Screen”. Open it from there and turn notifications on.", ""],
    unsupported: ["Notifications", "This browser can't show notifications. Try Chrome, or Safari on an iPhone with Roamies added to the Home Screen.", ""],
    denied: ["Notifications are blocked", "Allow notifications for this site in your browser settings, then come back here.", ""],
    off: ["Notifications are off on this device", "Turn them on to get reminders and a morning note on trip days.", `<button class="btn orange" data-push="on">${XI.bell}Turn on</button>`],
    on: ["Notifications are on", "Reminders and the morning note come to this device.", `<button class="btn ghost" data-push="test">Send a test</button><button class="btn ghost" data-push="off">Turn off</button>`],
  }[st];
  slot.innerHTML = `<div class="card-soft notif-card ${st}"><span class="x-ico${st === "on" ? " on" : ""}">${XI.bell}</span><div class="grow"><b>${msg[0]}</b><p class="hint">${msg[1]}</p>${msg[2] ? `<div class="notif-acts">${msg[2]}</div>` : ""}</div></div>`;
  slot.onclick = async (e) => {
    const b = e.target.closest("[data-push]"); if (!b) return;
    await busy(b, async () => {
      if (b.dataset.push === "on") { await pushOn(); toast("Notifications are on"); }
      if (b.dataset.push === "off") { await pushOff(); toast("Notifications are off on this device"); }
      if (b.dataset.push === "test") { await S.store.pushTest(); toast("Sent. It should pop up in a moment."); }
      renderNotifCard(slot);
    });
  };
}

// ---- Quick polls (Home) ----
S.showClosedPolls = false;
function renderPolls() {
  const polls = S.data.polls || [];
  const open = polls.filter((p) => !p.closed), closed = polls.filter((p) => p.closed);
  $("pollsBox").innerHTML = polls.length ? `
    <div class="sec-head"><h2 class="h1">Polls</h2><button class="link" id="pollNew">+ Ask the group</button></div>
    <div class="polls">${open.map(pollCard).join("")}</div>
    ${closed.length ? `<button class="link poll-more" id="pollClosedT">${S.showClosedPolls ? "Hide" : "Show"} ${closed.length} closed poll${closed.length > 1 ? "s" : ""}</button>${S.showClosedPolls ? `<div class="polls">${closed.map(pollCard).join("")}</div>` : ""}` : ""}`
    : "";
  const openN = open.length;
  $("pollQuick").innerHTML = `${XI.poll}<span>${openN ? `Polls · ${openN}` : "Poll"}</span>`;
  $("pollQuick").title = openN ? "See the open polls" : "Can't agree on something? Ask the group";
}
function pollCard(p) {
  const total = p.votes.length, mine = p.votes.find((v) => v.member === S.me)?.choice;
  const counts = p.options.map((_, i) => p.votes.filter((v) => v.choice === i).length);
  const top = Math.max(...counts);
  const deadline = p.closes_at && !p.closed ? `Closes ${whenText(p.closes_at)}` : p.closed ? "Closed" : "";
  return `<div class="poll${p.closed ? " closed" : ""}" data-poll="${esc(p.id)}">
    <div class="poll-head"><div class="grow"><b>${esc(p.question)}</b><small>${esc(p.created_by || "Someone")} asked${deadline ? ` · ${esc(deadline)}` : ""} · ${total} vote${total === 1 ? "" : "s"}</small></div>${canEditOwn(p.created_by) ? dots(p.id, 'data-kind="poll"') : ""}</div>
    <div class="poll-opts">${p.options.map((o, i) => {
      const who = p.votes.filter((v) => v.choice === i).map((v) => v.member);
      const pct = total ? Math.round((counts[i] / total) * 100) : 0;
      const win = p.closed && total && counts[i] === top;
      return `<button class="poll-opt${mine === i ? " mine" : ""}${win ? " win" : ""}" data-choice="${i}" ${p.closed ? "disabled" : ""} aria-pressed="${mine === i}">
        <i class="poll-fill" style="width:${pct}%"></i>
        <span class="poll-tick">${mine === i ? XI.check : ""}</span><span class="poll-label">${esc(o)}</span>
        <span class="poll-faces">${who.slice(0, 3).map((n) => avatar(n, "xs")).join("")}</span><span class="poll-n">${counts[i]}</span></button>`;
    }).join("")}</div>
  </div>`;
}
function pollDialog() {
  const row = (i, v = "") => `<div class="poll-in"><input class="pill-input plain" maxlength="60" placeholder="Choice ${i + 1}" value="${esc(v)}">${i > 1 ? `<button type="button" class="round sm" data-rmopt aria-label="Remove choice">${X_ICON}</button>` : ""}</div>`;
  dialog(`<h2 class="h2">Ask the group</h2>
    <form id="pollForm" autocomplete="off">
      <label>Question <input id="pollQ" class="pill-input plain" maxlength="140" placeholder="Where should we eat on Friday?"></label>
      <div class="poll-ins" id="pollIns">${row(0)}${row(1)}</div>
      <button type="button" class="link" id="pollAdd">+ Add a choice</button>
      <label>Voting closes
        <select id="pollEnd"><option value="">When I close it</option><option value="1">In 1 hour</option><option value="tonight">Tonight at 9 pm</option><option value="24">In 24 hours</option><option value="72">In 3 days</option></select>
      </label>
      <div class="dlg-actions"><button type="button" class="btn ghost" id="pollCancel">Cancel</button><button class="btn orange" type="submit">Ask</button></div>
    </form>`, (close) => {
    $("pollCancel").onclick = close;
    setTimeout(() => $("pollQ").focus(), 60);
    $("pollAdd").onclick = () => { const n = $("pollIns").children.length; if (n >= 6) return toast("6 choices at most"); $("pollIns").insertAdjacentHTML("beforeend", row(n)); $("pollIns").lastElementChild.querySelector("input").focus(); };
    $("pollIns").onclick = (e) => { if (e.target.closest("[data-rmopt]")) e.target.closest(".poll-in").remove(); };
    $("pollForm").onsubmit = async (e) => {
      e.preventDefault();
      const question = $("pollQ").value.trim();
      const options = [...$("pollIns").querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
      if (!question) return toast("Write the question");
      if (options.length < 2) return toast("Give at least 2 choices");
      const end = $("pollEnd").value;
      let closesAt = null;
      if (end === "tonight") { const d = new Date(); d.setHours(21, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); closesAt = d.toISOString(); }
      else if (end) closesAt = new Date(Date.now() + +end * 3600000).toISOString();
      await busy(e.target.querySelector("button[type=submit]"), async () => { await S.store.addPoll(S.tripId, { question, options, closesAt }, S.me); close(); await reload(); toast("Poll added. Everyone can vote now."); });
    };
  });
}
function wirePolls() {
  $("pollsBox").addEventListener("click", async (e) => {
    if (e.target.closest("#pollNew")) return pollDialog();
    if (e.target.closest("#pollClosedT")) { S.showClosedPolls = !S.showClosedPolls; return renderPolls(); }
    const card = e.target.closest("[data-poll]"); if (!card) return;
    const p = (S.data.polls || []).find((x) => x.id === card.dataset.poll); if (!p) return;
    const opt = e.target.closest("[data-choice]");
    if (opt) {
      const i = +opt.dataset.choice, mine = p.votes.find((v) => v.member === S.me)?.choice;
      return busy(null, async () => { await S.store.votePoll(S.tripId, p.id, mine === i ? -1 : i, S.me); await reload(); });
    }
    if (e.target.closest("[data-menu]")) {
      const pick = await menuBox(p.question, [p.closed ? ["open", "Open voting again"] : ["close", "Close voting"], ["del", "Delete poll", true]]);
      if (pick === "close" || pick === "open") await busy(null, async () => { await S.store.closePoll(S.tripId, p.id, pick === "close"); await reload(); });
      if (pick === "del") await busy(null, async () => { await S.store.deletePoll(S.tripId, p.id); await reload(); toast("Poll deleted"); });
    }
  });
}

// ---- Notes on a place ----
function commentsHtml(pid) {
  const list = (S.data.comments || []).filter((c) => c.place_id === pid);
  return `<div class="notes" id="pNotes">
    <h3 class="notes-h">Notes${list.length ? ` <span>${list.length}</span>` : ""}</h3>
    ${list.length ? `<ul class="notes-list">${list.map((c) => `<li>${avatar(c.member, "xs")}<div class="grow"><div class="notes-meta"><b>${esc(c.member)}</b><small>${esc(ago(c.created_at))}</small></div><p>${esc(c.text)}</p></div>${canEditOwn(c.member) ? `<button class="round sm" data-cdel="${esc(c.id)}" aria-label="Delete note">${X_ICON}</button>` : ""}</li>`).join("")}</ul>` : `<p class="hint">Tips for the group: opening times, what to order, where to park.</p>`}
    <form class="notes-form" id="pNoteForm" autocomplete="off"><input id="pNoteText" class="pill-input plain" maxlength="400" placeholder="Add a note"><button class="round orange-round" type="submit" aria-label="Post note">${XI.send}</button></form>
  </div>`;
}
function wireComments(pid) {
  $("pNoteForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = $("pNoteText").value.trim(); if (!t) return;
    await busy(e.target.querySelector("button"), async () => { await S.store.addComment(S.tripId, pid, t, S.me); $("pNoteText").value = ""; await reload(); });
  });
  $("pNotes")?.addEventListener("click", (e) => {
    const d = e.target.closest("[data-cdel]");
    if (d) busy(d, async () => { await S.store.deleteComment(S.tripId, d.dataset.cdel); await reload(); });
  });
}

// ---- Live location on the Map ----
const LIVE = { watch: null, last: null, sentAt: 0, until: null, layer: null, poll: null, list: [] };
const liveKey = () => `gtp-live-${S.tripId}`;
function liveSharing() { return LIVE.until && LIVE.until > nowIso(); }
async function liveSend(pos, minutes) {
  const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords;
  const moved = LIVE.last ? haversineKm({ lat, lon }, LIVE.last) * 1000 : Infinity;
  if (!minutes && moved < 25 && Date.now() - LIVE.sentAt < 60000) return;
  LIVE.last = { lat, lon }; LIVE.sentAt = Date.now();
  try {
    const r = await S.store.shareLocation(S.tripId, { lat, lon, acc, minutes }, S.me);
    if (r?.until) { LIVE.until = r.until; ls.set(liveKey(), r.until); }
  } catch (e) { if (/how long/i.test(e.message)) liveStop(true); }
  liveRefresh();
}
function liveStart(minutes) {
  if (!navigator.geolocation) return toast("This browser can't share location");
  let first = true;
  LIVE.watch && navigator.geolocation.clearWatch(LIVE.watch);
  LIVE.watch = navigator.geolocation.watchPosition((pos) => { liveSend(pos, first ? minutes : 0); first = false; if (!liveSharing() && !minutes) liveStop(true); },
    (err) => { toast(err.code === 1 ? "Location is blocked for Roamies. Allow it in your browser settings." : "Couldn't get your location"); liveStop(true); },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
  if (minutes) LIVE.until = new Date(Date.now() + minutes * 60000).toISOString();
  renderLiveBtn();
}
async function liveStop(quiet) {
  if (LIVE.watch != null) navigator.geolocation.clearWatch(LIVE.watch);
  LIVE.watch = null; LIVE.until = null; LIVE.last = null; ls.set(liveKey(), null);
  try { await S.store.stopLocation(S.tripId); } catch {}
  if (!quiet) toast("Stopped sharing your location");
  renderLiveBtn(); liveRefresh();
}
function liveResume() {
  const until = ls.get(liveKey(), null);
  if (until && until > nowIso()) { LIVE.until = until; liveStart(0); } else renderLiveBtn();
}
function renderLiveBtn() {
  const b = $("liveBtn"); if (!b) return;
  const on = liveSharing();
  b.classList.toggle("on", !!on);
  b.title = on ? "You're sharing your location" : "Share my location";
  b.innerHTML = `${XI.live}<span>${on ? "Sharing location" : "Share location"}</span>`;
}
function liveDialog() {
  if (liveSharing()) {
    return dialog(`<h2 class="h2">You're sharing your location</h2><p class="hint">People in this trip can see you on the map until ${esc(new Date(LIVE.until).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}, while Roamies is open on this phone.</p>
      <div class="dlg-actions"><button class="btn ghost" id="lvKeep">Keep sharing</button><button class="btn danger" id="lvStop">Stop sharing</button></div>`, (close) => {
      $("lvKeep").onclick = close; $("lvStop").onclick = () => { close(); liveStop(); };
    });
  }
  const tonight = (() => { const d = new Date(); d.setHours(23, 59, 0, 0); return Math.max(30, Math.round((d - Date.now()) / 60000)); })();
  dialog(`<h2 class="h2">Share where you are</h2>
    <p class="hint">Handy when the group splits up. Only people in this trip see you, and only while Roamies is open on this phone. It stops by itself.</p>
    <div class="menu-list"><button class="menu-item" data-min="60">For 1 hour</button><button class="menu-item" data-min="240">For 4 hours</button><button class="menu-item" data-min="${tonight}">Until tonight</button><button class="menu-item ghost" data-min="">Cancel</button></div>`, (close) => {
    $("dialogBody").querySelectorAll("[data-min]").forEach((b) => (b.onclick = () => { close(); if (b.dataset.min) { liveStart(+b.dataset.min); toast("Sharing your location with the trip"); } }));
  });
}
async function liveRefresh() {
  if (!bigMap || S.tab !== "map" || !S.tripId) return;
  try { LIVE.list = await S.store.locations(S.tripId); } catch { return; }
  LIVE.layer ||= L.layerGroup().addTo(bigMap);
  LIVE.layer.clearLayers();
  for (const l of LIVE.list) {
    const me = l.member === S.me;
    const html = `<div class="live-pin${me ? " me" : ""}">${avatar(l.member, "sm")}<span class="live-tag">${esc(me ? "You" : l.member)} · ${esc(ago(l.updated_at))}</span></div>`;
    L.marker([l.lat, l.lon], { icon: L.divIcon({ className: "", html, iconSize: [36, 36], iconAnchor: [18, 18] }), title: `${me ? "You" : l.member}, shared location`, keyboard: false, zIndexOffset: 1000 }).addTo(LIVE.layer);
    if (l.acc && l.acc < 1500) L.circle([l.lat, l.lon], { radius: l.acc, color: "#2f6fe4", weight: 1, opacity: .4, fillOpacity: .06, interactive: false }).addTo(LIVE.layer);
  }
  const n = LIVE.list.filter((l) => l.member !== S.me).length;
  const c = $("liveCount"); if (c) { c.hidden = !n; c.textContent = `${n} sharing`; }
}
function liveOnMapTab(on) {
  clearInterval(LIVE.poll);
  if (on) { liveRefresh(); LIVE.poll = setInterval(() => { if (!document.hidden) liveRefresh(); }, 20000); }
}
function liveFocusFriends() {
  if (!LIVE.list.length || !bigMap) return;
  const b = L.latLngBounds(LIVE.list.map((l) => [l.lat, l.lon]));
  bigMap.fitBounds(b.pad(0.4), { maxZoom: 16 });
}

// ---- the trip's link-preview picture: drawn here when the trip changes, kept on the server for chat apps ----
const OG_V = "1";
function ogHash() {
  const t = S.data.trip;
  return (hashStr([OG_V, t.name, t.destination, t.startDate || "", t.days, S.data.members.length].join("|")) >>> 0).toString(36).padStart(6, "0");
}
async function refreshOg() {
  if (S.store?.demo || !S.data || !navigator.onLine) return;
  const h = ogHash(), id = S.tripId;
  if (S.data.trip.ogHash === h || S.ogBusy === h) return;
  S.ogBusy = h;
  try {
    const t = S.data.trip, ms = S.data.members;
    const cats = {}; for (const p of S.data.places) if (p.category && p.category !== "stay") cats[p.category] = (cats[p.category] || 0) + 1;
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0] || "beach";
    const canvas = await drawOgCard({
      pill: "You're invited", title: t.name, line: [t.destination, tripDates()].filter(Boolean).join(" · "),
      people: ms.map((m) => m.name), peopleText: ms.length > 1 ? `${ms.length} friends planning` : "Planning now",
      category: top, seed: t.id, sceneName: t.destination,
    });
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.86));
    if (!blob || id !== S.tripId) return;
    const r = await fetch(`/api/trips/${id}/og?h=${h}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: blob });
    if (r.ok && S.data?.trip && id === S.tripId) S.data.trip.ogHash = h;
  } catch {} finally { if (S.ogBusy === h) S.ogBusy = null; }
}

// ---- visitor counter (no cookies): one count per page type per load ----
const hitDone = new Set();
function hit(p) {
  if (hitDone.has(p) || S.store?.demo) return; hitDone.add(p);
  fetch("/api/hit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p }), keepalive: true }).catch(() => {});
}

// ---- view-only page link (organizers) and copying a trip ----
function renderShareCard() {
  const box = $("shareCard"); if (!box) return;
  if (!isOrg()) { box.innerHTML = ""; return; }
  const t = S.data.trip.shareToken;
  const url = t ? `${location.origin}/v/${t}` : "";
  box.innerHTML = `<div class="card-soft share-card">
    <div class="pk-top"><span class="x-ico">${I.route}</span><div class="grow"><h2 class="h2">View-only page</h2><p class="hint">A page anyone with the link can open without signing in: the day plan and map. No names, money or votes are shown.</p></div></div>
    ${t ? `<div class="copy-row"><input class="pill-input plain" readonly value="${esc(url)}" id="shareUrl"><button class="btn orange" id="shareCopy">Copy</button></div>
      <div class="share-acts"><a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Open page</a><button class="btn ghost danger" id="shareOff">Turn off link</button></div>`
      : `<button class="btn orange" id="shareOn">Make a view-only link</button>`}
    <button class="sm-row gal-row" id="galToggle" role="switch" aria-checked="${!!S.data.trip.gallery}"><span class="sm-ic">${GAL_IC}</span><span class="grow"><b>Show in the public gallery</b><small>${S.data.trip.gallery ? "Listed. Anyone can find and copy this plan." : "Others can find and copy this plan. People, money and votes stay private."}</small></span><span class="sm-switch${S.data.trip.gallery ? " on" : ""}" aria-hidden="true"></span></button>
    <a class="link gal-link" href="/gallery" target="_blank" rel="noopener">See the gallery</a>
  </div>`;
  $("galToggle").addEventListener("click", (e) => {
    const b = e.currentTarget;
    if (S.data.trip.gallery) return busy(b, async () => { await S.store.setGallery(S.tripId, false); await reload(); toast("Taken out of the gallery"); });
    dialog(`<h2 class="h2">List in the gallery</h2><p class="dlg-text">The day plan and places go public, with the trip's name. People, money, votes, notes and the invite link don't.</p>
      <form id="galForm" autocomplete="off"><label>A line about the trip <span class="opt-l">optional</span><input id="galBlurb" class="pill-input plain" maxlength="200" placeholder="4 chill days in North Goa with lots of beach time"></label>
      <div class="dlg-actions"><button type="button" class="btn ghost" id="galCancel">Cancel</button><button class="btn orange" type="submit">List it</button></div></form>`, (close) => {
      $("galCancel").onclick = close;
      $("galForm").onsubmit = (ev) => { ev.preventDefault(); busy(ev.target.querySelector("[type=submit]"), async () => { await S.store.setGallery(S.tripId, true, $("galBlurb").value.trim()); close(); await reload(); toast("Listed in the gallery. Thanks for sharing!"); }); };
    });
  });
  $("shareOn")?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await S.store.setPublic(S.tripId, true); await reload(); toast("Link made. Copy it and send it to anyone."); }));
  $("shareCopy")?.addEventListener("click", () => copy(url));
  $("shareOff")?.addEventListener("click", (e) => { const b = e.currentTarget; if (!confirmInline(b, "Tap again to turn off")) return; busy(b, async () => { await S.store.setPublic(S.tripId, false); await reload(); toast("Link turned off. It won't open any more."); }); });
}
function renderCopyCard() {
  const box = $("copyCard"); if (!box) return;
  box.innerHTML = `<div class="card-soft copy-card"><div class="pk-top"><span class="x-ico">${I.spark}</span><div class="grow"><h2 class="h2">Use this plan again</h2><p class="hint">Make your own trip with the same places and days, for another group or another time. Votes, money and people aren't copied.</p></div></div><button class="btn ghost" id="copyTripBtn">Make a copy</button></div>`;
  $("copyTripBtn").onclick = () => dialog(`<h2 class="h2">Make a copy</h2><form id="copyForm" autocomplete="off"><label>Name of the new trip <input id="copyName" class="pill-input plain" maxlength="80" value="${esc(`${S.data.trip.name} (copy)`)}"></label><div class="dlg-actions"><button type="button" class="btn ghost" id="copyCancel">Cancel</button><button class="btn orange" type="submit">Make copy</button></div></form>`, (close) => {
    $("copyCancel").onclick = close;
    $("copyForm").onsubmit = (e) => { e.preventDefault(); busy(e.target.querySelector("[type=submit]"), async () => { const r = await S.store.copyTrip(S.tripId, $("copyName").value.trim()); close(); location.hash = r.id; toast("Your copy is ready. Invite people and change anything."); }); };
  });
}
async function copyFromLink(token) {
  try {
    const r = await S.store.copyFromPublic(token);
    history.replaceState(null, "", location.pathname + "#" + r.id);
    toast("Your copy of the plan is ready. Invite your friends!", 4200);
    openTrip(r.id);
  } catch (e) { toast(e.message || "Couldn't copy that plan"); history.replaceState(null, "", location.pathname); showHome(); }
}

// ---- theme: auto / light / dark ----
function applyTheme(t) {
  try { localStorage.setItem("gtp-theme", t); } catch {}
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#121417" : "#ffffff";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => { let t = "auto"; try { t = localStorage.getItem("gtp-theme") || "auto"; } catch {} if (t === "auto") applyTheme("auto"); });
// ---- Install as an app (PWA) ----
let installEvt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; renderInstallCard(); });
addEventListener("appinstalled", () => { installEvt = null; renderInstallCard(); toast("Roamies is on your home screen"); });
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const INSTALL_ICON = ti("device-mobile-down");
function renderInstallCard() {
  for (const id of ["installCard", "installHome"]) {
    const box = $(id); if (!box) continue;
    if (isInstalled() || (!installEvt && !isIOS()) || (id === "installHome" && ls.get("gtp-install-later", 0) > Date.now())) { box.innerHTML = ""; continue; }
    box.innerHTML = `<div class="card-soft install-card"><span class="x-ico">${INSTALL_ICON}</span><div class="grow"><b>Get the Roamies app</b><small class="hint">Opens full screen from your home screen, works offline, and gets reminders.</small></div><div class="install-acts"><button class="btn orange" data-install>Install</button>${id === "installHome" ? `<button class="link" data-install-later>Not now</button>` : ""}</div></div>`;
    box.querySelector("[data-install]").onclick = installApp;
    box.querySelector("[data-install-later]")?.addEventListener("click", () => { ls.set("gtp-install-later", Date.now() + 14 * 86400000); renderInstallCard(); });
  }
}
async function installApp() {
  if (installEvt) {
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    installEvt = null; renderInstallCard();
    if (r?.outcome === "accepted") toast("Installing Roamies…");
    return;
  }
  // iPhone and iPad: Safari has no install button, so show the two taps
  dialog(`<h2 class="h2">Add Roamies to your Home Screen</h2>
    <ol class="ios-steps">
      <li><span class="ios-n">1</span><span>Tap the <b>Share</b> button ${ti("share-ios", "ios-ic")} at the bottom of Safari (top right on iPad).</span></li>
      <li><span class="ios-n">2</span><span>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>
      <li><span class="ios-n">3</span><span>Open Roamies from your Home Screen. Turn on notifications there to get reminders.</span></li>
    </ol>
    ${!/safari/i.test(navigator.userAgent) || /crios|fxios|edgios/i.test(navigator.userAgent) ? `<p class="org-note">On iPhone this only works in Safari. Open this page in Safari first.</p>` : ""}
    <div class="dlg-actions"><button class="btn ghost" id="iosOk">Got it</button></div>`, (close) => ($("iosOk").onclick = close));
}
function renderThemeCard() {
  const box = $("themeCard"); if (!box) return;
  let t = "auto"; try { t = localStorage.getItem("gtp-theme") || "auto"; } catch {}
  box.innerHTML = `<div class="card-soft row-between theme-card"><div><b>Appearance</b><small class="hint" style="display:block;margin:2px 0 0">Auto follows your phone</small></div><div class="seg" id="themeSeg"><button data-t="auto">Auto</button><button data-t="light">Light</button><button data-t="dark">Dark</button></div></div>`;
  box.querySelectorAll("[data-t]").forEach((b) => { b.classList.toggle("on", b.dataset.t === t); b.onclick = () => { applyTheme(b.dataset.t); renderThemeCard(); }; });
}
function renderAdminCard() {
  const box = $("adminCard"); if (!box) return;
  box.innerHTML = S.user?.admin ? `<a class="card-soft row-between admin-link" href="/admin.html"><div><b>Admin</b><small class="hint" style="display:block;margin:2px 0 0">Visitors, sign-ups, people and trips</small></div><span class="link">Open ›</span></a>` : "";
}

// ---- Offline ----
function renderOffline() {
  const off = !navigator.onLine;
  const n = S.store && !S.store.demo ? pendingCount() : 0;
  const bar = $("offlineBar"); if (!bar) return;
  bar.hidden = !off && !n;
  bar.classList.toggle("sending", !off && n > 0);
  bar.textContent = off
    ? `You're offline. ${n ? `${n} change${n === 1 ? "" : "s"} saved on this phone, sent when you have signal.` : "You can keep going: changes are saved on this phone and sent when you have signal."}`
    : `Sending ${n} change${n === 1 ? "" : "s"} you made offline…`;
  document.body.classList.toggle("is-offline", off);
}
async function sendWaiting() {
  if (!S.store?.flush || !navigator.onLine || !pendingCount()) return;
  renderOffline();
  await S.store.flush().catch(() => {});
  renderOffline();
}
function wireOffline() {
  addEventListener("online", () => { renderOffline(); if (pendingCount()) sendWaiting(); else { toast("Back online"); if (S.tripId) reload().catch(() => {}); } });
  addEventListener("offline", () => { renderOffline(); });
  // What happened to changes made offline
  addEventListener("gtp-queue", (e) => {
    const d = e.detail || {};
    renderOffline();
    if (d.queued) return;
    if (d.failed?.length) dialog(`<h2 class="h2">${d.failed.length === 1 ? "One change couldn't be saved" : `${d.failed.length} changes couldn't be saved`}</h2><p class="dlg-text">${d.failed.length === 1 ? "It was made offline, and the trip didn't accept it" : "They were made offline, and the trip didn't accept them"} once you were back online. Everything else is saved.</p>
      <ul class="q-failed">${d.failed.map((f) => `<li><b>${esc(f.what[0].toUpperCase() + f.what.slice(1))}</b><small>${esc(f.error)}</small></li>`).join("")}</ul><button class="btn orange big" id="qOk">OK</button>`, (close) => { $("qOk").onclick = close; });
    else if (d.sent) toast(d.left ? `Saved ${d.sent} change${d.sent === 1 ? "" : "s"}. ${d.left} still waiting.` : `All ${d.sent} change${d.sent === 1 ? "" : "s"} you made offline ${d.sent === 1 ? "is" : "are"} saved`);
    if (S.tripId) reload().catch(() => {});
  });
  // Try again every 20 seconds while something is waiting (the server may have been busy)
  setInterval(() => { if (pendingCount() && navigator.onLine && !document.hidden) sendWaiting(); }, 20000);
  renderOffline();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("/sw.js").catch(() => {});
}

// ---- Trip photos & videos: kept in a Google Drive, sorted by day, place and person ----
const PH = { tripId: null, data: null, by: "day", queue: [], loading: null };
const PH_ICON = {
  drive: ti("cloud-upload"),
  play: ti("play"),
  up: ti("upload"),
};
async function loadPhotos(force) {
  if (!S.data) return;
  if (PH.tripId !== S.tripId) { PH.tripId = S.tripId; PH.data = null; }
  if (PH.data && !force && PH.ver === S.data.trip.version) return renderPhotos();
  renderPhotos();
  const ver = S.data.trip.version;
  try { PH.data = await (PH.loading ||= S.store.media(S.tripId)); PH.ver = ver; }
  catch (e) { PH.data = { error: e.message }; }
  finally { PH.loading = null; }
  if (S.tab === "photos") renderPhotos();
}
const phUrl = (it, what, big) => `/api/trips/${S.tripId}/media/${it.id}/${what}${big ? "?big=1" : ""}`;
const phDlUrl = (it) => `/api/trips/${S.tripId}/media/${it.id}/file?dl=1`;
function phDownload(list) {
  // One file at a time, a moment apart, so the browser doesn't drop any
  list.forEach((it, k) => setTimeout(() => { const a = document.createElement("a"); a.href = phDlUrl(it); a.download = it.name || ""; document.body.appendChild(a); a.click(); a.remove(); }, k * 700));
  if (list.length > 1) toast(`Downloading ${list.length} files. If your browser asks, allow multiple downloads.`, 4200);
}
function phDriveCard() {
  const d = PH.data;
  if (!d) return `<div class="card-soft ph-card"><p class="hint">Loading photos…</p></div>`;
  if (d.error) return `<div class="card-soft ph-card"><p class="hint">${esc(d.error)}</p><button class="btn ghost" id="phRetry">Try again</button></div>`;
  if (d.demo) return `<div class="card-soft ph-card"><div class="ph-hero">${PH_ICON.drive}</div><h2 class="h2">Share photos from the trip</h2><p class="hint">Everyone in the trip uploads to one Google Drive, and Roamies sorts the shots by day, place and person. This works on the live app, not in the demo.</p></div>`;
  const { trip, me, dest, configured } = d.drive;
  if (!configured) return `<div class="card-soft ph-card"><div class="ph-hero">${PH_ICON.drive}</div><h2 class="h2">Photos aren't switched on yet</h2><p class="hint">The app's owner needs to finish the Google Drive setup on the server.</p></div>`;
  const org = isOrg();
  if (!trip && !me) return `<div class="card-soft ph-card"><div class="ph-hero">${PH_ICON.drive}</div>
    <h2 class="h2">Keep everyone's photos in one place</h2>
    <p class="hint">${org ? "Connect a Google Drive for this trip. It can be any Google account, even a fresh one made just for the trip. Everyone in the trip can then upload, and Roamies puts each shot in a folder for its day." : "An organizer can connect a Google Drive for the whole group. Until then, you can keep your uploads in your own Drive."}</p>
    <div class="ph-actions">${org ? `<a class="btn orange" href="/api/drive/connect?trip=${S.tripId}&kind=trip">${PH_ICON.drive}Connect the trip's Drive</a>` : ""}<a class="btn ghost" href="/api/drive/connect?trip=${S.tripId}&kind=user">Use my own Drive</a></div>
    <p class="ph-fine">Roamies can only see the files it uploads, never the rest of the Drive.</p></div>`;
  return `<div class="card-soft ph-card">
    <div class="ph-row"><span class="ph-badge">${PH_ICON.drive}</span><div class="ph-where"><small>Your uploads go to</small><b>${dest === "me" ? "Your own Drive" : "The trip's Drive"}</b><span>${esc(dest === "me" ? me.email : trip?.email || "")}</span></div>
      <button class="btn ghost" id="phChange">Change</button></div>
    <button class="btn orange ph-upload" id="phPick">${PH_ICON.up}Upload photos and videos</button>
    <p class="ph-fine">Only people in this trip can upload and see them. Each shot goes in a folder for its day.</p></div>`;
}
function phTile(it) {
  const vid = it.kind === "video";
  return `<button class="ph-tile${vid ? " vid" : ""}" data-mid="${esc(it.id)}" aria-label="${esc((vid ? "Video" : "Photo") + " by " + it.uploader)}">
    <img loading="lazy" src="${phUrl(it, "thumb")}" alt="">${vid ? `<span class="ph-play">${PH_ICON.play}</span>` : ""}</button>`;
}
function renderPhotos() {
  if (!$("tab-photos")) return;
  $("phChallenge").innerHTML = S.me ? challengeCardHtml() : ""; wireChallenge($("phChallenge"));
  $("phDrive").innerHTML = phDriveCard();
  const items = PH.data?.items || [];
  $("phGalleryHead").hidden = !items.length;
  $("phBy").querySelectorAll("button").forEach((b) => { b.classList.toggle("on", b.dataset.by === PH.by); b.setAttribute("aria-selected", String(b.dataset.by === PH.by)); });
  const t = S.data.trip;
  const groups = groupMedia(items, PH.by, { places: S.data.places, startDate: t.startDate, days: t.days });
  $("phGallery").innerHTML = items.length
    ? groups.map((g) => `<div class="ph-group"><div class="ph-ghead">${PH.by === "person" ? avatar(g.label, "xs") : ""}<b>${esc(g.label.replace(" - ", " – "))}</b><span>${g.items.length}</span><button class="link ph-dlall" data-dlgroup="${esc(g.key)}">Download all</button></div><div class="ph-grid">${g.items.map(phTile).join("")}</div></div>`).join("")
    : PH.data?.drive && (PH.data.drive.trip || PH.data.drive.me) ? `<div class="empty-state slim"><b>No photos yet</b>Be the first to add some from the trip.</div>` : "";
  renderQueue();
  $("phGallery").querySelectorAll(".ph-tile img").forEach((img) => img.addEventListener("error", () => img.classList.add("broken"), { once: true }));
  const pick = $("phPick"); if (pick) pick.onclick = () => $("phFiles").click();
  const ch = $("phChange"); if (ch) ch.onclick = phChangeDialog;
  const rt = $("phRetry"); if (rt) rt.onclick = () => loadPhotos(true);
}
function renderQueue() {
  const q = PH.queue;
  $("phQueue").hidden = !q.length;
  $("phQueue").innerHTML = q.map((u) => `<div class="ph-q ${u.state}"><span class="ph-qname">${esc(u.file.name)}</span><span class="ph-qbar"><i style="width:${Math.round(u.pct * 100)}%"></i></span><span class="ph-qstate">${u.state === "done" ? "Uploaded" : u.state === "error" ? esc(u.error) : u.state === "wait" ? "Waiting" : Math.round(u.pct * 100) + "%"}</span></div>`).join("");
}
const PHI = {
  group: ti("users-group"),
  me: ti("user"),
  swap: ti("arrows-exchange"),
  unlink: ti("unlink"),
  plus: ti("plus"),
};
function phChangeDialog() {
  const { trip, me, dest } = PH.data.drive;
  const org = isOrg();
  const card = ({ key, icon, title, email, on, connectHref, empty, acts }) => `
    <div class="ph-dest${on ? " on" : ""}${email ? "" : " off"}">
      <button class="ph-pick" data-dest="${key}" ${!email && !connectHref ? "disabled" : ""} aria-pressed="${on}">
        <span class="ph-dico">${icon}</span>
        <span class="ph-dtext"><b>${title}</b><span>${email ? esc(email) : empty}</span></span>
        ${email ? `<span class="ph-radio" aria-hidden="true"></span>` : connectHref ? `<span class="ph-connect">${PHI.plus}Connect</span>` : ""}
      </button>
      ${email && acts ? `<div class="ph-acts">${acts}</div>` : ""}
    </div>`;
  const act = (id, icon, label, href, danger) => href
    ? `<a class="ph-act" href="${href}">${icon}<span>${label}</span></a>`
    : `<button class="ph-act${danger ? " danger" : ""}" id="${id}">${icon}<span>${label}</span></button>`;
  const tripConnect = `/api/drive/connect?trip=${S.tripId}&kind=trip`, meConnect = `/api/drive/connect?trip=${S.tripId}&kind=user`;
  dialog(`<h2 class="h2">Where your uploads go</h2>
    <p class="hint">Only changes new uploads. Photos already added stay where they are.</p>
    <div class="ph-dests">
      ${card({ key: "trip", icon: PHI.group, title: "The trip's Drive", email: trip?.email, on: dest === "trip", connectHref: !trip && org ? tripConnect : null, empty: org ? "Not connected yet" : "An organizer hasn't connected one yet",
        acts: org ? act("", PHI.swap, "Switch account", tripConnect) + act("phForgetTrip", PHI.unlink, "Disconnect", null, true) : "" })}
      ${card({ key: "me", icon: PHI.me, title: "My own Drive", email: me?.email, on: dest === "me", connectHref: me ? null : meConnect, empty: "Any Google account of yours",
        acts: act("", PHI.swap, "Switch account", meConnect) + act("phForgetMe", PHI.unlink, "Disconnect", null, true) })}
    </div>
    <div class="dlg-actions"><button class="btn ghost" id="phClose">Done</button></div>`, (close) => {
    $("phClose").onclick = close;
    document.querySelectorAll(".ph-pick").forEach((b) => (b.onclick = async () => {
      const d = b.dataset.dest;
      if (d === "me" && !me) { location.href = meConnect; return; }
      if (d === "trip" && !trip) { if (org) location.href = tripConnect; return; }
      if (d === dest) return;
      await busy(b, async () => { await S.store.setMediaDest(S.tripId, d); close(); await loadPhotos(true); toast(d === "me" ? "New uploads go to your own Drive" : "New uploads go to the trip's Drive"); });
    }));
    const fm = $("phForgetMe"); if (fm) fm.onclick = () => { if (!confirmInline(fm, "Tap again")) return; busy(fm, async () => { await S.store.disconnectMyDrive(); close(); await loadPhotos(true); toast("Your Drive is disconnected. Files you uploaded stay in it."); }); };
    const ft = $("phForgetTrip"); if (ft) ft.onclick = () => { if (!confirmInline(ft, "Tap again")) return; busy(ft, async () => { await S.store.disconnectTripDrive(S.tripId); close(); await reload(); await loadPhotos(true); toast("The trip's Drive is disconnected. The files stay in it."); }); };
  });
}
function confirmInline(btn, msg) { const t = btn.querySelector("span") || btn; if (btn.dataset.armed) return true; btn.dataset.armed = "1"; btn.dataset.label = t.textContent; t.textContent = msg; btn.classList.add("armed"); setTimeout(() => { delete btn.dataset.armed; t.textContent = btn.dataset.label; btn.classList.remove("armed"); }, 4000); return false; }
async function readSlice(file, start, end) { return file.slice(Math.max(0, start), end).arrayBuffer(); }
async function phMeta(file) {
  const meta = { name: file.name, mime: file.type || (/\.(mov|mp4|m4v)$/i.test(file.name) ? "video/mp4" : "image/jpeg"), size: file.size, taken: null, lat: null, lon: null };
  try {
    if (meta.mime.startsWith("image/")) {
      const x = readExif(await readSlice(file, 0, 256 * 1024));
      Object.assign(meta, { taken: x.taken || null, lat: x.lat ?? null, lon: x.lon ?? null });
    } else {
      const x = readVideoMeta(await readSlice(file, 0, 512 * 1024), file.size > 512 * 1024 ? await readSlice(file, file.size - 512 * 1024, file.size) : null);
      Object.assign(meta, { taken: x.taken || null, lat: x.lat ?? null, lon: x.lon ?? null });
    }
  } catch {}
  if (!meta.taken && file.lastModified) { const d = new Date(file.lastModified); meta.taken = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19); }
  return meta;
}
function putFile(url, file, onPct) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.upload.onprogress = (e) => e.lengthComputable && onPct(e.loaded / e.total);
    x.onload = () => { if (x.status >= 200 && x.status < 300) { try { resolve(JSON.parse(x.responseText)); } catch { reject(new Error("Drive sent an odd reply")); } } else reject(new Error(x.status === 403 ? "Drive is full or said no" : `Drive said ${x.status}`)); };
    x.onerror = () => reject(new Error("Network dropped"));
    x.send(file);
  });
}
async function phUpload(files) {
  const list = [...files].filter((f) => /^(image|video)\//.test(f.type) || /\.(heic|heif|jpe?g|png|mov|mp4|m4v)$/i.test(f.name));
  if (!list.length) return toast("Pick photos or videos");
  PH.queue = PH.queue.filter((u) => u.state !== "done" && u.state !== "error").concat(list.map((file) => ({ file, pct: 0, state: "wait" })));
  renderQueue();
  if (PH.running) return;
  PH.running = true;
  let ok = 0;
  for (let u; (u = PH.queue.find((q) => q.state === "wait")); ) {
    u.state = "up"; renderQueue();
    try {
      const meta = await phMeta(u.file);
      const { id, uploadUrl } = await S.store.startMedia(S.tripId, meta);
      const f = await putFile(uploadUrl, u.file, (p) => { u.pct = p; renderQueue(); });
      await S.store.doneMedia(S.tripId, id, f.id);
      u.state = "done"; u.pct = 1; ok++;
    } catch (e) { u.state = "error"; u.error = e.message; }
    renderQueue();
  }
  PH.running = false;
  if (ok) { toast(`${ok} ${ok > 1 ? "files" : "file"} added`); await loadPhotos(true); }
  setTimeout(() => { PH.queue = PH.queue.filter((u) => u.state !== "done"); renderQueue(); }, 3000);
}
function phViewer(mid) {
  const items = groupMedia(PH.data.items, PH.by, { places: S.data.places, startDate: S.data.trip.startDate, days: S.data.trip.days }).flatMap((g) => g.items);
  let i = items.findIndex((x) => x.id === mid);
  if (i < 0) return;
  const show = () => {
    const it = items[i];
    const place = it.place_id && placeById(it.place_id);
    const when = it.taken_at ? new Date(it.taken_at.replace(/Z?$/, "")).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;
    const canDel = it.mine || isOrg();
    $("dialogBody").innerHTML = `<div class="ph-view">
      <div class="ph-stage">${it.kind === "video" ? `<video src="${phUrl(it, "file")}" controls playsinline preload="metadata" poster="${phUrl(it, "thumb", 1)}"></video>` : `<img src="${phUrl(it, "thumb", 1)}" alt="">`}
        ${items.length > 1 ? `<button class="ph-nav prev" aria-label="Previous">‹</button><button class="ph-nav next" aria-label="Next">›</button>` : ""}</div>
      <div class="ph-info">${avatar(it.uploader, "xs")}<div><b>${esc(it.uploader)}</b><span>${[when, place?.name].filter(Boolean).map(esc).join(" · ")}</span></div>
        <div class="ph-tools"><a class="btn ghost" id="phDl" href="${phDlUrl(it)}" download="${esc(it.name || "")}">Download</a><a class="btn ghost" href="${phUrl(it, "file")}" target="_blank" rel="noopener">Open full size</a>${canDel ? `<button class="btn ghost danger" id="phDel">Delete</button>` : ""}</div></div></div>`;
    const nav = (d) => { i = (i + d + items.length) % items.length; show(); };
    $("dialogBody").querySelector(".prev")?.addEventListener("click", () => nav(-1));
    $("dialogBody").querySelector(".next")?.addEventListener("click", () => nav(1));
    const del = $("phDel");
    if (del) del.onclick = () => { if (!confirmInline(del, "Tap again to delete")) return; busy(del, async () => { await S.store.deleteMedia(S.tripId, it.id); $("dialog").hidden = true; await loadPhotos(true); toast("Deleted. It's in the Drive's bin for 30 days."); }); };
  };
  dialog("", () => {}); $("dialog").classList.add("ph-dialog");
  const obs = new MutationObserver(() => { if ($("dialog").hidden) { $("dialog").classList.remove("ph-dialog"); $("dialogBody").querySelector("video")?.pause(); obs.disconnect(); } });
  obs.observe($("dialog"), { attributes: true, attributeFilter: ["hidden"] });
  show();
}
function wirePhotos() {
  $("phFiles").onchange = (e) => { phUpload(e.target.files); e.target.value = ""; };
  $("phBy").onclick = (e) => { const b = e.target.closest("[data-by]"); if (b) { PH.by = b.dataset.by; renderPhotos(); } };
  $("phGallery").onclick = (e) => {
    const g = e.target.closest("[data-dlgroup]");
    if (g) { const t = S.data.trip; const grp = groupMedia(PH.data.items, PH.by, { places: S.data.places, startDate: t.startDate, days: t.days }).find((x) => x.key === g.dataset.dlgroup); if (grp) phDownload(grp.items); return; }
    const t = e.target.closest("[data-mid]"); if (t) phViewer(t.dataset.mid);
  };
  const tab = $("tab-photos");
  tab.ondragover = (e) => { if (PH.data?.drive && (PH.data.drive.trip || PH.data.drive.me)) { e.preventDefault(); tab.classList.add("drop"); } };
  tab.ondragleave = (e) => { if (!tab.contains(e.relatedTarget)) tab.classList.remove("drop"); };
  tab.ondrop = (e) => { e.preventDefault(); tab.classList.remove("drop"); if (e.dataTransfer?.files?.length) phUpload(e.dataTransfer.files); };
}

// ---- Trip tickets: every place the group has been prints a ticket ----
const TK_COLOR = { beach: "#2b8a9a", sight: "#e8772e", food: "#d4483b", nature: "#2f9e5b", nightlife: "#6b4fc4", shopping: "#c2457a", stay: "#3a6fc4", other: "#5d6369" };
function ticketsList() {
  const v = S.data?.visits || [];
  const first = new Map();
  for (const x of v) { const f = first.get(x.place_id); if (!f || x.visited_at < f.at) first.set(x.place_id, { at: x.visited_at }); }
  const list = [...first.entries()].map(([pid, f]) => ({ p: placeById(pid), at: f.at, who: [...new Set(v.filter((x) => x.place_id === pid).map((x) => x.member))] })).filter((x) => x.p);
  list.sort((a, b) => a.at.localeCompare(b.at));
  list.forEach((x, i) => (x.no = i + 1));
  return list;
}
const visitedByMe = (pid) => (S.data?.visits || []).some((v) => v.place_id === pid && v.member === S.me);
function tkBars(seed) { let h = hashStr(seed), out = ""; for (let i = 0; i < 26; i++) { h = (h * 1103515245 + 12345) >>> 0; const w = 1 + (h % 3); out += `<i style="height:${w * 2}px"></i>`; } return out; }
function ticketHtml(tk, size = "") {
  const { p, no, at, who } = tk;
  const col = TK_COLOR[p.category] || TK_COLOR.other;
  const d = new Date(at);
  const di = planDayOf(p.id);
  const date = d.toLocaleDateString(undefined, size === "mini" ? { day: "numeric", month: "short" } : { weekday: "short", day: "numeric", month: "short" });
  return `<div class="ticket ${size}" style="--tk:${col}" data-ticket="${esc(p.id)}">
    <div class="tk-main">
      <div class="tk-art">${placeArt(p)}</div>
      <div class="tk-top"><span class="tk-brand"><img src="logo.svg" alt="" width="18" height="18">Roamies</span><span class="tk-no">No. ${String(no).padStart(3, "0")}</span></div>
      <h3 class="tk-name">${esc(p.name)}</h3>
      <div class="tk-meta"><div><small>Trip</small><b>${esc(S.data.trip.name)}</b></div><div><small>Date</small><b>${esc(date)}</b></div>${di != null ? `<div><small>Day</small><b>${di + 1}</b></div>` : ""}</div>
      <div class="tk-who">${who.slice(0, 5).map((n) => avatar(n, "xs")).join("")}<span>${esc(who.length > 2 ? `${who.slice(0, 2).join(", ")} +${who.length - 2}` : who.join(" & "))} ${who.length > 1 ? "were" : "was"} here</span></div>
    </div>
    <div class="tk-stub"><span class="tk-cat">${esc(CATEGORIES[p.category] || "Place")}</span><div class="tk-bars">${tkBars(p.id + at)}</div><span class="tk-admit">Admit ${who.length}</span></div>
  </div>`;
}
// Draw a ticket as a picture to save or share
async function ticketPng(tk) {
  const { p, no, at, who } = tk, col = TK_COLOR[p.category] || TK_COLOR.other;
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  const font = (w, s) => `${w} ${s}px Inter, system-ui, sans-serif`;
  g.fillStyle = "#dcedf5"; g.fillRect(0, 0, W, H);
  const card = new Path2D(); card.roundRect(110, 120, 860, 1110, 48); g.save(); g.shadowColor = "rgba(31,74,90,.25)"; g.shadowBlur = 60; g.shadowOffsetY = 24; g.fillStyle = "#fff"; g.fill(card); g.restore();
  g.save(); g.clip(card); g.fillStyle = col; g.globalAlpha = .12; g.fillRect(110, 120, 860, 560); g.restore();
  const art = await new Promise((res) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); const sv = placeArt(p); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sv.includes("xmlns=") ? sv : sv.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')); });
  if (art) g.drawImage(art, 190, 200, 700, 460);
  g.fillStyle = "#16191d"; g.font = font(700, 34); g.fillText("Roamies", 170, 190); g.textAlign = "right"; g.fillStyle = col; g.fillText(`No. ${String(no).padStart(3, "0")}`, 910, 190); g.textAlign = "left";
  g.fillStyle = "#16191d"; g.font = font(800, 78); const words = p.name.split(" "); let line = "", y = 770;
  for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width > 740 && line) { g.fillText(line, 170, y); y += 84; line = w; } else line = t; } g.fillText(line, 170, y);
  const di = planDayOf(p.id), date = new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  y += 90; g.font = font(500, 28); g.fillStyle = "#6c7177"; g.fillText("Trip", 170, y); g.fillText("Date", 560, y); if (di != null) g.fillText("Day", 820, y);
  g.font = font(700, 36); g.fillStyle = "#16191d"; g.fillText(S.data.trip.name.slice(0, 22), 170, y + 46); g.fillText(date, 560, y + 46); if (di != null) g.fillText(String(di + 1), 820, y + 46);
  g.setLineDash([14, 12]); g.strokeStyle = "#d6d9dc"; g.lineWidth = 4; g.beginPath(); g.moveTo(150, 1060); g.lineTo(930, 1060); g.stroke(); g.setLineDash([]);
  g.fillStyle = "#dcedf5"; g.beginPath(); g.arc(110, 1060, 30, 0, 7); g.arc(970, 1060, 30, 0, 7); g.fill();
  g.font = font(600, 30); g.fillStyle = "#33474f"; g.fillText(`${who.slice(0, 3).join(", ")}${who.length > 3 ? ` +${who.length - 3}` : ""} ${who.length > 1 ? "were" : "was"} here`, 170, 1140);
  let h = hashStr(p.id + at), x = 700; g.fillStyle = "#16191d"; for (let i = 0; i < 34 && x < 910; i++) { h = (h * 1103515245 + 12345) >>> 0; const w = 2 + (h % 4) * 2; g.fillRect(x, 1105, w, 60); x += w + 4; }
  return new Promise((res) => c.toBlob(res, "image/png"));
}
async function saveTicket(tk) {
  const blob = await ticketPng(tk);
  const file = new File([blob], `roamies-ticket-${tk.no}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: tk.p.name }); return; } catch {} }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function showTicket(pid, printing) {
  const tk = ticketsList().find((x) => x.p.id === pid);
  if (!tk) return;
  dialog(`<div class="tk-dialog ${printing ? "printing" : ""}">${printing ? `<div class="tk-slot" aria-hidden="true"></div><p class="tk-printed">Ticket printed</p>` : ""}<div class="tk-feed">${ticketHtml(tk, "big")}</div>
    <div class="tk-actions"><button class="btn orange big" id="tkSave">Save image</button><button class="btn ghost big" id="tkDone">Done</button></div></div>`,
    (close) => { $("tkDone").onclick = close; $("tkSave").onclick = () => saveTicket(tk).catch(() => toast("Couldn't save the picture")); });
}
async function markVisited(pid, on) {
  await busy(null, async () => { on ? await S.store.visit(S.tripId, pid, S.me) : await S.store.unvisit(S.tripId, pid, S.me); await reload(); });
  if (on) showTicket(pid, true); else toast("Visit removed");
}
function confirmBox(text, yesLabel, { title = "", danger = false } = {}) {
  return new Promise((res) => {
    dialog(`${title ? `<h2 class="h1 dlg-title">${esc(title)}</h2>` : ""}<p class="dlg-text">${esc(text)}</p>
      <button class="btn ${danger ? "danger" : "orange"} big" id="dYes">${esc(yesLabel)}</button><button class="btn ghost big" id="dNo" style="margin-top:8px">Cancel</button>`,
      (close) => {
        $("dYes").onclick = () => { close(); res(true); };
        $("dNo").onclick = () => { close(); res(false); };
      });
  });
}
function askName(members) {
  return new Promise((res) => {
    const picks = members.map((m) => `<button class="chip" data-n="${esc(m.name)}">${esc(m.name)}</button>`).join("");
    dialog(`<h2 class="h1" style="margin-bottom:6px">What's your name?</h2><p class="hint">Your friends see it next to your votes.</p>
      <form id="nameForm"><input id="nameIn" maxlength="40" required placeholder="Your name" value="${esc(ls.get("gtp-me", "") || "")}">
      ${picks ? `<p class="hint" style="margin-top:14px">Joined before on another phone? Tap your name.</p><div class="chips">${picks}</div>` : ""}
      <button class="btn orange big" style="margin-top:14px">Continue</button></form>`,
      (close) => {
        $("dialog").onclick = null;
        $("nameForm").onsubmit = (e) => { e.preventDefault(); const n = $("nameIn").value.trim(); if (n) { close(); res(n); } };
        document.querySelectorAll("#dialogBody [data-n]").forEach((b) => (b.onclick = () => { close(); res(b.dataset.n); }));
        setTimeout(() => $("nameIn").focus(), 50);
      });
  });
}

// ---- maps -----------------------------------------------------------------------------------
function baseTiles(m, el, pos = "bottomright") {
  let errs = 0;
  if (m.attributionControl) m.removeControl(m.attributionControl);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 })
    .on("tileerror", () => { if (++errs > 3) el.classList.add("no-tiles"); }).addTo(m);
  mapInfo(m, pos);
}
// OpenStreetMap's terms need their credit on the map: a small (i) that shows it when tapped.
// The full list of credits is on the privacy page.
function mapInfo(m, position) {
  const C = L.Control.extend({ options: { position }, onAdd() {
    const d = L.DomUtil.create("div", "map-info");
    d.innerHTML = `<button type="button" class="map-info-btn" aria-label="Map credits" aria-expanded="false">${ti("info")}</button><span class="map-info-txt" hidden>&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span>`;
    L.DomEvent.disableClickPropagation(d);
    const b = d.querySelector("button"), t = d.querySelector("span");
    b.onclick = () => { t.hidden = !t.hidden; b.setAttribute("aria-expanded", String(!t.hidden)); d.classList.toggle("open", !t.hidden); };
    return d;
  } });
  new C().addTo(m);
}
const pinIcon = (cls, label = "", color) =>
  L.divIcon({ className: "", html: `<div class="pin ${cls}"${color ? ` style="background:${color}"` : ""}><span>${esc(label)}</span></div>`, iconSize: [32, 32], iconAnchor: [16, 32] });

let bigMap, bigLayer, miniMap;
function ensureBigMap() {
  if (bigMap || !L) return;
  bigMap = L.map("bigMap", { zoomControl: false }).setView([20, 0], 2);
  L.control.zoom({ position: "topright" }).addTo(bigMap);
  baseTiles(bigMap, $("bigMap"));
  bigLayer = L.layerGroup().addTo(bigMap);
}
// ---- Map tab: all places with distances from the stay, or one day's route ----
const mapKm = (km) => (km == null ? "" : km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);
const MODE_WORD = { drive: "by road", walk: "walking", transit: "by bus or train" };
function mapViewNow() {
  const plan = S.data.trip.plan;
  if (S.mapView == null || S.mapView === "all" || !plan || S.mapView >= plan.days.length) return "all";
  return S.mapView;
}
function drawBigMap(fit) {
  if (!bigMap) return;
  bigLayer.clearLayers();
  const { trip, places, votes } = S.data;
  const view = mapViewNow();
  const pts = [];
  if (view === "all") {
    const pf = pfGet();
    for (const p of places) {
      const t = tally(p.id, votes);
      if (p.category !== "stay" && p.id !== S.mapFocus && !pfMatch(p, t, pf)) continue;
      L.marker([p.lat, p.lon], { icon: pinIcon(`${t.status}${S.mapFocus === p.id ? " focus" : ""}`, t.yes ? String(t.yes) : ""), title: p.name, zIndexOffset: S.mapFocus === p.id ? 800 : 0 })
        .on("click", () => focusPlaceOnMap(p.id)).addTo(bigLayer);
      pts.push([p.lat, p.lon]);
    }
    const stays = [trip.base, ...Object.values(cleanPrefs(trip.prefs).stays)].filter(Boolean);
    const seen = new Set();
    for (const st of stays) {
      const k = `${st.lat},${st.lon}`; if (seen.has(k)) continue; seen.add(k);
      L.marker([st.lat, st.lon], { icon: pinIcon("base", "H"), title: st.name, zIndexOffset: 500 }).bindTooltip(esc(st.name)).addTo(bigLayer);
      pts.push([st.lat, st.lon]);
    }
    // The line from the stay to the place you tapped.
    const fp = S.mapFocus && placeById(S.mapFocus);
    const geo = fp && S._focusGeo?.id === fp.id ? S._focusGeo.geometry : fp && trip.base ? [[trip.base.lat, trip.base.lon], [fp.lat, fp.lon]] : null;
    if (geo && trip.base) L.polyline(geo, { color: "#2f6fe4", weight: 4, opacity: .85, dashArray: S._focusGeo?.id === fp.id ? null : "6 8" }).addTo(bigLayer);
  } else {
    const d = trip.plan.days[view];
    const color = DAY_COLORS[view % DAY_COLORS.length];
    const stops = dayItems(d, view).filter((i) => i.type === "place").map((i) => placeById(i.placeId)).filter(Boolean);
    const r = S._dayRoute?.key === dayRouteKey(view) ? S._dayRoute : null;
    const geo = r?.geometry || d.geometry;
    if (geo?.length > 1) {
      L.polyline(geo, { color: "#fff", weight: 9, opacity: .9 }).addTo(bigLayer);
      L.polyline(geo, { color, weight: 5, dashArray: (r ? r.estimated : d.estimated) ? "8 8" : null }).addTo(bigLayer);
    }
    stops.forEach((p, k) => { L.marker([p.lat, p.lon], { icon: pinIcon("in", String(k + 1), color), title: p.name, zIndexOffset: 600 }).on("click", () => openPlace(p.id)).addTo(bigLayer); pts.push([p.lat, p.lon]); });
    const { start, end } = endsFor(view);
    for (const st of [start, end].filter((x, k, arr) => x && (k === 0 || arr[0]?.lat !== x.lat || arr[0]?.lon !== x.lon))) {
      L.marker([st.lat, st.lon], { icon: pinIcon("base", "H"), title: st.name, zIndexOffset: 500 }).bindTooltip(esc(st.name)).addTo(bigLayer); pts.push([st.lat, st.lon]);
    }
  }
  renderMapPanel();
  if (fit) {
    // Keep the pins clear of the chips and the panel.
    const wide = innerWidth >= 1024, ph = $("mapPanel")?.offsetHeight || 0;
    const opts = wide ? { paddingTopLeft: [390, 80], paddingBottomRight: [50, 40], maxZoom: 15 } : { paddingTopLeft: [28, 70], paddingBottomRight: [28, Math.min(ph, innerHeight * .5) + 24], maxZoom: 15 };
    if (pts.length > 1) bigMap.fitBounds(pts, opts); else fitTo(bigMap, pts, trip);
  }
}
function setMapView(v) {
  S.mapView = v; S.mapFocus = null; S._focusGeo = null;
  drawBigMap(true);
  if (v !== "all") loadDayRoute(v);
}
function dayRouteKey(di) {
  const d = S.data.trip.plan?.days[di];
  return d ? `${S.tripId}:${di}:${dayItems(d, di).filter((i) => i.type === "place").map((i) => i.placeId).join(",")}:${prefsNow().mode}` : "";
}
async function loadDayRoute(di) {
  const key = dayRouteKey(di);
  if (S._dayRoute?.key === key) return;
  const d = S.data.trip.plan.days[di];
  const stops = dayItems(d, di).filter((i) => i.type === "place").map((i) => placeById(i.placeId)).filter(Boolean);
  const { start, end } = endsFor(di);
  const pts = [...(start ? [start] : []), ...stops, ...(end ? [end] : [])];
  const estLegs = pts.slice(1).map((p, k) => { const km = haversineKm(pts[k], p); const mode = prefsNow().mode; return { km: mode === "drive" ? estimateDrive(km).km : km * 1.3, minutes: travelMinutes(pts[k], p, mode) }; });
  let out = { key, pts, legs: estLegs, geometry: pts.map((p) => [p.lat, p.lon]), estimated: true };
  S._dayRoute = out;
  if (prefsNow().mode === "drive" && pts.length > 1) {
    try {
      const r = await routeThrough(pts);
      if (r.legs?.length === pts.length - 1) out = { key, pts, legs: r.legs, geometry: thin(r.geometry), estimated: false };
    } catch {}
  }
  S._dayRoute = out;
  if (S.tab === "map" && mapViewNow() === di) drawBigMap(false);
}
async function loadDistances() {
  const base = S.data.trip.base;
  const places = S.data.places.filter((p) => p.category !== "stay");
  const key = base ? `${S.tripId}:${base.lat},${base.lon}:${places.map((p) => p.id).join(",")}:${prefsNow().mode}` : "";
  if (!base || S._dist?.key === key) return;
  const mode = prefsNow().mode;
  const est = new Map(places.map((p) => { const km = haversineKm(base, p); return [p.id, { km: mode === "drive" ? estimateDrive(km).km : km * 1.3, minutes: travelMinutes(base, p, mode), estimated: true }]; }));
  S._dist = { key, by: est };
  if (mode === "drive" && places.length) {
    try {
      const r = await distancesFrom(base, places);
      const by = new Map(places.map((p, k) => [p.id, r[k].km == null ? est.get(p.id) : { km: r[k].km, minutes: r[k].minutes, estimated: false }]));
      S._dist = { key, by };
      if (S.tab === "map" && mapViewNow() === "all") renderMapPanel();
    } catch {}
  }
}
async function focusPlaceOnMap(id) {
  const p = placeById(id); if (!p) return;
  S.mapFocus = S.mapFocus === id ? null : id;
  S._focusGeo = null;
  drawBigMap(false);
  if (!S.mapFocus) return;
  const base = S.data.trip.base;
  const b = base ? L.latLngBounds([[base.lat, base.lon], [p.lat, p.lon]]) : null;
  if (b) bigMap.flyToBounds(b, { padding: [60, 60], maxZoom: 14, duration: .6 }); else bigMap.flyTo([p.lat, p.lon], 14, { duration: .6 });
  $("mapPanel").querySelector(`[data-mp="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  if (base && prefsNow().mode === "drive") {
    try {
      const r = await routeThrough([base, p]);
      if (S.mapFocus === id) { S._focusGeo = { id, geometry: thin(r.geometry) }; drawBigMap(false); }
    } catch {}
  }
}
// ---- sorting places: nearest, most liked, newest, A–Z ----
const SORT_LABEL = { near: "Nearest", votes: "Most liked", new: "Newest", az: "A–Z" };
function placeKm(p) {
  const base = S.data.trip.base;
  const d = S._dist?.by?.get(p.id);
  return d?.km ?? (base ? haversineKm(base, p) : null);
}
function sortPlaceRows(rows, how) {
  const rank = { in: 0, undecided: 1, out: 2 };
  const net = (r) => r.t.yes - r.t.no;
  const cmp = {
    near: (a, b) => (placeKm(a.p) ?? 1e9) - (placeKm(b.p) ?? 1e9),
    votes: (a, b) => net(b) - net(a) || b.t.yes - a.t.yes || rank[a.t.status] - rank[b.t.status],
    new: (a, b) => String(b.p.created_at || "").localeCompare(String(a.p.created_at || "")),
    az: (a, b) => a.p.name.localeCompare(b.p.name),
  }[how] || (() => 0);
  return rows.sort((a, b) => cmp(a, b) || a.p.name.localeCompare(b.p.name));
}
const sortNow = (where) => {
  const v = ls.get(`gtp-sort-${where}`, null);
  if (v === "near" && !S.data.trip.base) return "votes";
  return SORT_LABEL[v] ? v : where === "map" && S.data.trip.base ? "near" : "votes";
};

// ---- filtering places: distance from the stay, votes, type (same filter on the map and Home) ----
const PF_DEFAULT = { km: 0, status: "any", minYes: 0, types: [] };
const PF_KM = [0, 2, 5, 10, 20], PF_YES = [0, 1, 3, 5];
function pfGet() {
  const f = { ...PF_DEFAULT, ...(ls.get(`gtp-filter-${S.tripId}`, null) || {}) };
  if (!S.data?.trip.base) f.km = 0;
  return f;
}
function pfSet(f) { ls.set(`gtp-filter-${S.tripId}`, f); }
const pfCount = (f) => (f.km ? 1 : 0) + (f.status !== "any" ? 1 : 0) + (f.minYes ? 1 : 0) + (f.types.length ? 1 : 0);
function pfMatch(p, t, f = pfGet()) {
  if (f.km) { const k = placeKm(p); if (k == null || k > f.km) return false; }
  if (f.status !== "any" && t.status !== f.status) return false;
  if (f.minYes && t.yes < f.minYes) return false;
  if (f.types.length && !f.types.includes(p.category || "other")) return false;
  return true;
}
function pfSummary(f) {
  const bits = [];
  if (f.km) bits.push(`within ${f.km} km`);
  if (f.status !== "any") bits.push(f.status === "in" ? "in" : f.status === "out" ? "out" : "undecided");
  if (f.minYes) bits.push(`${f.minYes}+ yes`);
  if (f.types.length) bits.push(f.types.map((k) => (CATEGORIES[k] || "Other").toLowerCase()).join(", "));
  return bits.join(" · ");
}
const FILTER_ICON = ti("adjustments");
function openFilterSheet(after) {
  let f = pfGet();
  const base = S.data.trip.base;
  const all = S.data.places.filter((p) => p.category !== "stay");
  const typeCounts = {}; for (const p of all) typeCounts[p.category || "other"] = (typeCounts[p.category || "other"] || 0) + 1;
  const chip = (attr, label, on) => `<button type="button" class="fchip${on ? " on" : ""}" ${attr} aria-pressed="${on}">${label}</button>`;
  const draw = () => {
    const n = all.filter((p) => pfMatch(p, tally(p.id, S.data.votes), f)).length;
    $("dialogBody").innerHTML = `<div class="fsheet">
      <div class="fs-head"><h2 class="h2">Filter places</h2>${pfCount(f) ? `<button class="link" id="fsClear">Clear all</button>` : ""}</div>
      ${base ? `<p class="fs-lbl">Distance from your stay</p><div class="fchips">${PF_KM.map((k) => chip(`data-km="${k}"`, k ? `Within ${k} km` : "Any distance", f.km === k)).join("")}</div>`
        : `<p class="fs-lbl">Distance from your stay</p><p class="hint fs-note">Set where you're staying in Plan to filter by distance.</p>`}
      <p class="fs-lbl">The group's decision</p><div class="fchips">${[["any", "Any"], ["in", "In"], ["undecided", "Undecided"], ["out", "Out"]].map(([k, l]) => chip(`data-st="${k}"`, k === "any" ? l : `<i class="fdot ${k}"></i>${l}`, f.status === k)).join("")}</div>
      <p class="fs-lbl">Yes votes</p><div class="fchips">${PF_YES.map((k) => chip(`data-yes="${k}"`, k ? `${k}+ yes` : "Any", f.minYes === k)).join("")}</div>
      <p class="fs-lbl">Type <small>pick any</small></p><div class="fchips">${Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).map(([k, c]) => chip(`data-ty="${esc(k)}"`, `${esc(CATEGORIES[k] || "Other")} <span>${c}</span>`, f.types.includes(k))).join("")}</div>
      <div class="fs-foot"><button class="btn orange big" id="fsShow">${n ? `Show ${n} place${n === 1 ? "" : "s"}` : "No places match"}</button></div>
    </div>`;
    const body = $("dialogBody");
    body.querySelectorAll("[data-km]").forEach((b) => (b.onclick = () => { f.km = +b.dataset.km; draw(); }));
    body.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => { f.status = b.dataset.st; draw(); }));
    body.querySelectorAll("[data-yes]").forEach((b) => (b.onclick = () => { f.minYes = +b.dataset.yes; draw(); }));
    body.querySelectorAll("[data-ty]").forEach((b) => (b.onclick = () => { const k = b.dataset.ty; f.types = f.types.includes(k) ? f.types.filter((x) => x !== k) : [...f.types, k]; draw(); }));
    $("fsClear")?.addEventListener("click", () => { f = { ...PF_DEFAULT }; draw(); });
    $("fsShow").onclick = () => { pfSet(f); $("dialog").hidden = true; applyPlaceFilter(); after?.(); };
  };
  dialog("", () => {}); draw();
}
function applyPlaceFilter() { renderHome(); if (S.tab === "map" || bigMap) { renderMapPanel(); drawBigMap(true); } }
// Sort as a dropdown too (keeps the row short on phones)
async function openSortMenu(where) {
  const cur = sortNow(where);
  const opts = Object.entries(SORT_LABEL).filter(([k]) => k !== "near" || S.data.trip.base).map(([k, v]) => [k, (k === cur ? "✓ " : "") + v + (k === "near" ? " to your stay" : k === "votes" ? " first" : "")]);
  const pick = await menuBox("Sort places", opts);
  if (pick) { ls.set(`gtp-sort-${where}`, pick); where === "map" ? renderMapPanel() : renderHome(); }
}
const pfButtons = (where) => { const f = pfGet(), n = pfCount(f); return `<div class="pf-row"><button class="sort-btn" data-sortmenu="${where}">${SORT_LABEL[sortNow(where)]} <span>▾</span></button><button class="sort-btn pf-btn${n ? " on" : ""}" data-filtermenu="${where}">${FILTER_ICON}Filter${n ? ` · ${n}` : ""} <span>▾</span></button>${n ? `<button class="link pf-clear" data-pfclear>Clear</button>` : ""}</div>`; };

function renderMapPanel() {
  const panel = $("mapPanel"), bar = $("mapBar");
  if (!panel) return;
  const { trip, places, votes } = S.data;
  const plan = trip.plan;
  const view = mapViewNow();
  bar.innerHTML = `<button class="mchip ${view === "all" ? "on" : ""}" data-mv="all" role="tab" aria-selected="${view === "all"}">All places</button>${plan ? plan.days.map((_, di) => `<button class="mchip ${view === di ? "on" : ""}" data-mv="${di}" role="tab" aria-selected="${view === di}" style="--dc:${DAY_COLORS[di % DAY_COLORS.length]}"><i></i>Day ${di + 1}</button>`).join("") : ""}`;
  bar.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => setMapView(b.dataset.mv === "all" ? "all" : +b.dataset.mv)));
  const mode = prefsNow().mode;
  const collapsed = S.mapCollapsed ? "collapsed" : "";
  if (view === "all") {
    const base = trip.base;
    loadDistances();
    const dist = S._dist?.by;
    const pf = pfGet();
    const allRows = places.filter((p) => p.category !== "stay").map((p) => ({ p, t: tally(p.id, votes), d: dist?.get(p.id) }));
    const list = allRows.filter((x) => pfMatch(x.p, x.t, pf));
    const how = sortNow("map");
    sortPlaceRows(list, how);
    const anyEst = list.some((x) => x.d?.estimated);
    panel.className = `map-panel ${collapsed}`;
    panel.innerHTML = `<button class="mp-grip" id="mpToggle" aria-label="${S.mapCollapsed ? "Show list" : "Hide list"}"><span></span></button>
      <div class="mp-head"><div><b>${base ? "Distance from your stay" : "Places on the map"}</b><small>${base ? `From ${esc(base.name)} · ${MODE_WORD[mode]}${anyEst ? " · rough" : ""}` : "Set your stay in Plan to see how far each place is."}</small>
        ${pfButtons("map")}${pfCount(pf) ? `<small class="pf-note">${list.length} of ${allRows.length} places · ${esc(pfSummary(pf))}</small>` : ""}</div></div>
      <ul class="mp-list">${list.map(({ p, t, d }) => `<li class="${S.mapFocus === p.id ? "on" : ""}" data-mp="${esc(p.id)}">
          <button class="mp-row" data-focus="${esc(p.id)}"><span class="mp-dot ${t.status}"></span><span class="grow"><b>${esc(p.name)}</b><small>${esc(CATEGORIES[p.category] || "Place")} · ${t.yes} yes</small></span>
          ${d ? `<span class="mp-dist"><b>${mapKm(d.km)}</b><small>${fmtDur(d.minutes)}</small></span>` : ""}</button>
          ${S.mapFocus === p.id ? `<div class="mp-acts"><button class="btn ghost sm" data-open="${esc(p.id)}">Details</button>${base ? `<a class="btn ghost sm" href="${esc(googleDirectionsLink(base, [p]))}" target="_blank" rel="noopener">Directions</a>` : ""}</div>` : ""}</li>`).join("") || `<li class="mp-empty">${allRows.length ? `No places match this filter. <button class="link" data-pfclear>Clear filter</button>` : "No places yet. Add some from Home."}</li>`}</ul>
      <div class="mp-legend"><span><i class="lg in"></i>In</span><span><i class="lg undecided"></i>Undecided</span><span><i class="lg out"></i>Out</span><span><i class="lg base"></i>Stay</span></div>`;
  } else {
    const d = plan.days[view];
    const color = DAY_COLORS[view % DAY_COLORS.length];
    const items = dayItems(d, view);
    const stops = items.filter((i) => i.type === "place").map((i) => ({ it: i, p: placeById(i.placeId) })).filter((x) => x.p);
    const r = S._dayRoute?.key === dayRouteKey(view) ? S._dayRoute : null;
    const { start, end } = endsFor(view);
    const legs = r?.legs || [];
    const off = start ? 1 : 0;
    const totKm = legs.reduce((a, l) => a + (l.km || 0), 0), totMin = legs.reduce((a, l) => a + (l.minutes || 0), 0);
    const leg = (k) => legs[k] ? `<li class="mp-leg"><span class="mp-line" style="--dc:${color}"></span><small>${mapKm(legs[k].km)} · ${fmtDur(legs[k].minutes)}${r?.estimated ? " (rough)" : ""}</small></li>` : "";
    const allPts = [...stops.map((x) => x.p), ...(end ? [end] : [])];
    panel.className = `map-panel ${collapsed}`;
    panel.innerHTML = `<button class="mp-grip" id="mpToggle" aria-label="${S.mapCollapsed ? "Show route" : "Hide route"}"><span></span></button>
      <div class="mp-head"><div><b><i class="mp-daydot" style="background:${color}"></i>Day ${view + 1}${dayDate(view) ? ` · ${esc(dayDate(view))}` : ""}</b>
        <small>${stops.length} stop${stops.length === 1 ? "" : "s"}${legs.length ? ` · ${mapKm(totKm)} · ${fmtDur(totMin)} ${mode === "drive" ? "on the road" : MODE_WORD[mode]}` : ""}</small></div></div>
      <ol class="mp-route">
        ${start ? `<li class="mp-stop"><span class="mp-num h">H</span><span class="grow"><b>${esc(start.name)}</b><small>Leave ${esc(fromMin(winFor(view).start))}</small></span></li>${leg(0)}` : ""}
        ${stops.map(({ it, p }, k) => `<li class="mp-stop"><button class="mp-row" data-open="${esc(p.id)}"><span class="mp-num" style="background:${color}">${k + 1}</span><span class="grow"><b>${esc(p.name)}</b><small>${esc(fromMin(it.start))} · ${esc(fmtDur(it.dur))} there</small></span></button></li>${leg(k + off)}`).join("")}
        ${end ? `<li class="mp-stop"><span class="mp-num h">H</span><span class="grow"><b>${esc(end.name)}</b><small>Back by ${esc(fromMin(dayEnd(items)))}</small></span></li>` : ""}
      </ol>
      <div class="mp-foot">${allPts.length ? `<a class="btn ghost sm" href="${esc(googleDirectionsLink(start || null, allPts))}" target="_blank" rel="noopener">Open in Google Maps</a>` : ""}<button class="btn ghost sm" data-day-open-map="${view}">Open day</button></div>`;
  }
  panel.querySelectorAll("[data-focus]").forEach((b) => (b.onclick = () => focusPlaceOnMap(b.dataset.focus)));
  panel.querySelector("[data-sortmenu]")?.addEventListener("click", () => openSortMenu("map"));
  panel.querySelector("[data-filtermenu]")?.addEventListener("click", () => openFilterSheet());
  panel.querySelectorAll("[data-pfclear]").forEach((b) => b.addEventListener("click", () => { pfSet({ ...PF_DEFAULT }); applyPlaceFilter(); }));
  panel.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openPlace(b.dataset.open)));
  panel.querySelector("[data-day-open-map]")?.addEventListener("click", (e) => openDay(+e.currentTarget.dataset.dayOpenMap));
  $("mpToggle").onclick = () => { S.mapCollapsed = !S.mapCollapsed; renderMapPanel(); };
}
function fitTo(m, pts, trip) {
  if (pts.length > 1) m.fitBounds(pts, { padding: [36, 36], maxZoom: 15 });
  else if (pts.length === 1) m.setView(pts[0], 13);
  else if (trip?.bbox) m.fitBounds([[trip.bbox[1], trip.bbox[0]], [trip.bbox[3], trip.bbox[2]]]);
  else if (trip?.center) m.setView(trip.center, 11);
}
function makeMiniMap(el, { interactive = false } = {}) {
  if (miniMap) { miniMap.remove(); miniMap = null; }
  if (!L) return null;
  miniMap = L.map(el, { zoomControl: false, attributionControl: false, dragging: interactive, scrollWheelZoom: false, doubleClickZoom: interactive, touchZoom: interactive, keyboard: false });
  if (interactive) {
    // Top right: the back button is top left and the page sheet covers the bottom edge.
    L.control.zoom({ position: "topright" }).addTo(miniMap);
  }
  baseTiles(miniMap, el, interactive ? "topright" : "bottomright");
  return miniMap;
}

// ---- trip load & render ---------------------------------------------------------------------
async function openTrip(id) {
  S.tripId = id; closePage(true);
  $("home").hidden = true; $("signin").hidden = true; $("tripView").hidden = false;
  document.body.classList.remove("landing-on");
  try { S.data = await S.store.getTrip(id); }
  catch (e) {
    if (e.status === 401) return;
    forget(id);
    toast(e.status === 403 ? "The organizer removed you from this trip." : "That trip wasn't found. It may have been deleted.", 4000);
    location.hash = ""; return;
  }
  S.version = S.data.trip.version;
  remember(S.data.trip);
  if (authOn()) {
    // Signed in with Google: the server picks your name from your account.
    try {
      const r = await S.store.join(id);
      S.me = r.name; setMe(id, r.name);
      S.data = await S.store.getTrip(id);
      S.version = S.data.trip.version;
    } catch (e) {
      if (!e.offline) throw e;
      // No signal: carry on with the name from last time (the trip is already in this phone's memory)
      S.me = getMe(id) || S.user?.name || "";
    }
  } else S.me = getMe(id);
  if (!authOn() && (!S.me || !S.data.members.some((m) => m.name === S.me))) {
    const name = S.me && !S.data.members.length ? S.me : await askName(S.data.members);
    S.me = name; setMe(id, name);
    await S.store.join(id, name).catch(() => {});
    S.data = await S.store.getTrip(id);
  }
  const dq = qp.get("drive");
  if (dq) {
    S.tab = "photos";
    const why = qp.get("why");
    history.replaceState(null, "", location.pathname + location.hash);
    const whyText = { invalid_client: "The Google secret saved on the server doesn't match. Set it again.", unauthorized_client: "The Google secret saved on the server doesn't match. Set it again.", redirect_uri_mismatch: "Google hasn't accepted the return address yet. Wait a few minutes and try again.", invalid_grant: "Google's sign-in code expired. Try again.", no_refresh: "Google didn't give lasting access. Try again." }[why];
    setTimeout(() => toast({ ok: "Google Drive connected. Photos can go in now.", cancelled: "Drive wasn't connected.", noscope: "Tick the box that lets Roamies add files to Drive, then try again.", expired: "That took too long. Try connecting again." }[dq] || `Couldn't connect Google Drive. ${whyText || (why ? `Google said: ${why}` : "Try again.")}`, 7000), 400);
  }
  setTab(S.tab || "home", true);
  render();
  startPolling();
  if (LIVE.watch != null) { navigator.geolocation.clearWatch(LIVE.watch); LIVE.watch = null; LIVE.until = null; }
  liveResume();
  if (!S.pushChecked) { S.pushChecked = true; pushRefresh(); }
  // Fetch the map library once the trip is on screen and the phone is idle
  (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => loadLeaflet().catch(() => {}), { timeout: 2500 });
  // A test trip just made on the admin page: build its day plan once, like tapping "Make the plan"
  let auto = null; try { auto = sessionStorage.getItem("gtp-autoplan"); } catch {}
  if (auto === id) {
    try { sessionStorage.removeItem("gtp-autoplan"); } catch {}
    if (!S.data.trip.plan && isOrg()) { try { await buildPlan(); toast("Your test trip is ready, plan included"); } catch { toast("Test trip ready. Make the plan from the Plan tab."); } }
  }
}
async function reload() {
  S.data = await S.store.getTrip(S.tripId);
  S.version = S.data.trip.version;
  render();
}
function startPolling() {
  clearInterval(S.poll);
  if (S.store.demo) return;
  S.poll = setInterval(async () => {
    if (document.hidden || !S.tripId || !navigator.onLine) return;
    try { const v = await S.store.version(S.tripId); if (v !== S.version) await reload(); } catch {}
  }, 5000);
}
function render() {
  const { trip, members } = S.data;
  $("tName").textContent = trip.name;
  document.title = `${trip.name} · ${APP}`;
  const bits = [trip.destination, tripDates(), trip.groupSize ? `${trip.groupSize} people` : `${members.length} joined`];
  $("tMeta").textContent = bits.join(" · ");
  const myPic = picOf(S.me) || S.user?.picture;
  $("meAvatar").outerHTML = myPic
    ? `<button class="avatar" id="meAvatar" aria-label="Your settings"><img src="${esc(myPic)}" alt="" referrerpolicy="no-referrer"></button>`
    : `<button class="avatar" id="meAvatar" aria-label="Your settings" style="background:${AV_COLORS[hashStr(S.me) % AV_COLORS.length]}">${esc(initials(S.me))}</button>`;
  $("meAvatar").onclick = () => setTripTab("tripYou");
  $("crewBtn").innerHTML = crewHtml();
  renderHome();
  renderPolls();
  renderPlan();
  renderPlanParts();
  renderGroup();
  renderNotifCard($("notifCardYou"));
  renderGameBanner(); if (S.me && Date.now() - (render.gamesAt || 0) > 20000) { render.gamesAt = Date.now(); loadGames(); }
  renderShareCard(); renderCopyCard(); renderWrapCard(); renderSosCard(); renderGangCard(); renderThemeCard(); renderAdminCard(); renderInstallCard();
  clearTimeout(S.ogT); S.ogT = setTimeout(refreshOg, 2500);
  wirePeople();
  renderMoney();
  renderSettings();
  if (S.tab === "photos") loadPhotos();
  drawBigMap(false);
  if (S.page?.type === "place") { if (placeById(S.page.id)) renderPlacePage(S.page.id, true); else closePage(); }
  if (S.page?.type === "day") renderDayPage(S.page.day, true);
  loadHours();
}

// ---- home tab -----------------------------------------------------------------------------------
const CAT_ORDER = ["all", "beach", "food", "sight", "nature", "nightlife", "shopping", "stay", "other"];
function renderHome() {
  const { places, votes } = S.data;
  $("homeToday").innerHTML = todayCardHtml(); wireToday($("homeToday"));
  renderWxStrip(); renderRainSwaps();
  const tks = ticketsList();
  $("ticketsBox").hidden = !tks.length;
  if (tks.length) {
    $("ticketsCount").textContent = `${tks.length} place${tks.length > 1 ? "s" : ""}`;
    $("ticketShelf").innerHTML = tks.slice().reverse().map((tk) => ticketHtml(tk, "mini")).join("");
    $("ticketShelf").querySelectorAll("[data-ticket]").forEach((el) => (el.onclick = () => showTicket(el.dataset.ticket, false)));
  }
  const present = new Set(places.map((p) => p.category));
  const cats = CAT_ORDER.filter((c) => c === "all" || present.has(c));
  if (!cats.includes(S.cat)) S.cat = "all";
  $("cats").innerHTML = cats.map((c) => `<button class="chip ${c === S.cat ? "on" : ""}" data-cat="${c}">${c === "all" ? "All" : esc(CATEGORIES[c])}${c === "all" ? "" : ` <span class="n">${places.filter((p) => p.category === c).length}</span>`}</button>`).join("");

  const rows = places.map((p) => ({ p, t: tally(p.id, votes) })).filter((r) => S.cat === "all" || r.p.category === S.cat);
  // Top picks: most yes votes first, things the group is against are left out.
  const top = rows.filter((r) => r.t.status !== "out").sort((a, b) => (b.t.yes - b.t.no) - (a.t.yes - a.t.no) || b.t.yes - a.t.yes).slice(0, 8);
  $("topPicks").innerHTML = top.length ? top.map(({ p, t }, i) => {
    const di = planDayOf(p.id);
    const g = S.google.get(p.id);
    const badge = g?.found && g.rating ? `${I.star}${g.rating.toFixed(1)}` : `${I.heartFill}${t.yes}`;
    return `<article class="pcard" data-id="${esc(p.id)}" style="--i:${i}">
      <div class="badge" title="${g?.rating ? "Google rating" : "Yes votes"}">${badge}</div>
      <button class="heart ${myVote(p.id) > 0 ? "on" : ""}" data-heart="${esc(p.id)}" aria-label="Vote yes for ${esc(p.name)}" aria-pressed="${myVote(p.id) > 0}">${I.heart}</button>
      ${art(p)}
      <h3>${esc(p.name)}</h3>
      <div class="place-line">${I.pin}${esc(p.address || S.data.trip.destination)}</div>
      <p class="desc">${esc(placeDesc(p))} ${t.yes} yes, ${t.no} no.</p>
      <p class="when">${di != null ? `Day ${di + 1}${dayDate(di) ? ` · ${esc(dayDate(di))}` : ""}` : `<span class="pill ${t.status}">${statusWord(t.status)}</span>`}</p>
      <button class="show" data-open="${esc(p.id)}">Show details</button>
    </article>`;
  }).join("") : `<div class="empty-state" style="width:100%"><b>${places.length ? "Nothing here yet" : "No places yet"}</b>${places.length ? "Try another type above." : "Search a place above, or tap Ideas for well-known spots."}</div>`;

  const pf = pfGet();
  const shown = rows.filter((r) => pfMatch(r.p, r.t, pf));
  sortPlaceRows(shown, sortNow("home"));
  $("sortBtn").innerHTML = `${SORT_LABEL[sortNow("home")]} <span>▾</span>`;
  const nf = pfCount(pf);
  $("filterDot").hidden = !nf;
  $("homeFilter").innerHTML = `${FILTER_ICON}Filter${nf ? ` · ${nf}` : ""} <span>▾</span>`;
  $("homeFilter").classList.toggle("on", !!nf);
  $("filterNote").hidden = !nf;
  $("filterNote").innerHTML = nf ? `Showing ${shown.length} of ${rows.length} · ${esc(pfSummary(pf))} <button class="link" id="pfClearHome">Clear</button>` : "";
  document.querySelectorAll("#pfClearHome").forEach((b) => b.addEventListener("click", () => { pfSet({ ...PF_DEFAULT }); applyPlaceFilter(); }));
  // Show the first few; a "View all" tile opens the rest right here
  const cap = matchMedia("(min-width: 1024px)").matches ? 7 : 5;
  const capped = !S.allOpen && shown.length > cap + 1;
  const visible = capped ? shown.slice(0, cap) : shown;
  $("allGrid").innerHTML = visible.length ? visible.map(({ p, t }, i) => `
    <article class="gcard ${t.status}" data-id="${esc(p.id)}" style="--i:${Math.min(i, 12)}">
      <span class="pill ${t.status}">${statusWord(t.status)}</span>
      <button class="heart ${myVote(p.id) > 0 ? "on" : ""}" data-heart="${esc(p.id)}" aria-label="Vote yes for ${esc(p.name)}" aria-pressed="${myVote(p.id) > 0}">${I.heart}</button>
      ${art(p)}
      <h3>${esc(p.name)}</h3>
      <div class="small">${esc(CATEGORIES[p.category])}</div>
      <div class="small">${I.people}${t.yes} yes · ${t.no} no</div>
      <button class="show" data-open="${esc(p.id)}">Show details</button>
    </article>`).join("") + (capped ? `<button class="gcard more-card" id="allMore" style="--i:${cap}">
      <span class="more-faces">${shown.slice(cap, cap + 3).map(({ p }) => `<span class="more-art">${placeArt(p)}</span>`).join("")}</span>
      <b>View all ${shown.length}</b><span class="small">${shown.length - cap} more place${shown.length - cap === 1 ? "" : "s"}</span><span class="more-go">See all ›</span></button>`
      : S.allOpen && shown.length > cap + 1 ? `<button class="link all-less" id="allLess">Show fewer</button>` : "") : `<div class="empty-state">${places.length ? (pfCount(pf) ? `<b>No places match this filter</b><button class="link" data-pfclear2>Clear filter</button>` : "No places match.") : "Places your group adds show here."}</div>`;
  $("allGrid").querySelector("[data-pfclear2]")?.addEventListener("click", (e) => { e.stopPropagation(); pfSet({ ...PF_DEFAULT }); applyPlaceFilter(); });
  $("allMore")?.addEventListener("click", (e) => { e.stopPropagation(); S.allOpen = true; renderHome(); });
  $("allLess")?.addEventListener("click", (e) => { e.stopPropagation(); S.allOpen = false; renderHome(); $("allHead").scrollIntoView({ behavior: "smooth" }); });
}

async function castVote(placeId, value) {
  const cur = myVote(placeId);
  const next = cur === value ? 0 : value; // tapping your vote again clears it
  S.data.votes = S.data.votes.filter((v) => !(v.place_id === placeId && v.voter === S.me));
  if (next) S.data.votes.push({ place_id: placeId, voter: S.me, value: next });
  render();
  if (next === 1) document.querySelectorAll(`[data-heart="${CSS.escape(placeId)}"], #pageHeart`).forEach((h) => h.classList.add("pop"));
  try { await S.store.vote(S.tripId, { placeId, voter: S.me, value: next }); await reload(); }
  catch { toast("Your vote didn't save. Check your connection."); await reload(); }
}

function openFilter() { return openFilterSheet(); }

// ---- search boxes ---------------------------------------------------------------------------------
function wireSearch(input, list, { onPick, bias, layer, demoFallback = true }) {
  let items = [], act = -1;
  const show = (arr, note) => {
    items = arr; act = -1;
    list.innerHTML = arr.length
      ? arr.map((r, i) => `<li data-i="${i}"><b>${esc(r.name)}</b><span>${esc([r.kind, r.address].filter(Boolean).join(" · "))}</span></li>`).join("")
      : `<li class="empty">${esc(note || "No matches. Try another spelling or add the town name.")}</li>`;
    list.hidden = false;
  };
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { list.hidden = true; return; }
    if (!layer && looksLikeMapsLink(q)) {
      list.innerHTML = `<li class="empty">Reading the Google Maps link…</li>`; list.hidden = false;
      try { const found = await placeFromMapsLink(q, bias?.()); show(found ? [found] : [], "Couldn't find a place in that link. Try searching by its name."); }
      catch (e) { show([], e.message || "Couldn't read that link. Try searching by the place's name."); }
      return;
    }
    try { show(await searchPlaces(q, { ...(bias?.() || {}), layer })); }
    catch {
      if (S.store.demo && demoFallback) {
        const ql = q.toLowerCase();
        show(SAMPLE_CATALOG.filter((c) => c.name.toLowerCase().includes(ql) || c.address.toLowerCase().includes(ql)).slice(0, 8),
          "In this demo, search uses a short sample list. The live app searches the whole map.");
      } else show([], "Search isn't answering right now. Try again in a moment.");
    }
  }, 350);
  input.addEventListener("input", run);
  input.addEventListener("focus", () => input.value.trim().length >= 2 && run());
  input.addEventListener("keydown", (e) => {
    if (list.hidden || !items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      act = (act + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      list.querySelectorAll("li").forEach((li, i) => li.classList.toggle("act", i === act));
    } else if (e.key === "Enter") { e.preventDefault(); pick(act < 0 ? 0 : act); }
    else if (e.key === "Escape") list.hidden = true;
  });
  const pick = (i) => { const r = items[i]; if (!r) return; list.hidden = true; onPick(r); };
  list.addEventListener("mousedown", (e) => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  document.addEventListener("click", (e) => { if (!list.contains(e.target) && e.target !== input) list.hidden = true; });
}
// A place from a pasted Google Maps link: full links are read here; short ones go through our server first.
async function placeFromMapsLink(q, bias = {}) {
  let url = q;
  if (isShortMapsLink(q)) {
    if (S.store.demo) throw new Error("Short Maps links work on the live app. In the demo, paste the full link or search by name.");
    const r = await fetch(`/api/maplink?u=${encodeURIComponent(q)}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Couldn't open that link.");
    url = d.url;
  }
  const m = parseMapsLink(url);
  if (!m) return null;
  const tag = (x) => ({ ...x, kind: `From Google Maps${x.kind ? ` · ${x.kind}` : ""}` });
  if (m.name) {
    try {
      const res = await searchPlaces(m.name, { center: m.lat != null ? [m.lat, m.lon] : bias.center || null, limit: 6 });
      const scored = res.map((x) => ({ x, d: m.lat != null ? haversineKm(m, x) : 0 })).sort((a, b) => a.d - b.d);
      if (scored[0] && (m.lat == null || scored[0].d < 1.5)) return tag(scored[0].x);
    } catch {}
  }
  if (m.lat != null) {
    if (!m.name) { try { const p0 = await placeAt(m.lat, m.lon); if (p0?.name) return tag(p0); } catch {} }
    return { name: m.name || "Pinned place", lat: m.lat, lon: m.lon, address: "From a Google Maps link", kind: "From Google Maps", category: "other", sourceId: null };
  }
  return null;
}
const tripBias = () => {
  const t = S.data?.trip;
  if (!t) return {};
  return { center: t.center || null, bbox: t.bbox ? [t.bbox[0] - 0.3, t.bbox[1] - 0.3, t.bbox[2] + 0.3, t.bbox[3] + 0.3] : null };
};
async function addPlace(r) {
  const res = await S.store.addPlace(S.tripId, {
    name: r.name, lat: r.lat, lon: r.lon, category: r.category, address: r.address, sourceId: r.sourceId, addedBy: S.me,
  });
  await reload();
  toast(res.duplicate ? `${r.name} is already on the list` : `Added ${r.name}. Your vote counts as a yes.`);
  return res.id;
}

// ---- Keyboard: Esc closes the top layer, Tab stays inside an open dialog, focus returns afterwards ----
addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!$("dialog").hidden) { e.preventDefault(); $("dialog").hidden = true; }
    else if (!$("page").hidden && S.page) { e.preventDefault(); closePage(); }
    return;
  }
  if (e.key !== "Tab" || $("dialog").hidden) return;
  const f = [...$("dialogBody").querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === $("dialogBody"))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
new MutationObserver(() => {
  if ($("dialog").hidden && dlgOpener && document.contains(dlgOpener)) { const o = dlgOpener; dlgOpener = null; try { o.focus({ preventScroll: true }); } catch {} }
}).observe($("dialog"), { attributes: true, attributeFilter: ["hidden"] });

// ---- Phone Back button --------------------------------------------------------------------------
// Each open layer (a tab other than Home, a full-screen page, a dialog or sheet) gets its own history
// entry, so Back closes the top one instead of leaving the app. Layers closed from inside the app
// take their entry back off. Everything opens through #dialog or #page, so watching those covers all.
const BACK = { depth: 0, ignore: 0, t: 0 };
function backLayers() {
  const inTrip = !$("tripView").hidden;
  return [inTrip && S.tab && S.tab !== "home" ? "tab" : null, inTrip && !$("page").hidden && S.page ? "page" : null, !$("dialog").hidden ? "dialog" : null].filter(Boolean);
}
function syncBack() {
  clearTimeout(BACK.t);
  BACK.t = setTimeout(() => {
    const want = backLayers().length;
    if (want > BACK.depth) { for (let k = BACK.depth; k < want; k++) history.pushState({ gtpLayer: k + 1 }, ""); BACK.depth = want; }
    else if (want < BACK.depth) {
      const n = BACK.depth - want; BACK.depth = want;
      // Only step back over our own entries (never across a trip link someone just opened)
      if (history.state?.gtpLayer) { BACK.ignore++; history.go(-Math.min(n, history.state.gtpLayer)); }
    }
  }, 0);
}
addEventListener("popstate", () => {
  if (BACK.ignore) { BACK.ignore--; return; }
  if (!BACK.depth) return;
  BACK.depth--;
  const top = backLayers().pop();
  if (top === "dialog") $("dialog").hidden = true;
  else if (top === "page") closePage();
  else if (top === "tab") setTab("home");
  syncBack();
});
if (history.state?.gtpLayer) history.replaceState(null, ""); // reloaded with a layer open: start clean
{
  const watch = new MutationObserver(syncBack);
  for (const id of ["dialog", "page", "tripView", "home"]) if ($(id)) watch.observe($(id), { attributes: true, attributeFilter: ["hidden"] });
}

// ---- detail page: a place ------------------------------------------------------------------------
function openPage(state) {
  S.page = state;
  loadLeaflet().catch(() => {});
  $("page").classList.remove("closing");
  $("page").hidden = false;
  $("page").scrollTop = 0;
}
function closePage(silent) {
  const pg = $("page");
  const wasOpen = !pg.hidden;
  S.page = null;
  const finish = () => {
    pg.classList.remove("closing");
    if (S.page) return; // reopened meanwhile
    pg.hidden = true;
    if (miniMap) { miniMap.remove(); miniMap = null; }
  };
  if (!silent && wasOpen && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    pg.classList.add("closing");
    setTimeout(finish, 200);
  } else finish();
  if (!silent && S.data) renderHome();
}
function openPlace(id) {
  openPage({ type: "place", id });
  renderPlacePage(id, false);
}

const WX_ICON = {
  sun: ti("sun", "wx-ic wx-sun"),
  cloud: ti("cloud", "wx-ic wx-cloud"),
  rain: ti("cloud-rain", "wx-ic wx-rain"),
  fog: ti("mist", "wx-ic wx-cloud"),
  snow: ti("snowflake", "wx-ic wx-snow"),
  storm: ti("cloud-storm", "wx-ic wx-storm"),
};
function weatherCard(w) {
  if (w === undefined) return `<div class="weather"><div class="na">Checking the weather…</div></div>`;
  if (!w) return `<div class="weather"><div class="w-top">${WX_ICON.sun}Weather</div><div class="na">${S.store.demo ? "Live weather shows here once the app is live." : "Weather isn't available right now."}</div></div>`;
  const [hh, mm] = (w.localTime.split("T")[1] || "12:00").split(":").map(Number);
  const frac = Math.min(1, Math.max(0, (hh + mm / 60 - 6) / 12)); // sun position, 6 am to 6 pm
  const x = 10 + frac * 180, y = 44 - Math.sin(frac * Math.PI) * 34;
  const time = new Date(2000, 0, 1, hh, mm).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `<div class="weather">
    <div class="w-top">${WX_ICON[w.kind] || WX_ICON.sun}${esc(w.label)}</div>
    <svg class="arc" viewBox="0 0 200 50" preserveAspectRatio="none"><path d="M10 44 Q100 -24 190 44" fill="none" stroke="#9aa0a6" stroke-dasharray="3 4"/>${w.isDay ? `<circle cx="${x}" cy="${y}" r="6" fill="#16191d"/>` : ""}</svg>
    <div class="w-bot"><small>${esc(time)} there</small><span class="temp">${w.temp}<sup>°C</sup></span></div>
  </div>`;
}

function renderPlacePage(id, refresh) {
  const p = placeById(id);
  if (!p) return closePage();
  const t = tally(p.id, S.data.votes);
  const mine = myVote(p.id);
  const base = S.data.trip.base;
  const photos = S.photos.get(p.id) || [];
  const g = S.google.get(p.id);
  const di = planDayOf(p.id);
  const heroPhoto = g?.photo || null;
  $("pageHero").innerHTML = heroPhoto ? `<img class="photo" src="${esc(heroPhoto)}" alt="${esc(p.name)}">` : art(p);
  $("pageHeart").hidden = false;
  $("pageHeart").classList.toggle("on", mine > 0);
  $("pageHeart").setAttribute("aria-pressed", String(mine > 0));
  const drive = S.page?.route;
  const reviews = g?.mapsUrl || googleSearchLink(p, S.data.trip.destination);
  const score = g?.found && g.rating ? `${I.star}${g.rating.toFixed(1)}` : `${I.heartFill}${t.yes}`;

  const keepMap = refresh && $("placeMap");
  const noteDraft = $("pNoteText")?.value || "", noteFocus = document.activeElement?.id === "pNoteText";
  const mapEl = keepMap ? $("placeMap") : null;
  $("pageBody").innerHTML = `
    <h2 class="title">${esc(p.name)}</h2>
    <div class="place-line">${I.pin}${esc(p.address || S.data.trip.destination)}</div>
    ${hoursLine(p)}
    <p class="desc">${esc(placeDesc(p))}${di != null ? ` Planned for Day ${di + 1}${dayDate(di) ? `, ${esc(dayDate(di))}` : ""}.` : ""}${base ? ` ${drive ? `${fmtMin(drive.minutes)} drive from your stay${drive.estimated ? " (estimate)" : ""}.` : ""}` : ""}</p>
    <div class="duo"><div class="mini-map" id="placeMapSlot"></div>${weatherCard(S.weather.has(p.id) ? S.weather.get(p.id) : undefined)}</div>
    <div class="trio">
      <a target="_blank" rel="noopener" href="${esc(googleDirectionsLink(base, [p]))}">${I.route}Route</a>
      <a target="_blank" rel="noopener" href="${esc(reviews)}" title="Photos, reviews and opening hours on Google Maps">${I.review}Google Maps</a>
      <button id="pIdeas">${I.spark}Nearby</button>
    </div>
    <div class="votes">
      <button class="y ${mine > 0 ? "mine" : ""}" id="pYes" aria-pressed="${mine > 0}">Yes, let's go · ${t.yes}</button>
      <button class="n ${mine < 0 ? "mine" : ""}" id="pNo" aria-pressed="${mine < 0}">Skip it · ${t.no}</button>
    </div>
    <p class="who">${t.yesBy.length ? `Yes: ${esc(t.yesBy.join(", "))}` : "No yes votes yet"}${t.noBy.length ? ` · No: ${esc(t.noBy.join(", "))}` : ""}</p>
    ${S.me ? `<button class="link quiz-link" id="pQuiz">${ti("help-circle")}Trip trivia: how well do you know this trip?</button>` : ""}
    ${p.category !== "stay" ? (visitedByMe(p.id)
      ? `<div class="visit-row done"><span class="visit-ic">${I.ticket}</span><span class="grow"><b>You were here</b><small>Your ticket is in Trip tickets on Home.</small></span><button class="btn ghost" id="pTicket">See ticket</button><button class="link visit-undo" id="pUnvisit">Undo</button></div>`
      : `<button class="visit-btn" id="pVisit"><span class="visit-ic">${I.ticket}</span><span class="grow"><b>I've been here</b><small>Prints a ticket for your trip</small></span></button>`) : ""}
    ${ratingHtml(p)}
    ${commentsHtml(p.id)}
    <div class="byline">${avatar(p.added_by || "?", "sm")}<b>${p.added_by ? `By ${esc(p.added_by)}` : "Added by the group"}</b><span class="score">${score}</span></div>
    ${photos.length ? `<div class="photos">${photos.map((ph) => `<a href="${esc(ph.link)}" target="_blank" rel="noopener" title="See who took this photo"><img src="${esc(ph.src)}" alt="${esc(ph.title)}" loading="lazy"></a>`).join("")}</div>` : ""}
    ${isOrg() && S.data.trip.days > 1 && p.category !== "stay" ? `<label class="pin-row">Must do on <select id="pPin"><option value="">Any day</option>${Array.from({ length: S.data.trip.days }, (_, j) => `<option value="${j}" ${prefsNow().pins[p.id] === j ? "selected" : ""}>Day ${j + 1}${dayDate(j) ? ` · ${esc(dayDate(j))}` : ""}</option>`).join("")}</select></label>` : ""}
    <div id="pIdeasBox"></div>
    ${isOrg() || (p.added_by && p.added_by === S.me) ? `<button class="remove" id="pDel">Remove from the list</button>` : ""}`;

  // mini map: keep the same map element across refreshes
  const slot = $("placeMapSlot");
  if (mapEl) slot.replaceWith(mapEl);
  else {
    slot.id = "placeMap";
    const m = makeMiniMap(slot);
    if (m) {
      m.setView([p.lat, p.lon], 14);
      L.marker([p.lat, p.lon], { icon: pinIcon(t.status, ""), title: p.name, keyboard: false }).addTo(m);
      if (drive?.geometry) L.polyline(drive.geometry, { color: "#e8772e", weight: 4, dashArray: drive.estimated ? "6 6" : null }).addTo(m);
      setTimeout(() => m.invalidateSize(), 50);
    }
  }
  // A photo that fails to load is removed instead of showing a broken box.
  $("pageBody").querySelectorAll(".photos img").forEach((img) => img.addEventListener("error", () => {
    const a = img.closest("a"); const box = a?.parentElement; a?.remove();
    if (box && !box.querySelector("a")) { box.nextElementSibling?.classList.contains("credit") && box.nextElementSibling.remove(); box.remove(); }
  }, { once: true }));
  $("pPin")?.addEventListener("change", (e) => { const pins = { ...prefsNow().pins }; if (e.target.value === "") delete pins[p.id]; else pins[p.id] = +e.target.value; savePrefsPatch({ pins }, e.target.value === "" ? "Unpinned" : `Pinned to Day ${+e.target.value + 1}. Tap Make the plan to apply.`); });
  wireComments(p.id);
  if (noteDraft) $("pNoteText").value = noteDraft;
  if (noteFocus) $("pNoteText").focus();
  $("pYes").onclick = () => castVote(p.id, 1);
  $("pVisit")?.addEventListener("click", () => markVisited(p.id, true));
  $("pageBody").querySelectorAll("[data-stars]").forEach((b) => (b.onclick = () => {
    const n = +b.dataset.stars, off = n === myStars(p.id);
    busy(null, async () => { await S.store.setRating(S.tripId, p.id, off ? 0 : n, S.me); await reload(); toast(off ? "Rating removed" : `You gave ${p.name} ${n} star${n > 1 ? "s" : ""}`); });
  }));
  $("pTicket")?.addEventListener("click", () => showTicket(p.id, false));
  $("pUnvisit")?.addEventListener("click", () => markVisited(p.id, false));
  $("pNo").onclick = () => castVote(p.id, -1);
  $("pQuiz")?.addEventListener("click", () => playTrivia(p.id));
  $("pIdeas").onclick = () => showIdeas($("pIdeasBox"), () => ideasNear(p.lat, p.lon, 1500), `Near ${p.name}`);
  if ($("pDel")) $("pDel").onclick = async () => {
    if (!(await confirmBox(`${p.name} and its votes are removed for everyone.`, "Remove place", { title: "Remove this place?", danger: true }))) return;
    await busy(null, async () => { await S.store.deletePlace(S.tripId, p.id); closePage(); await reload(); toast("Removed"); });
  };
  if (refresh) return;

  // Load extras once per place.
  const again = () => { if (S.page?.type === "place" && S.page.id === p.id) renderPlacePage(p.id, true); };
  if (!S.photos.has(p.id)) photosNear(p.lat, p.lon).catch(() => []).then((ph) => { S.photos.set(p.id, ph); again(); });
  if (!S.weather.has(p.id)) weatherAt(p.lat, p.lon).catch(() => null).then((w) => { S.weather.set(p.id, w); again(); });
  if (S.store.google && !S.google.has(p.id)) googleInfo(p).catch(() => null).then((gi) => { S.google.set(p.id, gi); again(); renderHome(); });
  if (base) {
    routeThrough([base, p]).catch(() => {
      const e = estimateDrive(haversineKm(base, p));
      return { ...e, estimated: true, geometry: [[base.lat, base.lon], [p.lat, p.lon]] };
    }).then((r) => {
      if (S.page?.type !== "place" || S.page.id !== p.id) return;
      S.page.route = r;
      if (miniMap) {
        L.polyline(r.geometry, { color: "#e8772e", weight: 4, dashArray: r.estimated ? "6 6" : null }).addTo(miniMap);
        L.marker([base.lat, base.lon], { icon: pinIcon("base", "H"), title: base.name || "Your stay", keyboard: false }).addTo(miniMap);
        miniMap.fitBounds(r.geometry, { padding: [18, 18], maxZoom: 14 });
      }
      again();
    });
  }
}

async function showIdeas(box, loader, heading, opts = {}) {
  box.innerHTML = `<div class="sec-head"><h2 class="h1">${esc(heading)}</h2></div><p class="hint">${esc(opts.loading || "Looking up well-known spots…")}</p>`;
  let items, note = opts.note || "Better-known places come first.";
  try { items = await loader(); } catch {
    if (S.store.demo) {
      const have = new Set(S.data.places.map((p) => p.name));
      items = SAMPLE_CATALOG.filter((c) => !have.has(c.name));
      note = "In this demo, ideas come from a short sample list.";
    } else { box.innerHTML = `<p class="hint">The ideas service is busy. Try again in a minute.</p>`; return; }
  }
  const have = new Set(S.data.places.map((p) => p.source_id).filter(Boolean));
  if (!items.length) { box.innerHTML = opts.empty === "" ? "" : `<div class="sec-head"><h2 class="h1">${esc(heading)}</h2></div><p class="hint">${esc(opts.empty || "No well-known spots found here.")}</p>`; return; }
  box.innerHTML = `<div class="sec-head"><h2 class="h1">${esc(heading)}</h2></div><p class="hint">${esc(note)}</p>
    <ul class="ideas">${items.map((it, i) => `<li><div class="mini-art">${sceneSvg(sceneKey(it.name, it.category, it.name), it.name)}</div>
      <div class="grow"><b>${esc(it.name)}</b><span>${esc([CATEGORIES[it.category], it.kind && it.kind !== it.category ? it.kind : ""].filter(Boolean).join(" · "))}</span></div>
      <a class="btn ghost maps-mini" target="_blank" rel="noopener" title="See photos, reviews and hours on Google Maps" href="${esc(googleSearchLink(it, S.data.trip.destination))}">Maps</a>
      ${have.has(it.sourceId) ? `<span class="hint" style="margin:0">Added</span>` : `<button class="btn orange" data-i="${i}">Add</button>`}</li>`).join("")}</ul>`;
  box.querySelectorAll("button[data-i]").forEach((b) => (b.onclick = () => busy(b, async () => {
    await addPlace(items[+b.dataset.i]);
    b.outerHTML = `<span class="hint" style="margin:0">Added</span>`;
  })));
}
function openIdeasPage() {
  const t = S.data.trip;
  openPage({ type: "ideas" });
  $("pageHeart").hidden = true;
  $("pageHero").innerHTML = `<div class="art">${sceneSvg("sight", t.destination)}</div>`;
  $("pageBody").innerHTML = `<h2 class="title">Ideas for ${esc(t.destination)}</h2><div id="groupIdeasBox" class="group-ideas"></div><div id="ideasBox"></div>`;
  showIdeas($("groupIdeasBox"), async () => (await S.store.ideas(S.tripId)).map((it) => ({ ...it, kind: `${it.groups} group${it.groups === 1 ? "" : "s"}${it.rating ? ` · ★ ${it.rating.toFixed(1)}` : ""}` })), "Loved by other groups", {
    loading: "Checking what other groups picked…", note: "Places other groups added near here and liked. No names or trip details are shared.",
    empty: `Nothing yet. Once a few groups plan trips near ${t.destination.split(",")[0]}, their favourite places show here.`,
  });
  const center = t.center || (bigMap ? [bigMap.getCenter().lat, bigMap.getCenter().lng] : [0, 0]);
  const loader = t.bbox && (t.bbox[2] - t.bbox[0]) * (t.bbox[3] - t.bbox[1]) < 4 ? () => ideasInArea(t.bbox) : () => ideasNear(center[0], center[1], 8000);
  showIdeas($("ideasBox"), loader, "Well-known spots");
}

// ---- plan tab -------------------------------------------------------------------------------------
function planCandidates(includeUndecided) {
  const { places, votes } = S.data;
  return places.filter((p) => {
    const s = tally(p.id, votes).status;
    return p.category !== "stay" && (s === "in" || (includeUndecided && s === "undecided"));
  });
}
const isOrg = () => !!S.data?.trip.isOrganizer;
const orgName = () => S.data?.trip.organizer || "the organizer";
const isOwner = () => !!S.data?.trip.isOwner;
const canMoney = () => isOrg() || S.data?.trip.myRole === "money";
const ROLE_INFO = {
  owner: { label: "Organizer", desc: "Runs the trip. Can do everything, including deleting it." },
  co: { label: "Co-organizer", desc: "Makes the plan, edits settings and places, and manages people. Can't delete the trip." },
  money: { label: "Money keeper", desc: "Can fix or delete any expense and receipt, and keeps settle-ups on track." },
  member: { label: "Member", desc: "Votes, adds places and expenses, and comments on days." },
};
const ROLE_ICON = {
  co: ti("star-o"),
  money: ti("wallet"),
  member: ti("user"),
};
const roleOf = (n) => S.data?.members.find((m) => m.name === n)?.role || "member";
const prefsNow = () => cleanPrefs(S.data?.trip.prefs);
const MODE_LABEL = { drive: "Car or scooter", walk: "Walking", transit: "Public transport" };
const MODE_ICON = { drive: ti("car"), walk: ti("walk"), transit: ti("bus") };
const KIND_ICON = {
  flight: tiInner("plane"), train: tiInner("train"),
  checkin: tiInner("key"), transport: tiInner("car"),
  meal: tiInner("tools-kitchen"), free: tiInner("coffee"), other: tiInner("dots-circle"),
};
const kindIcon = (k) => `<span class="k-ic k-${esc(k || "other")}"><svg viewBox="0 0 24 24">${KIND_ICON[k] || KIND_ICON.other}</svg></span>`;
const itemName = (it) => (it.type === "place" ? placeById(it.placeId)?.name || "Removed place" : it.title);
const winFor = (di) => dayWindow(di, S.data.trip.days, prefsNow());
const endsFor = (di) => dayEnds(di, S.data.trip.base, prefsNow());
const travelFn = () => { const m = prefsNow().mode; return (a, b) => travelMinutes(a, b, m); };
const uid = () => Math.random().toString(36).slice(2, 10);

// Old plans only had a list of stops; give them a timeline.
function dayItems(d, di) {
  if (Array.isArray(d.items)) return d.items;
  const items = (d.stops || []).filter((id) => placeById(id)).map((id) => ({ id: `p-${id}`, type: "place", placeId: id, dur: DURATION[placeById(id).category] ?? 60 }));
  return recomputeTimes(items, { base: endsFor(di).start, window: winFor(di), prefs: prefsNow(), locOf: placeById, travel: travelFn() });
}
const placeOfForWarn = (id) => placeById(id);
const dayEnd = (items) => (items.length ? items[items.length - 1].start + (items[items.length - 1].dur || 0) : 0);

// "Today" during the trip (?today=YYYY-MM-DD&now=HH:MM in the address lets you preview it).
const qp = new URLSearchParams(location.search);
function tripDayIndex() {
  const sd = S.data?.trip.startDate;
  if (!sd || !S.data.trip.plan) return null;
  const [y, m, d] = sd.split("-").map(Number);
  const today = qp.get("today") ? new Date(qp.get("today") + "T12:00:00") : new Date();
  const idx = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(y, m - 1, d)) / 86400000);
  return idx >= 0 && idx < S.data.trip.plan.days.length ? idx : null;
}
const nowMin = () => (qp.get("now") ? toMin(qp.get("now")) : new Date().getHours() * 60 + new Date().getMinutes());

function todayCardHtml() {
  const di = tripDayIndex();
  if (di == null) return "";
  const items = dayItems(S.data.trip.plan.days[di], di);
  const now = nowMin();
  const cur = items.find((i) => i.start <= now && now < i.start + (i.dur || 0));
  const next = items.find((i) => i.start > now);
  const nextPlace = next?.type === "place" ? placeById(next.placeId) : null;
  const leave = next ? next.start - (next.travel || 0) : null;
  const late = leave != null && leave < now;
  return `<div class="today-card">
    <div class="today-top"><span class="live-dot"></span><b>Today · Day ${di + 1}</b><span class="hint" style="margin:0">${esc(dayDate(di, { weekday: "long", day: "numeric", month: "short" }))}</span></div>
    ${cur ? `<p class="today-now">Now: <b>${esc(itemName(cur))}</b> until ${fromMin(cur.start + cur.dur)}</p>` : ""}
    ${next ? `<p class="today-next">Next: <b>${esc(itemName(next))}</b> at ${fromMin(next.start)}${next.travel ? ` · leave by <b class="${late ? "neg" : ""}">${fromMin(leave)}</b>${late ? " (running late)" : ""}` : ""}</p>`
      : `<p class="today-next">${items.length ? "That's everything for today." : "Nothing planned today."}</p>`}
    ${hereLine(next)}
    <div class="today-acts">
      ${nextPlace ? `<a class="btn orange" target="_blank" rel="noopener" href="${esc(googleDirectionsLink(null, [nextPlace]))}">${I.route}Go to ${esc(nextPlace.name)}</a>` : ""}
      <button class="btn ghost" data-open-day="${di}">See today</button>
      <button class="btn ghost sos-mini" data-sos>${ti("alert")}Emergency</button>
      <button class="btn ghost" data-games>${ti("dice-5")}Games</button>
      <a class="btn ghost wa-mini" target="_blank" rel="noopener" href="${esc(waHref(dayShareText(di)))}">${WA_IC}Share today</a>
      ${isOrg() && next ? `<button class="btn ghost late-btn">Running late?</button>` : ""}
      ${S.here ? `<button class="btn ghost" data-near-me>What's near me</button>${isOrg() && next ? `<button class="btn ghost" data-replan>Re-plan from here</button>` : ""}` : `<button class="btn ghost here-btn" data-here>${I.pin}Use my location</button>`}
    </div></div>`;
}
function wireToday(root) {
  root.querySelectorAll("[data-open-day]").forEach((b) => (b.onclick = () => openDay(+b.dataset.openDay)));
  root.querySelector(".late-btn")?.addEventListener("click", runningLate);
  root.querySelector("[data-games]")?.addEventListener("click", () => { S.funPart = "games"; setTab("photos"); });
  root.querySelector("[data-here]")?.addEventListener("click", (e) => useHere(e.currentTarget));
  root.querySelector("[data-near-me]")?.addEventListener("click", nearMe);
  root.querySelector("[data-replan]")?.addEventListener("click", replanFromHere);
  root.querySelector("[data-sos]")?.addEventListener("click", () => dialog(emergencyHtml(true) + `<button class="btn ghost big" id="sosClose" style="margin-top:12px">Close</button>`, (close) => {
    $("sosClose").onclick = close;
    $("dialogBody").querySelector("[data-findhosp]")?.addEventListener("click", async (e) => { await findHospitals(e.currentTarget); close(); $("dialogBody") && root.querySelector("[data-sos]")?.click(); });
  }));
}
function runningLate() {
  const di = tripDayIndex(); if (di == null) return;
  dialog(`<h2 class="h1 dlg-title">Running late?</h2><p class="dlg-text">Push the rest of today back, or skip the next stop. Times you locked stay put.</p>
    <div class="late-grid"><button class="opt" data-shift="15">15 min later</button><button class="opt" data-shift="30">30 min later</button><button class="opt" data-shift="60">1 hour later</button><button class="opt danger-opt" data-skip="1">Skip the next stop</button></div>`,
    (close) => document.querySelectorAll("#dialogBody [data-shift],#dialogBody [data-skip]").forEach((b) => (b.onclick = async () => {
      close();
      const plan = structuredClone(S.data.trip.plan);
      const items = dayItems(plan.days[di], di).map((x) => ({ ...x }));
      const now = nowMin();
      if (b.dataset.shift) { for (const it of items) if (it.start + (it.dur || 0) > now && !it.locked) it.start += +b.dataset.shift; }
      else {
        const k = items.findIndex((i) => i.start > now && !i.locked);
        if (k < 0) return toast("Nothing left to skip.");
        const [gone] = items.splice(k, 1);
        if (gone.type === "place") plan.unplaced = [...new Set([...(plan.unplaced || []), gone.placeId])];
        const rest = recomputeTimes(items.slice(k), { base: items[k - 1] ? null : endsFor(di).start, window: { start: items[k - 1] ? items[k - 1].start + items[k - 1].dur : now, end: winFor(di).end }, prefs: prefsNow(), locOf: placeById, travel: travelFn() });
        items.splice(k, items.length - k, ...rest);
      }
      plan.days[di].items = items;
      await savePlan(plan, `Day ${di + 1} updated for everyone`);
    })));
}

async function savePlan(plan, msg) {
  for (const d of plan.days) if (Array.isArray(d.items)) d.stops = d.items.filter((i) => i.type === "place").map((i) => i.placeId);
  plan.version = 2;
  await busy(null, async () => { await S.store.savePlan(S.tripId, plan); await reload(); if (msg) toast(msg); });
}

// Rain forecast for trip days (Open-Meteo, up to 16 days ahead).
async function loadRain() {
  const t = S.data.trip;
  if (!t.startDate || !t.plan) return null;
  const key = `${S.tripId}|${t.startDate}|${t.days}`;
  if (S.rain?.key === key) return S.rain.byDay;
  const loc = t.base || t.center && { lat: t.center[0], lon: t.center[1] };
  if (!loc) return null;
  const [y, m, d] = t.startDate.split("-").map(Number);
  const start = new Date(y, m - 1, d), end = new Date(y, m - 1, d + t.days - 1);
  const limit = new Date(); limit.setDate(limit.getDate() + 15);
  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
  if (start > limit || end < today0) { S.rain = { key, byDay: null }; return null; }
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat.toFixed(3)}&longitude=${loc.lon.toFixed(3)}&daily=precipitation_probability_max&timezone=auto&start_date=${iso(start < today0 ? today0 : start)}&end_date=${iso(end > limit ? limit : end)}`);
    const dj = await r.json();
    const byDay = Array.from({ length: t.days }, (_, i) => { const k = iso(new Date(y, m - 1, d + i)); const j = dj.daily?.time?.indexOf(k); return j >= 0 ? dj.daily.precipitation_probability_max[j] : null; });
    S.rain = { key, byDay };
    return byDay;
  } catch { S.rain = { key, byDay: null }; return null; }
}

function renderPlan() {
  const { trip, places } = S.data;
  const pr = prefsNow();
  document.querySelectorAll("#tab-plan .org-only").forEach((el) => (el.hidden = !isOrg()));
  $("planOrgNote").hidden = isOrg();
  $("planOrgNote").textContent = `${orgName()} and any co-organizers set the stay and make the plan. You can vote on places, say who's coming each day and comment on days.`;
  const nights = Math.max(1, trip.days - 1);
  const segs = [];
  for (let n = 0; n < nights; n++) { const st = stayForNight(n, trip.base, pr); const last = segs[segs.length - 1]; if (last && st && last.st && last.st.lat === st.lat && last.st.lon === st.lon) last.to = n; else segs.push({ st, from: n, to: n }); }
  const multi = segs.length > 1;
  $("baseName").innerHTML = !trip.base && !multi ? "Not set yet" : multi
    ? segs.map((s) => `${esc(s.st?.name || "Not set")} <small class="nights">night${s.from === s.to ? ` ${s.from + 1}` : `s ${s.from + 1}–${s.to + 1}`}</small>`).join('<span class="arrow">→</span>')
    : esc(trip.base.name);
  $("staysBtn").hidden = !isOrg() || trip.days < 2 || !trip.base;
  $("staysBtn").textContent = multi ? "Change stays by night" : "Staying somewhere else some nights?";
  const stays = places.filter((p) => p.category === "stay");
  $("stayChips").innerHTML = stays.map((s) => `<button class="chip" data-stay="${esc(s.id)}">Stay at ${esc(s.name)}</button>`).join("");
  // The hotel search only shows while there's no stay yet, or after tapping Change.
  const editingStay = isOrg() && (!trip.base || S.stayEdit);
  document.querySelector("#tab-plan .search-row").hidden = !editingStay;
  $("stayChips").hidden = !stays.length || !editingStay;
  $("stayChange").textContent = trip.base && S.stayEdit ? "Cancel" : "Change";
  $("tab-plan").classList.toggle("stay-editing", editingStay);
  $("inclUndecided").checked = !!trip.plan?.includeUndecided;
  $("todayBox").innerHTML = todayCardHtml(); wireToday($("todayBox"));
  if (fcCached(wxLoc())) renderRainSwaps(); else loadForecast().then((d) => d && renderRainSwaps());
  $("prefsBox").innerHTML = `<div class="prefs-sum"><div><small>How you travel</small><b>${esc({ relaxed: "Relaxed", normal: "Normal pace", packed: "Packed" }[pr.pace])} · ${esc(pr.start)}–${esc(pr.end)} · ${esc(MODE_LABEL[pr.mode])}</b>
      <span>${pr.shortEnds ? "Shorter first and last day" : "Full first and last day"}${pr.breakAfternoon ? " · afternoon break" : ""}${Object.keys(pr.pins).length ? ` · ${Object.keys(pr.pins).length} pinned` : ""}${Object.keys(pr.themes).length ? ` · ${Object.keys(pr.themes).length} themed day${Object.keys(pr.themes).length > 1 ? "s" : ""}` : ""}</span></div>
      ${isOrg() ? `<button class="btn ghost" id="prefsEdit">Change</button>` : ""}</div>`;
  $("prefsEdit")?.addEventListener("click", editPrefs);
  const plan = trip.plan;
  $("planShare").hidden = !plan;
  $("resetPlan").hidden = !plan || !isOrg();
  $("buildPlan").textContent = plan ? "Update the plan" : "Make the plan";
  $("unplacedBox").innerHTML = "";
  $("wxBox").innerHTML = "";
  if (!plan) {
    $("planGrid").innerHTML = `<div class="empty-state"><b>No plan yet</b>${isOrg() ? "Vote on places, then tap Make the plan." : `Vote on places. ${esc(orgName())} will make the plan.`} The most-voted places go first, each day mixes types at the right time of day (sights in the morning, beaches toward sunset, nightlife after dark), and travel stays short.</div>`;
    return;
  }
  const byId = new Map(places.map((p) => [p.id, p]));
  const planned = new Set(plan.days.flatMap((d) => d.stops || []));
  const fresh = planCandidates(plan.includeUndecided).filter((p) => !planned.has(p.id) && !(plan.unplaced || []).includes(p.id));
  const gone = [...planned].filter((id) => !byId.has(id)).length;
  const stale = fresh.length || gone || plan.days.length !== trip.days;
  $("planMsg").hidden = !stale;
  $("planMsg").className = "msg";
  if (stale) $("planMsg").textContent = `${fresh.length ? `${fresh.length} new place${fresh.length > 1 ? "s are" : " is"} in since this plan. ` : ""}${gone ? "Some planned places were removed. " : ""}${plan.days.length !== trip.days ? "The number of days changed. " : ""}${isOrg() ? "Tap Make the plan to update it. Locked stops and your own items stay." : `${orgName()} can update it.`}`;
  const fb = S.data.feedback || [];
  const rain = S.rain?.byDay;
  $("planGrid").innerHTML = plan.days.map((d, di) => {
    const items = dayItems(d, di);
    const stops = items.filter((i) => i.type === "place").map((i) => byId.get(i.placeId)).filter(Boolean);
    const lead = stops[0];
    const warns = allWarnings(di, items);
    const ups = fb.filter((f) => f.day === di && f.kind === "up").length, downs = fb.filter((f) => f.day === di && f.kind === "down").length, comments = fb.filter((f) => f.day === di && f.kind === "comment").length;
    const att = d.attendees;
    return `<article class="gcard day-card" data-day="${di}" style="--i:${di}">
      ${warns.length ? `<span class="pill warn-pill" title="${esc(warns.join("\n"))}">${warns.length} to check</span>` : ""}
      ${rain?.[di] != null ? `<span class="rain-pill ${rain[di] >= 60 ? "wet" : ""}" title="Chance of rain">${rain[di]}% rain</span>` : ""}
      <div class="art">${lead ? placeArt(lead) : sceneSvg("other", `day${di}`)}</div>
      <div class="dc-body"><h3>Day ${di + 1}${d.theme && THEMES[d.theme] ? ` <small class="theme-tag">${esc(THEMES[d.theme])}</small>` : ""}</h3>
      <div class="small">${I.cal}${esc(dayDate(di) || "")}${items.length ? `${dayDate(di) ? " · " : ""}${fromMin(items[0].start)}–${fromMin(dayEnd(items))}` : ""}</div>
      <div class="small">${stops.length ? esc(stops.slice(0, 2).map((s) => s.name).join(", ") + (stops.length > 2 ? ` +${stops.length - 2}` : "")) : "Free day"}</div>
      <div class="small day-meta">${ups ? `<span>👍 ${ups}</span>` : ""}${downs ? `<span>👎 ${downs}</span>` : ""}${comments ? `<span>💬 ${comments}</span>` : ""}${att && att.length < S.data.members.length ? `<span>${att.length} coming</span>` : ""}</div></div>
      <button class="show" data-day-open="${di}">Open day</button>
    </article>`;
  }).join("");

  const un = (plan.unplaced || []).map((id) => byId.get(id)).filter(Boolean).filter((p) => !planned.has(p.id));
  if (un.length) {
    $("unplacedBox").innerHTML = `<div class="sec-head"><h2 class="h1">Didn't fit</h2><span class="hint" style="margin:0">${un.length} place${un.length > 1 ? "s" : ""}</span></div>
      <p class="hint">Lowest-voted places that didn't fit your pace and hours.${isOrg() ? " Add one to a day, or switch to a faster pace." : ""}</p>
      <ul class="unplaced">${un.map((p) => { const t = tally(p.id, S.data.votes); return `<li><div class="mini-art">${placeArt(p)}</div><div class="grow"><b>${esc(p.name)}</b><span>${esc(CATEGORIES[p.category] || "Place")} · ${t.yes} yes, ${t.no} no</span></div>
        ${isOrg() ? `<select data-addto="${esc(p.id)}" aria-label="Add ${esc(p.name)} to a day"><option value="">Add to…</option>${plan.days.map((_, j) => `<option value="${j}">Day ${j + 1}</option>`).join("")}</select>` : ""}</li>`; }).join("")}</ul>`;
    $("unplacedBox").querySelectorAll("[data-addto]").forEach((sel) => (sel.onchange = () => sel.value !== "" && addPlaceToDay(sel.dataset.addto, +sel.value)));
  }
  // Rain: load once, then suggest swaps.
  loadRain().then((byDay) => {
    if (!byDay || S.tab !== "plan") return;
    if (!rain && byDay.some((x) => x != null)) { renderPlan(); return; }
    if (!isOrg()) return;
    const swaps = weatherSwaps(plan.days.map((d, i) => ({ items: dayItems(d, i) })), byDay, placeById);
    $("wxBox").innerHTML = swaps.map((s) => `<div class="wx-card"><b>Rain likely on Day ${s.wet + 1} (${s.rain}%)</b><span>It's mostly outdoors. Day ${s.dry + 1} looks drier (${s.dryRain}%).</span>
      <button class="btn ghost" data-swap="${s.wet},${s.dry}">Swap Day ${s.wet + 1} and Day ${s.dry + 1}</button></div>`).join("");
    $("wxBox").querySelectorAll("[data-swap]").forEach((b) => (b.onclick = () => { const [a, c] = b.dataset.swap.split(",").map(Number); swapDays(a, c); }));
  });
}

// Reset: rebuild from scratch (dropping locks and your own items), or clear the plan completely.
function resetPlan() {
  dialog(`<h2 class="h1 dlg-title">Reset the plan?</h2><p class="dlg-text">This changes the plan for everyone. Votes, places, comments and expenses aren't touched.</p>
    <button class="opt" data-r="fresh">Start fresh<small class="opt-sub">Make a brand-new plan from the current votes, ignoring locked times and items you added by hand.</small></button>
    <button class="opt danger-opt" data-r="clear">Clear the plan<small class="opt-sub">Remove every day's plan. You can make a new one any time.</small></button>`,
    (close) => document.querySelectorAll("#dialogBody [data-r]").forEach((b) => (b.onclick = async () => {
      close();
      if (b.dataset.r === "clear") {
        await busy(null, async () => { await S.store.savePlan(S.tripId, null); await reload(); toast("Plan cleared"); });
      } else {
        await busy(null, async () => {
          const old = S.data.trip.plan;
          // Drop hand-made items and locks, keep who's coming, then plan again.
          await S.store.savePlan(S.tripId, { ...old, days: old.days.map((d) => ({ stops: [], attendees: d.attendees || null })) });
          await reload();
          await buildPlan();
          toast("Fresh plan made");
        });
      }
    })));
}
function editStays() {
  const t = S.data.trip, pr = prefsNow();
  const nights = t.days - 1;
  const opts = new Map();
  const addOpt = (s) => { if (s?.lat == null) return; opts.set(`${(+s.lat).toFixed(5)},${(+s.lon).toFixed(5)}`, { name: s.name, lat: +s.lat, lon: +s.lon }); };
  addOpt(t.base);
  S.data.places.filter((p) => p.category === "stay").forEach(addOpt);
  Object.values(pr.stays).forEach(addOpt);
  const keyOf = (s) => (s ? `${(+s.lat).toFixed(5)},${(+s.lon).toFixed(5)}` : "");
  const rows = () => Array.from({ length: nights }, (_, n) => {
    const cur = keyOf(stayForNight(n, t.base, { stays: S._stayDraft }));
    return `<li><span class="night-label"><b>Night ${n + 1}</b><small>${esc(dayDate(n, { weekday: "short", day: "numeric", month: "short" }) || `after Day ${n + 1}`)}</small></span>
      <select data-night="${n}">${[...opts].map(([k, s]) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></li>`;
  }).join("");
  S._stayDraft = { ...pr.stays };
  dialog(`<h2 class="h1 dlg-title">Where are you sleeping?</h2><p class="dlg-text">Pick a stay for each night. Make the plan puts places on days near that night's stay, and moving days start at the old stay and end at the new one.</p>
    <ul class="nights-list" id="nList">${rows()}</ul>
    <div class="search-wrap" style="margin:12px 0">${ti("search", "s-icon")}<input id="nSearch" class="pill-input" placeholder="Add another hotel or area" autocomplete="off"><ul id="nSearchList" class="suggest" hidden></ul></div>
    <button class="btn orange big" id="nSave">Save stays</button>
    ${Object.keys(pr.stays).length ? `<button class="btn ghost big" id="nReset" style="margin-top:8px">Same stay every night</button>` : ""}`, (close) => {
    $("dialog").onclick = null;
    const wire = () => $("nList").querySelectorAll("[data-night]").forEach((sel) => (sel.onchange = () => {
      const n = +sel.dataset.night, s = opts.get(sel.value);
      // Choosing a stay for a night also applies to the following nights until the next change.
      const next = {};
      for (const [k, v] of Object.entries(S._stayDraft)) if (+k < n) next[k] = v;
      next[n] = s;
      for (let m = n + 1; m < nights; m++) { const old = S._stayDraft[m]; if (old) { next[m] = old; } }
      S._stayDraft = next; $("nList").innerHTML = rows(); wire();
    }));
    wire();
    wireSearch($("nSearch"), $("nSearchList"), { bias: tripBias, onPick: (r) => { addOpt({ name: r.name, lat: r.lat, lon: r.lon }); $("nSearch").value = ""; $("nList").innerHTML = rows(); wire(); toast(`${r.name} added. Pick it for the nights you're there.`); } });
    $("nSave").onclick = () => {
      // Store only the nights where the stay changes; the main stay covers the rest.
      const clean = {}; let prev = keyOf(t.base);
      for (let n = 0; n < nights; n++) { const s = stayForNight(n, t.base, { stays: S._stayDraft }); const k = keyOf(s); if (k !== prev) clean[n] = s; prev = k; }
      close(); savePrefsPatch({ stays: clean }, Object.keys(clean).length ? "Stays saved. Tap Make the plan to plan around them." : "Same stay every night");
    };
    $("nReset")?.addEventListener("click", () => { close(); savePrefsPatch({ stays: {} }, "Same stay every night"); });
  });
}
function editPrefs() {
  const pr = prefsNow();
  dialog(`<h2 class="h1 dlg-title">How do you like to travel?</h2><p class="dlg-text">Make the plan uses these. Pins and themed days are set on each place and day.</p>
    <form id="prefsForm" class="exp-form">
      <div class="fl">Pace</div><div class="seg wide" id="pPace">${[["relaxed", "Relaxed · 3 a day"], ["normal", "Normal · 5"], ["packed", "Packed · 7"]].map(([k, v]) => `<button type="button" data-v="${k}" class="${pr.pace === k ? "on" : ""}">${v}</button>`).join("")}</div>
      <div class="row2" style="margin-top:12px"><label>Start the day <input type="time" id="pStart" value="${esc(pr.start)}"></label><label>Wrap up by <input type="time" id="pEnd" value="${esc(pr.end)}"></label></div>
      <div class="fl">Getting around</div><div class="seg wide" id="pMode">${Object.entries(MODE_LABEL).map(([k, v]) => `<button type="button" data-v="${k}" class="${pr.mode === k ? "on" : ""}">${v}</button>`).join("")}</div>
      <label class="switch" style="margin-top:14px"><input type="checkbox" id="pEnds" ${pr.shortEnds ? "checked" : ""}><span></span>Shorter first and last day (arriving and leaving)</label>
      <label class="switch"><input type="checkbox" id="pBreak" ${pr.breakAfternoon ? "checked" : ""}><span></span>Afternoon break at the stay</label>
      <button class="btn orange big" type="submit">Save</button>
    </form>`, (close) => {
    const pick = (id) => $(id).querySelector(".on")?.dataset.v;
    for (const id of ["pPace", "pMode"]) $(id).onclick = (e) => { const b = e.target.closest("[data-v]"); if (!b) return; $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); };
    $("prefsForm").onsubmit = (e) => {
      e.preventDefault();
      const next = { ...pr, pace: pick("pPace"), mode: pick("pMode"), start: $("pStart").value || "09:00", end: $("pEnd").value || "21:30", shortEnds: $("pEnds").checked, breakAfternoon: $("pBreak").checked };
      busy(e.submitter, async () => { await S.store.updateTrip(S.tripId, { prefs: next }); close(); await reload(); toast(S.data.trip.plan ? "Saved. Tap Make the plan to apply it." : "Saved"); });
    };
  });
}
async function savePrefsPatch(patch, msg) {
  const pr = prefsNow();
  await busy(null, async () => { await S.store.updateTrip(S.tripId, { prefs: { ...pr, ...patch } }); await reload(); if (msg) toast(msg); });
}

async function setBase(base) {
  S.stayEdit = false;
  await busy(null, async () => {
    await S.store.updateTrip(S.tripId, { base });
    await reload();
    toast(`Days will start from ${base.name}`);
  });
}
function thin(geom, max = 500) {
  const r = (pts) => pts.map(([a, b]) => [+(+a).toFixed(5), +(+b).toFixed(5)]);
  if (geom.length <= max) return r(geom);
  const step = geom.length / max, out = [];
  for (let i = 0; i < max; i++) out.push(geom[Math.floor(i * step)]);
  out.push(geom[geom.length - 1]);
  return r(out);
}
async function routeDay(stops, di = 0) {
  const { start, end } = endsFor(di);
  const pts = [...(start ? [start] : []), ...stops, ...(end ? [end] : [])];
  if (pts.length < 2) return { km: 0, minutes: 0, geometry: pts.map((p) => [p.lat, p.lon]), estimated: false };
  if (prefsNow().mode === "drive") {
    try {
      const r = await routeThrough(pts);
      return { km: r.km, minutes: r.minutes, geometry: thin(r.geometry), estimated: false };
    } catch {}
  }
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1], pts[i]);
  return { ...estimateDrive(km), geometry: pts.map((p) => [p.lat, p.lon]), estimated: prefsNow().mode === "drive" };
}
async function buildPlan() {
  const incl = $("inclUndecided").checked;
  const cands = planCandidates(incl);
  const msg = $("planMsg");
  msg.hidden = true;
  if (!cands.length) {
    msg.className = "msg";
    msg.textContent = incl ? "Add some places first." : "No places are in yet. Vote on places, or turn on Include undecided places.";
    msg.hidden = false; return;
  }
  const t = S.data.trip, pr = prefsNow(), b = t.base;
  const withVotes = cands.map((p) => { const v = tally(p.id, S.data.votes); return { ...p, yes: v.yes, no: v.no }; });
  // Road times when driving (one table call), straight-line estimates otherwise.
  let travel = travelFn();
  if (pr.mode === "drive") {
    const origin = b || { lat: withVotes.reduce((s, p) => s + p.lat, 0) / withVotes.length, lon: withVotes.reduce((s, p) => s + p.lon, 0) / withVotes.length };
    try {
      const m = await travelMatrix([origin, ...withVotes]);
      const idx = new Map(withVotes.map((p, i) => [p.id, i + 1]));
      const key = (x) => (x?.id ? idx.get(x.id) : x && b && x.lat === b.lat && x.lon === b.lon ? 0 : undefined);
      travel = (x, y) => { const i = key(x), j = key(y); return i != null && j != null && m[i]?.[j] < 1e5 ? travelMinutes(x, y, "drive", m[i][j]) : travelMinutes(x, y, "drive"); };
    } catch {}
  }
  // Keep what the organizer set by hand: locked stops and their own items.
  const old = t.plan;
  const keep = {};
  (old?.days || []).forEach((d, i) => {
    if (i >= t.days || !Array.isArray(d.items)) return;
    const k = d.items.filter((x) => (x.locked && (x.type === "custom" || placeById(x.placeId))) || (x.type === "custom" && !x.auto));
    if (k.length) keep[i] = k.map((x) => ({ ...x, locked: true }));
  });
  const sunsets = Array.from({ length: t.days }, (_, i) => sunsetFor(i));
  const res = planItineraryMulti({ places: withVotes, base: b, days: t.days, prefs: pr, keep, travel, sunsets });
  // Moving day: start with checking out and moving to the next stay.
  res.days.forEach((d, i) => {
    const e = endsFor(i);
    if (!e.moving || d.items.some((x) => x.kind === "checkin" && x.auto)) return;
    d.items = retime([{ id: `auto-move-${i}`, type: "custom", kind: "checkin", title: `Check out and move to ${e.end.name}`, dur: 60, auto: true }, ...d.items], i);
  });
  const days = [];
  for (let i = 0; i < res.days.length; i++) {
    const d = res.days[i];
    days.push({ ...d, attendees: old?.days?.[i]?.attendees || null, ...(await routeDay(d.stops.map(placeById).filter(Boolean), i)) });
  }
  await S.store.savePlan(S.tripId, { version: 2, builtAt: new Date().toISOString(), builtBy: S.me, includeUndecided: incl, unplaced: res.unplaced, days });
  await reload();
  msg.className = "msg ok";
  const n = days.reduce((s, d) => s + d.stops.length, 0);
  msg.textContent = `Planned ${n} place${n === 1 ? "" : "s"} over ${t.days} day${t.days > 1 ? "s" : ""}${res.unplaced.length ? `. ${res.unplaced.length} didn't fit, listed below.` : "."}`;
  msg.hidden = false;
}

// Edit helpers (organizer). Each edit recalculates times and saves for everyone.
function retime(items, di) {
  return recomputeTimes(items, { base: endsFor(di).start, window: winFor(di), prefs: prefsNow(), locOf: placeById, travel: travelFn() });
}
async function editDay(di, fn, msg) {
  const plan = structuredClone(S.data.trip.plan);
  plan.days.forEach((d, i) => { if (!Array.isArray(d.items)) d.items = dayItems(d, i); });
  const extra = fn(plan) || [];
  for (const i of new Set([di, ...extra])) {
    plan.days[i].items = retime(plan.days[i].items, i);
    Object.assign(plan.days[i], await routeDay(plan.days[i].items.filter((x) => x.type === "place").map((x) => placeById(x.placeId)).filter(Boolean), i));
  }
  await savePlan(plan, msg);
}
function addPlaceToDay(placeId, di) {
  editDay(di, (plan) => {
    plan.days.forEach((d) => { d.items = d.items.filter((x) => x.placeId !== placeId); });
    plan.unplaced = (plan.unplaced || []).filter((x) => x !== placeId);
    const p = placeById(placeId);
    plan.days[di].items.push({ id: `p-${placeId}`, type: "place", placeId, dur: DURATION[p?.category] ?? 60 });
    return plan.days.map((_, i) => i).filter((i) => i !== di);
  }, `Added to Day ${di + 1}`);
}
function swapDays(a, b) {
  editDay(a, (plan) => {
    const keepA = { attendees: plan.days[a].attendees }, keepB = { attendees: plan.days[b].attendees };
    [plan.days[a], plan.days[b]] = [{ ...plan.days[b], ...keepA }, { ...plan.days[a], ...keepB }];
    for (const d of [plan.days[a], plan.days[b]]) d.items = d.items.map((x) => ({ ...x, locked: x.type === "custom" ? x.locked : false }));
    return [b];
  }, `Swapped Day ${a + 1} and Day ${b + 1}`);
}

function printPlan() {
  const { trip } = S.data, plan = trip.plan;
  $("printView").innerHTML = `<h1>${esc(trip.name)}</h1><p class="pv-sub">${esc(trip.destination)} · ${esc(tripDates())}${trip.base ? ` · Staying at ${esc(trip.base.name)}` : ""}</p>` +
    plan.days.map((d, i) => { const items = dayItems(d, i); return `<section><h2>Day ${i + 1}${dayDate(i) ? ` · ${esc(dayDate(i, { weekday: "long", day: "numeric", month: "long" }))}` : ""}${d.theme && THEMES[d.theme] ? ` <small>${esc(THEMES[d.theme])}</small>` : ""}</h2>
      ${items.length ? `<table>${items.map((it) => `<tr><td class="t">${fromMin(it.start)}</td><td><b>${esc(itemName(it))}</b>${it.type === "place" && placeById(it.placeId)?.address ? `<br><span>${esc(placeById(it.placeId).address)}</span>` : ""}${it.with?.length ? `<br><span>Only ${esc(it.with.join(", "))}</span>` : ""}${it.note ? `<br><em>${esc(it.note)}</em>` : ""}</td><td class="d">${fmtDur(it.dur || 0)}</td></tr>`).join("")}</table>` : "<p>Free day</p>"}</section>`; }).join("") +
    `<p class="pv-foot">Made with Roamies · ${esc(location.host)}</p>`;
  window.print();
}
async function copyPlanText() {
  const txt = itineraryText({ trip: S.data.trip, plan: { days: S.data.trip.plan.days.map((d, i) => ({ ...d, items: dayItems(d, i) })) }, placeOf: placeById, dayLabel: (i) => dayDate(i) });
  try { await navigator.clipboard.writeText(txt); toast("Itinerary copied. Paste it in your group chat."); }
  catch { dialog(`<h2 class="h1 dlg-title">Copy the itinerary</h2><textarea class="copy-area" readonly>${esc(txt)}</textarea>`); }
}

// ---- detail page: a day ---------------------------------------------------------------------------
function openDay(di) {
  openPage({ type: "day", day: di });
  renderDayPage(di, false);
}
function renderDayPage(di, refresh) {
  const plan = S.data.trip.plan;
  const d = plan?.days[di];
  if (!d) return closePage();
  const b = S.data.trip.base;
  const org = isOrg();
  const items = dayItems(d, di);
  const stops = items.filter((i) => i.type === "place").map((i) => placeById(i.placeId)).filter(Boolean);
  const color = DAY_COLORS[di % DAY_COLORS.length];
  const win = winFor(di);
  const warns = allWarnings(di, items);
  const pr = prefsNow();
  const ssDay = sunsetFor(di);
  $("pageHeart").hidden = true;
  if (!refresh || !$("dayMap")) {
    $("pageHero").innerHTML = `<div class="hero-map" id="dayMap"></div>`;
    const m = makeMiniMap($("dayMap"), { interactive: true });
    if (m) {
      const pts = [];
      if (d.geometry?.length > 1) L.polyline(d.geometry, { color, weight: 5, dashArray: d.estimated ? "8 8" : null }).addTo(m);
      stops.forEach((p, i) => { L.marker([p.lat, p.lon], { icon: pinIcon("in", String(i + 1), color), title: `${i + 1}. ${p.name}` }).on("click", () => openPlace(p.id)).addTo(m); pts.push([p.lat, p.lon]); });
      for (const st of [endsFor(di).start, endsFor(di).end].filter((x, k, arr) => x && (k === 0 || arr[0]?.lat !== x.lat || arr[0]?.lon !== x.lon))) {
        L.marker([st.lat, st.lon], { icon: pinIcon("base", "H"), title: st.name }).bindTooltip(esc(st.name)).addTo(m); pts.push([st.lat, st.lon]);
      }
      setTimeout(() => { m.invalidateSize(); fitTo(m, d.geometry?.length > 1 ? d.geometry : pts, S.data.trip); }, 60);
    }
  }
  const ends = endsFor(di);
  const link = !stops.length ? null : ends.start ? googleDirectionsLink(ends.start, [...stops, ...(ends.end ? [ends.end] : [])]) : stops.length > 1 ? googleDirectionsLink(stops[0], stops.slice(1)) : googleDirectionsLink(null, stops);
  const travelTotal = items.reduce((s, i) => s + (i.travel || 0), 0);
  const members = S.data.members.map((m) => m.name);
  const att = d.attendees || members;
  const meComing = att.includes(S.me);
  const fb = (S.data.feedback || []).filter((f) => f.day === di);
  const ups = fb.filter((f) => f.kind === "up"), downs = fb.filter((f) => f.kind === "down"), comments = fb.filter((f) => f.kind === "comment").reverse();
  const mine = fb.find((f) => f.author === S.me && f.kind !== "comment")?.kind;
  let num = 0;
  $("pageBody").innerHTML = `
    <h2 class="title">Day ${di + 1}</h2>
    <div class="place-line">${I.pin}${esc(S.data.trip.destination)}${dayDate(di) ? ` · ${esc(dayDate(di, { weekday: "long", day: "numeric", month: "long" }))}` : ""}</div>
    <div class="stats">${items.length ? `<span><i style="background:${color}"></i>${fromMin(items[0].start)}–${fromMin(dayEnd(items))}</span><span>${stops.length} stop${stops.length === 1 ? "" : "s"}</span><span>${fmtDur(travelTotal)} ${pr.mode === "walk" ? "walking" : pr.mode === "transit" ? "in transit" : "driving"}</span>` : `<span>Free day</span>`}${ssDay != null ? `<span class="sunset-chip">${ti("sun")}Sunset ${fromMin(ssDay)}</span>` : ""}</div>
    ${sunsetCardHtml(di)}
    ${org ? `<div class="theme-row"><label>Theme <select id="dTheme"><option value="">No theme</option>${Object.entries(THEMES).map(([k, v]) => `<option value="${k}" ${pr.themes[di] === k ? "selected" : ""}>${v}</option>`).join("")}</select></label><span class="hint" style="margin:0">Used next time you tap Make the plan</span></div>`
      : d.theme && THEMES[d.theme] ? `<p class="desc">${esc(THEMES[d.theme])}</p>` : ""}
    ${warns.length ? `<ul class="warns">${warns.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    <div class="att">
      <div class="att-head"><b>Who's coming</b><span class="hint" style="margin:0">${att.length} of ${members.length}</span>
        <button class="btn ${meComing ? "ghost" : "orange"} sm-btn" id="meAtt">${meComing ? "I can't make it" : "I'm coming"}</button></div>
      <div class="att-list">${members.map((n) => `<button class="att-chip ${att.includes(n) ? "on" : ""}" data-att="${esc(n)}" ${org || n === S.me ? "" : "disabled"} title="${att.includes(n) ? "Coming" : "Not coming"}">${avatar(n, "xs")}<span>${esc(n === S.me ? "You" : n)}</span></button>`).join("")}</div>
      ${d.attendees && d.attendees.length < members.length ? `<p class="hint small">Expenses dated this day split between these people by default.</p>` : ""}
    </div>
    <div class="tl-head"><h3 class="list-title" style="margin:0">Timeline</h3>${org && items.length ? `<button class="link" id="dRetime">Recalculate times</button>` : ""}</div>
    ${ends.moving ? `<p class="move-note">Moving day: from ${esc(ends.start.name)} to ${esc(ends.end.name)}</p>` : ""}
    ${ends.start && items.length ? `<p class="tl-edge">${fromMin(items[0].start - (items[0].travel || 0))} · leave ${esc(ends.start.name)}</p>` : ""}
    <ol class="timeline">${items.map((it, k) => {
      const p = it.type === "place" ? placeById(it.placeId) : null;
      if (it.type === "place" && !p) return "";
      const n = it.type === "place" ? ++num : null;
      return `${it.travel ? `<li class="tl-travel"><span class="tv-ic">${MODE_ICON[pr.mode]}</span>${fmtDur(it.travel)}</li>` : ""}
      <li class="tl-item ${it.locked ? "locked" : ""}" data-k="${k}" style="--i:${k}">
        <div class="tl-time">${org ? `<input type="time" value="${fromMin(it.start)}" data-time="${k}" aria-label="Start time">` : `<b>${fromMin(it.start)}</b>`}<small>${fmtDur(it.dur || 0)}</small></div>
        <div class="tl-dot" style="--c:${color}">${n ? n : ""}</div>
        <div class="tl-body">
          <div class="tl-main">
            ${p ? `<div class="mini-art">${placeArt(p)}</div>` : kindIcon(it.kind)}
            <div class="grow">${p ? `<button class="nm" data-place="${esc(p.id)}"><b>${esc(p.name)}</b></button><small>${esc(CATEGORIES[p.category] || "Place")}</small>` : `<b>${esc(it.title)}</b><small>${esc(CUSTOM_KINDS[it.kind] || "")}${it.auto ? " · suggested" : ""}</small>`}
              ${it.with?.length ? `<span class="with-tag">Only ${esc(it.with.join(", "))}</span>` : ""}
              ${it.locked ? `<span class="lock-tag">Locked</span>` : ""}</div>
            ${p ? `<a class="round sm-round" target="_blank" rel="noopener" title="Open in Google Maps" aria-label="Open ${esc(p.name)} in Google Maps" href="${esc(googleSearchLink(p, S.data.trip.destination))}">${ti("pin")}</a>` : ""}
          </div>
          ${it.note ? `<p class="tl-note-text">${esc(it.note)}</p>` : ""}
          ${org ? `<div class="tl-tools">
            <button class="tool icon" data-up="${k}" ${k === 0 ? "disabled" : ""} aria-label="Move earlier" title="Move earlier">↑</button>
            <button class="tool icon" data-down="${k}" ${k === items.length - 1 ? "disabled" : ""} aria-label="Move later" title="Move later">↓</button>
            <select class="tool" data-dur="${k}" aria-label="How long">${[15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300].concat(it.dur || []).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b).map((v) => `<option value="${v}" ${v === it.dur ? "selected" : ""}>${v < 60 ? `${v} min` : `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60}` : ""}`}</option>`).join("")}</select>
            <button class="tool more" data-more="${k}" aria-label="More options for ${esc(itemName(it))}"><span class="more-l">More</span>${ti("dots")}</button>
          </div>` : ""}
        </div>
      </li>`; }).join("")}</ol>
    ${ends.end && items.length ? `<p class="tl-edge">${fromMin(dayEnd(items))} · ${ends.moving ? "check in at" : "head back to"} ${esc(ends.end.name)}</p>` : ""}
    ${!items.length ? `<p class="desc" style="margin-top:6px">Nothing planned yet.</p>` : ""}
    ${org ? `<button class="btn ghost big" id="dAdd" style="margin-top:12px">+ Add to this day</button>` : ""}
    ${link ? `<a class="btn orange big maps-btn" style="margin-top:10px" target="_blank" rel="noopener" href="${esc(link)}">${I.route}Open the day in Google Maps</a>` : ""}
    ${items.length ? `<a class="btn ghost big wa-btn" style="margin-top:10px" target="_blank" rel="noopener" href="${esc(waHref(dayShareText(di)))}">${WA_IC}Send Day ${di + 1} to WhatsApp</a>` : ""}
    ${items.length && org && !S.store.demo ? `<button class="btn ghost big share-day" id="dSharePage" style="margin-top:10px">${ti("share")}Share Day ${di + 1} as a page</button>` : ""}
    <div class="fb">
      <h3 class="list-title">What does the group think?</h3>
      <div class="fb-votes"><button class="fb-btn ${mine === "up" ? "on" : ""}" data-fb="up">👍 Looks good <b>${ups.length}</b></button><button class="fb-btn ${mine === "down" ? "on" : ""}" data-fb="down">👎 Needs changes <b>${downs.length}</b></button></div>
      ${ups.length || downs.length ? `<p class="hint small">${ups.length ? `👍 ${esc(ups.map((f) => f.author).join(", "))}` : ""}${ups.length && downs.length ? " · " : ""}${downs.length ? `👎 ${esc(downs.map((f) => f.author).join(", "))}` : ""}</p>` : ""}
      <ul class="comments">${comments.map((c) => `<li>${avatar(c.author, "xs")}<div class="grow"><b>${esc(c.author)}</b><p>${esc(c.text)}</p></div>${org || c.author === S.me ? `<button class="link danger-link" data-fbdel="${esc(c.id)}" aria-label="Delete comment">Delete</button>` : ""}</li>`).join("")}</ul>
      <form id="fbForm" class="copy-row" autocomplete="off"><input id="fbText" class="pill-input plain" maxlength="500" placeholder="${org ? "Reply to the group…" : "Suggest a change, like swap Day 2 and 3…"}"><button class="btn orange" type="submit">Post</button></form>
    </div>`;

  const body = $("pageBody");
  body.querySelectorAll("[data-place]").forEach((el) => (el.onclick = () => openPlace(el.dataset.place)));
  // attendance
  $("meAtt").onclick = () => setAttendance(di, S.me, !meComing);
  body.querySelectorAll("[data-att]").forEach((c) => (c.onclick = () => setAttendance(di, c.dataset.att, !att.includes(c.dataset.att))));
  // feedback
  body.querySelectorAll("[data-fb]").forEach((bt) => (bt.onclick = () => busy(bt, async () => { await S.store.addFeedback(S.tripId, { day: di, kind: bt.dataset.fb, author: S.me }); await reload(); })));
  body.querySelectorAll("[data-fbdel]").forEach((bt) => (bt.onclick = () => busy(bt, async () => { await S.store.deleteFeedback(S.tripId, bt.dataset.fbdel); await reload(); })));
  $("fbForm").onsubmit = (e) => { e.preventDefault(); const v = $("fbText").value.trim(); if (!v) return; busy(e.submitter, async () => { await S.store.addFeedback(S.tripId, { day: di, kind: "comment", text: v, author: S.me }); await reload(); toast("Posted"); }); };
  if (!org) return;
  // organizer editing
  $("dTheme").onchange = (e) => { const th = { ...prefsNow().themes }; if (e.target.value) th[di] = e.target.value; else delete th[di]; savePrefsPatch({ themes: th }, e.target.value ? `Day ${di + 1} is a ${THEMES[e.target.value]}. Tap Make the plan to fill it.` : "Theme removed"); };
  $("dRetime")?.addEventListener("click", () => editDay(di, () => {}, "Times recalculated"));
  wireSunCard($("pageBody"), di);
  $("dSharePage")?.addEventListener("click", () => shareDayPage(di));
  $("dAdd").onclick = () => addToDayDialog(di);
  const at = (k) => (fn) => editDay(di, (pl) => fn(pl.days[di].items, pl));
  body.querySelectorAll("[data-up]").forEach((x) => (x.onclick = () => at(+x.dataset.up)((its) => { const k = +x.dataset.up; [its[k - 1], its[k]] = [its[k], its[k - 1]]; })));
  body.querySelectorAll("[data-down]").forEach((x) => (x.onclick = () => at(+x.dataset.down)((its) => { const k = +x.dataset.down; [its[k + 1], its[k]] = [its[k], its[k + 1]]; })));
  body.querySelectorAll("[data-dur]").forEach((x) => (x.onchange = () => at(0)((its) => { its[+x.dataset.dur].dur = +x.value; })));
  body.querySelectorAll("[data-more]").forEach((x) => (x.onclick = () => stopMenu(di, +x.dataset.more)));
  body.querySelectorAll("[data-time]").forEach((x) => (x.onchange = () => { if (!x.value) return; at(0)((its) => { const it = its[+x.dataset.time]; it.start = toMin(x.value); it.locked = true; its.sort((a, b2) => (a.locked && b2.locked ? a.start - b2.start : 0)); }); }));
}

const SM_IC = {
  lock: ti("lock"),
  who: ti("users"),
  move: ti("calendar-share"),
  del: ti("trash"),
  chev: ti("chevron-right"),
};
// One stop's extra options (organizer): note, lock, who, move, remove.
function stopMenu(di, k) {
  const plan = S.data.trip.plan;
  const it = dayItems(plan.days[di], di)[k];
  if (!it) return;
  const isPlace = it.type === "place";
  dialog(`<h2 class="h1 dlg-title">${esc(itemName(it))}</h2><p class="dlg-text">${fromMin(it.start)} · ${fmtDur(it.dur || 0)}${it.locked ? " · time locked" : ""}</p>
    <form id="smNote" class="copy-row" autocomplete="off"><input id="smNoteIn" class="pill-input plain" maxlength="200" placeholder="Add a note: book a table, carry cash…" value="${esc(it.note || "")}"><button class="btn orange" type="submit">Save</button></form>
    <div class="sm-opts">
      <button class="sm-row" data-a="lock" role="switch" aria-checked="${!!it.locked}"><span class="sm-ic">${SM_IC.lock}</span><span class="grow"><b>Lock this time</b><small>${it.locked ? `Stays at ${fromMin(it.start)}, even when you re-plan.` : "Keeps it at this time, even when you re-plan."}</small></span><span class="sm-switch${it.locked ? " on" : ""}" aria-hidden="true"></span></button>
      <button class="sm-row" data-a="who"><span class="sm-ic">${SM_IC.who}</span><span class="grow"><b>Who's doing this?</b><small>${it.with?.length ? `Only ${esc(it.with.join(", "))}` : "Everyone. Pick a few if the group splits up."}</small></span><span class="sm-chev" aria-hidden="true">${SM_IC.chev}</span></button>
      ${plan.days.length > 1 ? `<div class="sm-row sm-move-row"><span class="sm-ic">${SM_IC.move}</span><span class="grow"><b>Move to another day</b><small>It goes to the end of that day.</small></span>
        <div class="sm-days">${plan.days.map((_, j) => (j === di ? "" : `<button type="button" class="sm-day" data-move="${j}"><i style="background:${DAY_COLORS[j % DAY_COLORS.length]}"></i><b>Day ${j + 1}</b>${dayDate(j) ? `<small>${esc(dayDate(j))}</small>` : ""}</button>`)).join("")}</div></div>` : ""}
      <button class="sm-row danger" data-a="del"><span class="sm-ic">${SM_IC.del}</span><span class="grow"><b>${isPlace ? "Remove from this day" : "Delete"}</b><small>${isPlace ? "It moves to Didn't fit, so you can add it back later." : "Removes it from the timeline."}</small></span></button>
    </div>`, (close) => {
    $("smNote").onsubmit = (e) => { e.preventDefault(); const v = $("smNoteIn").value.trim(); close(); editDay(di, (pl) => { pl.days[di].items[k].note = v; }, v ? "Note saved" : "Note removed"); };
    document.querySelectorAll("#dialogBody [data-move]").forEach((b) => b.addEventListener("click", () => { const to = +b.dataset.move; close(); editDay(di, (pl) => { const [g] = pl.days[di].items.splice(k, 1); pl.days[to].items.push({ ...g, locked: false }); return [to]; }, `Moved to Day ${to + 1}`); }));
    document.querySelectorAll("#dialogBody [data-a]").forEach((b) => (b.onclick = () => {
      close();
      if (b.dataset.a === "lock") editDay(di, (pl) => { const x = pl.days[di].items[k]; x.locked = !x.locked; }, it.locked ? "Time unlocked" : "Time locked");
      if (b.dataset.a === "who") whoDialog(di, k);
      if (b.dataset.a === "del") editDay(di, (pl) => { const [g] = pl.days[di].items.splice(k, 1); if (g.type === "place") pl.unplaced = [...new Set([...(pl.unplaced || []), g.placeId])]; }, isPlace ? "Moved to Didn't fit" : "Deleted");
    }));
  });
}

async function setAttendance(di, name, coming) {
  if (name !== S.me && !isOrg()) return;
  await busy(null, async () => { await S.store.setAttendance(S.tripId, { day: di, name, coming }); await reload(); toast(coming ? `${name === S.me ? "You're" : `${name} is`} coming on Day ${di + 1}` : `${name === S.me ? "You're" : `${name} is`} skipping Day ${di + 1}`); });
}
function whoDialog(di, k) {
  const it = dayItems(S.data.trip.plan.days[di], di)[k];
  const people = S.data.trip.plan.days[di].attendees || S.data.members.map((m) => m.name);
  const sel = new Set(it.with?.length ? it.with : people);
  dialog(`<h2 class="h1 dlg-title">Who's doing this?</h2><p class="dlg-text">Split up for a bit: tick who goes to ${esc(itemName(it))}. Everyone else is free then.</p>
    <ul class="split-list">${people.map((n) => `<li><label class="pick"><input type="checkbox" data-w="${esc(n)}" ${sel.has(n) ? "checked" : ""}><span class="box"></span>${avatar(n, "sm")}<b>${esc(n)}</b></label></li>`).join("")}</ul>
    <button class="btn orange big" id="wSave">Save</button>`, (close) => {
    $("wSave").onclick = () => {
      const w = [...document.querySelectorAll("#dialogBody [data-w]")].filter((c) => c.checked).map((c) => c.dataset.w);
      close();
      editDay(di, (pl) => { const x = pl.days[di].items[k]; if (w.length && w.length < people.length) x.with = w; else delete x.with; }, w.length && w.length < people.length ? `Only ${w.join(", ")}` : "Everyone's going");
    };
  });
}
function addToDayDialog(di) {
  const inDay = new Set(dayItems(S.data.trip.plan.days[di], di).filter((i) => i.type === "place").map((i) => i.placeId));
  const places = S.data.places.filter((p) => p.category !== "stay" && !inDay.has(p.id));
  const dayOf = (id) => S.data.trip.plan.days.findIndex((d) => (d.stops || []).includes(id));
  dialog(`<h2 class="h1 dlg-title">Add to Day ${di + 1}</h2>
    <div class="seg wide" id="aTabs"><button type="button" class="on" data-t="place">A place</button><button type="button" data-t="custom">Something else</button></div>
    <div id="aPlace"><ul class="pick-places">${places.length ? places.map((p) => { const od = dayOf(p.id); return `<li><button class="opt" data-addp="${esc(p.id)}"><span class="mini-art">${placeArt(p)}</span><span class="grow"><b>${esc(p.name)}</b><small>${esc(CATEGORIES[p.category] || "Place")}${od >= 0 ? ` · now on Day ${od + 1}` : ""}</small></span></button></li>`; }).join("") : `<li class="hint">Every place is already on this day. Add more from Home.</li>`}</ul></div>
    <form id="aCustom" class="exp-form" hidden>
      <label>What <input id="cTitle" maxlength="80" placeholder="Flight to Goa, Check-in, Scooter pickup…" required></label>
      <div class="fl">Type</div><div class="chips cat-chips" id="cKinds">${Object.entries(CUSTOM_KINDS).map(([k, v], i) => `<button type="button" class="chip ${i === 0 ? "on" : ""}" data-k="${k}">${v}</button>`).join("")}</div>
      <div class="row2"><label>Time <input type="time" id="cTime" value="${fromMin(winFor(di).start)}"></label><label>How long <select id="cDur">${[15, 30, 45, 60, 90, 120, 180, 240].map((v) => `<option value="${v}" ${v === 60 ? "selected" : ""}>${fmtDur(v)}</option>`).join("")}</select></label></div>
      <label>Note <input id="cNote" maxlength="200" placeholder="Optional"></label>
      <button class="btn orange big" type="submit">Add</button>
    </form>`, (close) => {
    $("aTabs").onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; $("aTabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); $("aPlace").hidden = b.dataset.t !== "place"; $("aCustom").hidden = b.dataset.t !== "custom"; };
    document.querySelectorAll("#dialogBody [data-addp]").forEach((b) => (b.onclick = () => { close(); addPlaceToDay(b.dataset.addp, di); }));
    $("cKinds").onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; $("cKinds").querySelectorAll(".chip").forEach((x) => x.classList.toggle("on", x === b)); };
    $("aCustom").onsubmit = (e) => {
      e.preventDefault();
      const title = $("cTitle").value.trim(); if (!title) return;
      const item = { id: `c-${uid()}`, type: "custom", kind: $("cKinds").querySelector(".on").dataset.k, title, start: toMin($("cTime").value || "09:00"), dur: +$("cDur").value, note: $("cNote").value.trim(), locked: true };
      close();
      editDay(di, (pl) => { const its = pl.days[di].items; const at = its.findIndex((x) => x.start > item.start); its.splice(at < 0 ? its.length : at, 0, item); }, `Added ${title}`);
    };
  });
}

// ---- money tab: split costs like Splitwise ----------------------------------------------------
const EXP_ICON = {
  food: tiInner("tools-kitchen"),
  stay: tiInner("bed"),
  travel: tiInner("car"),
  fun: tiInner("confetti"),
  shopping: tiInner("shopping-bag"),
  other: tiInner("receipt"),
  payment: tiInner("cash"),
};
const EXP_COLOR = { food: "#e8772e", stay: "#2b8a9a", travel: "#4a6fd1", fun: "#8e5bb5", shopping: "#c9574a", other: "#6c7177", payment: "#2f9e5b" };
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "IDR", "LKR", "NPR", "MYR", "VND", "JPY", "AUD", "CAD", "CHF"];
const SPLIT_MODES = [["equal", "Equally"], ["exact", "Amounts"], ["percent", "%"], ["shares", "Shares"], ["items", "Items"]];
const expIcon = (cat) => `<span class="exp-ic" style="--c:${EXP_COLOR[cat] || EXP_COLOR.other}"><svg viewBox="0 0 24 24">${EXP_ICON[cat] || EXP_ICON.other}</svg></span>`;
const money = (c, cur) => fmtMoney(c, cur || S.data?.trip.currency || "INR");
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const curSymbol = (cur) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur }).formatToParts(0).find((p) => p.type === "currency").value; } catch { return cur; } };
const memberOf = (n) => S.data?.members?.find((m) => m.name === n);
// Who's on the trip on a date, from the plan's "who's coming" (null = everyone).
function attendeesOn(iso) {
  const t = S.data?.trip;
  if (!iso || !t?.startDate || !t.plan) return null;
  const [y, m, d] = t.startDate.split("-").map(Number), [y2, m2, d2] = iso.split("-").map(Number);
  const i = Math.round((new Date(y2, m2 - 1, d2) - new Date(y, m - 1, d)) / 86400000);
  return t.plan.days[i]?.attendees?.length ? t.plan.days[i].attendees : null;
}
function moneyPeople() {
  const { members, expenses = [] } = S.data;
  const names = new Set(members.map((m) => m.name));
  for (const e of expenses) { names.add(e.paid_by); e.split.forEach((x) => names.add(x.name)); }
  return [...names];
}
const fmtDay = (iso, opts = { weekday: "short", day: "numeric", month: "short" }) => {
  if (!iso) return "No date";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
};
S.simplify = ls.get("gtp-simplify", true);

// Bars: one hue on a neutral track, value and label in text colors (identity never by color).
function barList(rows, max, { me } = {}) {
  return `<ul class="bars">${rows.map(([label, v, sub], i) => `<li title="${esc(label)}: ${esc(money(v))}" style="--i:${i}">
    <div class="bar-top"><span class="${label === me ? "me" : ""}">${esc(label)}${label === me ? " (you)" : ""}</span><b>${money(v)}</b></div>
    <div class="track"><i style="width:${max ? Math.max(2, (v / max) * 100) : 0}%"></i></div>${sub ? `<small>${sub}</small>` : ""}</li>`).join("")}</ul>`;
}
function spendingHtml(expenses) {
  const st = spendingStats(expenses);
  if (!st.total) return "";
  const cat = st.byCat.map(([k, v]) => [EXPENSE_CATS[k] || "Other", v]);
  const per = st.byPerson.map(([n, v]) => [n, v, `paid ${money(st.paid.get(n) || 0)}`]);
  const dayMax = Math.max(...st.byDay.map((d) => d[1]));
  const days = `<div class="cols" role="list">${st.byDay.map(([d, v], i) => `<div class="col" role="listitem" title="${esc(fmtDay(d))}: ${esc(money(v))}" style="--i:${i}">
      <span class="col-v">${money(v)}</span><div class="col-track"><i style="height:${Math.max(3, (v / dayMax) * 100)}%"></i></div><span class="col-l">${esc(fmtDay(d, { day: "numeric", month: "short" }))}</span></div>`).join("")}</div>`;
  return `<div class="sec-head"><h2 class="h1">Spending</h2><span class="hint" style="margin:0">${money(st.total)} total</span></div>
    <div class="spend-grid">
      <section class="spend-card"><h3>By category</h3>${barList(cat, cat[0]?.[1])}</section>
      <section class="spend-card"><h3>Each person's share</h3>${barList(per, per[0]?.[1], { me: S.me })}</section>
      ${st.byDay.length > 1 ? `<section class="spend-card wide"><h3>By day</h3>${days}</section>` : ""}
    </div>`;
}

function renderMoney() {
  const { expenses = [], trip } = S.data;
  const cur = trip.currency || "INR";
  const bal = balances(expenses);
  const real = expenses.filter((e) => e.kind !== "payment");
  const total = real.reduce((a, e) => a + e.amount, 0);
  const mine = bal.get(S.me) || 0;
  const myCost = myShare(expenses, S.me);
  const myUpi = memberOf(S.me)?.upi;
  $("moneySum").innerHTML = `
    <div class="sum-grid"><div><small>Trip total</small><b>${money(total)}</b></div><div><small>Your share</small><b>${money(myCost)}</b></div></div>
    <div class="my-bal ${mine > 0 ? "pos" : mine < 0 ? "neg" : "zero"}">${
      !expenses.length ? "Add what you spend and Roamies works out who owes whom."
      : mine > 0 ? `You get back <b>${money(mine)}</b>` : mine < 0 ? `You owe <b>${money(-mine)}</b>` : "You're all settled up"}</div>
    ${mine > 0 && cur === "INR" && !myUpi ? `<button class="link upi-nudge" id="upiNudge">Add your UPI ID so friends can pay you in one tap <span>›</span></button>` : ""}`;
  $("upiNudge")?.addEventListener("click", () => { setTripTab("tripYou"); setTimeout(() => $("upiInput")?.focus(), 400); });

  const pays = S.simplify ? settleUp(bal) : pairwiseDebts(expenses);
  const people = moneyPeople();
  $("settleBox").innerHTML = !expenses.length ? "" : `
    <div class="sec-head"><h2 class="h1">Settle up</h2>
      <label class="switch sm" title="Simplify debts: fewest payments for the whole group"><input type="checkbox" id="simplifyToggle" ${S.simplify ? "checked" : ""}><span></span>Simplify</label></div>
    <p class="hint">${S.simplify ? "Fewest payments that settle everyone, worked out from every expense." : "Who owes whom directly, pair by pair."}</p>
    ${pays.length ? `<ul class="settle">${pays.map((p, i) => {
        const payee = memberOf(p.to);
        const upi = p.from === S.me && cur === "INR" ? upiLink({ upi: payee?.upi, name: p.to, amount: p.amount, note: `${trip.name} on Roamies` }) : null;
        return `<li class="${upi ? "has-upi" : ""}" style="--i:${i}">
        <div class="duo-av">${avatar(p.from, "sm")}${ti("arrow-right")}${avatar(p.to, "sm")}</div>
        <div class="grow"><b>${esc(p.from === S.me ? "You" : p.from)} pay${p.from === S.me ? "" : "s"} ${esc(p.to === S.me ? "you" : p.to)}</b><span>${money(p.amount)}</span></div>
        <div class="settle-acts">${upi ? `<a class="btn orange upi-btn" href="${esc(upi)}">Pay with UPI</a>` : ""}<button class="btn ghost" data-settle="${i}">${upi ? "Mark paid" : "Record"}</button></div></li>`; }).join("")}</ul>
        ${pays.some((p) => p.from === S.me && cur === "INR" && memberOf(p.to)?.upi) ? `<p class="hint small">After paying in your UPI app, tap Mark paid. Roamies can't see bank transfers.</p>` : ""}`
      : `<div class="empty-state slim"><b>Everyone's settled up</b>No one owes anything.</div>`}
    <div class="sec-head"><h2 class="h1">Balances</h2></div>
    <ul class="bals">${people.map((n) => { const v = bal.get(n) || 0; return `<li>${avatar(n, "sm")}<b class="grow">${esc(n)}${n === S.me ? " (you)" : ""}</b>
      <span class="${v > 0 ? "pos" : v < 0 ? "neg" : "zero"}">${v > 0 ? `gets back ${money(v)}` : v < 0 ? `owes ${money(-v)}` : "settled"}</span></li>`; }).join("")}</ul>`;
  $("settleBox").querySelectorAll("[data-settle]").forEach((b) => (b.onclick = () => recordPayment(pays[+b.dataset.settle])));
  $("simplifyToggle")?.addEventListener("change", (ev) => { S.simplify = ev.target.checked; ls.set("gtp-simplify", S.simplify); renderMoney(); });

  $("spendBox").innerHTML = spendingHtml(expenses);
  $("expCount").textContent = expenses.length ? `${real.length} expense${real.length === 1 ? "" : "s"}` : "";
  if (!expenses.length) {
    $("expList").innerHTML = `<div class="empty-state"><b>No expenses yet</b>Tap Add an expense for the villa, the scooters, dinner, anything the group shares.</div>`;
    return;
  }
  const groups = new Map();
  for (const e of expenses) { const k = e.spent_on || (e.created_at || "").slice(0, 10); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  let i = 0;
  $("expList").innerHTML = [...groups].map(([day, list]) => `<h3 class="exp-day">${esc(fmtDay(day))}</h3>` + list.map((e) => {
    const share = e.split.find((x) => x.name === S.me)?.share || 0;
    let rel;
    if (e.kind === "payment") rel = `<span class="zero">payment</span>`;
    else if (e.paid_by === S.me) rel = e.amount - share > 0 ? `<span class="pos">you lent ${money(e.amount - share)}</span>` : `<span class="zero">just you</span>`;
    else rel = share ? `<span class="neg">you owe ${money(share)}</span>` : `<span class="zero">not involved</span>`;
    const paidTxt = e.orig_currency ? money(e.orig_amount, e.orig_currency) : money(e.amount);
    const who = e.kind === "payment" ? `${esc(e.paid_by)} paid ${esc(e.split[0]?.name || "")}` : `${esc(e.paid_by === S.me ? "You" : e.paid_by)} paid ${paidTxt}`;
    const tags = `${e.has_receipt ? `<i class="tag" title="Has a receipt">receipt</i>` : ""}${e.split_mode === "items" ? `<i class="tag">itemized</i>` : ""}`;
    return `<button class="exp-row" data-exp="${esc(e.id)}" style="--i:${Math.min(i++, 12)}">${expIcon(e.kind === "payment" ? "payment" : e.category)}
      <div class="grow"><b>${esc(e.kind === "payment" ? "Payment" : e.description)}</b><span>${who}${tags}</span></div>
      <div class="exp-amt"><b>${money(e.amount)}</b>${rel}</div></button>`;
  }).join("")).join("");
  $("expList").querySelectorAll("[data-exp]").forEach((b) => (b.onclick = () => expenseDetail(b.dataset.exp)));
}

async function recordPayment(p) {
  const ok = await confirmBox(`${p.from} paid ${p.to} ${money(p.amount)}? This marks the debt as paid for everyone.`, "Record payment", { title: "Record a payment" });
  if (!ok) return;
  await busy(null, async () => {
    await S.store.addExpense(S.tripId, { kind: "payment", description: "Payment", amount: p.amount, paidBy: p.from, split: [{ name: p.to, share: p.amount }], spentOn: todayISO(), by: S.me });
    await reload();
    toast("Payment recorded");
  });
}

function splitSummary(e) {
  const w = e.meta?.weights || {};
  if (e.split_mode === "percent") return "Split by percentage";
  if (e.split_mode === "shares") return `Split by shares (${Object.entries(w).filter(([, v]) => v > 0).map(([n, v]) => `${n} ${v}`).join(", ")})`;
  if (e.split_mode === "exact") return "Split by exact amounts";
  if (e.split_mode === "items") return "Itemized bill";
  return `Split equally between ${e.split.length} ${e.split.length === 1 ? "person" : "people"}`;
}
function expenseDetail(id) {
  const e = S.data.expenses.find((x) => x.id === id);
  if (!e) return;
  const isPay = e.kind === "payment";
  const canEdit = canMoney() || e.created_by === S.me;
  const rUrl = S.store.receiptUrl(S.tripId, e);
  const ocur = e.orig_currency || S.data.trip.currency;
  const items = e.split_mode === "items" && e.meta?.items?.length ? `<h3 class="list-title">Items</h3><ul class="items-view">${e.meta.items.map((it) =>
      `<li><b>${esc(it.name || "Item")}</b><span>${esc(it.people.join(", "))}</span><em>${money(it.amount, ocur)}</em></li>`).join("")}
      ${e.meta.extra ? `<li class="extra"><b>Tax, service & tip</b><span>shared by what each person had</span><em>${money(e.meta.extra, ocur)}</em></li>` : ""}</ul>` : "";
  dialog(`<div class="exp-head">${expIcon(isPay ? "payment" : e.category)}<div><h2 class="h1 dlg-title">${esc(isPay ? "Payment" : e.description)}</h2>
      <p class="hint" style="margin:0">${esc(fmtDay(e.spent_on))}${!isPay ? ` · ${esc(EXPENSE_CATS[e.category] || "Other")}` : ""}${e.created_by ? ` · added by ${esc(e.created_by)}` : ""}</p></div></div>
    <p class="exp-big">${money(e.amount)}</p>
    ${e.orig_currency ? `<p class="fx-line">Paid ${money(e.orig_amount, e.orig_currency)} at 1 ${esc(e.orig_currency)} = ${esc(String(+Number(e.fx_rate).toFixed(4)))} ${esc(S.data.trip.currency)}</p>` : ""}
    <p class="dlg-text">${isPay ? `${esc(e.paid_by)} paid ${esc(e.split[0]?.name || "")}.` : `Paid by <b>${esc(e.paid_by)}</b>. ${esc(splitSummary(e))}:`}</p>
    ${isPay ? "" : `<ul class="bals">${e.split.map((x) => `<li>${avatar(x.name, "sm")}<b class="grow">${esc(x.name)}</b><span>${money(x.share)}</span></li>`).join("")}</ul>`}
    ${items}
    ${rUrl ? `<h3 class="list-title">Receipt</h3><button class="receipt-thumb" id="eRcpt"><img src="${esc(rUrl)}" alt="Receipt for ${esc(e.description)}"></button>` : ""}
    ${canEdit ? `<div class="danger-row" style="margin-top:16px">${isPay ? "" : `<button class="btn ghost" id="eEdit">Edit</button>`}<button class="btn danger" id="eDel">Delete</button></div>`
      : `<p class="hint" style="margin-top:14px">Only ${esc(e.created_by || "the person who added it")} or ${esc(orgName())} can change this.</p>`}`,
    (close) => {
      $("eRcpt")?.addEventListener("click", () => { close(); dialog(`<img class="receipt-full" src="${esc(rUrl)}" alt="Receipt"><button class="btn ghost big" id="rBack" style="margin-top:12px">Back</button>`, (c2) => { $("rBack").onclick = () => { c2(); expenseDetail(id); }; }); });
      $("eEdit")?.addEventListener("click", () => { close(); expenseForm(e); });
      if ($("eDel")) $("eDel").onclick = async () => {
        close();
        if (!(await confirmBox(`${isPay ? "This payment" : `"${e.description}"`} is removed for everyone and balances update.`, "Delete", { title: isPay ? "Delete this payment?" : "Delete this expense?", danger: true }))) return;
        await busy(null, async () => { await S.store.deleteExpense(S.tripId, e.id); await reload(); toast("Deleted"); });
      };
    });
}

// Shrink a photo in the browser before upload: max 1600px, JPEG, under ~600 KB.
async function compressImage(file) {
  if (!/^image\//.test(file.type)) throw new Error("Pick a photo of the receipt.");
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("This photo format isn't supported here. Try a JPG or PNG."); }
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  for (let q = 0.75; q >= 0.35; q -= 0.1) {
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", q));
    if (blob && blob.size <= 600_000) return blob;
  }
  throw new Error("That photo is too big even after shrinking.");
}

function expenseForm(existing, opts = {}) {
  const tripCur = S.data.trip.currency || "INR";
  let people = moneyPeople();
  const ex = existing;
  const oc = ex?.orig_currency || tripCur;
  // Amounts in the form are in the currency the bill was paid in.
  const toUnits = (c) => (c / 100).toString();
  const st = {
    mode: ex?.split_mode || "equal",
    cat: ex?.category || "food",
    cur: oc,
    rate: ex?.fx_rate ? String(ex.fx_rate) : "",
    rateNote: "",
    picked: new Set(ex ? ex.split.map((x) => x.name) : attendeesOn(todayISO()) || S.data.members.map((m) => m.name)),
    vals: { exact: new Map(), percent: new Map(), shares: new Map() }, // each split mode keeps its own numbers
    items: ex?.meta?.items?.length ? ex.meta.items.map((it) => ({ name: it.name, amount: toUnits(it.amount), people: new Set(it.people) })) : [{ name: "", amount: "", people: new Set() }],
    extra: ex?.meta?.extra ? toUnits(ex.meta.extra) : "",
    receipt: null, dropReceipt: false,
  };
  const V = () => st.vals[st.mode] || st.vals.exact;
  if (ex && st.vals[st.mode]) {
    if (ex.meta?.weights) for (const [n, v] of Object.entries(ex.meta.weights)) st.vals[st.mode].set(n, String(v));
    else if (st.mode === "exact") for (const x of ex.split) st.vals.exact.set(x.name, toUnits(ex.fx_rate ? Math.round(x.share / ex.fx_rate) : x.share));
  }
  const rUrl = ex ? S.store.receiptUrl(S.tripId, ex) : null;
  const curOpts = (sel) => CURRENCIES.map((c) => `<option ${c === sel ? "selected" : ""}>${c}</option>`).join("");

  dialog(`<h2 class="h1 dlg-title">${ex ? "Edit expense" : "Add an expense"}</h2>
    <form id="expForm" class="exp-form" autocomplete="off" novalidate>
      <div class="scan-row"><label class="scan-btn"><input type="file" id="fScan" accept="image/*"><span class="scan-ic">${SCAN_IC}</span><span class="grow"><b>Scan a bill</b><small id="fScanMsg">Fills in the amount, place and date from a photo. It's read on your phone, not uploaded.</small></span></label><div class="scan-bar" id="fScanBar" hidden><i></i></div></div>
      <label>What was it for? <input id="fDesc" maxlength="120" placeholder="Dinner at the shack" value="${esc(ex?.description || "")}"></label>
      <div class="row2">
        <label>Amount <div class="amt-wrap cur"><select id="fCur" aria-label="Currency">${curOpts(st.cur)}</select><input id="fAmt" inputmode="decimal" placeholder="0" value="${ex ? toUnits(ex.orig_amount || ex.amount) : ""}"></div></label>
        <label>Date <input id="fDate" type="date" value="${esc(ex?.spent_on || todayISO())}"></label>
      </div>
      <div class="fx-box" id="fxBox" hidden>
        <label>Exchange rate <div class="fx-row"><span id="fxFrom"></span><input id="fRate" inputmode="decimal" placeholder="rate"><span>${esc(tripCur)}</span><button type="button" class="btn ghost" id="fxGet">Get rate</button></div></label>
        <p class="hint" id="fxNote" style="margin:0"></p>
      </div>
      <label>Paid by <select id="fPaid">${people.map((n) => `<option ${n === (ex?.paid_by || S.me) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <div class="fl">Category</div>
      <div class="chips cat-chips" id="fCats">${Object.entries(EXPENSE_CATS).map(([k, v]) => `<button type="button" class="chip ${k === st.cat ? "on" : ""}" data-c="${k}">${v}</button>`).join("")}</div>
      <div class="fl">Split</div>
      <div class="seg wide" id="fMode">${SPLIT_MODES.map(([k, v]) => `<button type="button" data-m="${k}">${v}</button>`).join("")}</div>
      <p class="hint mode-hint" id="fModeHint"></p>
      <ul class="split-list" id="fSplit"></ul>
      <div id="fItems" class="items" hidden></div>
      <div class="add-person"><input id="fNew" maxlength="40" placeholder="Add someone not on Roamies"><button type="button" class="btn ghost" id="fNewBtn">Add</button></div>
      <p class="split-note" id="fNote"></p>
      <div class="fl">Receipt <span class="opt-l">optional</span></div>
      <div class="receipt-pick">
        <div id="fRcptPrev" class="rcpt-prev">${rUrl ? `<img src="${esc(rUrl)}" alt="Current receipt">` : ""}</div>
        <label class="btn ghost file-btn"><input type="file" id="fRcpt" accept="image/*">${rUrl ? "Replace photo" : "Add a photo"}</label>
        ${rUrl ? `<button type="button" class="btn ghost" id="fRcptDel">Remove</button>` : ""}
      </div>
      <p class="msg" id="fErr" hidden></p>
      <button class="btn orange big" type="submit">${ex ? "Save changes" : "Add expense"}</button>
    </form>`, (close) => {
    $("dialog").onclick = null; // don't lose a half-filled form on a stray tap
    const amt = () => toCents($("fAmt").value) || 0;
    const sym = () => curSymbol(st.cur);
    const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
    const foreign = () => st.cur !== tripCur;

    // The split in the bill's own currency, or an error message.
    const compute = () => {
      const total = amt();
      if (st.mode === "items") {
        const items = st.items.map((it) => ({ name: it.name.trim(), amount: toCents(it.amount) || 0, people: people.filter((n) => it.people.has(n)) }));
        const used = items.filter((it) => it.amount > 0);
        if (!used.length) return { err: "Add at least one item with a price." };
        if (used.some((it) => !it.people.length)) return { err: "Pick who had each item." };
        const extra = toCents(st.extra) || 0;
        const r = itemizedSplit(used, extra);
        return { total: r.total, split: r.split, meta: { items: used, extra } };
      }
      if (!total) return { err: "Enter an amount above zero." };
      if (st.mode === "equal") {
        const names = people.filter((n) => st.picked.has(n));
        return names.length ? { total, split: splitEqual(total, names) } : { err: "Pick who it's split between." };
      }
      const entries = people.map((n) => ({ name: n, w: num(V().get(n)) }));
      if (st.mode === "exact") {
        const split = people.map((n) => ({ name: n, share: toCents(V().get(n)) || 0 })).filter((x) => x.share > 0);
        const sum = split.reduce((a, x) => a + x.share, 0);
        if (!split.length) return { err: "Enter how much each person owes." };
        if (sum !== total) return { err: sum < total ? `${money(total - sum, st.cur)} left to assign` : `${money(sum - total, st.cur)} too much`, soft: true };
        return { total, split, meta: { weights: Object.fromEntries(split.map((x) => [x.name, x.share / 100])) } };
      }
      if (st.mode === "percent") {
        const p = entries.reduce((a, e) => a + e.w, 0);
        const split = splitByPercent(total, entries);
        if (!split) return { err: `Percentages add up to ${+p.toFixed(2)}%, not 100%`, soft: true };
        return { total, split, meta: { weights: Object.fromEntries(entries.filter((e) => e.w > 0).map((e) => [e.name, e.w])) } };
      }
      const split = splitByWeights(total, entries);
      if (!split.length) return { err: "Give at least one person a share." };
      return { total, split, meta: { weights: Object.fromEntries(entries.filter((e) => e.w > 0).map((e) => [e.name, e.w])) } };
    };

    const drawFx = () => {
      $("fxBox").hidden = !foreign();
      $("fxFrom").textContent = `1 ${st.cur} =`;
      if ($("fRate").value !== st.rate) $("fRate").value = st.rate;
      $("fxNote").textContent = st.rateNote;
    };
    const getRate = async () => {
      if (!foreign()) return;
      st.rateNote = "Looking up the rate…"; drawFx();
      try {
        const r = await S.store.fx(st.cur, tripCur, $("fDate").value);
        st.rate = String(+Number(r.rate).toFixed(6));
        st.rateNote = `${r.source}${r.date && r.date !== "latest" ? `, ${fmtDay(r.date)}` : ", today"}. You can change it, for example to what your card charged.`;
      } catch (e) { st.rateNote = e.message || "Couldn't get a rate. Type it yourself."; }
      drawFx(); note();
    };

    const note = () => {
      const r = compute();
      const n = $("fNote");
      let txt = "", cls = "split-note";
      if (r.err) { txt = (amt() || st.mode === "items") ? r.err : ""; cls += r.soft || amt() ? " warn" : ""; }
      else {
        txt = `${money(r.total, st.cur)} split between ${r.split.length}`;
        if (foreign() && num(st.rate)) txt += ` · ${money(Math.round(r.total * num(st.rate)), tripCur)}`;
        cls += " ok";
      }
      n.textContent = txt; n.className = cls;
      if (st.mode === "items" && !r.err) $("fAmt").value = toUnits(r.total);
      // live per-person amounts
      const shares = new Map((r.split || []).map((x) => [x.name, x.share]));
      document.querySelectorAll("#fSplit [data-sh]").forEach((el) => { const v = shares.get(el.dataset.sh); el.textContent = v ? money(v, st.cur) : ""; });
    };

    const MODE_HINT = { equal: "Everyone ticked pays the same.", exact: "Type what each person owes.", percent: "Give each person a percentage. They must add up to 100%.",
      shares: "Give shares, like 2 for a couple and 1 for everyone else.", items: "List what was ordered and tick who had each item. Tax and tip are shared by what each person had." };
    const draw = () => {
      $("fMode").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.m === st.mode));
      $("fModeHint").textContent = MODE_HINT[st.mode];
      $("fAmt").readOnly = st.mode === "items";
      $("fAmt").classList.toggle("auto", st.mode === "items");
      $("fItems").hidden = st.mode !== "items";
      $("fSplit").hidden = st.mode === "items";
      if (st.mode === "equal") {
        $("fSplit").innerHTML = people.map((n) => `<li><label class="pick"><input type="checkbox" data-p="${esc(n)}" ${st.picked.has(n) ? "checked" : ""}><span class="box"></span>${avatar(n, "sm")}<b>${esc(n)}</b></label><span class="sh" data-sh="${esc(n)}"></span></li>`).join("");
      } else if (st.mode !== "items") {
        const pre = st.mode === "exact" ? `<span>${esc(sym())}</span>` : "";
        const post = st.mode === "percent" ? `<span class="post">%</span>` : st.mode === "shares" ? `<span class="post">×</span>` : "";
        $("fSplit").innerHTML = people.map((n) => `<li><span class="pick">${avatar(n, "sm")}<b>${esc(n)}</b></span>
          <div class="val-col">${st.mode !== "exact" ? `<span class="sh" data-sh="${esc(n)}"></span>` : ""}<div class="amt-wrap sm ${st.mode !== "exact" ? "nopre" : ""}">${pre}<input inputmode="decimal" data-x="${esc(n)}" placeholder="0" value="${esc(V().get(n) || "")}">${post}</div></div></li>`).join("");
      } else drawItems();
      $("fSplit").querySelectorAll("[data-p]").forEach((c) => (c.onchange = () => { st.touched = true; c.checked ? st.picked.add(c.dataset.p) : st.picked.delete(c.dataset.p); note(); }));
      $("fSplit").querySelectorAll("[data-x]").forEach((inp) => (inp.oninput = () => { V().set(inp.dataset.x, inp.value); note(); }));
      drawFx(); note();
    };
    const drawItems = () => {
      $("fItems").innerHTML = st.items.map((it, k) => `<div class="item" data-k="${k}">
          <div class="item-top"><input class="it-name" placeholder="Item ${k + 1}, e.g. Prawn curry" maxlength="60" value="${esc(it.name)}">
            <div class="amt-wrap sm"><span>${esc(sym())}</span><input class="it-amt" inputmode="decimal" placeholder="0" value="${esc(it.amount)}"></div>
            <button type="button" class="round sm-round it-del" aria-label="Remove item">${ti("x")}</button></div>
          <div class="it-people">${people.map((n) => `<button type="button" class="chip xs ${it.people.has(n) ? "on" : ""}" data-n="${esc(n)}">${esc(n)}</button>`).join("")}</div>
        </div>`).join("") + `<button type="button" class="btn ghost" id="itAdd">+ Add item</button>
        <label class="extra-l">Tax, service & tip <div class="amt-wrap sm"><span>${esc(sym())}</span><input id="itExtra" inputmode="decimal" placeholder="0" value="${esc(st.extra)}"></div></label>`;
      $("fItems").querySelectorAll(".item").forEach((row) => {
        const it = st.items[+row.dataset.k];
        row.querySelector(".it-name").oninput = (ev) => { it.name = ev.target.value; };
        row.querySelector(".it-amt").oninput = (ev) => { it.amount = ev.target.value; note(); };
        row.querySelector(".it-del").onclick = () => { st.items.splice(+row.dataset.k, 1); if (!st.items.length) st.items.push({ name: "", amount: "", people: new Set() }); drawItems(); note(); };
        row.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { it.people.has(b.dataset.n) ? it.people.delete(b.dataset.n) : it.people.add(b.dataset.n); b.classList.toggle("on"); note(); }));
      });
      $("itAdd").onclick = () => { st.items.push({ name: "", amount: "", people: new Set() }); drawItems(); $("fItems").querySelector(".item:last-of-type .it-name")?.focus(); };
      $("itExtra").oninput = (ev) => { st.extra = ev.target.value; note(); };
    };

    $("fAmt").oninput = note;
    $("fCur").onchange = (ev) => { st.cur = ev.target.value; st.rate = ""; st.rateNote = ""; draw(); getRate(); };
    $("fDate").onchange = () => {
      if (foreign()) getRate();
      // New expense: default the split to who's on the trip that day (until you change the ticks).
      if (!ex && !st.touched && st.mode === "equal") { st.picked = new Set(attendeesOn($("fDate").value) || S.data.members.map((m) => m.name)); draw(); }
    };
    $("fRate").oninput = (ev) => { st.rate = ev.target.value; st.rateNote = "Your own rate."; note(); };
    $("fxGet").onclick = getRate;
    $("fCats").onclick = (ev) => { const b = ev.target.closest("[data-c]"); if (!b) return; st.cat = b.dataset.c; $("fCats").querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("fMode").onclick = (ev) => { const b = ev.target.closest("[data-m]"); if (b) { st.mode = b.dataset.m; draw(); } };
    const addPerson = () => {
      const n = $("fNew").value.trim().slice(0, 40);
      if (!n) return;
      if (!people.includes(n)) { people = [...people, n]; $("fPaid").insertAdjacentHTML("beforeend", `<option>${esc(n)}</option>`); }
      st.picked.add(n); $("fNew").value = ""; draw();
    };
    $("fNewBtn").onclick = addPerson;
    $("fNew").onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); addPerson(); } };
    $("fRcpt").onchange = async (ev) => {
      const f = ev.target.files?.[0]; if (!f) return;
      try {
        st.receipt = await compressImage(f); st.dropReceipt = false;
        $("fRcptPrev").innerHTML = `<img src="${URL.createObjectURL(st.receipt)}" alt="New receipt"><small>${Math.round(st.receipt.size / 1024)} KB</small>`;
      } catch (e) { $("fErr").textContent = e.message; $("fErr").hidden = false; }
    };
    $("fScan").onchange = async (ev) => {
      const f = ev.target.files?.[0]; ev.target.value = ""; if (!f) return;
      const msg = $("fScanMsg"), bar = $("fScanBar");
      bar.hidden = false; bar.firstElementChild.style.width = "3%"; $("fScan").disabled = true; msg.classList.remove("ok", "warn");
      try {
        const { readBill } = await import("./scan.js");
        const res = await readBill(f, (pr, label) => { msg.textContent = label; bar.firstElementChild.style.width = `${Math.round(pr * 100)}%`; });
        const filled = [];
        if (res.currency && res.currency !== st.cur && CURRENCIES.includes(res.currency)) { $("fCur").value = res.currency; $("fCur").dispatchEvent(new Event("change")); }
        if (res.amount != null) { $("fAmt").value = String(res.amount); $("fAmt").dispatchEvent(new Event("input")); filled.push("fAmt"); }
        if (res.shop && !$("fDesc").value.trim()) { $("fDesc").value = res.shop; filled.push("fDesc"); }
        if (res.date && res.date !== $("fDate").value) { $("fDate").value = res.date; $("fDate").dispatchEvent(new Event("change")); filled.push("fDate"); }
        if (res.category && EXPENSE_CATS[res.category]) $("fCats").querySelector(`[data-c="${res.category}"]`)?.click();
        for (const id of filled) { const el = $(id); el.classList.remove("scanned"); void el.offsetWidth; el.classList.add("scanned"); }
        try {
          st.receipt = await compressImage(f); st.dropReceipt = false;
          $("fRcptPrev").innerHTML = `<img src="${URL.createObjectURL(st.receipt)}" alt="New receipt"><small>${Math.round(st.receipt.size / 1024)} KB</small>`;
        } catch {}
        if (res.amount != null) {
          msg.textContent = `Found ${fmtMoney(Math.round(res.amount * 100), st.cur)}${res.from ? ` from "${res.from.slice(0, 40)}"` : ""}. ${res.sure ? "Check it, then save. The photo is kept as the receipt." : "Not sure that's the total, so check it."}`;
          msg.classList.add(res.sure ? "ok" : "warn");
        } else { msg.textContent = "Couldn't find a total on that photo. Type the amount in. The photo is kept as the receipt."; msg.classList.add("warn"); }
      } catch (e) { msg.textContent = e?.message || "Couldn't read that photo. Try again in better light."; msg.classList.add("warn"); }
      finally { bar.hidden = true; $("fScan").disabled = false; }
    };
    if (opts.scan) $("fScan").click();
    $("fRcptDel")?.addEventListener("click", () => { st.dropReceipt = true; st.receipt = null; $("fRcptPrev").innerHTML = `<small>Receipt will be removed</small>`; });
    draw();
    if (foreign() && !st.rate) getRate();
    setTimeout(() => (ex ? null : $("fDesc").focus()), 60);

    $("expForm").onsubmit = (ev) => {
      ev.preventDefault();
      const err = (m) => { $("fErr").textContent = m; $("fErr").hidden = false; };
      $("fErr").hidden = true;
      const description = $("fDesc").value.trim();
      if (!description) return err("Add what it was for.");
      const r = compute();
      if (r.err) return err(r.err);
      let body = { kind: "expense", description, amount: r.total, paidBy: $("fPaid").value, split: r.split, category: st.cat, spentOn: $("fDate").value || null,
        splitMode: st.mode, meta: r.meta || null, by: S.me };
      if (foreign()) {
        const rate = num(st.rate);
        if (!rate) return err(`Enter the exchange rate from ${st.cur} to ${tripCur}.`);
        const conv = convertSplit(r.split, rate);
        body = { ...body, amount: conv.total, split: conv.split, origAmount: r.total, origCurrency: st.cur, fxRate: rate };
      }
      busy(ev.submitter, async () => {
        let id = ex?.id;
        if (ex) await S.store.updateExpense(S.tripId, ex.id, body);
        else id = (await S.store.addExpense(S.tripId, body)).id;
        let rcptMsg = "";
        try {
          if (st.receipt) await S.store.uploadReceipt(S.tripId, id, st.receipt);
          else if (st.dropReceipt) await S.store.deleteReceipt(S.tripId, id);
        } catch (e) { rcptMsg = ` The receipt didn't save: ${e.message}`; }
        close();
        await reload();
        toast((ex ? "Expense updated." : `Added ${description}.`) + rcptMsg, rcptMsg ? 5000 : 2600);
      });
    };
  });
}

function exportCsvClick() { return exportMenu(); }
function exportCsv() {
  const { trip, expenses = [] } = S.data;
  if (!expenses.length) return toast("No expenses to download yet.");
  const blob = new Blob(["\ufeff" + expensesCsv(expenses, trip.currency || "INR")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${trip.name.replace(/[^\w\- ]+/g, "").trim() || "trip"} expenses.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---- people & settings ----------------------------------------------------------------------------
// Invite links look like /t/<trip> so chat apps can show the trip's name and picture in the preview
function shareUrl() { return `${location.origin}/t/${S.tripId}`; }
function renderGroup() {
  const { trip, members, places, votes } = S.data;
  $("shareLink").value = shareUrl();
  const names = new Set(members.map((m) => m.name));
  places.forEach((p) => p.added_by && names.add(p.added_by));
  votes.forEach((v) => names.add(v.voter));
  $("memberList").innerHTML = [...names].map((n) => {
    const added = places.filter((p) => p.added_by === n).length;
    const voted = votes.filter((v) => v.voter === n).length;
    const mem = members.find((m) => m.name === n);
    const role = mem?.organizer ? "owner" : mem?.role || "member";
    const canManage = isOrg() && mem && role !== "owner" && n !== S.me;
    return `<li data-person="${esc(n)}" class="tappable">${avatar(n, "sm")}<div class="grow"><b class="name-line">${esc(n)}${n === S.me ? " (you)" : ""}${role !== "member" ? `<span class="role-badge r-${role}">${ROLE_INFO[role].label}</span>` : ""}</b><span>${added} added · ${voted} votes</span></div>${canManage ? `<button class="round sm-round" data-manage="${esc(n)}" aria-label="Options for ${esc(n)}">${ti("dots")}</button>` : ""}</li>`;
  }).join("") + (trip.groupSize && names.size < trip.groupSize ? `<li><span class="avatar sm" style="background:#c9cdd1">+${trip.groupSize - names.size}</span><div><b>Still to join</b><span>Send them the link above</span></div></li>` : "");
}
function wirePeople() {
  $("memberList").querySelectorAll("[data-manage]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); manageMember(b.dataset.manage); }));
  // Anyone can tap a person to see what they've added, voted and paid
  $("memberList").querySelectorAll("li[data-person]").forEach((li) => (li.onclick = () => manageMember(li.dataset.person)));
  const removed = S.data.removed || [];
  $("removedBox").innerHTML = isOrg() && removed.length ? `<div class="sec-head"><h2 class="h1">Removed</h2></div><p class="hint">They can't open this trip, even with the link.</p>
    <ul class="members">${removed.map((r) => `<li>${avatar(r.name || "?", "sm")}<div class="grow"><b>${esc(r.name || "Someone")}</b><span>Removed ${esc(new Date(r.at).toLocaleDateString())}</span></div><button class="btn ghost" data-back="${esc(r.userId)}">Let back in</button></li>`).join("")}</ul>` : "";
  $("removedBox").querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => busy(b, async () => { await S.store.letBackIn(S.tripId, b.dataset.back); await reload(); toast("They can join again with the link."); })));
}
function manageMember(n) {
  const { places, votes, expenses } = S.data;
  const mem = S.data.members.find((m) => m.name === n) || {};
  const role = roleOf(n);
  const owe = balances(expenses || []).get(n) || 0;
  const added = places.filter((p) => p.added_by === n).length;
  const voted = votes.filter((v) => v.voter === n).length;
  const owner = isOwner();
  const manage = isOrg() && role !== "owner" && n !== S.me;
  const canRemove = manage && (role !== "co" || owner);
  const signedIn = mem.signedIn !== false;
  const roleRow = (r) => `<button class="role-opt ${role === r ? "on" : ""}" data-role="${r}" ${!signedIn && r !== "member" ? "disabled" : ""} aria-pressed="${role === r}">
      <span class="role-ic r-${r}">${ROLE_ICON[r]}</span><span class="grow"><b>${ROLE_INFO[r].label}</b><small>${ROLE_INFO[r].desc}</small></span><span class="role-check" aria-hidden="true"></span></button>`;
  dialog(`<div class="person-head">${avatar(n, "lg")}<div class="grow"><h2 class="h1 dlg-title">${esc(n)}</h2>
      <span class="role-badge r-${role}">${ROLE_INFO[role].label}</span>${mem.joined_at ? `<span class="joined">Joined ${esc(new Date(mem.joined_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }))}</span>` : ""}</div></div>
    <div class="person-stats" role="tablist"><button data-pt="places" aria-expanded="false"><b>${added}</b><span>places added</span></button><button data-pt="votes" aria-expanded="false"><b>${voted}</b><span>votes</span></button>
      <button data-pt="money" aria-expanded="false"><b class="${owe > 0 ? "pos" : owe < 0 ? "neg" : ""}">${owe ? money(Math.abs(owe)) : "Settled"}</b><span>${owe > 0 ? "is owed" : owe < 0 ? "owes" : "money"}</span></button></div>
    <p class="hint person-tap">Tap a box to see the list.</p>
    <div id="personDetail" class="person-detail" hidden></div>
    ${owner && manage ? `<p class="person-label">Role</p><div class="role-list">${["member", "co", "money"].map(roleRow).join("")}</div>
      ${!signedIn ? `<p class="hint">${esc(n)} hasn't signed in to this trip yet, so they can't get a role.</p>` : ""}` : ""}
    <div class="person-actions">
      ${owner && manage && signedIn ? `<button class="person-act" data-a="org"><span class="grow"><b>Hand over the trip</b><small>Make ${esc(n)} the organizer. You stay on as co-organizer.</small></span>${ti("chevron-right")}</button>` : ""}
      ${canRemove ? `<button class="person-act danger" data-a="remove"><span class="grow"><b>Remove from trip</b><small>Their votes go. Places and expenses they added stay. They can't rejoin with the link.</small></span>${ti("chevron-right")}</button>` : `<p class="hint">Only ${esc(orgName())} can remove a co-organizer.</p>`}
    </div>`,
    (close) => {
      const box = $("personDetail");
      document.querySelectorAll("#dialogBody [data-pt]").forEach((b) => (b.onclick = () => {
        const open = b.getAttribute("aria-expanded") === "true";
        document.querySelectorAll("#dialogBody [data-pt]").forEach((x) => { x.setAttribute("aria-expanded", "false"); x.classList.remove("on"); });
        if (open) { box.hidden = true; return; }
        b.setAttribute("aria-expanded", "true"); b.classList.add("on");
        box.innerHTML = personDetail(n, b.dataset.pt); box.hidden = false;
        $("dialogBody").querySelector(".person-tap")?.remove();
      }));
      box.onclick = (e) => { const pl = e.target.closest("[data-pplace]"); if (pl) { close(); openPlace(pl.dataset.pplace); } const ex = e.target.closest("[data-pexp]"); if (ex) { close(); setTab("money"); setTimeout(() => document.querySelector(`[data-exp="${CSS.escape(ex.dataset.pexp)}"]`)?.click(), 250); } };
      document.querySelectorAll("#dialogBody [data-role]").forEach((b) => (b.onclick = async () => {
        const r = b.dataset.role;
        if (r === role) return;
        close();
        await busy(null, async () => { await S.store.setRole(S.tripId, n, r); await reload(); toast(r === "member" ? `${n} is a member now` : `${n} is now ${r === "co" ? "a co-organizer" : "the money keeper"}`); });
      }));
      document.querySelectorAll("#dialogBody [data-a]").forEach((b) => (b.onclick = async () => {
        close();
        if (b.dataset.a === "org") {
          if (!(await confirmBox(`${n} becomes the organizer of "${S.data.trip.name}". You stay on as a co-organizer, so you can still plan, but only ${n} can delete the trip or change roles.`, "Hand over", { title: "Hand over the trip?" }))) return;
          await busy(null, async () => { await S.store.makeOrganizer(S.tripId, n); await reload(); toast(`${n} is now the organizer`); });
        } else {
          if (!(await confirmBox(`${n} is removed and can't open the trip again unless you let them back in.${owe ? ` They ${owe < 0 ? "still owe" : "are still owed"} ${money(Math.abs(owe))}; their expenses stay.` : ""}`, "Remove", { title: `Remove ${n}?`, danger: true }))) return;
          await busy(null, async () => { await S.store.removeMember(S.tripId, n); await reload(); toast(`${n} was removed`); });
        }
      }));
    });
}
// The lists behind a person's numbers: places they added, how they voted, what they paid
function personDetail(n, what) {
  const { places, votes, expenses } = S.data;
  const you = n === S.me;
  const item = (inner, attr) => `<li><button class="pd-row" ${attr}>${inner}${ti("chevron-right", "pd-go")}</button></li>`;
  const art = (p) => `<span class="pd-art">${placeArt(p)}</span>`;
  if (what === "places") {
    const list = places.filter((p) => p.added_by === n).sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    if (!list.length) return `<p class="hint pd-empty">${you ? "You haven't" : `${esc(n)} hasn't`} added any places yet.</p>`;
    return `<ul class="pd-list">${list.map((p) => { const t = tally(p.id, votes); return item(`${art(p)}<span class="grow"><b>${esc(p.name)}</b><small>${esc(CATEGORIES[p.category] || "Place")} · ${t.yes} yes${t.no ? ` · ${t.no} no` : ""}</small></span><span class="pill ${t.status}">${statusWord(t.status)}</span>`, `data-pplace="${esc(p.id)}"`); }).join("")}</ul>`;
  }
  if (what === "votes") {
    const list = votes.filter((v) => v.voter === n).map((v) => ({ v, p: placeById(v.place_id) })).filter((x) => x.p);
    if (!list.length) return `<p class="hint pd-empty">${you ? "You haven't" : `${esc(n)} hasn't`} voted yet.</p>`;
    const yes = list.filter((x) => x.v.value > 0), no = list.filter((x) => x.v.value < 0);
    const block = (arr, label, cls) => arr.length ? `<p class="pd-sub">${label} <span>${arr.length}</span></p><ul class="pd-list">${arr.map(({ p }) => item(`${art(p)}<span class="grow"><b>${esc(p.name)}</b><small>${esc(CATEGORIES[p.category] || "Place")}</small></span><span class="pd-vote ${cls}">${cls === "y" ? "Yes" : "Skip"}</span>`, `data-pplace="${esc(p.id)}"`)).join("")}</ul>` : "";
    return block(yes, "Wants to go", "y") + block(no, "Would skip", "n");
  }
  const paid = (expenses || []).filter((e) => e.paid_by === n && e.kind !== "payment");
  const pays = (expenses || []).filter((e) => e.kind === "payment" && (e.paid_by === n || e.split[0]?.name === n));
  const share = myShare(expenses || [], n), paidTotal = paid.reduce((s, e) => s + e.amount, 0);
  const owe = balances(expenses || []).get(n) || 0;
  const day = (e) => new Date((e.spent_on || e.created_at || "").slice(0, 10) + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `<div class="pd-money"><div><small>Paid</small><b>${money(paidTotal)}</b></div><div><small>${you ? "Your" : "Their"} share</small><b>${money(share)}</b></div><div><small>${owe > 0 ? "Gets back" : owe < 0 ? "Owes" : "Balance"}</small><b class="${owe > 0 ? "pos" : owe < 0 ? "neg" : ""}">${owe ? money(Math.abs(owe)) : "Settled"}</b></div></div>
    ${paid.length ? `<p class="pd-sub">${you ? "You" : esc(n)} paid for <span>${paid.length}</span></p><ul class="pd-list">${paid.map((e) => item(`<span class="pd-ic">${expIcon(e.category)}</span><span class="grow"><b>${esc(e.description || "Expense")}</b><small>${esc(day(e))} · split ${e.split.length} way${e.split.length === 1 ? "" : "s"}</small></span><b class="pd-amt">${money(e.amount)}</b>`, `data-pexp="${esc(e.id)}"`)).join("")}</ul>` : `<p class="hint pd-empty">${you ? "You haven't" : `${esc(n)} hasn't`} paid for anything yet.</p>`}
    ${pays.length ? `<p class="pd-sub">Paybacks <span>${pays.length}</span></p><ul class="pd-list">${pays.map((e) => item(`<span class="pd-ic">${expIcon("payment")}</span><span class="grow"><b>${esc(e.paid_by)} paid ${esc(e.split[0]?.name || "")}</b><small>${esc(day(e))}</small></span><b class="pd-amt">${money(e.amount)}</b>`, `data-pexp="${esc(e.id)}"`)).join("")}</ul>` : ""}`;
}
function renderSettings() {
  const { trip } = S.data;
  $("settingsForm").querySelectorAll("input,select,button").forEach((el) => (el.disabled = !isOrg()));
  $("settingsForm").querySelector("button[type=submit]").hidden = !isOrg();
  $("settingsOrgNote").hidden = isOrg();
  $("settingsOrgNote").textContent = `Only ${orgName()}, who made this trip, and co-organizers can change these.`;
  $("meName").textContent = S.me || "";
  $("renameMe").hidden = authOn();
  $("signOutBtn").hidden = !authOn();
  $("deleteTrip").hidden = !trip.canDelete;
  $("dangerHint").textContent = trip.canDelete
    ? "Leaving removes you and your votes. Deleting removes the trip, its places, votes and plan for everyone."
    : "Leaving removes you and your votes from this trip. Only the person who made it can delete it.";
  if (document.activeElement?.closest?.("#settingsForm")) return;
  $("sCurrency").value = trip.currency || "INR";
  const hasExp = (S.data.expenses || []).length > 0;
  if (hasExp) $("sCurrency").disabled = true;
  $("curNote").hidden = !hasExp;
  if (document.activeElement !== $("upiInput")) $("upiInput").value = memberOf(S.me)?.upi || "";
  $("sName").value = trip.name; $("sDays").value = trip.days; $("sPeople").value = trip.groupSize || ""; $("sStart").value = trip.startDate || "";
}
async function share() {
  const url = shareUrl();
  if (navigator.share) { try { await navigator.share({ title: S.data.trip.name, text: `Join our trip "${S.data.trip.name}" on ${APP} and vote on places`, url }); return; } catch {} }
  setTripTab("tripPeople");
  copy(url);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Link copied. Paste it in your group chat."); }
  catch { $("shareLink").select(); toast("Select the link and copy it."); }
}

// ---- start screen ----------------------------------------------------------------------------------
function forget(id) { ls.set("gtp-recent", ls.get("gtp-recent", []).filter((x) => x.id !== id)); }
async function deleteTripFlow(id, name) {
  const ok = await confirmBox(`"${name}" with all its places, votes and the day plan will be deleted for everyone in the group. This can't be undone.`,
    "Delete trip", { title: "Delete this trip?", danger: true });
  if (!ok) return false;
  await busy(null, async () => { await S.store.deleteTrip(id); forget(id); toast(`Deleted ${name}`); });
  return true;
}
async function leaveTripFlow(id, name, me) {
  const ok = await confirmBox(`You and your votes are removed from "${name}". Places you added stay. You can join again with the link.`,
    "Leave trip", { title: "Leave this trip?", danger: true });
  if (!ok) return false;
  await busy(null, async () => { await S.store.leaveTrip(id, me); forget(id); toast(`You left ${name}`); });
  return true;
}
function tripMenu(t) {
  const local = !authOn();
  dialog(`<h2 class="h1 dlg-title">${esc(t.name)}</h2><p class="dlg-text">${esc(t.destination || "")}</p>
    <button class="opt" data-a="open">Open trip</button>
    ${local ? `<button class="opt" data-a="forget">Remove from this list</button>` : `<button class="opt" data-a="leave">Leave trip</button>`}
    ${t.canDelete || local ? `<button class="opt danger-opt" data-a="delete">Delete trip for everyone</button>` : ""}`,
    (close) => document.querySelectorAll("#dialogBody [data-a]").forEach((b) => (b.onclick = async () => {
      close();
      const a = b.dataset.a;
      if (a === "open") location.hash = t.id;
      if (a === "forget") { forget(t.id); toast("Removed from this list. The trip itself is still there."); showHome(); }
      if (a === "leave" && (await leaveTripFlow(t.id, t.name, null))) showHome();
      if (a === "delete" && (await deleteTripFlow(t.id, t.name))) showHome();
    })));
}
function renderRecent(list) {
  const cats = ["beach", "sight", "nature", "food", "stay"];
  $("recent").innerHTML = list.length
    ? `<div class="sec-head" style="margin-top:6px"><h2 class="h1">Your trips</h2></div>` + list.map((t, i) => `<div class="trip-row" data-id="${esc(t.id)}" role="button" tabindex="0" style="--i:${i}">
        <div class="mini-art">${sceneSvg(cats[i % cats.length], t.id)}</div><div class="grow"><b>${esc(t.name)}</b><span>${esc(t.destination)}</span></div>
        <button class="round sm-round" data-menu="${esc(t.id)}" aria-label="More for ${esc(t.name)}">${ti("dots")}</button></div>`).join("")
    : "";
  $("recent").querySelectorAll(".trip-row").forEach((el) => {
    const t = list.find((x) => x.id === el.dataset.id);
    el.onclick = (e) => { if (e.target.closest("[data-menu]")) { e.stopPropagation(); return tripMenu(t); } location.hash = t.id; };
    el.onkeydown = (e) => { if (e.key === "Enter" && e.target === el) location.hash = t.id; };
  });
}

function remember(t) {
  const list = ls.get("gtp-recent", []).filter((x) => x.id !== t.id);
  list.unshift({ id: t.id, name: t.name, destination: t.destination });
  ls.set("gtp-recent", list.slice(0, 8));
}
function showHome() {
  renderInstallCard();
  clearInterval(S.poll);
  S.tripId = null;
  closePage(true);
  $("tripView").hidden = true; $("signin").hidden = true; $("home").hidden = false;
  document.body.classList.remove("landing-on");
  document.title = `${APP} · Plan a trip together`;
  $("cMeWrap").hidden = authOn();
  $("cMe").required = !authOn();
  $("homeUser").hidden = !S.user;
  if (S.user) {
    $("homeUser").innerHTML = `${avatar(S.user.name, "sm", S.user.picture)}<div class="grow"><small>Signed in as</small><b>${esc(S.user.name)}</b></div><button class="btn ghost" id="homeSignOut">Sign out</button>`;
    $("homeSignOut").onclick = signOut;
  }
  $("homeArt").innerHTML = sceneSvg("beach", "home");
  let list = ls.get("gtp-recent", []);
  if (S.store.demo && !list.some((x) => x.id === SAMPLE_TRIP.trip.id)) list = [...list, { id: SAMPLE_TRIP.trip.id, name: SAMPLE_TRIP.trip.name + " (sample)", destination: SAMPLE_TRIP.trip.destination }];
  renderRecent(list);
  $("travelLink").hidden = !(authOn() && S.user);
  // Signed in: your trips come from your account, so they match on every device.
  if (authOn() && S.user) S.store.myTrips().then((mine) => { if (mine && !$("home").hidden) renderRecent(mine); }).catch(() => {});
  if (!$("cMe").value) $("cMe").value = ls.get("gtp-me", "") || "";
}
let destPick = null;
const DEST_LAYERS = ["city", "county", "state", "district", "locality", "country"];
function wireHome() {
  wireSearch($("cDest"), $("cDestList"), {
    layer: DEST_LAYERS, demoFallback: false,
    onPick: (r) => { destPick = r; $("cDest").value = r.address ? `${r.name}, ${r.address.split(", ").slice(-1)[0]}` : r.name; },
  });
  $("cDest").addEventListener("input", () => (destPick = null));
  $("createForm").onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const me = $("cMe").value.trim();
      const dest = $("cDest").value.trim();
      let place = destPick;
      if (!place) { try { place = (await searchPlaces(dest, { limit: 1, layer: DEST_LAYERS }))[0]; } catch {} }
      const { id, name } = await S.store.createTrip({
        name: $("cName").value.trim(), destination: dest,
        center: place ? [place.lat, place.lon] : null, bbox: place?.bbox || null,
        days: +$("cDays").value || 3, groupSize: +$("cPeople").value || null, startDate: $("cStart").value || null, creator: me,
      });
      setMe(id, name || me);
      $("createForm").reset(); destPick = null;
      S.tab = "home";
      location.hash = id;
      setTimeout(() => toast("Trip made. Tap the share button to invite your group."), 600);
    });
  };
  $("joinForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("jCode").value.trim();
    const code = (v.match(/(?:#|\/t\/)([a-z0-9]{6,12})\b/i) || v.match(/^([a-z0-9]{6,12})$/i) || [])[1];
    if (!code) return toast("Paste the whole link or the 8-letter code");
    S.tab = "home";
    location.hash = code.toLowerCase();
  };
}

// ---- tabs & wiring -----------------------------------------------------------------------------------
function setTab(tab, first) {
  S.tab = tab;
  syncBack();
  document.querySelectorAll(".tabs button").forEach((b) => { b.classList.toggle("on", b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  if (tab === "group" || tab === "settings") return setTripTab(tab === "group" ? "tripPeople" : "tripSettings", first);
  for (const t of ["home", "map", "plan", "money", "photos", "trip"]) $(`tab-${t}`).hidden = t !== tab;
  if (tab === "photos") setFunPart(S.funPart || "photos");
  syncGamePoll();
  liveOnMapTab(tab === "map");
  const el = $(`tab-${tab}`);
  el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter");
  clearTimeout(setTab.t); setTab.t = setTimeout(() => el.classList.remove("enter"), 900);
  if (tab === "map") {
    loadLeaflet().catch(() => toast("The map didn't load. Check your connection."));
    ensureBigMap();
    setTimeout(() => { bigMap?.invalidateSize(); drawBigMap(true); }, 30);
  }
  if (!first) closePage(true);
}
// The Crew tab: Photos or Games
initGames({ get S() { return S; }, $, esc, ti, toast, busy, dialog, avatar, isOrg, money: (c, cur) => fmtMoney(c, cur), goPhotos: (upload) => { setFunPart("photos"); if (upload) setTimeout(() => $("phFiles").click(), 50); }, onGames: () => renderGameBanner() });
try { S.funPart = sessionStorage.getItem("gtp-fun") || "photos"; } catch {}
function setFunPart(part) {
  S.funPart = part === "games" ? "games" : "photos";
  try { sessionStorage.setItem("gtp-fun", S.funPart); } catch {}
  $("funSwitch").querySelectorAll("[data-fun]").forEach((b) => { const on = b.dataset.fun === S.funPart; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
  $("funPhotos").hidden = S.funPart !== "photos";
  $("funGames").hidden = S.funPart !== "games";
  if (S.funPart === "photos") loadPhotos(); else { renderGames(); loadGames(true); }
  syncGamePoll();
}
// "Kabir started Mafia. Your turn" on Home, when a game is waiting for me
function renderGameBanner() {
  const el = $("gameBanner"); if (!el) return;
  const g = S.me && waitingForMe();
  const badge = $("funBadge"); if (badge) { badge.hidden = !g; badge.textContent = g ? "!" : ""; }
  if (!g) { el.innerHTML = ""; return; }
  const what = { mafia: g.state.phase === "lobby" ? "is gathering players for Mafia" : "Mafia: your move", likely: "asks Who's most likely to…", truths: "wrote Two truths and a lie", bill: "started Guess the bill", awards: "started the trip awards" }[g.kind] || "started a game";
  el.innerHTML = `<button class="game-banner" data-gopen="${g.id}"><span class="gm-ic">${ti(GAMES[g.kind]?.icon || "dice-5")}</span><span class="grow"><b>${esc(g.kind === "mafia" && g.state.phase !== "lobby" ? what : `${g.by.split(" ")[0]} ${what}`)}</b><small>Tap to play</small></span><span class="pill-n warn">Your turn</span></button>`;
}

// Open the Trip screen at one of its parts (People, Trip settings, You)
function setTripTab(part = "tripPeople", first) {
  if (S.tab !== "trip") setTab("trip", first);
  const sc = $("tab-trip"), el = $(part);
  requestAnimationFrame(() => { sc.scrollTo({ top: part === "tripPeople" ? 0 : el.offsetTop - 70, behavior: first ? "auto" : "smooth" }); });
  markJump(part);
}
function markJump(part) { $("tripJump").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.jump === part)); }
function crewHtml() {
  const ms = S.data.members || [];
  return `<span class="crew-faces">${ms.slice(0, 4).map((m) => avatar(m.name, "xs")).join("")}</span><span>${ms.length} ${ms.length === 1 ? "person" : "people"}</span><span class="crew-go">Invite</span>`;
}
function wireTrip() {
  wirePacking(); wireReminders(); wirePolls(); wireDocs(); wireTripNotes();
  // Poll button next to People: opens the polls if there are open ones, otherwise asks a new question
  $("pollQuick").onclick = () => { const open = (S.data.polls || []).some((p) => !p.closed); if (open) $("pollsBox").scrollIntoView({ behavior: "smooth", block: "start" }); else pollDialog(); };
  $("planSwitch").onclick = (e) => { const b = e.target.closest("[data-part]"); if (b) setPlanPart(b.dataset.part); };
  // Fade the edge that has more tabs past it
  const ps = $("planSwitch"), wrap = $("planSwitchWrap"), fade = () => { const more = ps.scrollWidth - ps.clientWidth; wrap.classList.toggle("fade-r", more > 2 && ps.scrollLeft < more - 2); wrap.classList.toggle("fade-l", more > 2 && ps.scrollLeft > 2); };
  ps.addEventListener("scroll", fade, { passive: true }); addEventListener("resize", fade); new MutationObserver(fade).observe(ps, { childList: true });
  $("liveBtn").onclick = liveDialog;
  $("liveCount").onclick = liveFocusFriends;
  $("crewBtn").onclick = () => setTripTab("tripPeople");
  $("tripJump").onclick = (e) => { const b = e.target.closest("[data-jump]"); if (b) setTripTab(b.dataset.jump); };
  $("tab-trip").addEventListener("scroll", () => {
    const sc = $("tab-trip"); let cur = "tripPeople";
    for (const id of ["tripSettings", "tripYou"]) if ($(id).offsetTop - 120 <= sc.scrollTop) cur = id;
    if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) cur = "tripYou";
    markJump(cur);
  }, { passive: true });
  document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => (b.dataset.tab === "trip" ? setTripTab("tripPeople") : setTab(b.dataset.tab))));
  wirePhotos();
  $("tripSwitch").onclick = () => (location.hash = "");
  $("backHome").onclick = () => (location.hash = "");
  $("shareBtn").onclick = share;
  $("copyLink").onclick = () => copy(shareUrl());
  $("filterBtn").onclick = openFilter;
  $("viewAll").onclick = () => { pfSet({ ...PF_DEFAULT }); S.allOpen = true; renderHome(); $("allHead").scrollIntoView({ behavior: "smooth" }); };
  $("homeFilter").onclick = () => openFilterSheet();
  $("ideasBtn").onclick = openIdeasPage;
  $("sortBtn").onclick = () => openSortMenu("home");
  $("cats").addEventListener("click", (e) => { const b = e.target.closest("[data-cat]"); if (b) { S.cat = b.dataset.cat; renderHome(); } });
  $("tab-home").addEventListener("click", (e) => {
    const h = e.target.closest("[data-heart]");
    if (h) return castVote(h.dataset.heart, 1);
    const card = e.target.closest("[data-id]");
    if (card && card.closest("#topPicks, #allGrid")) openPlace(card.dataset.id);
  });
  $("planGrid").addEventListener("click", (e) => { const c = e.target.closest("[data-day]"); if (c) openDay(+c.dataset.day); });
  $("stayChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-stay]");
    if (!b) return;
    const s = placeById(b.dataset.stay);
    setBase({ name: s.name, lat: s.lat, lon: s.lon });
  });
  wireSearch($("addInput"), $("addList"), {
    bias: tripBias,
    onPick: (r) => busy(null, async () => { const id = await addPlace(r); $("addInput").value = ""; openPlace(id); }),
  });
  wireSearch($("baseInput"), $("baseList"), {
    bias: tripBias,
    onPick: (r) => { $("baseInput").value = ""; setBase({ name: r.name, lat: r.lat, lon: r.lon }); },
  });
  $("baseMe").onclick = () => {
    if (!navigator.geolocation) return toast("Your browser can't share your location here.");
    navigator.geolocation.getCurrentPosition(
      (pos) => setBase({ name: "Where I am now", lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => toast("Location wasn't shared. Search for your stay instead."), { timeout: 10000 });
  };
  $("buildPlan").onclick = (e) => busy(e.currentTarget, buildPlan);
  $("staysBtn").onclick = editStays;
  $("stayChange").onclick = () => {
    S.stayEdit = !(S.stayEdit && S.data.trip.base);
    renderPlan();
    if (S.stayEdit) setTimeout(() => $("baseInput").focus(), 60);
  };
  $("printPlan").onclick = printPlan;
  $("resetPlan").onclick = resetPlan;
  $("copyPlan").onclick = copyPlanText;
  $("settingsForm").onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await S.store.updateTrip(S.tripId, {
        name: $("sName").value.trim() || S.data.trip.name, days: +$("sDays").value || S.data.trip.days,
        groupSize: +$("sPeople").value || null, startDate: $("sStart").value || null, currency: $("sCurrency").value,
      });
      document.activeElement?.blur();
      await reload();
      toast("Saved");
    });
  };
  $("signOutBtn").onclick = signOut;
  $("deleteTrip").onclick = async () => { const t = S.data.trip; if (await deleteTripFlow(t.id, t.name)) location.hash = ""; };
  $("leaveTrip").onclick = async () => {
    const t = S.data.trip;
    const owe = balances(S.data.expenses || []).get(S.me) || 0;
    if (owe && !(await confirmBox(owe < 0 ? `You still owe ${money(-owe)} on this trip. Your expenses stay after you leave, so settle up first if you can.`
      : `You're still owed ${money(owe)} on this trip. Your expenses stay after you leave.`, "Leave anyway", { title: "Money isn't settled" }))) return;
    if (await leaveTripFlow(t.id, t.name, S.me)) location.hash = "";
  };
  $("addExpense").onclick = () => expenseForm(null);
  $("scanExpense").onclick = () => expenseForm(null, { scan: true });
  $("guessBill").onclick = () => newBill();
  $("funSwitch").onclick = (e) => { const b = e.target.closest("[data-fun]"); if (b) setFunPart(b.dataset.fun); };
  $("gameBanner").onclick = (e) => { const b = e.target.closest("[data-gopen]"); if (b) openGame(b.dataset.gopen); };
  $("upiForm").onsubmit = (ev) => {
    ev.preventDefault();
    const v = $("upiInput").value.trim();
    if (v && !UPI_RE.test(v)) return toast("That doesn't look like a UPI ID (like name@okaxis).");
    busy(ev.submitter, async () => { await S.store.setMyUpi(S.tripId, v, S.me); await reload(); toast(v ? "UPI ID saved. Friends can now pay you in one tap." : "UPI ID removed."); });
  };
  $("exportCsv").onclick = exportMenu;
  $("showQr")?.addEventListener("click", showQr);
  $("renameMe").onclick = async () => {
    const n = await askName([]);
    if (!n || n === S.me) return;
    setMe(S.tripId, n); S.me = n;
    await S.store.join(S.tripId, n).catch(() => {});
    await reload();
    toast(`You're now voting as ${n}. Earlier votes stay under your old name.`, 4000);
  };
  $("pageBack").onclick = () => closePage();
  $("pageHeart").onclick = () => { if (S.page?.type === "place") castVote(S.page.id, 1); };
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("dialog").hidden) $("dialog").hidden = true;
    else if (!$("page").hidden) closePage();
  });
}
// ---- Google sign-in ------------------------------------------------------------------------------------
function loadGsi() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.id) return res();
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client";
    sc.async = true;
    sc.onload = () => res();
    sc.onerror = () => rej(new Error("Couldn't load Google sign-in. Check your connection."));
    document.head.appendChild(sc);
  });
}
let gsiReady = false;
async function showSignIn() {
  clearInterval(S.poll);
  S.tripId = null;
  closePage(true);
  $("home").hidden = true; $("tripView").hidden = true; $("signin").hidden = false;
  document.body.classList.add("landing-on");
  document.title = `${APP}: plan a group trip together`;
  $("signinArt").innerHTML = sceneSvg("beach", "signin");
  landingDemo();
  // The how-to video shows only once howto.mp4 is in the site
  if (!showSignIn.checkedVideo) {
    showSignIn.checkedVideo = true;
    fetch("howto.mp4", { method: "HEAD" }).then((r) => {
      const ok = r.ok && (r.headers.get("content-type") || "").includes("video");
      $("watch").hidden = !ok; document.querySelector(".ld-watch-link").hidden = !ok;
    }).catch(() => {});
  }
  $("signin").querySelectorAll('a[href^="#"]').forEach((a) => (a.onclick = (e) => {
    const t = document.getElementById(a.getAttribute("href").slice(1));
    if (!t) return; e.preventDefault();
    t.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }));
  const msg = $("signinMsg");
  msg.hidden = true;
  const cta = $("signin").querySelector(".ld-nav-cta");
  if (S.user || !authOn()) {
    // Already signed in (or no sign-in): the buttons go to your trips instead.
    for (const id of ["gsiBtn", "gsiBtn2"]) $(id).innerHTML = `<a class="ld-app-btn" href="#">${S.user ? "Go to my trips" : "Start planning"}</a>`;
    cta.textContent = S.user ? "My trips" : "Open the app"; cta.setAttribute("href", "#");
    return;
  }
  cta.textContent = "Sign in"; cta.setAttribute("href", "#start");
  try {
    await loadGsi();
    if (!gsiReady) {
      google.accounts.id.initialize({ client_id: S.store.auth.google, callback: onCredential, auto_select: true, use_fedcm_for_prompt: true });
      gsiReady = true;
    }
    for (const id of ["gsiBtn", "gsiBtn2"]) {
      $(id).innerHTML = "";
      google.accounts.id.renderButton($(id), { theme: "filled_black", size: "large", shape: "pill", text: "continue_with", width: 300 });
    }
    google.accounts.id.prompt();
  } catch (e) { msg.textContent = e.message; msg.hidden = false; }
}
// The landing page's little demo: vote on four Goa places and watch Day 1 rebuild itself.
const LD_PLACES = [
  { id: "fort", name: "Fort Aguada", category: "sight", slot: 0, dur: 90, yes: 3, no: 0 },
  { id: "falls", name: "Dudhsagar Falls", category: "nature", slot: 0, dur: 300, yes: 1, no: 1, far: true },
  { id: "shack", name: "Seafood shack, Calangute", category: "food", slot: 1, dur: 75, yes: 2, no: 0 },
  { id: "beach", name: "Anjuna Beach", category: "beach", slot: 2, dur: 150, yes: 2, no: 1 },
  { id: "market", name: "Night market, Arpora", category: "shopping", slot: 3, dur: 120, yes: 1, no: 1 },
];
function landingDemo() {
  const mine = landingDemo.mine ||= {};
  const tally = (p) => ({ yes: p.yes + (mine[p.id] === "yes" ? 1 : 0), no: p.no + (mine[p.id] === "no" ? 1 : 0) });
  const icon = { yes: ti("check"), no: ti("x") };
  $("ldVotes").innerHTML = LD_PLACES.map((p) => { const t = tally(p); return `<li>
      <div class="ld-thumb">${placeArt({ id: `ld-${p.id}`, name: p.name, category: p.category })}</div>
      <div class="grow"><b>${esc(p.name)}</b><span>${t.yes} yes, ${t.no} no${p.far ? ", 2 h away" : ""}</span></div>
      <div class="ld-vote"><button class="y ${mine[p.id] === "yes" ? "on" : ""}" data-v="yes" data-p="${p.id}" aria-pressed="${mine[p.id] === "yes"}" aria-label="Yes to ${esc(p.name)}">${icon.yes}</button><button class="n ${mine[p.id] === "no" ? "on" : ""}" data-v="no" data-p="${p.id}" aria-pressed="${mine[p.id] === "no"}" aria-label="No to ${esc(p.name)}">${icon.no}</button></div></li>`; }).join("");
  $("ldVotes").querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => { mine[b.dataset.p] = mine[b.dataset.p] === b.dataset.v ? null : b.dataset.v; landingDemo(); }));
  // Plan: places with more yes than no, most-wanted first. The far waterfall takes the whole day if it wins.
  const wanted = LD_PLACES.map((p) => ({ ...p, ...tally(p) })).filter((p) => p.yes > p.no).sort((a, b) => b.yes - b.no - (a.yes - a.no) || a.slot - b.slot);
  let day;
  if (wanted[0]?.far) day = [wanted[0]];
  else { day = wanted.filter((p) => !p.far).slice(0, 4).sort((a, b) => a.slot - b.slot); }
  let t = 9 * 60 + 15;
  const rows = day.map((p, k) => {
    if (k) t += p.far ? 0 : 20;
    if (p.slot === 2) t = Math.max(t, 15 * 60);
    if (p.slot === 3) t = Math.max(t, 19 * 60);
    if (p.slot === 1) t = Math.max(t, 12 * 60 + 30);
    const row = { p, start: p.far ? 9 * 60 : t };
    t = row.start + p.dur;
    return row;
  });
  const before = new Map([...$("ldPlan").children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
  $("ldPlan").innerHTML = rows.length ? rows.map(({ p, start }) => `<li data-id="${p.id}"><span class="ld-time">${fromMin(start)}</span><span class="ld-pin"></span><span class="grow"><b>${esc(p.name)}</b><small>${p.far ? "Full day trip, leave early" : `${fmtDur(p.dur)} there`}</small></span></li>`).join("")
    : `<li class="ld-empty">Nothing has more yes than no yet. Vote something in.</li>`;
  $("ldDayMeta").textContent = rows.length ? `${rows.length} stop${rows.length > 1 ? "s" : ""}, ${fromMin(rows[0].start)} to ${fromMin(rows[rows.length - 1].start + rows[rows.length - 1].p.dur)}` : "";
  // Slide rows from where they were, so you can see what moved.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    [...$("ldPlan").children].forEach((li) => {
      const was = before.get(li.dataset.id), now = li.getBoundingClientRect().top;
      if (was == null) li.animate([{ opacity: 0, transform: "translateX(-10px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "ease-out" });
      else if (Math.abs(was - now) > 1) li.animate([{ transform: `translateY(${was - now}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
  }
}
async function onCredential({ credential }) {
  const msg = $("signinMsg");
  try {
    S.user = await S.store.signIn(credential);
    $("signin").hidden = true;
    document.body.classList.remove("landing-on");
    route();
  } catch (e) { msg.textContent = e.message || "Sign-in didn't work. Try again."; msg.hidden = false; }
}
async function signOut() {
  try { await S.store.signOut(); } catch {}
  try { await caches.delete("roamies-api"); } catch {}
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch {}
  S.user = null;
  history.replaceState(null, "", location.pathname);
  showSignIn();
}

function route() {
  // /t/<trip> (invite link) -> the app at #<trip>
  const tp = location.pathname.match(/^\/t\/([a-z0-9]{6,12})\/?$/i);
  if (tp) history.replaceState(null, "", "/" + location.search + "#" + tp[1].toLowerCase());
  const id = location.hash.replace(/^#/, "").toLowerCase();
  // The public page: signed-out visitors, or anyone at #about.
  if (id === "about" || (authOn() && !S.user)) { hit("landing"); return showSignIn(); }
  hit("app");
  // #copy=<link>: "Use this plan" from a view-only page (after signing in)
  if (id.startsWith("copy=")) return copyFromLink(id.slice(5));
  if (/^[a-z0-9]{6,12}$/.test(id)) openTrip(id);
  else showHome();
}
async function start() {
  S.store = await pickStore();
  setTimeout(sendWaiting, 1500); // changes left from last time
  if (S.store.demo) {
    const b = $("banner");
    b.hidden = false;
    b.textContent = "Demo: changes stay on this device. Once it's live, everyone shares the same trip.";
  }
  if (authOn()) {
    S.user = await S.store.me().catch(() => null);
    window.addEventListener("gtp-signed-out", () => { if (S.user) { S.user = null; toast("Please sign in again."); showSignIn(); } });
  }
  wireOffline();
  wireHome();
  wireTrip();
  window.addEventListener("hashchange", route);
  route();
}
start();
