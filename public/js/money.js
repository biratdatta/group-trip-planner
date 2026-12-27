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
  const head = ["Date", "Description", "Category", "Type", `Amount (${currency})`, "Paid by", ...people.map((p) => `${p} share`)];
  const rows = expenses.map((e) => [
    e.spent_on || (e.created_at || "").slice(0, 10), e.description, EXPENSE_CATS[e.category] || "", e.kind === "payment" ? "Payment" : "Expense",
    (e.amount / 100).toFixed(2), e.paid_by, ...people.map((p) => ((e.split.find((s) => s.name === p)?.share || 0) / 100).toFixed(2)),
  ]);
  return [head, ...rows].map((r) => r.map(q).join(",")).join("\n");
}
