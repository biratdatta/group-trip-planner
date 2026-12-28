import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMapsLink, isShortMapsLink, looksLikeMapsLink, parseOpeningHours, hoursCheck, weekdayOf, sunTimes, isSunsetSpot, emergencyFor, parseSplitwise, splitwiseCsv } from "../public/js/tools.js";

test("Google Maps links: place pages, search links, coordinates, short links", () => {
  const a = parseMapsLink("https://www.google.com/maps/place/Fort+Aguada/@15.4925,73.7736,17z/data=!3m1!4b1!4m6!3m5!1s0x3bbfc1!8m2!3d15.4927!4d73.7731!16s%2Fm");
  assert.deepEqual(a, { name: "Fort Aguada", lat: 15.4927, lon: 73.7731 });
  assert.deepEqual(parseMapsLink("https://www.google.com/maps/search/?api=1&query=Baga+Beach+Goa"), { name: "Baga Beach Goa", lat: null, lon: null });
  assert.deepEqual(parseMapsLink("https://maps.google.com/?q=15.5553,73.7517"), { name: null, lat: 15.5553, lon: 73.7517 });
  assert.equal(parseMapsLink("https://example.com/maps/place/x"), null);
  assert.ok(isShortMapsLink("https://maps.app.goo.gl/AbC123"));
  assert.ok(looksLikeMapsLink("https://www.google.co.in/maps/place/Chapora+Fort/@15.6,73.73,15z"));
  assert.ok(!looksLikeMapsLink("Baga beach"));
});
test("opening hours: common forms, later rules win, unusual ones give up", () => {
  const w = parseOpeningHours("Mo-Fr 09:00-17:30; Sa 10:00-14:00; Su off");
  assert.deepEqual(w[0], [[540, 1050]]); assert.deepEqual(w[5], [[600, 840]]); assert.deepEqual(w[6], []);
  assert.deepEqual(parseOpeningHours("Tu-Su 09:30-12:30,14:00-17:30; Mo off")[0], []);
  assert.deepEqual(parseOpeningHours("24/7")[3], [[0, 1440]]);
  assert.deepEqual(parseOpeningHours("18:00-02:00")[2], [[1080, 1560]]);
  assert.equal(parseOpeningHours("Mo-Fr 09:00-17:00; PH off"), null);
  assert.equal(parseOpeningHours("Apr-Oct: 09:00-18:00"), null);
  assert.equal(parseOpeningHours("sunrise-sunset"), null);
});
test("opening hours: what to warn about", () => {
  const w = parseOpeningHours("Tu-Su 09:30-17:30; Mo off");
  assert.deepEqual(hoursCheck(w, 0, 600, 90), { closed: true });
  assert.deepEqual(hoursCheck(w, 2, 480, 60), { opensAt: 570 });
  assert.deepEqual(hoursCheck(w, 2, 1000, 120), { closesAt: 1050 });
  assert.deepEqual(hoursCheck(w, 2, 1080, 60), { closedBy: 1050 });
  assert.deepEqual(hoursCheck(w, 2, 600, 90), { ok: true });
  assert.equal(weekdayOf("2027-01-18"), 0); // a Monday
});
test("sunset in Goa in mid-January is a little after 6 pm", () => {
  const t = sunTimes("2027-01-16", 15.5, 73.8, 330);
  assert.ok(t.sunset > 18 * 60 && t.sunset < 18 * 60 + 25, `sunset ${t.sunset}`);
  assert.ok(t.sunrise > 7 * 60 && t.sunrise < 7 * 60 + 20, `sunrise ${t.sunrise}`);
  assert.ok(isSunsetSpot({ name: "Dona Paula Viewpoint", category: "sight" }));
  assert.ok(isSunsetSpot({ name: "Baga Beach", category: "beach" }));
  assert.ok(!isSunsetSpot({ name: "Basilica of Bom Jesus", category: "sight" }));
});
test("emergency numbers come from the destination's country", () => {
  assert.equal(emergencyFor("Goa, India").numbers[0][1], "112");
  assert.equal(emergencyFor("Bangkok, Thailand").numbers.find((n) => n[0] === "Tourist police")[1], "1155");
  assert.equal(emergencyFor("Lisbon, Portugal").numbers[0][1], "112");
  assert.equal(emergencyFor("New York, USA").numbers[0][1], "911");
  const u = emergencyFor("Somewhere, Atlantis"); assert.equal(u.known, false); assert.equal(u.numbers[0][1], "112");
});
test("Splitwise: expenses, payments and odd lines", () => {
  const csv = `Date,Description,Category,Cost,Currency,Asha,Kabir,Meera
2027-01-15,Villa,Hotel,9000.00,INR,6000.00,-3000.00,-3000.00
2027-01-16,"Lunch, beach shack",Dining out,1500.00,INR,-500.00,1000.00,-500.00
2027-01-17,Settle up,Payment,3000.00,INR,-3000.00,3000.00,0.00
2027-01-17,Two payers,General,600.00,INR,200.00,200.00,-400.00
,Total balance,,,INR,2700.00,1200.00,-3900.00`;
  const r = parseSplitwise(csv);
  assert.deepEqual(r.people, ["Asha", "Kabir", "Meera"]);
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rows[0], { kind: "expense", description: "Villa", category: "stay", amount: 900000, currency: "INR", date: "2027-01-15", paidBy: "Asha", split: [{ name: "Asha", share: 300000 }, { name: "Kabir", share: 300000 }, { name: "Meera", share: 300000 }] });
  assert.equal(r.rows[1].description, "Lunch, beach shack"); assert.equal(r.rows[1].category, "food"); assert.equal(r.rows[1].paidBy, "Kabir");
  assert.deepEqual(r.rows[2], { kind: "payment", description: "Settle up", category: null, amount: 300000, currency: "INR", date: "2027-01-17", paidBy: "Kabir", split: [{ name: "Asha", share: 300000 }] });
  assert.equal(r.skipped.length, 1); assert.match(r.skipped[0].why, /more than one/);
  assert.match(parseSplitwise("a,b\n1,2").error, /Splitwise export/);
});
test("Splitwise layout export round-trips", () => {
  const ex = [{ kind: "expense", description: "Villa", category: "stay", amount: 900000, paid_by: "Asha", split: [{ name: "Asha", share: 300000 }, { name: "Kabir", share: 300000 }, { name: "Meera", share: 300000 }], spent_on: "2027-01-15" }];
  const csv = splitwiseCsv(ex, "INR", ["Asha", "Kabir", "Meera"]);
  const back = parseSplitwise(csv);
  assert.equal(back.rows.length, 1); assert.equal(back.rows[0].paidBy, "Asha"); assert.equal(back.rows[0].amount, 900000);
});
