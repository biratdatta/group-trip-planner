// Small helpers with no browser parts (so they're unit-tested):
// Google Maps links, opening hours, sunset times, emergency numbers, Splitwise files.

// ---- Google Maps links -----------------------------------------------------------------------
// Short links (maps.app.goo.gl/…) need the server to follow them first; see /api/maplink.
export const isShortMapsLink = (s) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(s).trim());
export const looksLikeMapsLink = (s) => isShortMapsLink(s) || /^https?:\/\/(www\.)?google\.[a-z.]+\/maps|^https?:\/\/maps\.google\.[a-z.]+\//i.test(String(s).trim());
// -> { name, lat, lon } (any of them may be missing) or null
export function parseMapsLink(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/google\.|goo\.gl/i.test(u.hostname)) return null;
  const path = decodeURIComponent(u.pathname.replace(/\+/g, " "));
  const href = decodeURIComponent(u.href);
  const num = (x) => (x == null ? null : Number(x));
  const ok = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  let name = null, lat = null, lon = null;
  // The place's own position (!3d…!4d…) beats the map's centre (@lat,lon)
  const pin = href.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const at = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (pin && ok(num(pin[1]), num(pin[2]))) { lat = num(pin[1]); lon = num(pin[2]); }
  else if (at && ok(num(at[1]), num(at[2]))) { lat = num(at[1]); lon = num(at[2]); }
  const place = path.match(/\/maps\/(?:place|search)\/([^/@]+)/);
  if (place) name = place[1].trim();
  const q = u.searchParams.get("q") || u.searchParams.get("query") || u.searchParams.get("destination") || u.searchParams.get("ll");
  if (q) {
    const c = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (c && ok(num(c[1]), num(c[2]))) { if (lat == null) { lat = num(c[1]); lon = num(c[2]); } }
    else if (!name) name = q.trim();
  }
  if (name && /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(name)) { const [a, b] = name.split(",").map(Number); if (lat == null && ok(a, b)) { lat = a; lon = b; } name = null; }
  if (name) name = name.replace(/\s+/g, " ").slice(0, 120);
  return name || lat != null ? { name, lat, lon } : null;
}

// ---- Opening hours (OpenStreetMap's opening_hours) ------------------------------------------------
// Handles the common forms: "Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off", "24/7", "09:00-18:00",
// "Tu-Su 09:30-12:30,14:00-17:30". Anything fancier (months, holidays, sunrise) -> null, so we
// never warn on a guess. Returns 7 lists (Monday first) of [start, end] minutes; [] = closed.
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
export function parseOpeningHours(str) {
  const s = String(str || "").trim();
  if (!s) return null;
  if (/^24\/7$/.test(s)) return DAYS.map(() => [[0, 24 * 60]]);
  if (/\b(PH|SH|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|sunrise|sunset|dawn|dusk|week|easter|\|\|)\b|"|\[/i.test(s)) return null;
  const week = DAYS.map(() => null);
  for (const raw of s.split(";")) {
    const rule = raw.trim();
    if (!rule) continue;
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)(?:\s*,\s*(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)?\s*(.*)$/);
    if (!m) return null;
    let days = [0, 1, 2, 3, 4, 5, 6];
    if (m[1]) {
      days = [];
      for (const part of m[1].split(",")) {
        const [a, b] = part.trim().split("-").map((d) => DAYS.indexOf(d));
        if (a < 0 || (b != null && b < 0)) return null;
        if (b == null) days.push(a); else for (let i = a; ; i = (i + 1) % 7) { days.push(i); if (i === b) break; }
      }
    }
    const times = m[2].trim();
    let spans = [];
    if (/^(off|closed)$/i.test(times)) spans = [];
    else if (/^24\/7$/.test(times)) spans = [[0, 24 * 60]];
    else {
      for (const t of times.split(",")) {
        const tm = t.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/);
        if (!tm) return null;
        const a = +tm[1] * 60 + +tm[2]; let b = +tm[3] * 60 + +tm[4];
        if (b <= a) b += 24 * 60; // past midnight
        spans.push([a, b]);
      }
      if (!spans.length) return null;
    }
    for (const d of days) week[d] = spans; // a later rule replaces an earlier one for its days
  }
  return week.map((x) => x || []);
}
// What to warn about for a visit from `start` for `dur` minutes on a weekday (0 = Monday)
export function hoursCheck(week, weekday, start, dur) {
  if (!week) return null;
  const spans = week[weekday];
  if (!spans.length) return { closed: true };
  const end = start + (dur || 0);
  const inside = spans.find(([a, b]) => start >= a - 1 && start < b);
  if (!inside) {
    const next = spans.find(([a]) => a > start);
    return next ? { opensAt: next[0] } : { closedBy: spans[spans.length - 1][1] };
  }
  if (end > inside[1] + 5) return { closesAt: inside[1] };
  return { ok: true };
}
export const weekdayOf = (iso) => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7; // Monday = 0
export const DAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
export const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;

// ---- Sunset (NOAA's simple solar formula; good to a minute or two) -------------------------------
// date "YYYY-MM-DD", tzOffset in minutes east of UTC (India +330). -> { sunrise, sunset } in local minutes, or null near the poles.
export function sunTimes(date, lat, lon, tzOffset) {
  const d = new Date(date + "T12:00:00Z");
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const n = Math.floor((d - start) / 86400000);
  const g = (2 * Math.PI / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const rad = (x) => (x * Math.PI) / 180;
  const cosH = (Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl))) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosH < -1 || cosH > 1) return null;
  const ha = (Math.acos(cosH) * 180) / Math.PI;
  const noonUtc = 720 - 4 * lon - eqt;
  return { sunrise: Math.round(noonUtc - 4 * ha + tzOffset), sunset: Math.round(noonUtc + 4 * ha + tzOffset) };
}
// Places that are best at golden hour
export const isSunsetSpot = (p) => !!p && (p.category === "beach" || /\b(sunset|view ?point|lookout|cliff|point|hill ?top|ghats?)\b/i.test(p.name || ""));

// ---- Emergency numbers by country ---------------------------------------------------------------
// The main numbers travellers need. 112 also works from most mobile phones in many countries.
const EU = { label: "Europe (112 everywhere in the EU)", numbers: [["Emergency (police, ambulance, fire)", "112"]] };
export const EMERGENCY = {
  india: { numbers: [["All emergencies", "112"], ["Police", "100"], ["Ambulance", "108"], ["Fire", "101"], ["Women's helpline", "1091"], ["Tourist helpline", "1363"]] },
  "sri lanka": { numbers: [["Police", "119"], ["Ambulance (Suwa Seriya)", "1990"], ["Fire", "110"], ["Tourist police", "1912"]] },
  nepal: { numbers: [["Police", "100"], ["Ambulance", "102"], ["Fire", "101"], ["Tourist police", "1144"]] },
  bhutan: { numbers: [["Police", "113"], ["Ambulance", "112"], ["Fire", "110"]] },
  maldives: { numbers: [["Police", "119"], ["Ambulance", "102"], ["Fire", "118"]] },
  thailand: { numbers: [["Police", "191"], ["Ambulance", "1669"], ["Fire", "199"], ["Tourist police", "1155"]] },
  vietnam: { numbers: [["Police", "113"], ["Ambulance", "115"], ["Fire", "114"]] },
  indonesia: { numbers: [["All emergencies", "112"], ["Police", "110"], ["Ambulance", "118"], ["Fire", "113"]] },
  malaysia: { numbers: [["Police and ambulance", "999"], ["Fire", "994"], ["From a mobile", "112"]] },
  singapore: { numbers: [["Police", "999"], ["Ambulance and fire", "995"]] },
  "united arab emirates": { numbers: [["Police", "999"], ["Ambulance", "998"], ["Fire", "997"]] },
  japan: { numbers: [["Police", "110"], ["Ambulance and fire", "119"]] },
  "south korea": { numbers: [["Police", "112"], ["Ambulance and fire", "119"]] },
  china: { numbers: [["Police", "110"], ["Ambulance", "120"], ["Fire", "119"]] },
  australia: { numbers: [["All emergencies", "000"], ["From a mobile", "112"]] },
  "new zealand": { numbers: [["All emergencies", "111"]] },
  "united states": { numbers: [["All emergencies", "911"]] },
  canada: { numbers: [["All emergencies", "911"]] },
  "united kingdom": { numbers: [["All emergencies", "999"], ["Also works", "112"], ["Non-urgent medical (NHS)", "111"]] },
  switzerland: { numbers: [["All emergencies", "112"], ["Police", "117"], ["Ambulance", "144"], ["Fire", "118"]] },
  turkey: { numbers: [["All emergencies", "112"]] },
  egypt: { numbers: [["Police", "122"], ["Ambulance", "123"], ["Fire", "180"], ["Tourist police", "126"]] },
  "south africa": { numbers: [["Police", "10111"], ["Ambulance", "10177"], ["From a mobile", "112"]] },
  mexico: { numbers: [["All emergencies", "911"]] },
  brazil: { numbers: [["Police", "190"], ["Ambulance", "192"], ["Fire", "193"]] },
};
const EU_COUNTRIES = ["france", "germany", "italy", "spain", "portugal", "netherlands", "belgium", "austria", "greece", "ireland", "denmark", "sweden", "finland", "norway", "iceland", "poland", "czechia", "czech republic", "hungary", "croatia", "slovenia", "slovakia", "romania", "bulgaria", "luxembourg", "malta", "cyprus", "estonia", "latvia", "lithuania"];
const ALIASES = { usa: "united states", "united states of america": "united states", us: "united states", uk: "united kingdom", england: "united kingdom", scotland: "united kingdom", wales: "united kingdom", uae: "united arab emirates", dubai: "united arab emirates", "abu dhabi": "united arab emirates", korea: "south korea", "republic of korea": "south korea", bharat: "india", türkiye: "turkey", "viet nam": "vietnam" };
// "Goa, India" -> { country: "India", numbers: [...] }; unknown places fall back to 112 with a note.
export function emergencyFor(destination) {
  const parts = String(destination || "").split(",").map((x) => x.trim()).filter(Boolean);
  for (const raw of [...parts].reverse()) {
    const k = ALIASES[raw.toLowerCase()] || raw.toLowerCase();
    if (EMERGENCY[k]) return { country: raw, numbers: EMERGENCY[k].numbers, known: true };
    if (EU_COUNTRIES.includes(k)) return { country: raw, numbers: EU.numbers, known: true };
  }
  return { country: parts[parts.length - 1] || null, numbers: [["Emergency (works from most mobiles)", "112"]], known: false };
}

// ---- Splitwise files ---------------------------------------------------------------------------
// Splitwise's group export: Date, Description, Category, Cost, Currency, then one column per person
// with what that person is up (+) or down (-) on that line. The last line is "Total balance".
export function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  const s = String(text).replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}
const SW_CATS = [["food", /food|dining|restaurant|groceries|liquor|drink/i], ["stay", /hotel|lodging|rent|mortgage|household|home/i], ["travel", /transport|taxi|car|bus|train|plane|flight|gas|fuel|parking|bicycle/i],
  ["fun", /entertainment|movie|music|games|sports|tickets|activity/i], ["shopping", /shopping|clothing|gifts|electronics/i]];
const cents = (v) => Math.round(Number(String(v).replace(/[^0-9.\-]/g, "")) * 100);
// -> { people: [...names], rows: [{ kind, description, category, amount, currency, date, paidBy, split: [{name, share}] }], skipped: [{line, why}] }
export function parseSplitwise(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { error: "That file is empty." };
  const head = rows[0].map((h) => h.trim());
  const idx = (n) => head.findIndex((h) => h.toLowerCase() === n);
  const iDate = idx("date"), iDesc = idx("description"), iCat = idx("category"), iCost = idx("cost"), iCur = idx("currency");
  if (iDate < 0 || iDesc < 0 || iCost < 0 || iCur < 0) return { error: "This doesn't look like a Splitwise export. In Splitwise, open the group, then Settings, then Export as spreadsheet." };
  const first = Math.max(iDate, iDesc, iCat, iCost, iCur) + 1;
  const people = head.slice(first).filter(Boolean);
  const out = [], skipped = [];
  rows.slice(1).forEach((r, n) => {
    const desc = (r[iDesc] || "").trim();
    if (!desc || /^total balance$/i.test(desc)) return;
    const cost = cents(r[iCost]);
    const nets = people.map((p, k) => ({ name: p, net: cents(r[first + k] || 0) })).filter((x) => x.net);
    if (!cost || !nets.length) { skipped.push({ line: n + 2, why: "no amount" }); return; }
    const date = /^\d{4}-\d{2}-\d{2}/.test(r[iDate] || "") ? r[iDate].slice(0, 10) : null;
    const cur = (r[iCur] || "").trim().toUpperCase();
    const pos = nets.filter((x) => x.net > 0).sort((a, b) => b.net - a.net), neg = nets.filter((x) => x.net < 0);
    if (/^payment$/i.test((r[iCat] || "").trim())) {
      if (pos.length !== 1 || neg.length !== 1) { skipped.push({ line: n + 2, why: "payment between more than two people" }); return; }
      out.push({ kind: "payment", description: desc, category: null, amount: Math.abs(neg[0].net), currency: cur, date, paidBy: pos[0].name, split: [{ name: neg[0].name, share: Math.abs(neg[0].net) }] });
      return;
    }
    if (pos.length !== 1) { skipped.push({ line: n + 2, why: "paid by more than one person" }); return; }
    const payer = pos[0];
    const split = [{ name: payer.name, share: cost - payer.net }, ...neg.map((x) => ({ name: x.name, share: -x.net }))].filter((x) => x.share > 0);
    const sum = split.reduce((a, x) => a + x.share, 0);
    if (Math.abs(sum - cost) > people.length) { skipped.push({ line: n + 2, why: "amounts don't add up" }); return; }
    if (sum !== cost) split[0].share += cost - sum; // rounding: the payer takes the odd paisa
    const cat = (r[iCat] || "").trim();
    out.push({ kind: "expense", description: desc.slice(0, 120), category: (SW_CATS.find(([, re]) => re.test(cat)) || ["other"])[0], amount: cost, currency: cur, date, paidBy: payer.name, split });
  });
  return { people, rows: out, skipped };
}
// Our expenses in Splitwise's layout (so the group can see the same numbers there or in a spreadsheet)
export function splitwiseCsv(expenses, currency, people) {
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const money = (c) => (c / 100).toFixed(2);
  const lines = [["Date", "Description", "Category", "Cost", "Currency", ...people].map(esc).join(",")];
  const total = Object.fromEntries(people.map((p) => [p, 0]));
  for (const e of [...expenses].sort((a, b) => (a.spent_on || a.created_at || "").localeCompare(b.spent_on || b.created_at || ""))) {
    const net = Object.fromEntries(people.map((p) => [p, 0]));
    net[e.paid_by] = (net[e.paid_by] || 0) + e.amount;
    for (const s of e.split) net[s.name] = (net[s.name] || 0) - s.share;
    people.forEach((p) => (total[p] += net[p] || 0));
    lines.push([e.spent_on || (e.created_at || "").slice(0, 10), e.description, e.kind === "payment" ? "Payment" : ({ food: "Food and drink", stay: "Lodging", travel: "Transportation", fun: "Entertainment", shopping: "Shopping" }[e.category] || "General"), money(e.amount), currency, ...people.map((p) => money(net[p] || 0))].map(esc).join(","));
  }
  lines.push(["", "Total balance", "", "", currency, ...people.map((p) => money(total[p]))].map(esc).join(","));
  return lines.join("\n");
}
