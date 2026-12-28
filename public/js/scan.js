// Scan a bill: reads the photo on this phone (nothing is uploaded) and pulls out the total,
// the shop's name, the date, the currency and a likely category. The reader (Tesseract.js,
// Apache 2.0) is served from /vendor/ocr and only loads the first time someone scans.

// ---- reading the text out of the picture ----------------------------------------------------
let workerP = null;
let progressCb = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    if (globalThis.Tesseract) return res();
    const s = document.createElement("script");
    s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error("Couldn't load the bill reader. Check your connection."));
    document.head.append(s);
  });
}
// A big photo is slow to read and no more accurate: shrink to 1800 px on the long side.
async function shrink(file, max = 1800) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d");
  g.filter = "grayscale(1) contrast(1.25)";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}
// onProgress(0..1, label)
export async function readBill(file, onProgress) {
  progressCb = onProgress || null;
  onProgress?.(0.02, "Getting the bill reader ready…");
  await loadScript("/vendor/ocr/tesseract.min.js");
  if (!workerP) {
    workerP = globalThis.Tesseract.createWorker("eng", 1, {
      workerPath: "/vendor/ocr/worker.min.js",
      corePath: "/vendor/ocr",
      langPath: "/vendor/ocr",
      workerBlobURL: false,
      logger: (m) => {
        if (!progressCb) return;
        if (m.status === "recognizing text") progressCb(0.35 + 0.65 * (m.progress || 0), "Reading the bill…");
        else progressCb(0.05 + 0.3 * (m.progress || 0), "Getting the bill reader ready…");
      },
    }).catch((e) => { workerP = null; throw e; });
  }
  const w = await workerP;
  const img = await shrink(file);
  const { data } = await w.recognize(img);
  progressCb = null;
  return { ...parseBill(data.text || ""), text: data.text || "" };
}

// ---- making sense of the text (no browser needed, so it's unit-tested) -----------------------
const NUM = /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)?\s*((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?)(?!\d)/gi;
const toNum = (s) => Number(String(s).replace(/,/g, ""));
// Higher = more likely to be what you paid
const TOTAL_WORDS = [
  [5, /grand\s*total|net\s*(?:amount|payable|total)|amount\s*payable|total\s*payable|to\s*pay|balance\s*due|amount\s*due|total\s*due|bill\s*amount|total\s*amount/i],
  [3, /\btotal\b/i],
  [1, /\bamount\b|\bamt\b/i],
];
const NOT_TOTAL = /sub\s*-?\s*total|total\s*(?:qty|quantity|items?|no\.?|savings?|discount|tax)|\b(?:items?|qty)\b.*\btotal|\b(?:c|s|i)?gst\b|\bvat\b|service\s*charge|discount|saving|round(?:ed)?\s*off|change\b|tender|cash\s*paid|tip\b/i;
const SKIP_NAME = /invoice|bill\b|receipt|gstin|\bgst\b|tel\b|phone|ph\b|mob|date|time|table|order|www|http|@|^\W*$|cashier|token|\bkot\b|fssai|address|road|street|\bno\.?\s*\d/i;

function numbersIn(line) {
  const out = [];
  for (const m of line.matchAll(NUM)) {
    const raw = m[1];
    // phone numbers, long codes and years aren't money
    if (/^\d{6,}$/.test(raw.replace(/,/g, "")) && !raw.includes(".") && !raw.includes(",")) continue;
    const v = toNum(raw);
    if (!Number.isFinite(v) || v <= 0 || v >= 10000000) continue;
    out.push({ v, raw, dec: raw.includes(".") });
  }
  return out;
}
function isDateish(line) { return /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b|\b\d{1,2}:\d{2}\b/.test(line); }

export function findTotal(lines) {
  let best = null;
  lines.forEach((line, i) => {
    if (NOT_TOTAL.test(line)) return;
    const hit = TOTAL_WORDS.find(([, re]) => re.test(line));
    if (!hit) return;
    let nums = numbersIn(line.replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ""));
    if (!nums.length && lines[i + 1] && !NOT_TOTAL.test(lines[i + 1])) nums = numbersIn(lines[i + 1]);
    if (!nums.length) return;
    const n = nums[nums.length - 1]; // the amount is at the end of the line
    const cand = { amount: n.v, line: line.trim(), score: hit[0] * 10 + (n.dec ? 2 : 0) + i / 1000 };
    // same strength: the later, bigger one wins (a total comes after the items)
    if (!best || cand.score > best.score || (Math.floor(cand.score / 10) === Math.floor(best.score / 10) && cand.amount > best.amount)) best = cand;
  });
  if (best) return { amount: best.amount, from: best.line, sure: best.score >= 30 };
  // No total line: the biggest amount with paise that isn't on a date line
  let big = null;
  for (const line of lines) {
    if (isDateish(line) || NOT_TOTAL.test(line)) continue;
    for (const n of numbersIn(line)) if (n.dec && (!big || n.v > big.amount)) big = { amount: n.v, from: line.trim() };
  }
  return big ? { ...big, sure: false } : null;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
export function findDate(text, today = new Date()) {
  const ok = (y, m, d) => {
    if (y < 100) y += 2000;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    if (Math.abs(dt - today) > 400 * 86400000) return null;
    return dt.toISOString().slice(0, 10);
  };
  let m = text.match(/\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/);
  if (m) { const r = ok(+m[1], +m[2], +m[3]); if (r) return r; }
  m = text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (m) { const r = ok(+m[3], +m[2], +m[1]) || ok(+m[3], +m[1], +m[2]); if (r) return r; } // day first (India), then US style
  m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s\-]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s,\-']*(\d{2,4})\b/i);
  if (m) { const r = ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1]); if (r) return r; }
  m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-]*(\d{1,2})(?:st|nd|rd|th)?[\s,\-']*(\d{2,4})\b/i);
  if (m) { const r = ok(+m[3], MONTHS[m[1].toLowerCase()], +m[2]); if (r) return r; }
  return null;
}

export function findShop(lines) {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.replace(/[|_*#=~]+/g, " ").replace(/\s+/g, " ").trim();
    const letters = (line.match(/[a-z]/gi) || []).length;
    if (letters < 3 || letters < line.length * 0.5 || SKIP_NAME.test(line)) continue;
    const name = line.slice(0, 60);
    // SHOUTED NAMES -> Title Case
    return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s&(\/-])([a-z])/g, (_, a, c) => a + c.toUpperCase()) : name;
  }
  return null;
}

const CATS = [
  ["stay", /hotel|resort|\binn\b|lodge|homestay|hostel|villa|stay|room\s*(?:rent|charges?|tariff)|check[\s-]*in/i],
  ["travel", /fuel|petrol|diesel|\bhp\b\s*pay|indian\s*oil|bharat\s*petroleum|taxi|\bcab\b|uber|\bola\b|rapido|railway|irctc|\bbus\b|airline|airport|toll|parking|scooter|bike\s*rent|car\s*rent/i],
  ["food", /restaurant|\bcafe\b|café|kitchen|dhaba|bar\b|\bpub\b|bakery|biryani|pizza|food|bistro|shack|dining|swiggy|zomato|tea|coffee|juice|sweets|\bkot\b|table\s*no|covers?\b|thali|paneer|chicken|beer/i],
  ["fun", /ticket|entry|admission|museum|\bpark\b|cruise|tour|adventure|water\s*sports|parasail|cinema|movie|show/i],
  ["shopping", /mart\b|store|supermarket|shop|mall|retail|garments|fashion|pharmacy|chemist|medical/i],
];
export function guessCategory(text) { return (CATS.find(([, re]) => re.test(text)) || [null])[0]; }
export function guessCurrency(text) {
  if (/₹|\brs\.?\s*\d|\binr\b|gstin|\bcgst\b|\bsgst\b/i.test(text)) return "INR";
  if (/€|\beur\b/i.test(text)) return "EUR";
  if (/£|\bgbp\b/i.test(text)) return "GBP";
  if (/\bsgd\b|s\$/i.test(text)) return "SGD";
  if (/\baed\b|dirham/i.test(text)) return "AED";
  if (/\bthb\b|baht|฿/i.test(text)) return "THB";
  if (/\$|\busd\b/i.test(text)) return "USD";
  return null;
}
export function parseBill(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const total = findTotal(lines);
  return {
    amount: total?.amount ?? null,
    from: total?.from ?? null,
    sure: !!total?.sure,
    shop: findShop(lines),
    date: findDate(text),
    category: guessCategory(text),
    currency: guessCurrency(text),
  };
}
