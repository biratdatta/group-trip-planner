import { test } from "node:test";
import assert from "node:assert/strict";
import { splitEqual, balances, settleUp, toCents, myShare, expensesCsv } from "../public/js/money.js";

test("equal split adds up exactly", () => {
  const s = splitEqual(1000, ["A", "B", "C"]);
  assert.deepEqual(s.map((x) => x.share), [334, 333, 333]);
  assert.equal(s.reduce((a, x) => a + x.share, 0), 1000);
});

const ex = (paid_by, amount, names, kind = "expense") => ({ paid_by, amount, split: splitEqual(amount, names), kind });

test("balances: paid minus owed, totals zero", () => {
  const b = balances([ex("A", 3000, ["A", "B", "C"]), ex("B", 600, ["A", "B", "C"])]);
  assert.equal(b.get("A"), 1800);
  assert.equal(b.get("B"), 600 - 1000 - 200);
  assert.equal(b.get("C"), -1200);
  assert.equal([...b.values()].reduce((a, v) => a + v, 0), 0);
});

test("settle up uses few payments and clears everyone", () => {
  const exps = [ex("A", 9000, ["A", "B", "C"]), ex("B", 3000, ["A", "B", "C"]), ex("D", 2000, ["C", "D"])];
  const b = balances(exps);
  const pays = settleUp(b);
  assert.ok(pays.length <= 3);
  for (const p of pays) { b.set(p.from, b.get(p.from) + p.amount); b.set(p.to, b.get(p.to) - p.amount); }
  for (const v of b.values()) assert.equal(v, 0);
});

test("recording a settle-up payment zeroes the balance", () => {
  const exps = [ex("A", 2000, ["A", "B"])];
  const [p] = settleUp(balances(exps));
  assert.deepEqual(p, { from: "B", to: "A", amount: 1000 });
  exps.push({ kind: "payment", paid_by: "B", amount: 1000, split: [{ name: "A", share: 1000 }] });
  assert.deepEqual(settleUp(balances(exps)), []);
});

test("my share ignores payments", () => {
  const exps = [ex("A", 2000, ["A", "B"]), { kind: "payment", paid_by: "B", amount: 1000, split: [{ name: "A", share: 1000 }] }];
  assert.equal(myShare(exps, "A"), 1000);
  assert.equal(myShare(exps, "B"), 1000);
});

test("parsing amounts", () => {
  assert.equal(toCents("1,234.50"), 123450);
  assert.equal(toCents("1234,5"), 123450);
  assert.equal(toCents("₹ 899"), 89900);
  assert.equal(toCents("1.234.567"), 123456700);
  assert.equal(toCents("0"), null);
  assert.equal(toCents("abc"), null);
});

test("csv export", () => {
  const csv = expensesCsv([{ ...ex("A", 1000, ["A", "B"]), description: 'Dinner "Baga"', category: "food", spent_on: "2027-01-15" }], "INR");
  assert.match(csv, /"Dinner ""Baga"""/);
  assert.match(csv, /"10.00","A","5.00","5.00"/);
});

test("csv export defuses spreadsheet formulas", () => {
  const csv = expensesCsv([{ ...ex("A", 1000, ["A", "B"]), description: "=HYPERLINK(\"http://x\")", category: "food", spent_on: "2027-01-15" }], "INR");
  assert.match(csv, /"'=HYPERLINK/);
});
