// Trip Wrapped: story-sized recap slides (1080 x 1920) drawn on the phone, saved or shared as pictures.
// app.js gathers the numbers; this file only draws.
const W = 1080, H = 1920;
const FONT = "Inter, system-ui, -apple-system, Segoe UI, sans-serif";
const INK = "#16191d", CREAM = "#fff8f1", ORANGE = "#e8772e";

function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function font(g, size, weight = 700) { g.font = `${weight} ${size}px ${FONT}`; }
// Wraps text into lines that fit `max` px; shrinks the font until it fits in `maxLines`.
function fit(g, text, max, size, maxLines = 3, weight = 800, min = 40) {
  for (let s = size; s >= min; s -= 4) {
    font(g, s, weight);
    const words = String(text).split(/\s+/), lines = [];
    let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (g.measureText(t).width <= max || !cur) cur = t; else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines && lines.every((l) => g.measureText(l).width <= max)) return { lines, size: s };
  }
  font(g, min, weight);
  return { lines: [String(text).slice(0, 40)], size: min };
}
function textLines(g, { lines, size }, x, y, lh = 1.08) { lines.forEach((l, i) => g.fillText(l, x, y + i * size * lh)); return y + lines.length * size * lh; }
function star(g, cx, cy, r, fill) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r * 0.45 : r; g.lineTo(cx + rad * Math.cos(a), cy + rad * Math.sin(a)); }
  g.closePath(); g.fillStyle = fill; g.fill();
}
function stars(g, x, y, value, r = 26, on = ORANGE, off = "rgba(0,0,0,.12)") {
  for (let i = 0; i < 5; i++) star(g, x + r + i * r * 2.3, y, r, value >= i + 0.75 ? on : value >= i + 0.25 ? on + "88" : off);
}
// Little hand-drawn-feeling dashes around the edge, different per slide
function confetti(g, seed, colors) {
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W, y = rnd() < 0.5 ? 40 + rnd() * 140 : H - 320 + rnd() * 130; // clear of the heading and the footer
    g.save(); g.translate(x, y); g.rotate(rnd() * Math.PI); g.fillStyle = colors[i % colors.length]; g.globalAlpha = 0.85;
    if (i % 3) rr(g, -16, -5, 32, 10, 5); else { g.beginPath(); g.arc(0, 0, 8, 0, 7); }
    g.fill(); g.restore();
  }
}
function footer(g, label, url, dark) {
  font(g, 34, 700); g.fillStyle = dark ? "rgba(255,255,255,.75)" : "rgba(22,25,29,.6)";
  g.textAlign = "left"; g.fillText(label, 90, H - 110);
  g.textAlign = "right"; g.fillText(url, W - 90, H - 110); g.textAlign = "left";
}
function header(g, kicker, dark) {
  font(g, 40, 700); g.fillStyle = dark ? "rgba(255,255,255,.8)" : "rgba(22,25,29,.65)";
  g.fillText(kicker, 90, 250);
}
function canvas() { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; }

function cover(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = ORANGE; g.fillRect(0, 0, W, H);
  // sun and sea
  g.fillStyle = "#ffd39a"; g.beginPath(); g.arc(W - 220, 470, 170, 0, 7); g.fill();
  g.fillStyle = "#f39a55"; g.fillRect(0, 1260, W, H - 1260);
  g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 8; g.lineCap = "round";
  for (let i = 0; i < 5; i++) { g.beginPath(); const y = 1330 + i * 70; for (let x = -40; x <= W + 40; x += 20) g.lineTo(x, y + Math.sin(x / 70 + i) * 12); g.stroke(); }
  font(g, 46, 700); g.fillStyle = "rgba(255,255,255,.85)"; g.fillText("Your trip, wrapped", 90, 250);
  g.fillStyle = "#fff";
  const t = fit(g, d.trip.name, W - 180, 150, 3, 800, 70);
  let y = textLines(g, t, 90, 760);
  font(g, 54, 600); g.fillStyle = "rgba(255,255,255,.92)"; g.fillText(d.trip.destination, 90, y + 30);
  if (d.trip.dates) { font(g, 44, 500); g.fillText(d.trip.dates, 90, y + 100); }
  // crew
  const crew = d.crew.slice(0, 8), r = 62, step = crew.length > 1 ? Math.min(r * 2.25, (W - 180 - 2 * r) / (crew.length - 1)) : 0;
  crew.forEach((m, i) => {
    const x = 90 + r + i * step, cy = 1540;
    g.fillStyle = "#fff"; g.beginPath(); g.arc(x, cy, r + 7, 0, 7); g.fill();
    g.fillStyle = m.color; g.beginPath(); g.arc(x, cy, r, 0, 7); g.fill();
    font(g, 56, 800); g.fillStyle = "#fff"; g.textAlign = "center"; g.fillText((m.name || "?")[0].toUpperCase(), x, cy + 20); g.textAlign = "left";
  });
  font(g, 40, 600); g.fillStyle = "#fff";
  g.fillText(d.crew.length > 8 ? `and ${d.crew.length - 8} more` : `${d.crew.length} ${d.crew.length === 1 ? "traveller" : "friends"}`, 90, 1680);
  footer(g, "Roamies", d.url, true);
  return c;
}

function numbers(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = CREAM; g.fillRect(0, 0, W, H);
  confetti(g, 7, [ORANGE, "#2b8a9a", "#8e5bb5", "#f9c74f"]);
  header(g, "By the numbers", false);
  const rows = d.numbers.slice(0, 5);
  let y = 470;
  rows.forEach((n, i) => {
    g.fillStyle = [ORANGE, "#2b8a9a", "#8e5bb5", "#2f9e5b", "#c9574a"][i % 5];
    font(g, 190, 800); g.fillText(n.value, 90, y);
    const vw = g.measureText(n.value).width;
    font(g, 52, 600); g.fillStyle = INK;
    const lab = fit(g, n.label, W - 180 - vw - 40, 52, 2, 600, 36);
    textLines(g, lab, 90 + vw + 36, y - 70 - (lab.lines.length - 1) * lab.size * 0.5, 1.1);
    y += 260;
  });
  footer(g, d.trip.name, d.url, false);
  return c;
}

function route(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = "#1d2b33"; g.fillRect(0, 0, W, H);
  header(g, "Where you went", true);
  const all = d.route.flatMap((r) => r.pts).concat(d.stops.map((s) => [s.lat, s.lon]));
  if (all.length) {
    const lat0 = all.reduce((a, p) => a + p[0], 0) / all.length, k = Math.cos((lat0 * Math.PI) / 180);
    const xs = all.map((p) => p[1] * k), ys = all.map((p) => -p[0]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const box = { x: 110, y: 360, w: W - 220, h: 1060 };
    const sc = Math.min(box.w / Math.max(maxX - minX, 1e-4), box.h / Math.max(maxY - minY, 1e-4));
    const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
    const P = (lat, lon) => [ox + (lon * k - minX) * sc, oy + (-lat - minY) * sc];
    // faint grid
    g.strokeStyle = "rgba(255,255,255,.06)"; g.lineWidth = 2;
    for (let x = 0; x < W; x += 90) { g.beginPath(); g.moveTo(x, 330); g.lineTo(x, 1450); g.stroke(); }
    for (let y = 330; y < 1450; y += 90) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.lineCap = "round"; g.lineJoin = "round";
    for (const r of d.route) {
      if (r.pts.length < 2) continue;
      g.strokeStyle = r.color; g.lineWidth = 12; g.globalAlpha = 0.95;
      g.beginPath(); r.pts.forEach(([la, lo], i) => { const [x, y] = P(la, lo); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    }
    g.globalAlpha = 1;
    for (const s of d.stops) {
      const [x, y] = P(s.lat, s.lon);
      g.fillStyle = "#1d2b33"; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill();
      g.fillStyle = s.color || "#fff"; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill();
    }
    if (d.base) { const [x, y] = P(d.base.lat, d.base.lon); g.fillStyle = "#fff"; rr(g, x - 22, y - 22, 44, 44, 12); g.fill(); g.fillStyle = "#1d2b33"; font(g, 30, 800); g.textAlign = "center"; g.fillText("H", x, y + 11); g.textAlign = "left"; }
  }
  font(g, 110, 800); g.fillStyle = "#fff"; g.fillText(d.routeTitle, 90, 1590);
  font(g, 46, 500); g.fillStyle = "rgba(255,255,255,.8)"; g.fillText(d.routeSub, 90, 1665);
  footer(g, d.trip.name, d.url, true);
  return c;
}

function favourite(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = "#f6e7ff"; g.fillRect(0, 0, W, H);
  confetti(g, 21, ["#8e5bb5", ORANGE, "#f9c74f", "#e84393"]);
  header(g, "The group's favourite", false);
  const f = d.loved;
  g.fillStyle = "#8e5bb5"; font(g, 120, 800);
  star(g, 150, 470, 70, "#f9c74f");
  g.fillStyle = INK;
  const t = fit(g, f.name, W - 180, 128, 3, 800, 64);
  let y = textLines(g, t, 90, 720);
  font(g, 50, 600); g.fillStyle = "#5b3b78";
  const bits = [f.yes ? `${f.yes} yes vote${f.yes === 1 ? "" : "s"}` : null, f.rating ? `${f.rating.toFixed(1)} stars` : null].filter(Boolean).join(" · ");
  if (bits) { g.fillText(bits, 90, y + 40); y += 60; }
  if (f.rating) { stars(g, 90, y + 70, f.rating, 34, "#8e5bb5"); y += 130; }
  if (d.topRated.length) {
    y = Math.max(y + 80, 1180);
    font(g, 44, 700); g.fillStyle = "rgba(22,25,29,.6)"; g.fillText("Best rated", 90, y); y += 40;
    for (const r of d.topRated.slice(0, 3)) {
      g.fillStyle = "#fff"; rr(g, 90, y, W - 180, 120, 34); g.fill();
      g.fillStyle = INK; const nm = fit(g, r.name, W - 180 - 320, 46, 1, 700, 30); textLines(g, nm, 130, y + 76);
      font(g, 44, 800); g.fillStyle = "#8e5bb5"; g.textAlign = "right"; g.fillText(`★ ${r.rating.toFixed(1)}`, W - 130, y + 76); g.textAlign = "left";
      y += 140;
    }
  }
  footer(g, d.trip.name, d.url, false);
  return c;
}

function money(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = "#e7f6ee"; g.fillRect(0, 0, W, H);
  confetti(g, 33, ["#2f9e5b", ORANGE, "#2b8a9a", "#f9c74f"]);
  header(g, "The money", false);
  const m = d.money;
  font(g, 60, 600); g.fillStyle = "#1f6b42"; g.fillText("Together you spent", 90, 470);
  g.fillStyle = INK; const tot = fit(g, m.total, W - 180, 190, 1, 800, 90); textLines(g, tot, 90, 650);
  font(g, 52, 600); g.fillStyle = "#1f6b42"; g.fillText(`About ${m.perPerson} each`, 90, 750);
  // category bar
  let x = 90; const bw = W - 180, colors = ["#2f9e5b", ORANGE, "#2b8a9a", "#8e5bb5", "#d4a017", "#c9574a"];
  m.cats.forEach((ct, i) => { const w = Math.max(8, bw * ct.share - 6); g.fillStyle = colors[i % colors.length]; rr(g, x, 830, w, 70, 20); g.fill(); x += w + 6; });
  font(g, 38, 600); let ly = 970;
  m.cats.slice(0, 4).forEach((ct, i) => { g.fillStyle = colors[i % colors.length]; rr(g, 90, ly - 30, 34, 34, 10); g.fill(); g.fillStyle = INK; g.fillText(`${ct.label} · ${Math.round(ct.share * 100)}%`, 145, ly); ly += 60; });
  let y = 1290;
  for (const card of [m.topPayer && { k: "Paid the most", v: m.topPayer.name, s: m.topPayer.amount }, m.biggest && { k: "Biggest spend", v: m.biggest.desc, s: m.biggest.amount }].filter(Boolean)) {
    g.fillStyle = "#fff"; rr(g, 90, y, W - 180, 170, 40); g.fill();
    font(g, 36, 600); g.fillStyle = "rgba(22,25,29,.6)"; g.fillText(card.k, 130, y + 60);
    g.fillStyle = INK; const v = fit(g, card.v, W - 180 - 360, 52, 1, 800, 32); textLines(g, v, 130, y + 128);
    font(g, 52, 800); g.fillStyle = "#1f6b42"; g.textAlign = "right"; g.fillText(card.s, W - 130, y + 128); g.textAlign = "left";
    y += 200;
  }
  footer(g, d.trip.name, d.url, false);
  return c;
}

function awards(d, list = d.awards, title = "The crew awards") {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = "#fff3d6"; g.fillRect(0, 0, W, H);
  confetti(g, 45, ["#d4a017", ORANGE, "#c9574a", "#2b8a9a"]);
  header(g, title, false);
  let y = 360;
  for (const a of list.slice(0, 5)) {
    g.fillStyle = "#fff"; rr(g, 90, y, W - 180, 230, 46); g.fill();
    g.fillStyle = a.color; g.beginPath(); g.arc(200, y + 115, 66, 0, 7); g.fill();
    font(g, 60, 800); g.fillStyle = "#fff"; g.textAlign = "center"; g.fillText((a.name || "?")[0].toUpperCase(), 200, y + 136); g.textAlign = "left";
    font(g, 38, 600); g.fillStyle = "rgba(22,25,29,.6)"; g.fillText(a.title, 300, y + 85);
    g.fillStyle = INK; const nm = fit(g, a.name, W - 180 - 260, 64, 1, 800, 36); textLines(g, nm, 300, y + 155);
    font(g, 34, 500); g.fillStyle = "rgba(22,25,29,.6)"; g.fillText(a.detail, 300, y + 205);
    y += 262;
  }
  footer(g, d.trip.name, d.url, false);
  return c;
}

function end(d) {
  const c = canvas(), g = c.getContext("2d");
  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  confetti(g, 57, [ORANGE, "#f9c74f", "#2b8a9a", "#8e5bb5", "#2f9e5b"]);
  g.fillStyle = "#fff";
  const t = fit(g, d.endLine, W - 180, 120, 3, 800, 60);
  textLines(g, t, 90, 760);
  font(g, 50, 500); g.fillStyle = "rgba(255,255,255,.8)";
  g.fillText("Plan the next one together.", 90, 1120);
  // brand chip
  g.fillStyle = ORANGE; rr(g, 90, 1300, 620, 140, 70); g.fill();
  font(g, 66, 800); g.fillStyle = "#fff"; g.fillText("Roamies", 150, 1393);
  font(g, 44, 600); g.fillStyle = "rgba(255,255,255,.85)"; g.fillText(d.url, 90, 1560);
  return c;
}

export function drawWrapped(d) {
  const slides = [cover(d), numbers(d)];
  if (d.route.some((r) => r.pts.length > 1) || d.stops.length > 1) slides.push(route(d));
  if (d.loved) slides.push(favourite(d));
  if (d.money) slides.push(money(d));
  if (d.awards.length) slides.push(awards(d));
  if (d.voted?.length) slides.push(awards(d, d.voted, "Voted by the crew"));
  slides.push(end(d));
  return slides;
}
