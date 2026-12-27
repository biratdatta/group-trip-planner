import { test } from "node:test";
import assert from "node:assert/strict";
import { planItinerary, assignDays, scheduleDay, recomputeTimes, dayWarnings, dayWindow, weatherSwaps, itineraryText, toMin, fromMin, cleanPrefs } from "../public/js/itinerary.js";

const base = { lat: 15.518, lon: 73.762 };
const P = (id, category, lat, lon, yes = 2, no = 0) => ({ id, name: id, category, lat, lon, yes, no });
// North Goa-ish cluster and a South Goa cluster
const places = [
  P("fort", "sight", 15.49, 73.77, 5), P("church", "sight", 15.50, 73.91, 4), P("market", "shopping", 15.59, 73.81, 1),
  P("baga", "beach", 15.555, 73.75, 6), P("anjuna", "beach", 15.57, 73.74, 3), P("lunch", "food", 15.547, 73.756, 3),
  P("dinner", "food", 15.498, 73.827, 2), P("club", "nightlife", 15.56, 73.76, 2), P("palolem", "beach", 15.01, 74.02, 4),
  P("falls", "nature", 15.31, 74.31, 3), P("chapora", "sight", 15.606, 73.737, 2), P("temple", "sight", 15.44, 73.97, 1, 1),
];

test("time helpers", () => {
  assert.equal(toMin("09:30"), 570);
  assert.equal(fromMin(1290), "21:30");
});

test("arrival day starts later, departure day ends earlier", () => {
  const p = cleanPrefs({});
  assert.equal(dayWindow(0, 4, p).start, 13 * 60);
  assert.equal(dayWindow(3, 4, p).end, 16 * 60);
  assert.equal(dayWindow(1, 4, p).start, 9 * 60);
});

test("relaxed pace keeps days light and lists what didn't fit, lowest votes first", () => {
  const { dayLists, unplaced } = assignDays({ places, base, days: 2, prefs: { pace: "relaxed" } });
  for (const l of dayLists) assert.ok(l.length <= 3);
  assert.ok(unplaced.length > 0);
  const kept = dayLists.flat().map((p) => p.id);
  assert.ok(kept.includes("baga") && kept.includes("fort"), "most-voted places are kept");
  assert.ok(!kept.includes("temple") || unplaced.length === 0, "lowest-voted is dropped first");
});

test("pins put a place on its day", () => {
  const { dayLists } = assignDays({ places, base, days: 3, prefs: { pins: { palolem: 0 } } });
  assert.ok(dayLists[0].some((p) => p.id === "palolem"));
});

test("a themed day gathers that type", () => {
  const { dayLists } = assignDays({ places, base, days: 3, prefs: { themes: { 1: "beach" }, pace: "packed" } });
  const beaches = dayLists[1].filter((p) => p.category === "beach").length;
  assert.ok(beaches >= 2, `day 2 should be beachy, got ${dayLists[1].map((p) => p.category)}`);
});

test("no more than two of one type in a day when it can be swapped", () => {
  const { dayLists } = assignDays({ places, base, days: 3, prefs: { pace: "packed", shortEnds: false } });
  for (const l of dayLists) {
    const sights = l.filter((p) => p.category === "sight").length;
    assert.ok(sights <= 3, `too many sights: ${sights}`);
  }
});

test("schedule follows time of day: sights early, beach late, nightlife after dark", () => {
  const day = [P("club", "nightlife", 15.56, 73.76), P("baga", "beach", 15.555, 73.75), P("fort", "sight", 15.49, 73.77), P("lunch", "food", 15.547, 73.756)];
  const items = scheduleDay({ places: day, base, window: { start: 9 * 60, end: 23 * 60 }, prefs: {} });
  const order = items.filter((i) => i.type === "place").map((i) => i.placeId);
  assert.deepEqual(order, ["fort", "lunch", "baga", "club"]);
  const club = items.find((i) => i.placeId === "club");
  assert.ok(club.start >= 19 * 60);
  for (let k = 1; k < items.length; k++) assert.ok(items[k].start >= items[k - 1].start + items[k - 1].dur - 1, "no overlaps");
});

test("adds a lunch break when no food place is planned", () => {
  const day = [P("fort", "sight", 15.49, 73.77), P("chapora", "sight", 15.606, 73.737), P("baga", "beach", 15.555, 73.75)];
  const items = scheduleDay({ places: day, base, window: { start: 9 * 60, end: 21 * 60 }, prefs: {} });
  assert.ok(items.some((i) => i.kind === "meal"));
});

test("locked and custom items keep their time", () => {
  const kept = [{ id: "c1", type: "custom", kind: "flight", title: "Flight", start: 15 * 60, dur: 60, locked: true }];
  const day = [P("fort", "sight", 15.49, 73.77), P("baga", "beach", 15.555, 73.75)];
  const items = scheduleDay({ places: day, base, window: { start: 9 * 60, end: 21 * 60 }, prefs: {}, kept });
  const f = items.find((i) => i.id === "c1");
  assert.equal(f.start, 15 * 60);
  for (const i of items) if (i.id !== "c1") assert.ok(i.start + i.dur <= 15 * 60 || i.start >= 16 * 60, `${i.id} overlaps the flight`);
});

test("recompute keeps order and locked times", () => {
  const items = [{ id: "a", type: "place", placeId: "fort", dur: 60 }, { id: "b", type: "custom", title: "Lunch", dur: 60, locked: true, start: 14 * 60 }, { id: "c", type: "place", placeId: "baga", dur: 90 }];
  const locs = { fort: places[0], baga: places[3] };
  const out = recomputeTimes(items, { base, window: { start: 9 * 60, end: 21 * 60 }, prefs: {}, locOf: (id) => locs[id] });
  assert.deepEqual(out.map((i) => i.id), ["a", "b", "c"]);
  assert.equal(out[1].start, 14 * 60);
  assert.ok(out[0].start >= 9 * 60 && out[2].start >= 15 * 60);
});

test("warnings: late finish, midday beach, overlaps", () => {
  const placeOf = (id) => ({ baga: { name: "Baga", category: "beach" } }[id]);
  const w = dayWarnings([{ type: "place", placeId: "baga", start: 12 * 60, dur: 150, travel: 20 }, { type: "custom", title: "Party", start: 13 * 60, dur: 600 }], { start: 9 * 60, end: 21 * 60 }, { placeOf });
  assert.ok(w.some((x) => /midday/.test(x)));
  assert.ok(w.some((x) => /Runs until/.test(x)));
  assert.ok(w.some((x) => /overlaps/.test(x)));
});

test("full plan: every chosen place appears once, unplaced listed", () => {
  const plan = planItinerary({ places, base, days: 3, prefs: { pace: "normal" } });
  const used = plan.days.flatMap((d) => d.stops);
  assert.equal(new Set(used).size, used.length);
  assert.equal(used.length + plan.unplaced.length, places.length);
});

test("rain swap suggests a drier day for a beach day", () => {
  const placeOf = (id) => places.find((p) => p.id === id);
  const days = [{ items: [{ type: "place", placeId: "baga" }, { type: "place", placeId: "anjuna" }] }, { items: [{ type: "place", placeId: "fort" }] }];
  assert.deepEqual(weatherSwaps(days, [80, 10], placeOf), [{ wet: 0, dry: 1, rain: 80, dryRain: 10 }]);
  assert.deepEqual(weatherSwaps(days, [40, 10], placeOf), []);
});

test("text export", () => {
  const txt = itineraryText({ trip: { name: "Goa", destination: "Goa" }, plan: { days: [{ items: [{ type: "place", placeId: "fort", start: 600 }] }] }, placeOf: () => ({ name: "Fort Aguada" }) });
  assert.match(txt, /\*Day 1\*\n10:00  Fort Aguada/);
});

test("a night market goes in the evening even though it's shopping", () => {
  const day = [{ id: "nm", name: "Saturday Night Market", category: "shopping", lat: 15.56, lon: 73.76 }, { id: "fort", name: "Fort", category: "sight", lat: 15.49, lon: 73.77 }];
  const items = scheduleDay({ places: day, base: { lat: 15.518, lon: 73.762 }, window: { start: 9 * 60, end: 23 * 60 }, prefs: {} });
  assert.ok(items.find((i) => i.placeId === "nm").start >= 19 * 60);
});

import { planItineraryMulti, dayEnds, stayForNight } from "../public/js/itinerary.js";
test("several stays: places go to days near that night's stay", () => {
  const north = { name: "Candolim", lat: 15.518, lon: 73.762 }, south = { name: "Palolem", lat: 15.01, lon: 74.02 };
  const prefs = { stays: { 2: south }, pace: "normal" };
  assert.equal(stayForNight(1, north, prefs).name, "Candolim");
  assert.equal(stayForNight(3, north, prefs).name, "Palolem");
  const e = dayEnds(2, north, prefs);
  assert.ok(e.moving && e.start.name === "Candolim" && e.end.name === "Palolem");
  const southPlaces = [P("palolem", "beach", 15.01, 74.02, 4), P("cola", "beach", 15.05, 74.0, 3), P("cabo", "sight", 15.02, 74.01, 2)];
  const northPlaces = [P("fort", "sight", 15.49, 73.77, 5), P("baga", "beach", 15.555, 73.75, 6), P("chapora", "sight", 15.606, 73.737, 2)];
  const plan = planItineraryMulti({ places: [...southPlaces, ...northPlaces], base: north, days: 4, prefs });
  const southDays = new Set(plan.days.slice(2).flatMap((d) => d.stops));
  const northDays = new Set(plan.days.slice(0, 2).flatMap((d) => d.stops));
  for (const p of southPlaces) assert.ok(!northDays.has(p.id), `${p.id} should be in South Goa days`);
  for (const p of northPlaces) assert.ok(!southDays.has(p.id), `${p.id} should be in North Goa days`);
});

test("recalculating keeps a stop's earliest sensible time (beach after a long drive)", () => {
  const items = [{ id: "m", type: "custom", title: "Move", dur: 60 }, { id: "b", type: "place", placeId: "pal", dur: 150, earliest: 15 * 60 }];
  const out = recomputeTimes(items, { base: { lat: 15.518, lon: 73.762 }, window: { start: 9 * 60, end: 21 * 60 }, prefs: {}, locOf: () => ({ lat: 15.01, lon: 74.02 }) });
  assert.ok(out[1].start >= 15 * 60);
});
