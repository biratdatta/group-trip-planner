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
