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

import { splitByWeights, splitByPercent, itemizedSplit, convertSplit, pairwiseDebts, spendingStats, upiLink } from "../public/js/money.js";
const sum = (s) => s.reduce((a, x) => a + x.share, 0);

test("shares split: 2 shares for a couple", () => {
  const s = splitByWeights(10000, [{ name: "Couple", w: 2 }, { name: "Asha", w: 1 }, { name: "Kabir", w: 1 }]);
  assert.deepEqual(s, [{ name: "Couple", share: 5000 }, { name: "Asha", share: 2500 }, { name: "Kabir", share: 2500 }]);
  assert.equal(sum(splitByWeights(1000, [{ name: "A", w: 1 }, { name: "B", w: 1 }, { name: "C", w: 1 }])), 1000);
});

test("percent split must total 100", () => {
  assert.equal(splitByPercent(1000, [{ name: "A", w: 60 }, { name: "B", w: 30 }]), null);
  const s = splitByPercent(999, [{ name: "A", w: 50 }, { name: "B", w: 25 }, { name: "C", w: 25 }]);
  assert.equal(sum(s), 999);
});

test("itemized bill with tax shared by what you ordered", () => {
  const r = itemizedSplit([
    { name: "Prawn curry", amount: 60000, people: ["Asha"] },
    { name: "Fish thali", amount: 30000, people: ["Kabir"] },
    { name: "Drinks", amount: 30000, people: ["Asha", "Kabir", "Meera"] },
  ], 12000);
  const m = Object.fromEntries(r.split.map((x) => [x.name, x.share]));
  assert.equal(r.total, 132000);
  assert.equal(sum(r.split), 132000);
  assert.equal(m.Asha, 70000 + 7000);   // ordered 700, gets 70/120 of tax
  assert.equal(m.Kabir, 40000 + 4000);
  assert.equal(m.Meera, 10000 + 1000);
});

test("currency conversion keeps the split exact", () => {
  const r = convertSplit([{ name: "A", share: 3333 }, { name: "B", share: 3333 }, { name: "C", share: 3334 }], 83.17);
  assert.equal(r.total, Math.round(10000 * 83.17));
  assert.equal(sum(r.split), r.total);
});

test("direct debts net each pair", () => {
  const exps = [
    { paid_by: "Asha", amount: 1000, split: [{ name: "Rohan", share: 500 }, { name: "Asha", share: 500 }] },
    { paid_by: "Rohan", amount: 600, split: [{ name: "Asha", share: 300 }, { name: "Rohan", share: 300 }] },
  ];
  assert.deepEqual(pairwiseDebts(exps), [{ from: "Rohan", to: "Asha", amount: 200 }]);
});

test("spending stats skip payments", () => {
  const st = spendingStats([
    { kind: "expense", category: "food", amount: 1000, paid_by: "A", spent_on: "2027-01-02", split: [{ name: "A", share: 500 }, { name: "B", share: 500 }] },
    { kind: "payment", amount: 500, paid_by: "B", split: [{ name: "A", share: 500 }] },
  ]);
  assert.equal(st.total, 1000);
  assert.deepEqual(st.byCat, [["food", 1000]]);
  assert.deepEqual(st.byDay, [["2027-01-02", 1000]]);
});

test("upi link", () => {
  assert.equal(upiLink({ upi: "bad id", amount: 100 }), null);
  const l = upiLink({ upi: "asha@okaxis", name: "Asha K", amount: 123450, note: "Goa trip" });
  assert.match(l, /^upi:\/\/pay\?pa=asha%40okaxis&pn=Asha%20K&am=1234.50&cu=INR&tn=Goa%20trip$/);
});
