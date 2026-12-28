// The public gallery: trips whose organizers listed them. Each opens its view-only page, where it can be copied.
import "./report.js";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SCENES = ["#e8772e", "#2b8a9a", "#8e5bb5", "#2f9e5b", "#c9574a", "#4a6fd1", "#b8862b"];
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function ago(iso) {
  const d = (Date.now() - Date.parse(iso)) / 86400000;
  return d < 1 ? "today" : d < 2 ? "yesterday" : d < 30 ? `${Math.round(d)} days ago` : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function card(t) {
  const c = SCENES[hash(t.destination) % SCENES.length];
  const cover = t.og ? `<img src="/api/og/v/${esc(t.token)}.jpg?h=${esc(t.og)}" alt="" loading="lazy">` : `<span class="gl-art" style="background:${c}"><b>${esc(t.destination.split(",")[0])}</b></span>`;
  return `<li><a class="gl-card" href="/v/${esc(t.token)}">${cover}<span class="gl-txt"><b>${esc(t.name)}</b><small>${esc(t.destination)}</small>${t.blurb ? `<span class="gl-blurb">${esc(t.blurb)}</span>` : ""}
    <span class="gl-meta"><i>${t.days} day${t.days === 1 ? "" : "s"}</i><i>${t.places} place${t.places === 1 ? "" : "s"}</i>${t.planned ? "<i>Day plan</i>" : ""}<i class="gl-when">Shared ${esc(ago(t.listed_at))}</i></span></span></a></li>`;
}
async function load(q = "") {
  $("glBody").innerHTML = `<p class="hint vw-loading">Loading plans…</p>`;
  try {
    const r = await fetch(`/api/gallery${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (!r.ok) throw new Error();
    const { trips } = await r.json();
    $("glBody").innerHTML = trips.length
      ? `<ul class="gl-grid">${trips.map(card).join("")}</ul>`
      : `<div class="empty-state gl-empty"><b>${q ? `No shared plans for "${esc(q)}" yet` : "No plans shared yet"}</b>${q ? `<a href="/gallery">See all plans</a> or ` : ""}<a href="/">plan a trip with your friends</a> and share it here when it's done.</div>`;
  } catch {
    $("glBody").innerHTML = `<div class="empty-state gl-empty"><b>Couldn't load the gallery</b>Check your connection and refresh.</div>`;
  }
}
const q0 = new URLSearchParams(location.search).get("q") || "";
$("glQ").value = q0;
$("glForm").onsubmit = (e) => {
  e.preventDefault();
  const q = $("glQ").value.trim();
  history.replaceState(null, "", q ? `/gallery?q=${encodeURIComponent(q)}` : "/gallery");
  load(q);
};
fetch("/api/hit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p: "gallery" }), keepalive: true }).catch(() => {});
load(q0);
