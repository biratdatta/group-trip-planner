// The picture chat apps show when a Roamies link is shared (1200 x 630).
import { placeArt } from "./art.js";

const AV = ["#e8772e", "#2b8a9a", "#8e5bb5", "#2f9e5b", "#c9574a", "#4a6fd1", "#b8862b"];
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 3);
const svgImage = (svg) => new Promise((res) => {
  const img = new Image();
  img.onload = () => res(img); img.onerror = () => res(null);
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.includes("xmlns=") ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
});
function wrap(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/); const lines = []; let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; let l = lines[maxLines - 1]; while (g.measureText(l + "…").width > maxW && l.length) l = l.slice(0, -1); lines[maxLines - 1] = l + "…"; }
  return lines;
}
// opts: { pill, title, line, people: [names], peopleText, category, seed, footer }
export async function drawOgCard(opts) {
  const W = 1200, H = 630, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (w, s) => `${w} ${s}px Outfit, system-ui, -apple-system, sans-serif`;
  try { await document.fonts?.load(font(800, 80)); await document.fonts?.load(font(500, 30)); } catch {}
  // sky to sand
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#dcedf5"); bg.addColorStop(1, "#f7ead0");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // the scene, in a big round frame on the right
  const art = await svgImage(placeArt({ id: opts.seed || "roamies", name: opts.sceneName || "", category: opts.category || "beach" }));
  g.save(); g.beginPath(); g.arc(895, 330, 290, 0, Math.PI * 2); g.closePath();
  g.shadowColor = "rgba(31,74,90,.22)"; g.shadowBlur = 50; g.shadowOffsetY = 18; g.fillStyle = "#fff"; g.fill(); g.restore();
  g.save(); g.beginPath(); g.arc(895, 330, 276, 0, Math.PI * 2); g.clip();
  const sky = g.createLinearGradient(0, 54, 0, 606); sky.addColorStop(0, "#bfe3f2"); sky.addColorStop(.62, "#dff1f7"); sky.addColorStop(.63, "#7fbf5a"); sky.addColorStop(1, "#5e9e3f");
  g.fillStyle = sky; g.fillRect(615, 50, 560, 560);
  if (art) { const s = 900, h = s * (art.height / art.width || 1); g.drawImage(art, 895 - s / 2, 330 - h / 2 + 40, s, h); }
  g.restore();
  // brand
  const logo = await fetch("/logo.svg").then((r) => r.text()).then(svgImage).catch(() => null);
  if (logo) g.drawImage(logo, 70, 58, 54, 54);
  g.fillStyle = "#16191d"; g.font = font(800, 36); g.fillText("Roamies", logo ? 136 : 70, 98);
  // pill
  let y = 178;
  if (opts.pill) {
    g.font = font(700, 26); const pw = g.measureText(opts.pill).width + 44;
    g.fillStyle = "#e8772e"; g.beginPath(); g.roundRect(70, y - 34, pw, 48, 24); g.fill();
    g.fillStyle = "#fff"; g.fillText(opts.pill, 92, y - 1); y += 50;
  }
  // title
  g.fillStyle = "#16191d"; g.font = font(800, 76);
  let lines = wrap(g, opts.title, 520, 2);
  if (lines.length > 1 || g.measureText(lines[0]).width > 520) { g.font = font(800, 64); lines = wrap(g, opts.title, 520, 2); }
  const lh = parseInt(g.font.match(/(\d+)px/)[1], 10) * 1.08;
  for (const l of lines) { y += lh; g.fillText(l, 70, y); }
  // line under it
  if (opts.line) { g.font = font(500, 32); g.fillStyle = "#4b5157"; y += 54; for (const l of wrap(g, opts.line, 510, 2)) { g.fillText(l, 70, y); y += 42; } }
  // people
  const ppl = (opts.people || []).slice(0, 5);
  const by = 540;
  if (ppl.length) {
    ppl.forEach((n, i) => {
      const x = 70 + 30 + i * 44;
      g.beginPath(); g.arc(x, by, 30, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
      g.beginPath(); g.arc(x, by, 26, 0, Math.PI * 2); g.fillStyle = AV[hash(n) % AV.length]; g.fill();
      g.fillStyle = "#fff"; g.font = font(700, 22); g.textAlign = "center";
      g.fillText(String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase(), x, by + 8); g.textAlign = "left";
    });
  }
  if (opts.peopleText) { g.fillStyle = "#16191d"; g.font = font(600, 28); g.fillText(opts.peopleText, ppl.length ? 70 + 60 + (ppl.length - 1) * 44 + 20 : 70, by + 10); }
  if (opts.footer) { g.fillStyle = "#4b5157"; g.font = font(500, 24); g.fillText(opts.footer, 70, 600); }
  return c;
}
