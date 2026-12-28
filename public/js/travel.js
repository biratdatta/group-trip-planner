// Your travel map: every place from your trips, with a few numbers. Needs you to be signed in.
import "./report.js";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const COLORS = ["#e8772e", "#2f6fe4", "#8e44ad", "#2f9e5b", "#d4a017", "#e84393", "#00939c", "#6d4c41", "#5c6bc0", "#c0392b"];
const country = (d) => { const p = String(d || "").split(",").map((x) => x.trim()).filter(Boolean); return p[p.length - 1] || null; };
function when(t) {
  if (!t.startDate) return `${t.days} day${t.days === 1 ? "" : "s"}`;
  const d = new Date(t.startDate + "T12:00:00");
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}
async function main() {
  let data;
  try {
    const r = await fetch("/api/me/travel");
    if (r.status === 401) { $("tvBody").innerHTML = `<div class="empty-state"><b>Sign in first</b><a href="/">Open Roamies</a>, sign in with Google, then come back here.</div>`; return; }
    if (!r.ok) throw new Error();
    data = await r.json();
  } catch { $("tvBody").innerHTML = `<div class="empty-state"><b>Couldn't load your trips</b>Check your connection and refresh.</div>`; return; }
  const trips = data.trips || [];
  if (!trips.length) { $("tvBody").innerHTML = `<div class="empty-state"><b>No trips yet</b><a href="/">Start a trip with your friends</a> and its places show up here.</div>`; return; }
  const places = trips.flatMap((t, i) => t.places.map((p) => ({ ...p, trip: t, color: COLORS[i % COLORS.length] })));
  const been = places.filter((p) => p.been).length;
  const countries = new Set(trips.map((t) => country(t.destination)).filter(Boolean));
  const km = trips.reduce((a, t) => a + (t.km || 0), 0);
  const tile = (n, label) => `<div class="tv-tile"><b>${n}</b><span>${label}</span></div>`;
  $("tvBody").innerHTML = `
    <div class="tv-tiles">${tile(trips.length, trips.length === 1 ? "trip" : "trips")}${tile(been || places.length, been ? (been === 1 ? "place you've been" : "places you've been") : "places planned")}${tile(countries.size, countries.size === 1 ? "country" : "countries")}${km ? tile(km.toLocaleString(), "km planned") : ""}</div>
    <div id="tvMap" class="tv-map" role="img" aria-label="Map of the places from your trips"></div>
    <h2 class="h2 tv-h">Your trips</h2>
    <ul class="tv-trips">${trips.map((t, i) => `<li><a href="/#${esc(t.id)}"><i style="background:${COLORS[i % COLORS.length]}"></i><span class="grow"><b>${esc(t.name)}</b><small>${esc(t.destination)} · ${esc(when(t))} · ${t.places.length} place${t.places.length === 1 ? "" : "s"}</small></span></a></li>`).join("")}</ul>`;
  if (!window.L) return;
  const m = L.map("tvMap", { zoomControl: true, scrollWheelZoom: false, worldCopyJump: true });
  m.removeControl(m.attributionControl);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18 }).addTo(m);
  const Info = L.Control.extend({ options: { position: "bottomright" }, onAdd() {
    const d = L.DomUtil.create("div", "map-info");
    d.innerHTML = `<button type="button" class="map-info-btn" aria-label="Map credits" aria-expanded="false"><svg class="ti" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/></svg></button><span class="map-info-txt" hidden>&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span>`;
    L.DomEvent.disableClickPropagation(d);
    const b = d.querySelector("button"), t = d.querySelector("span");
    b.onclick = () => { t.hidden = !t.hidden; b.setAttribute("aria-expanded", String(!t.hidden)); };
    return d;
  } });
  new Info().addTo(m);
  const pts = [];
  for (const p of places) {
    L.circleMarker([p.lat, p.lon], { radius: p.been ? 7 : 5, color: p.color, weight: 2, fillColor: p.color, fillOpacity: p.been ? 0.9 : 0.25 })
      .bindTooltip(`${esc(p.name)} · ${esc(p.trip.name)}`).addTo(m);
    pts.push([p.lat, p.lon]);
  }
  if (!pts.length) trips.forEach((t) => t.center && pts.push(t.center));
  if (pts.length) m.fitBounds(pts, { padding: [30, 30], maxZoom: 12 }); else m.setView([20, 0], 2);
}
main();
