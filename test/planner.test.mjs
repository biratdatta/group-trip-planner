import test from "node:test";
import assert from "node:assert/strict";
import { planDays, orderDay, tally, haversineKm, matrixFromPoints } from "../public/js/planner.js";

const base = { lat: 15.518, lon: 73.762 };
// Two clear areas: north beaches and Old Goa / Panaji, plus a far south one.
const places = [
  { id: "a", lat: 15.5553, lon: 73.7517 }, { id: "b", lat: 15.544, lon: 73.755 }, { id: "c", lat: 15.606, lon: 73.7368 },
  { id: "d", lat: 15.5009, lon: 73.9116 }, { id: "e", lat: 15.5039, lon: 73.9126 }, { id: "f", lat: 15.496, lon: 73.833 },
  { id: "g", lat: 15.01, lon: 74.0233 }, { id: "h", lat: 15.279, lon: 73.922 },
];

test("every place lands in exactly one day and days stay balanced", () => {
  const days = planDays({ base, places, days: 3 });
  assert.equal(days.length, 3);
  const all = days.flatMap((d) => d.stops).sort();
  assert.deepEqual(all, places.map((p) => p.id).sort());
  const cap = Math.max(Math.ceil(places.length / 3) + 1, Math.ceil((places.length / 3) * 1.5));
  for (const d of days) assert.ok(d.stops.length <= cap && d.stops.length > 0);
});

test("nearby places share a day", () => {
  const days = planDays({ base, places, days: 3 });
  const dayOf = (id) => days.findIndex((d) => d.stops.includes(id));
  assert.equal(dayOf("d"), dayOf("e")); // Basilica and Se Cathedral are next door
  assert.equal(dayOf("a"), dayOf("b")); // Baga and Calangute
});

test("more days than places leaves free days, fewer places still works", () => {
  const days = planDays({ base, places: places.slice(0, 2), days: 4 });
  assert.equal(days.length, 4);
  assert.equal(days.flatMap((d) => d.stops).length, 2);
  assert.equal(planDays({ base: null, places: [], days: 2 }).length, 2);
});

test("works without a base (open path)", () => {
  const days = planDays({ base: null, places, days: 2 });
  assert.equal(days.flatMap((d) => d.stops).length, places.length);
});

test("2-opt ordering never makes a day longer than visiting in given order", () => {
  const pts = [base, ...places];
  const m = matrixFromPoints(pts);
  const cost = (i, j) => m[i][j];
  const stops = [1, 2, 3, 4, 5, 6, 7, 8];
  const loop = (r) => [0, ...r, 0].slice(1).reduce((s, x, i, arr) => s + cost([0, ...r, 0][i], x), 0);
  const ord = orderDay(stops, cost, true);
  assert.equal(ord.length, stops.length);
  assert.ok(loop(ord) <= loop(stops) + 1e-9);
});

test("tally decides in, out and undecided", () => {
  const votes = [
    { place_id: "x", voter: "A", value: 1 }, { place_id: "x", voter: "B", value: 1 }, { place_id: "x", voter: "C", value: -1 },
    { place_id: "y", voter: "A", value: -1 }, { place_id: "z", voter: "A", value: 1 }, { place_id: "z", voter: "B", value: -1 },
  ];
  assert.equal(tally("x", votes).status, "in");
  assert.equal(tally("y", votes).status, "out");
  assert.equal(tally("z", votes).status, "undecided");
  assert.equal(tally("none", votes).status, "undecided");
});

test("haversine is sane", () => {
  const km = haversineKm({ lat: 15.5553, lon: 73.7517 }, { lat: 15.01, lon: 74.0233 });
  assert.ok(km > 60 && km < 70, String(km));
});
