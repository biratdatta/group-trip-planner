// Smart day planner and itinerary timeline. Pure functions, no network, so it's testable.
// Uses what the group already gave: votes (priority), place type (time of day and how long),
// locations (keep days compact), plus the organizer's choices (pace, hours, pins, themes).
import { haversineKm, estimateDrive, clusterIntoDays } from "./planner.js";

export const DURATION = { beach: 150, food: 75, sight: 90, nature: 120, nightlife: 120, shopping: 75, stay: 0, other: 60 };
export const PACE = { relaxed: 3, normal: 5, packed: 7 };
export const THEMES = { beach: "Beach day", sight: "Heritage & sights", nature: "Nature day", food: "Food crawl", shopping: "Shopping day", nightlife: "Night out" };
export const CUSTOM_KINDS = { flight: "Flight", train: "Train / bus", checkin: "Check-in / out", transport: "Pickup / rental", meal: "Meal", free: "Free time", other: "Other" };
export const DEFAULT_PREFS = { pace: "normal", start: "09:00", end: "21:30", mode: "drive", breakAfternoon: false, shortEnds: true, pins: {}, themes: {}, stays: {} };

// Preferred clock time per type: sights and nature early (cooler, quieter), beaches toward sunset,
// nightlife after dark. Food is lunch or dinner.
const TARGET = { nature: 9 * 60 + 30, sight: 10 * 60, shopping: 11 * 60 + 30, other: 12 * 60, beach: 16 * 60 + 30, nightlife: 21 * 60 + 30 };
const EARLIEST = { nightlife: 19 * 60 };
const LUNCH = 13 * 60, DINNER = 20 * 60;

export const toMin = (hhmm) => { const [h, m] = String(hhmm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
export const fromMin = (min) => { const m = Math.max(0, Math.round(min)); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
export const fmtDur = (min) => { const m = Math.round(min); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
const round5 = (m) => Math.max(5, Math.round(m / 5) * 5);

export function cleanPrefs(p) {
  const out = { ...DEFAULT_PREFS, ...(p || {}) };
  if (!PACE[out.pace]) out.pace = "normal";
  if (!["drive", "walk", "transit"].includes(out.mode)) out.mode = "drive";
  out.pins = out.pins || {}; out.themes = out.themes || {}; out.stays = out.stays || {};
  return out;
}

// Minutes between two points for the way the group travels.
export function travelMinutes(a, b, mode = "drive", roadMin) {
  if (!a || !b) return 0;
  const km = haversineKm(a, b);
  if (km < 0.05) return 0;
  if (mode === "walk") return round5((km * 1.3) / 4.5 * 60);
  if (mode === "transit") return round5(10 + (km * 1.4) / 18 * 60);
  return round5(roadMin ?? estimateDrive(km).minutes);
}

// The hours available on day i: arrival day starts later, departure day ends earlier.
export function dayWindow(i, days, prefs) {
  let start = toMin(prefs.start), end = toMin(prefs.end);
  if (end <= start) end = start + 12 * 60;
  if (prefs.shortEnds && days > 1 && i === 0) start = Math.max(start, 13 * 60);
  if (prefs.shortEnds && days > 2 && i === days - 1) end = Math.min(end, 16 * 60);
  if (end - start < 120) end = start + 120;
  return { start, end };
}

const centroidOf = (ps) => ps.length ? { lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length, lon: ps.reduce((s, p) => s + p.lon, 0) / ps.length } : null;
const priority = (p) => (p.yes || 0) - (p.no || 0) + (p.yes || 0) * 0.01;

// ---- 1. choose and group places into days ------------------------------------------------
export function assignDays({ places, base, days, prefs, windowsFor }) {
  prefs = cleanPrefs(prefs);
  const maxStops = PACE[prefs.pace];
  const full = toMin(prefs.end) - toMin(prefs.start);
  const windows = Array.from({ length: days }, (_, i) => (windowsFor ? windowsFor(i) : dayWindow(i, days, prefs)));
  const cap = windows.map((w) => ({ min: w.end - w.start, stops: Math.max(1, Math.round(maxStops * Math.min(1, (w.end - w.start) / Math.max(full, 60)))) }));
  const avgTravel = prefs.mode === "walk" ? 20 : prefs.mode === "transit" ? 30 : 25;
  const cost = (p) => (DURATION[p.category] ?? 60) + avgTravel;
  const pinDay = (p) => { const d = prefs.pins[p.id]; return Number.isInteger(d) && d >= 0 && d < days ? d : null; };

  // Area groups first, ordered so the trip starts near the stay (unless days are pinned/themed).
  const origin = base || centroidOf(places) || { lat: 0, lon: 0 };
  const pts = [origin, ...places];
  const groups = clusterIntoDays(pts, days, (i, j) => haversineKm(pts[i], pts[j]));
  let dayLists = groups.map((g) => g.map((i) => places[i - 1]));
  const hasFixed = Object.keys(prefs.pins).length || Object.keys(prefs.themes).length;
  if (!hasFixed) dayLists.sort((a, b) => (a.length ? haversineKm(origin, centroidOf(a)) : 1e9) - (b.length ? haversineKm(origin, centroidOf(b)) : 1e9));

  // Pins: must-do places go on their day.
  for (const p of places) {
    const d = pinDay(p);
    if (d == null) continue;
    dayLists = dayLists.map((l) => l.filter((x) => x.id !== p.id));
    dayLists[d].push(p);
  }
  const load = (l) => l.reduce((s, p) => s + cost(p), 0);
  const fits = (d, extra) => load(dayLists[d]) + cost(extra) <= cap[d].min && dayLists[d].length < cap[d].stops;
  const nearestDay = (p, ok) => {
    let best = null, bd = Infinity;
    for (let d = 0; d < days; d++) {
      if (!ok(d)) continue;
      const c = centroidOf(dayLists[d]);
      const dist = c ? haversineKm(c, p) : 50;
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  };

  // Themes: pull that type into the themed day, push other types out.
  for (const [dk, cat] of Object.entries(prefs.themes)) {
    const d = +dk;
    if (!(d >= 0 && d < days) || !THEMES[cat]) continue;
    const others = dayLists.flatMap((l, i) => (i === d || prefs.themes[i] ? [] : l.filter((p) => p.category === cat && pinDay(p) == null).map((p) => ({ p, from: i }))));
    others.sort((a, b) => priority(b.p) - priority(a.p));
    for (const { p, from } of others) {
      if (!fits(d, p)) break;
      dayLists[from] = dayLists[from].filter((x) => x.id !== p.id);
      dayLists[d].push(p);
    }
    for (const p of dayLists[d].filter((x) => x.category !== cat && x.category !== "food" && pinDay(x) == null)) {
      const to = nearestDay(p, (i) => i !== d && !prefs.themes[i] && fits(i, p));
      if (to != null) { dayLists[d] = dayLists[d].filter((x) => x.id !== p.id); dayLists[to].push(p); }
    }
  }

  // Capacity: too much in a day -> move the lowest-priority stop to a day with room, else "didn't fit".
  const unplaced = [];
  for (let d = 0; d < days; d++) {
    const tooMuch = () => load(dayLists[d]) > cap[d].min || dayLists[d].length > cap[d].stops;
    while (tooMuch()) {
      const movable = dayLists[d].filter((p) => pinDay(p) == null).sort((a, b) => priority(a) - priority(b));
      if (!movable.length) break;
      const p = movable[0];
      dayLists[d] = dayLists[d].filter((x) => x.id !== p.id);
      const to = nearestDay(p, (i) => i !== d && fits(i, p));
      if (to != null) dayLists[to].push(p); else unplaced.push(p);
    }
  }

  // Balance: no more than 2 of the same type (food aside) in one day; swap with a nearby day.
  for (let d = 0; d < days; d++) {
    const counts = {};
    for (const p of dayLists[d]) counts[p.category] = (counts[p.category] || 0) + 1;
    for (const [cat, n] of Object.entries(counts)) {
      if (n <= 2 || cat === "food" || prefs.themes[d] === cat) continue;
      const extras = dayLists[d].filter((p) => p.category === cat && pinDay(p) == null).sort((a, b) => priority(a) - priority(b)).slice(0, n - 2);
      for (const p of extras) {
        let best = null, bd = Infinity;
        for (let o = 0; o < days; o++) {
          if (o === d || prefs.themes[o]) continue;
          for (const q of dayLists[o]) {
            if (q.category === cat || pinDay(q) != null || dayLists[d].filter((x) => x.category === q.category).length >= 2) continue;
            const dist = haversineKm(p, q);
            if (dist < bd && dist < 25) { bd = dist; best = { o, q }; }
          }
        }
        if (best) {
          dayLists[d] = dayLists[d].map((x) => (x.id === p.id ? best.q : x));
          dayLists[best.o] = dayLists[best.o].map((x) => (x.id === best.q.id ? p : x));
        }
      }
    }
  }

  // Fill: places that didn't fit go into any day that now has room, best first.
  unplaced.sort((a, b) => priority(b) - priority(a));
  for (const p of [...unplaced]) {
    const to = nearestDay(p, (i) => fits(i, p));
    if (to != null) { dayLists[to].push(p); unplaced.splice(unplaced.indexOf(p), 1); }
  }
  // Votes win: swap a weakly-voted kept place for a better-voted one that didn't fit.
  for (const u of [...unplaced]) {
    let best = null;
    for (let d = 0; d < days; d++) {
      for (const k of dayLists[d]) {
        if (pinDay(k) != null || priority(k) >= priority(u) - 0.5) continue;
        const after = dayLists[d].filter((x) => x.id !== k.id);
        if (load(after) + cost(u) > cap[d].min || after.length + 1 > cap[d].stops) continue;
        const c = centroidOf(after);
        const score = priority(k) * 100 + (c ? haversineKm(c, u) : 0);
        if (!best || score < best.score) best = { d, k, score };
      }
    }
    if (best) {
      dayLists[best.d] = dayLists[best.d].map((x) => (x.id === best.k.id ? u : x));
      unplaced.splice(unplaced.indexOf(u), 1, best.k);
    }
  }
  unplaced.sort((a, b) => priority(b) - priority(a));
  return { dayLists, unplaced, windows };
}

// ---- 2. order a day by time of day and distance, then build its timeline -------------------
// Names tell more than the type: a "night market" is an evening thing, a "sunset point" is for sunset.
export function timeKind(p) {
  const n = p.name || "";
  if (/night market|night bazaar|saturday night|sunday night|night club|nightclub/i.test(n)) return "nightlife";
  if (/sunset|view ?point|lookout/i.test(n)) return "sunset";
  if (/breakfast|brunch|bakery|caf[eé]|coffee/i.test(n) && p.category === "food") return "breakfast";
  return p.category;
}
const KIND_TARGET = { sunset: 17 * 60 + 30, breakfast: 9 * 60 + 15 };
// sunset: that day's sunset in minutes, when known. Viewpoints aim for golden hour; beaches run into it.
function targetsFor(list, sunset = null) {
  const t = new Map();
  const kindT = (k) => (k === "sunset" && sunset ? sunset - 50 : KIND_TARGET[k]);
  for (const p of list) { const k = timeKind(p); if (k !== p.category && (kindT(k) || TARGET[k])) t.set(p.id, kindT(k) ?? TARGET[k]); }
  const foods = list.filter((p) => p.category === "food" && !t.has(p.id));
  foods.forEach((p, i) => t.set(p.id, i === 0 ? LUNCH : i === 1 ? DINNER : 16 * 60 + 30));
  for (const p of list) if (!t.has(p.id)) t.set(p.id, p.category === "beach" && sunset ? Math.min(TARGET.beach, sunset - 120) : TARGET[p.category] ?? 12 * 60);
  return t;
}

// Kept blocks (locked stops, custom items) stay at their time; everything else flows around them.
export function scheduleDay({ places, base, window, prefs, kept = [], travel }) {
  prefs = cleanPrefs(prefs);
  const tv = travel || ((a, b) => travelMinutes(a, b, prefs.mode));
  const targets = targetsFor(places, window.sunset || null);
  const left = [...places];
  const fixed = [...kept].sort((a, b) => a.start - b.start);
  const items = [];
  let t = window.start, prev = base, hadLunch = places.some((p) => targets.get(p.id) === LUNCH), hadBreak = false;
  const pushFixed = (f) => {
    const loc = f.lat != null ? f : null;
    const tr = loc ? tv(prev, loc) : 0;
    items.push({ ...f, travel: f.type === "place" ? tr : 0 });
    t = Math.max(t, f.start + f.dur);
    if (loc) prev = loc;
  };
  const maybeBreaks = () => {
    if (!hadLunch && t >= 12 * 60 + 15 && t <= 14 * 60 + 30 && !fixed.some((f) => f.kind === "meal" && Math.abs(f.start - LUNCH) < 120) && !items.some((i) => i.kind === "meal")) {
      items.push({ id: `auto-lunch`, type: "custom", kind: "meal", title: "Lunch break", start: t, dur: 60, travel: 0, auto: true });
      t += 60; hadLunch = true;
    }
    if (prefs.breakAfternoon && !hadBreak && t >= 14 * 60 && t <= 16 * 60) {
      items.push({ id: `auto-rest`, type: "custom", kind: "free", title: "Rest at the stay", start: t, dur: 90, travel: 0, auto: true });
      t += 90; hadBreak = true;
    }
  };
  while (left.length) {
    // Among stops whose ideal time is close to the earliest remaining one, go to the nearest.
    const minT = Math.min(...left.map((p) => targets.get(p.id)));
    const near = left.filter((p) => targets.get(p.id) <= Math.max(minT, t) + 90);
    near.sort((a, b) => tv(prev, a) - tv(prev, b) || targets.get(a.id) - targets.get(b.id));
    const p = near[0];
    left.splice(left.indexOf(p), 1);
    maybeBreaks();
    const dur = p.dur ?? DURATION[p.category] ?? 60;
    let tr = tv(prev, p);
    // The earliest sensible time for this stop (kept on the item, so later edits respect it too).
    let earliest = Math.max(EARLIEST[timeKind(p)] ?? EARLIEST[p.category] ?? 0, targets.get(p.id) === DINNER ? 19 * 60 + 30 : 0);
    // The day's last beach waits for the softer afternoon light instead of the midday heat.
    if (p.category === "beach" && !left.some((x) => x.category === "beach")) earliest = Math.max(earliest, Math.min(15 * 60, window.end - dur));
    let start = Math.max(t + tr, earliest);
    // A long gap before a stop becomes visible free time.
    if (start - (t + tr) >= 60 && items.length) items.push({ id: `auto-free-${p.id}`, type: "custom", kind: "free", title: "Free time", start: t, dur: start - tr - t, travel: 0, auto: true });
    while (fixed.length && fixed[0].start < start + dur) { pushFixed(fixed.shift()); tr = tv(prev, p); start = Math.max(t + tr, start); }
    items.push({ id: `p-${p.id}`, type: "place", placeId: p.id, start, dur, travel: tr, note: p.note || "", with: p.with || null, ...(earliest ? { earliest } : {}) });
    t = start + dur; prev = p;
  }
  while (fixed.length) pushFixed(fixed.shift());
  maybeBreaks();
  return items;
}

// Recalculate times after the organizer reorders or edits: keep the order, keep locked times.
export function recomputeTimes(items, { base, window, prefs, locOf, travel }) {
  prefs = cleanPrefs(prefs);
  const tv = travel || ((a, b) => travelMinutes(a, b, prefs.mode));
  let t = window.start, prev = base;
  return items.map((it) => {
    const loc = it.type === "place" ? locOf(it.placeId) : null;
    const tr = loc ? tv(prev, loc) : 0;
    let start = it.locked ? it.start : Math.max(t + tr, it.earliest || 0);
    if (!it.locked && it.type === "custom" && it.start != null && it.fixedTime) start = it.start;
    const out = { ...it, travel: tr, start };
    t = start + (it.dur || 0);
    if (loc) prev = loc;
    return out;
  });
}

export function dayWarnings(items, window, { placeOf } = {}) {
  const w = [];
  if (!items.length) return w;
  const last = items[items.length - 1];
  const end = last.start + (last.dur || 0);
  if (end > window.end + 15) w.push(`Runs until ${fromMin(end)}, past your ${fromMin(window.end)} finish`);
  const travel = items.reduce((s, i) => s + (i.travel || 0), 0);
  if (travel > 120) w.push(`About ${fmtDur(travel)} of travel`);
  for (const it of items) {
    const p = it.type === "place" && placeOf?.(it.placeId);
    if (p?.category === "beach" && it.start >= 11 * 60 + 30 && it.start < 15 * 60) w.push(`${p.name} at midday heat. Evening is nicer`);
  }
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1], b = items[i];
    if (b.start < a.start + (a.dur || 0) - 5) w.push(`${b.title || placeOf?.(b.placeId)?.name || "A stop"} overlaps the one before`);
  }
  const span = end - items[0].start;
  const hasMeal = items.some((i) => i.kind === "meal" || (i.type === "place" && placeOf?.(i.placeId)?.category === "food"));
  if (span > 6 * 60 && !hasMeal) w.push("No meal planned");
  return w;
}

// ---- 3. whole plan ------------------------------------------------------------------------
// places: [{id, name, category, lat, lon, yes, no}] already filtered to what should be planned.
// keep: previous plan items that are locked or custom, by day index.
export function planItinerary({ places, base, days, prefs, keep = {}, travel, windowsFor, sunsets }) {
  prefs = cleanPrefs(prefs);
  const keptPlaceIds = new Set(Object.values(keep).flat().filter((i) => i.type === "place").map((i) => i.placeId));
  const free = places.filter((p) => !keptPlaceIds.has(p.id));
  const { dayLists, unplaced, windows } = assignDays({ places: free, base, days, prefs, windowsFor });
  const byId = new Map(places.map((p) => [p.id, p]));
  const out = dayLists.map((list, d) => {
    const kept = (keep[d] || []).map((k) => (k.type === "place" ? { ...k, ...(byId.get(k.placeId) ? { lat: byId.get(k.placeId).lat, lon: byId.get(k.placeId).lon } : {}) } : k));
    const items = scheduleDay({ places: list, base, window: sunsets?.[d] != null ? { ...windows[d], sunset: sunsets[d] } : windows[d], prefs, kept, travel });
    return { items: items.map(({ lat, lon, ...i }) => i), stops: items.filter((i) => i.type === "place").map((i) => i.placeId), theme: prefs.themes[d] || null };
  });
  return { days: out, unplaced: unplaced.map((p) => p.id) };
}

// Rain swap: a mostly-outdoor day with rain likely, and another day that's drier.
export function weatherSwaps(days, rainByDay, placeOf) {
  const outdoor = (d) => {
    const ps = (d.items || []).filter((i) => i.type === "place").map((i) => placeOf(i.placeId)).filter(Boolean);
    if (!ps.length) return 0;
    return ps.filter((p) => ["beach", "nature"].includes(p.category)).length / ps.length;
  };
  const out = [];
  days.forEach((d, i) => {
    const r = rainByDay[i];
    if (r == null || r < 60 || outdoor(d) < 0.5) return;
    let best = null;
    days.forEach((e, j) => {
      if (j === i || rainByDay[j] == null || rainByDay[j] > r - 30 || d.items.some((x) => x.locked) || e.items.some((x) => x.locked)) return;
      if (!best || rainByDay[j] < rainByDay[best]) best = j;
    });
    if (best != null) out.push({ wet: i, dry: best, rain: r, dryRain: rainByDay[best] });
  });
  return out;
}

// Plain text for WhatsApp / notes.
export function itineraryText({ trip, plan, placeOf, dayLabel }) {
  const lines = [`*${trip.name}*: ${trip.destination}`];
  plan.days.forEach((d, i) => {
    lines.push("", `*Day ${i + 1}${dayLabel?.(i) ? ` · ${dayLabel(i)}` : ""}*${d.theme && THEMES[d.theme] ? ` (${THEMES[d.theme]})` : ""}`);
    if (!d.items?.length) lines.push("Free day");
    for (const it of d.items || []) {
      const name = it.type === "place" ? placeOf(it.placeId)?.name || "Stop" : it.title;
      lines.push(`${fromMin(it.start)}  ${name}${it.with?.length ? ` (${it.with.join(", ")})` : ""}${it.note ? `: ${it.note}` : ""}`);
    }
  });
  return lines.join("\n");
}

// ---- different stays on different nights --------------------------------------------------------
// prefs.stays = { dayIndex: {name, lat, lon} } (the stay you sleep at after that day). Days without
// an entry use the main stay. A day starts where you slept the night before and ends at that night's stay.
export function stayForNight(i, base, prefs) {
  const s = prefs?.stays || {};
  for (let k = i; k >= 0; k--) if (s[k]) return s[k];
  return base || null;
}
export function dayEnds(i, base, prefs) {
  const end = stayForNight(i, base, prefs);
  const start = i === 0 ? end : stayForNight(i - 1, base, prefs);
  return { start, end, moving: !!(start && end && (start.lat !== end.lat || start.lon !== end.lon)) };
}
const key = (b) => (b ? `${(+b.lat).toFixed(4)},${(+b.lon).toFixed(4)}` : "none");

// Plan with several stays: each place goes to the stretch of days around its nearest stay,
// then each stretch is planned on its own (pins and themes still apply).
export function planItineraryMulti({ places, base, days, prefs, keep = {}, travel, sunsets }) {
  prefs = cleanPrefs(prefs);
  const ends = Array.from({ length: days }, (_, i) => dayEnds(i, base, prefs));
  const groups = [];
  for (let i = 0; i < days; i++) {
    const b = ends[i].end;
    const last = groups[groups.length - 1];
    if (last && key(last.base) === key(b)) last.days.push(i); else groups.push({ base: b, days: [i] });
  }
  if (groups.length < 2) return planItinerary({ places, base: ends[0]?.end || base, days, prefs, keep, travel, sunsets });
  const groupOfDay = (d) => groups.findIndex((g) => g.days.includes(d));
  const buckets = groups.map(() => []);
  for (const p of places) {
    const pinned = prefs.pins[p.id];
    let g = Number.isInteger(pinned) && pinned < days ? groupOfDay(pinned) : -1;
    if (g < 0) {
      let bd = Infinity;
      groups.forEach((gr, gi) => { if (!gr.base) return; const dist = haversineKm(gr.base, p); if (dist < bd) { bd = dist; g = gi; } });
      if (g < 0) g = 0;
    }
    buckets[g].push(p);
  }
  const out = { days: Array(days), unplaced: [] };
  groups.forEach((gr, gi) => {
    const local = (d) => gr.days.indexOf(d);
    const sub = {
      ...prefs,
      stays: {},
      shortEnds: false,
      pins: Object.fromEntries(Object.entries(prefs.pins).filter(([, d]) => gr.days.includes(d)).map(([id, d]) => [id, local(d)])),
      themes: Object.fromEntries(Object.entries(prefs.themes).filter(([d]) => gr.days.includes(+d)).map(([d, t]) => [local(+d), t])),
    };
    const subKeep = Object.fromEntries(Object.entries(keep).filter(([d]) => gr.days.includes(+d)).map(([d, v]) => [local(+d), v]));
    // Keep the real first/last-day hours for the whole trip.
    const res = planItinerary({ places: buckets[gi], base: gr.base, days: gr.days.length, prefs: sub, keep: subKeep, travel, windowsFor: (j) => dayWindow(gr.days[j], days, prefs), sunsets: sunsets ? gr.days.map((d) => sunsets[d]) : undefined });
    res.days.forEach((d, j) => { out.days[gr.days[j]] = d; });
    out.unplaced.push(...res.unplaced);
  });
  return out;
}
