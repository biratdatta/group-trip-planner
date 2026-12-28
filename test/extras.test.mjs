import { test } from "node:test";
import assert from "node:assert/strict";
import { morningNote } from "../src/extras.js";

const places = [{ id: "a", name: "Fort Aguada" }, { id: "b", name: "Baga Beach" }, { id: "c", name: "Thalassa" }, { id: "d", name: "Anjuna market" }];
const trip = (days) => ({ id: "goa123", name: "Goa 2026", plan_json: JSON.stringify({ days }) });
test("morning note lists today's plan", () => {
  const n = morningNote(trip([{ stops: ["a", "b"] }, { stops: ["a", "b", "c", "d"] }]), places, 1);
  assert.equal(n.title, "Day 2 of Goa 2026");
  assert.equal(n.body, "Today: Fort Aguada, Baga Beach, Thalassa and 1 more.");
  assert.equal(n.url, "/#goa123");
});
test("morning note on a day with nothing planned", () => {
  assert.match(morningNote(trip([{ stops: [] }]), places, 0).body, /No places planned/);
  assert.match(morningNote(trip([]), places, 3).body, /No places planned/);
});

import { rainText, isAdmin } from "../src/more.js";
test("weather heads-up wording", () => {
  assert.equal(rainText([], ["Baga Beach"]), "");
  assert.equal(rainText([14, 15, 16], ["Baga Beach"]), " 🌧 Rain likely 2 pm to 5 pm, so Baga Beach could get wet. Maybe swap for something indoors.");
  assert.equal(rainText([9, 10, 11, 12, 13, 14, 15, 16, 17], []), " 🌧 Rain likely most of the day.");
  assert.equal(rainText([11], ["A", "B", "C"]), " 🌧 Rain likely 11 am to 12 pm, so A and B could get wet. Maybe swap for something indoors.");
});
test("morning note mentions rain for outdoor stops only", () => {
  const ps = [{ id: "a", name: "Baga Beach", category: "beach" }, { id: "b", name: "Museum", category: "other" }];
  const t = { id: "x", name: "Goa", plan_json: JSON.stringify({ days: [{ stops: ["b", "a"] }] }) };
  assert.match(morningNote(t, ps, 0, [15, 16]).body, /^Today: Museum, Baga Beach\. 🌧 Rain likely 3 pm to 5 pm, so Baga Beach could get wet/);
  assert.equal(morningNote(t, ps, 0, []).body, "Today: Museum, Baga Beach.");
});
test("admin check uses the email list", () => {
  const env = { ADMIN_EMAILS: "birat.datta26@gmail.com, other@x.com" };
  assert.ok(isAdmin(env, { email: "Birat.Datta26@gmail.com" }));
  assert.ok(isAdmin(env, { email: "other@x.com" }));
  assert.ok(!isAdmin(env, { email: "someone@gmail.com" }));
  assert.ok(!isAdmin(env, null));
  assert.ok(!isAdmin({}, { email: "birat.datta26@gmail.com" }));
});
