// The view-only trip page: /v/<link>. Shows the plan and map; no names, money or votes per person.
import "./report.js";
import { placeArt } from "./art.js";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const COLORS = ["#e8772e", "#2f6fe4", "#8e44ad", "#2f9e5b", "#d4a017", "#e84393", "#00939c", "#6d4c41", "#5c6bc0", "#c0392b"];
const KIND = { beach: "Beach", food: "Food & drink", sight: "Sight", nature: "Nature", nightlife: "Nightlife", shopping: "Shopping", other: "Place" };
const token = location.pathname.split("/")[2] || "";

function dayLabel(start, i) {
  if (!start) return null;
  const [y, m, d] = start.split("-").map(Number);
  return new Date(y, m - 1, d + i).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
async function main() {
  fetch("/api/hit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p: "view" }), keepalive: true }).catch(() => {});
  let data;
  try {
    const r = await fetch(`/api/public/${encodeURIComponent(token)}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "This link isn't shared any more");
    data = await r.json();
  } catch (e) {
    $("vwBody").innerHTML = `<div class="empty-state vw-gone"><b>${esc(e.message)}</b>The organizer may have turned the link off. <a href="/">Plan your own trip with Roamies</a>.</div>`;
    return;
  }
  const { trip, places, plan } = data;
  document.title = `${trip.name} · Roamies`;
  const byId = new Map(places.map((p) => [p.id, p]));
  const allDays = (plan?.days || []).map((d) => d.stops.map((id) => byId.get(id)).filter(Boolean));
  // ?day=2: just that day (shared from the app as "Share Day 2 as a page")
  const only = parseInt(new URLSearchParams(location.search).get("day") || "", 10) - 1;
  const oneDay = Number.isInteger(only) && only >= 0 && only < allDays.length;
  const days = oneDay ? allDays.map((d, i) => (i === only ? d : null)) : allDays;
  const planned = new Set(allDays.flat().map((p) => p.id));
  const extra = oneDay ? [] : places.filter((p) => !planned.has(p.id)).sort((a, b) => b.yes - a.yes);
  const dates = trip.startDate ? `${dayLabel(trip.startDate, 0)} – ${dayLabel(trip.startDate, trip.days - 1)}` : `${trip.days} day${trip.days > 1 ? "s" : ""}`;
  const stop = (p, n, color) => `<li class="vw-stop"><span class="vw-num" style="background:${color}">${n}</span><div class="vw-art">${placeArt(p)}</div><div class="grow"><b>${esc(p.name)}</b><small>${esc(KIND[p.category] || "Place")}${p.address ? ` · ${esc(p.address)}` : ""}</small></div></li>`;
  $("vwBody").innerHTML = `
    <section class="vw-hero">
      <small>${oneDay ? `Day ${only + 1} of a trip plan made with Roamies` : "A trip plan made with Roamies"}</small>
      <h1>${oneDay ? `Day ${only + 1}: ${esc(trip.name)}` : esc(trip.name)}</h1>
      <p class="vw-meta">${esc(trip.destination)} · ${oneDay ? `${dayLabel(trip.startDate, only) ? esc(dayLabel(trip.startDate, only)) + " · " : ""}${allDays[only].length} stop${allDays[only].length === 1 ? "" : "s"}` : `${esc(dates)} · ${places.length} places`}</p>
      ${oneDay ? `<a class="link vw-all" href="${location.pathname}">See the whole trip</a>` : ""}
      <a class="btn orange big vw-cta" href="/#copy=${esc(token)}">Use this plan for my trip</a>
      <p class="hint vw-note">You get your own copy with the same places and days. Then invite your friends and change anything.</p>
    </section>
    <div id="vwMap" class="vw-map"></div>
    ${days.length ? days.map((d, i) => d === null ? "" : `<section class="vw-day"><h2 class="h1"><span class="vw-dot" style="background:${COLORS[i % COLORS.length]}"></span>Day ${i + 1}${dayLabel(trip.startDate, i) ? `<small>${esc(dayLabel(trip.startDate, i))}</small>` : ""}</h2>
      ${d.length ? `<ol class="vw-stops">${d.map((p, k) => stop(p, k + 1, COLORS[i % COLORS.length])).join("")}</ol>` : `<p class="hint">A free day.</p>`}</section>`).join("")
      : `<p class="hint">The day plan isn't made yet. Here are the places the group picked.</p>`}
    ${extra.length ? `<section class="vw-day"><h2 class="h1">${days.length ? "More places they liked" : "Places"}</h2><ol class="vw-stops plain">${extra.map((p) => `<li class="vw-stop"><div class="vw-art">${placeArt(p)}</div><div class="grow"><b>${esc(p.name)}</b><small>${esc(KIND[p.category] || "Place")}${p.yes ? ` · ${p.yes} yes vote${p.yes > 1 ? "s" : ""}` : ""}</small></div></li>`).join("")}</ol></section>` : ""}
    <section class="vw-foot"><h2 class="h2">Planning a trip with friends?</h2><p class="hint">Roamies lets everyone add places, vote, and get a plan for each day. Free.</p><a class="btn orange" href="/#copy=${esc(token)}">Use this plan</a><a class="btn ghost" href="/">Start from scratch</a><a class="link" href="/gallery">See more shared plans</a></section>`;
  if (window.L) {
    const m = L.map("vwMap", { zoomControl: true, scrollWheelZoom: false });
    m.removeControl(m.attributionControl);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(m);
    // OpenStreetMap's credit, shown when the (i) is tapped (all credits are on the privacy page)
    const Info = L.Control.extend({ options: { position: "bottomright" }, onAdd() {
      const d = L.DomUtil.create("div", "map-info");
      d.innerHTML = `<button type="button" class="map-info-btn" aria-label="Map credits" aria-expanded="false"><svg class="ti" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/></svg></button><span class="map-info-txt" hidden>&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span>`;
      L.DomEvent.disableClickPropagation(d);
      const b = d.querySelector("button"), t = d.querySelector("span");
      b.onclick = () => { t.hidden = !t.hidden; b.setAttribute("aria-expanded", String(!t.hidden)); d.classList.toggle("open", !t.hidden); };
      return d;
    } });
    new Info().addTo(m);
    const pts = [];
    const pin = (label, color) => L.divIcon({ className: "", html: `<div class="pin in" style="background:${color}"><span>${label}</span></div>`, iconSize: [32, 32], iconAnchor: [16, 32] });
    days.forEach((d, i) => { if (!d) return; const c = COLORS[i % COLORS.length]; d.forEach((p, k) => { L.marker([p.lat, p.lon], { icon: pin(String(k + 1), c), title: p.name }).addTo(m); pts.push([p.lat, p.lon]); }); if (d.length > 1) L.polyline(d.map((p) => [p.lat, p.lon]), { color: c, weight: 3, opacity: .7, dashArray: "6 6" }).addTo(m); });
    extra.forEach((p) => { L.marker([p.lat, p.lon], { icon: pin("", "#a1a6ab"), title: p.name }).addTo(m); pts.push([p.lat, p.lon]); });
    if (pts.length) m.fitBounds(pts, { padding: [30, 30], maxZoom: 14 }); else if (trip.center) m.setView(trip.center, 11); else m.setView([20, 0], 2);
  }
}
main();
