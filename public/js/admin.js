// Admin page: only works for emails in ADMIN_EMAILS (the server checks; everyone else gets "not found").
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
const fmtWhen = (iso) => iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
function ago(iso) {
  if (!iso) return "";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} days ago`;
  return fmtDay(iso.slice(0, 10));
}
// One bar per day. Thin bars, rounded tops, light gridlines, a tooltip on hover/tap.
function bars(days, key, label) {
  const W = 600, H = 150, pad = { l: 26, r: 6, t: 10, b: 22 };
  const max = Math.max(1, ...days.map((d) => d[key]));
  const step = Math.ceil(max / 3) || 1, top = step * 3;
  const bw = (W - pad.l - pad.r) / days.length;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  let g = "";
  for (let v = 0; v <= top; v += step) g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="adm-grid"/><text x="${pad.l - 6}" y="${y(v) + 4}" class="adm-axis" text-anchor="end">${v}</text>`;
  const b = days.map((d, i) => {
    const x = pad.l + i * bw + 1, w = Math.max(2, bw - 2), v = d[key], h = Math.max(0, y(0) - y(v));
    const r = Math.min(4, w / 2, h);
    const path = h ? `M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + w - r} Q${x + w},${y(0) - h} ${x + w},${y(0) - h + r} V${y(0)} Z` : "";
    return `<g class="adm-bar" data-tip="${esc(fmtDay(d.day))}: ${v} ${esc(label)}"><rect x="${x - 1}" y="${pad.t}" width="${bw}" height="${H - pad.t - pad.b}" fill="transparent"/>${path ? `<path d="${path}"/>` : ""}</g>`;
  }).join("");
  const ticks = days.map((d, i) => (i === days.length - 1 || (i % 7 === 0 && days.length - 1 - i >= 4)) ? `<text x="${pad.l + i * bw + bw / 2}" y="${H - 6}" class="adm-axis" text-anchor="middle">${esc(fmtDay(d.day))}</text>` : "").join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="adm-chart" role="img" aria-label="${esc(label)} per day, last 30 days">${g}${b}${ticks}</svg>`;
}
const sum = (days, k) => days.reduce((n, d) => n + d[k], 0);
async function load() {
  let d;
  try {
    const r = await fetch("/api/admin");
    if (r.status === 401) { $("adm").innerHTML = `<div class="empty-state"><b>Sign in first</b><a href="/">Open Roamies</a>, sign in with your admin account, then come back.</div>`; return; }
    if (!r.ok) { $("adm").innerHTML = `<div class="empty-state"><b>This page isn't for this account</b>Only the app's owner can see it.</div>`; return; }
    d = await r.json();
  } catch { $("adm").innerHTML = `<div class="empty-state"><b>Couldn't load</b>Check your connection and refresh.</div>`; return; }
  const t = d.totals, days = d.days;
  const tile = (n, label, sub) => `<div class="adm-tile"><b>${n ?? 0}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const use = [["Places added", t.places], ["Votes", t.votes], ["Expenses", t.expenses], ["Photos", t.photos], ["Polls", t.polls], ["Packing items", t.packing], ["Reminders", t.reminders], ["Notes on places", t.notes], ["Trip notes", t.trip_notes], ["People with notifications on", t.notified], ["Sharing location now", t.sharing_now], ["Trips with a view-only page", t.public_trips]];
  $("adm").innerHTML = `
    <h1 class="adm-h">How Roamies is doing</h1>
    <div class="adm-tiles">
      ${tile(sum(days, "visitors"), "Visitors", "last 30 days")}
      ${tile(t.people, "People signed up", `${sum(days, "signups")} in the last 30 days`)}
      ${tile(t.active_7d, "Active this week", "signed in in the last 7 days")}
      ${tile(t.trips, "Trips", `${sum(days, "trips")} in the last 30 days`)}
    </div>
    <section class="adm-card adm-test"><h2>Test trips <span class="adm-n">${d.tests.length}</span></h2>
      <p class="hint">A real trip, filled with made-up friends, places, votes, a day plan, money, packing, polls, notes and reminders. Only you have it, it never sends notifications, and it isn't counted on this page. Photos and documents start empty.</p>
      <div class="adm-test-go"><button class="btn orange" data-sample="now">Make one happening now</button><button class="btn ghost" data-sample="soon">Make an upcoming one</button></div>
      ${d.tests.length ? `<ul class="adm-test-list">${d.tests.map((x) => `<li><div><b>${esc(x.name)}</b><small>Made ${esc(ago(x.created_at))}${x.start_date ? ` · starts ${esc(fmtDay(x.start_date))}` : ""}</small></div><a class="btn ghost" href="/#${esc(x.id)}">Open</a><button class="btn ghost adm-del" data-del="${esc(x.id)}">Delete</button></li>`).join("")}</ul>` : ""}
    </section>
    <div class="adm-charts">
      <section class="adm-card"><h2>Visitors per day</h2><p class="hint">People who opened the homepage, the app or a shared trip page. Counted without cookies.</p>${bars(days, "visitors", "visitors")}</section>
      <section class="adm-card"><h2>Sign-ups per day</h2><p class="hint">First time someone signed in with Google.</p>${bars(days, "signups", "sign-ups")}</section>
    </div>
    <section class="adm-card"><h2>What people use</h2><div class="adm-use">${use.map(([k, v]) => `<div><span>${k}</span><b>${v ?? 0}</b></div>`).join("")}</div></section>
    <section class="adm-card"><h2>People <span class="adm-n">${d.people.length}</span></h2>
      <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Last seen</th><th class="num">Trips</th><th class="num">Made</th><th class="num">Sign-ins</th></tr></thead>
      <tbody>${d.people.map((p) => `<tr><td><span class="adm-person">${p.picture ? `<img src="${esc(p.picture)}" alt="" referrerpolicy="no-referrer">` : `<i>${esc((p.name || "?")[0])}</i>`}${esc(p.name)}</span></td><td><a href="mailto:${esc(p.email)}">${esc(p.email)}</a></td><td>${esc(fmtWhen(p.first_seen))}</td><td>${esc(ago(p.last_seen))}</td><td class="num">${p.trips}</td><td class="num">${p.created}</td><td class="num">${p.sign_ins}</td></tr>`).join("")}</tbody></table></div></section>
    <section class="adm-card"><h2>Trips <span class="adm-n">${d.trips.length}</span></h2>
      <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Trip</th><th>Made by</th><th>Created</th><th>Dates</th><th class="num">People</th><th class="num">Places</th><th class="num">Photos</th><th class="num">Expenses</th><th>Plan</th></tr></thead>
      <tbody>${d.trips.map((x) => `<tr><td><b>${esc(x.name)}</b><small>${esc(x.destination)}</small></td><td>${esc(x.creator || "—")}${x.creator_email ? `<small>${esc(x.creator_email)}</small>` : ""}</td><td>${esc(fmtWhen(x.created_at))}</td><td>${x.start_date ? esc(fmtDay(x.start_date)) + ` · ${x.days}d` : `${x.days} days`}</td><td class="num">${x.people}</td><td class="num">${x.places}</td><td class="num">${x.photos}</td><td class="num">${x.expenses}</td><td>${x.planned ? "Made" : "Not yet"}</td></tr>`).join("")}</tbody></table></div></section>
    <p class="hint adm-foot">Updated ${esc(fmtWhen(new Date().toISOString()))}. Emails are only visible here, never to other people in the app.</p>`;
  const tip = $("admTip");
  document.querySelectorAll(".adm-bar").forEach((g) => {
    const show = (e) => { tip.textContent = g.dataset.tip; tip.hidden = false; const r = g.getBoundingClientRect(); tip.style.left = `${r.left + r.width / 2 + scrollX}px`; tip.style.top = `${r.top + scrollY - 8}px`; };
    g.addEventListener("mouseenter", show); g.addEventListener("click", show); g.addEventListener("mouseleave", () => (tip.hidden = true));
  });
}
$("adm").addEventListener("click", async (e) => {
  const mk = e.target.closest("[data-sample]");
  if (mk) {
    if (mk.disabled) return;
    mk.disabled = true; const label = mk.textContent; mk.textContent = "Making it…";
    try {
      const r = await fetch("/api/admin/sample", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ when: mk.dataset.sample }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { alertBox(j.error || "Couldn't make it. Try again."); mk.disabled = false; mk.textContent = label; return; }
      try { sessionStorage.setItem("gtp-autoplan", j.id); } catch {}
      location.href = "/#" + j.id;
    } catch { alertBox("Couldn't make it. Check your connection."); mk.disabled = false; mk.textContent = label; }
    return;
  }
  const del = e.target.closest("[data-del]");
  if (del) {
    if (!del.classList.contains("sure")) { del.classList.add("sure"); del.textContent = "Tap again to delete"; setTimeout(() => { del.classList.remove("sure"); del.textContent = "Delete"; }, 4000); return; }
    del.disabled = true; del.textContent = "Deleting…";
    const r = await fetch("/api/trips/" + del.dataset.del, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { alertBox("Couldn't delete it. Try again."); del.disabled = false; del.textContent = "Delete"; return; }
    load();
  }
});
function alertBox(msg) { const t = $("admTip"); t.textContent = msg; t.hidden = false; t.style.left = "50%"; t.style.top = `${scrollY + 80}px`; setTimeout(() => (t.hidden = true), 3500); }
$("admRefresh").onclick = load;
load();
