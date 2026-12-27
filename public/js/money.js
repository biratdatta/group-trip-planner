// Splitting trip costs, like Splitwise. Pure functions, all amounts in cents
// (whole minor units), so totals always add up exactly.

export const EXPENSE_CATS = {
  food: "Food & drink", stay: "Stay", travel: "Travel", fun: "Activities", shopping: "Shopping", other: "Other",
};

// Split a total equally. Leftover cents go to the first people, one each.
export function splitEqual(total, names) {
  if (!names.length) return [];
  const base = Math.floor(total / names.length);
  let rem = total - base * names.length;
  return names.map((name) => ({ name, share: base + (rem-- > 0 ? 1 : 0) }));
}

// Net balance per person: what they paid minus what they owe. Positive = is owed money.
export function balances(expenses) {
  const b = new Map();
  const add = (k, v) => b.set(k, (b.get(k) || 0) + v);
  for (const e of expenses) {
    add(e.paid_by, e.amount);
    for (const s of e.split) add(s.name, -s.share);
  }
  for (const [k, v] of b) if (v === 0) b.set(k, 0);
  return b;
}

// Fewest payments to settle everyone: biggest debtor pays biggest creditor, repeat.
export function settleUp(bal) {
  const owe = [], owed = [];
  for (const [name, v] of bal) {
    if (v < 0) owe.push({ name, v: -v });
    else if (v > 0) owed.push({ name, v });
  }
  const byBig = (a, b) => b.v - a.v || a.name.localeCompare(b.name);
  const out = [];
  owe.sort(byBig); owed.sort(byBig);
  while (owe.length && owed.length) {
    const d = owe[0], c = owed[0];
    const amt = Math.min(d.v, c.v);
    out.push({ from: d.name, to: c.name, amount: amt });
    d.v -= amt; c.v -= amt;
    if (!d.v) owe.shift();
    if (!c.v) owed.shift();
    owe.sort(byBig); owed.sort(byBig);
  }
  return out;
}

// What one person spent on the trip (their shares of real expenses, not payments).
export function myShare(expenses, name) {
  return expenses.filter((e) => e.kind !== "payment")
    .reduce((s, e) => s + (e.split.find((x) => x.name === name)?.share || 0), 0);
}

// "1,234.50" or "1234,5" -> 123450. Returns null if it isn't a positive amount.
export function toCents(input) {
  let s = String(input ?? "").trim().replace(/[^\d.,]/g, "");
  if (!s) return null;
  const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  let whole = s, frac = "";
  if (lastSep >= 0 && s.length - lastSep - 1 <= 2) { whole = s.slice(0, lastSep); frac = s.slice(lastSep + 1); }
  whole = whole.replace(/[.,]/g, "");
  const cents = Number(whole || "0") * 100 + Number((frac + "00").slice(0, 2));
  return Number.isFinite(cents) && cents > 0 ? Math.round(cents) : null;
}

export function fmtMoney(cents, currency = "INR") {
  const v = cents / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
}

export function expensesCsv(expenses, currency) {
  // Quote every cell; text starting with = + - @ gets a leading ' so spreadsheets don't run it as a formula.
  const q = (x) => { let v = String(x ?? ""); if (/^[=+\-@\t\r]/.test(v) && isNaN(Number(v))) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const people = [...new Set(expenses.flatMap((e) => [e.paid_by, ...e.split.map((s) => s.name)]))].sort();
  const head = ["Date", "Description", "Category", "Type", `Amount (${currency})`, "Paid by", ...people.map((p) => `${p} share`), "Paid in", "Original amount", "Rate"];
  const rows = expenses.map((e) => [
    e.spent_on || (e.created_at || "").slice(0, 10), e.description, EXPENSE_CATS[e.category] || "", e.kind === "payment" ? "Payment" : "Expense",
    (e.amount / 100).toFixed(2), e.paid_by, ...people.map((p) => ((e.split.find((s) => s.name === p)?.share || 0) / 100).toFixed(2)),
    e.orig_currency || currency, e.orig_currency ? (e.orig_amount / 100).toFixed(2) : "", e.orig_currency ? e.fx_rate : "",
  ]);
  return [head, ...rows].map((r) => r.map(q).join(",")).join("\n");
}

// ---------------------------------------------------------------------------------------
// Pro features: weighted splits, itemized bills, currency conversion, direct debts, stats.

// Split `total` in proportion to weights. Largest-remainder rounding, so shares add up exactly.
export function splitByWeights(total, entries) {
  const ws = entries.filter((e) => e.w > 0);
  const sum = ws.reduce((a, e) => a + e.w, 0);
  if (!ws.length || sum <= 0) return [];
  const raw = ws.map((e) => ({ name: e.name, exact: (total * e.w) / sum }));
  const out = raw.map((r) => ({ name: r.name, share: Math.floor(r.exact), frac: r.exact - Math.floor(r.exact) }));
  let left = total - out.reduce((a, x) => a + x.share, 0);
  [...out].sort((a, b) => b.frac - a.frac || a.name.localeCompare(b.name)).slice(0, left).forEach((x) => x.share++);
  return out.map(({ name, share }) => ({ name, share }));
}

// Percentages must add to 100 (allowing tiny rounding); returns null if they don't.
export function splitByPercent(total, entries) {
  const sum = entries.reduce((a, e) => a + (e.w > 0 ? e.w : 0), 0);
  if (Math.abs(sum - 100) > 0.01) return null;
  return splitByWeights(total, entries);
}

// Itemized bill: each item is split equally between the people who had it; tax/tip/service
// (extra, in cents) is shared in proportion to what each person ordered.
export function itemizedSplit(items, extra = 0) {
  const per = new Map();
  for (const it of items) {
    if (!(it.amount > 0) || !it.people?.length) continue;
    for (const s of splitEqual(it.amount, it.people)) per.set(s.name, (per.get(s.name) || 0) + s.share);
  }
  const subtotal = [...per.values()].reduce((a, v) => a + v, 0);
  const extras = extra > 0 && subtotal > 0 ? splitByWeights(extra, [...per].map(([name, w]) => ({ name, w }))) : [];
  for (const x of extras) per.set(x.name, per.get(x.name) + x.share);
  return { total: subtotal + Math.max(0, extra), split: [...per].map(([name, share]) => ({ name, share })) };
}

// Convert a split made in another currency into the trip currency, keeping it exact.
export function convertSplit(split, rate) {
  const origTotal = split.reduce((a, x) => a + x.share, 0);
  const total = Math.round(origTotal * rate);
  return { total, split: splitByWeights(total, split.map((x) => ({ name: x.name, w: x.share }))) };
}

// Who owes whom directly, without simplifying: nets each pair of people.
export function pairwiseDebts(expenses) {
  const pair = new Map(); // "a|b" with a<b -> amount a owes b (negative = b owes a)
  const add = (debtor, creditor, amt) => {
    if (debtor === creditor || !amt) return;
    const [a, b] = debtor < creditor ? [debtor, creditor] : [creditor, debtor];
    const k = a + "\u0000" + b;
    pair.set(k, (pair.get(k) || 0) + (debtor === a ? amt : -amt));
  };
  for (const e of expenses) for (const s of e.split) add(s.name, e.paid_by, s.share);
  const out = [];
  for (const [k, v] of pair) {
    const [a, b] = k.split("\u0000");
    if (v > 0) out.push({ from: a, to: b, amount: v });
    else if (v < 0) out.push({ from: b, to: a, amount: -v });
  }
  return out.sort((x, y) => y.amount - x.amount);
}

// Spending totals for charts (payments between friends are not spending).
export function spendingStats(expenses) {
  const real = expenses.filter((e) => e.kind !== "payment");
  const byCat = new Map(), byPerson = new Map(), paid = new Map(), byDay = new Map();
  for (const e of real) {
    byCat.set(e.category || "other", (byCat.get(e.category || "other") || 0) + e.amount);
    paid.set(e.paid_by, (paid.get(e.paid_by) || 0) + e.amount);
    const d = e.spent_on || (e.created_at || "").slice(0, 10);
    byDay.set(d, (byDay.get(d) || 0) + e.amount);
    for (const s of e.split) byPerson.set(s.name, (byPerson.get(s.name) || 0) + s.share);
  }
  const sorted = (m) => [...m].sort((a, b) => b[1] - a[1]);
  return {
    total: real.reduce((a, e) => a + e.amount, 0),
    byCat: sorted(byCat), byPerson: sorted(byPerson), paid,
    byDay: [...byDay].sort((a, b) => a[0].localeCompare(b[0])),
  };
}

// UPI deep link (opens GPay / PhonePe / Paytm with the amount filled in). INR only.
export const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,63}$/;
export function upiLink({ upi, name, amount, note }) {
  if (!UPI_RE.test(upi || "")) return null;
  const p = new URLSearchParams({ pa: upi, pn: name || "", am: (amount / 100).toFixed(2), cu: "INR", tn: (note || "Roamies").slice(0, 50) });
  return `upi://pay?${p.toString().replace(/\+/g, "%20")}`;
}
