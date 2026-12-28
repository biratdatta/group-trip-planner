// Link previews (the card WhatsApp, X, iMessage etc. show for a pasted link).
// /t/<trip> (invite links) and /v/<link> (view-only pages) get the trip's name, dates and picture;
// every other page gets the general Roamies card (og.png).
export const PREVIEW_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS og_images (trip_id TEXT PRIMARY KEY, hash TEXT NOT NULL, data BLOB NOT NULL, updated_at TEXT NOT NULL)`,
];
import { listedView } from "./seo.js";
import { publicTrip } from "./more.js";
const DEFAULT = {
  title: "Roamies · Plan a trip together",
  description: "Add places, vote with friends, and get a plan for each day. Free.",
};
const esc = (s) => String(s ?? "");
function dates(start, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) return `${days} day${days > 1 ? "s" : ""}`;
  const a = new Date(start + "T12:00:00Z"), b = new Date(a.getTime() + (days - 1) * 86400000);
  const f = (d, o) => d.toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  if (days <= 1) return f(a, { day: "numeric", month: "short" });
  return a.getUTCMonth() === b.getUTCMonth() ? `${f(a, { day: "numeric" })}–${f(b, { day: "numeric", month: "short" })}` : `${f(a, { day: "numeric", month: "short" })} – ${f(b, { day: "numeric", month: "short" })}`;
}
export function previewText(t, kind) {
  if (!t) return DEFAULT;
  const when = dates(t.start_date, t.days);
  if (kind === "view") return { title: `${t.name}: trip plan · Roamies`, description: `${t.destination} · ${when} · ${t.places} place${t.places === 1 ? "" : "s"}, day by day. Use this plan for your own trip.` };
  const ppl = t.people > 1 ? `${t.people} friends planning` : "Planning now";
  return { title: `Join ${t.name} on Roamies`, description: `${t.destination} · ${when} · ${ppl}. Add places and vote on where to go.` };
}
async function tripInfo(db, where, value) {
  return db.prepare(`SELECT t.id, t.name, t.destination, t.start_date, t.days, t.share_token,
      (SELECT COUNT(*) FROM members m WHERE m.trip_id = t.id) AS people,
      (SELECT COUNT(*) FROM places p WHERE p.trip_id = t.id AND p.category IS NOT 'stay') AS places,
      (SELECT hash FROM og_images o WHERE o.trip_id = t.id) AS og
    FROM trips t WHERE ${where} = ?`).bind(value).first();
}

// Serve /t/<id> (the app) or /v/<token> (view-only page) with the right preview tags.
export async function servePage(env, request, url, { ensureSchema, allowed }) {
  const [, kind, key] = url.pathname.split("/");
  const asset = await env.ASSETS.fetch(new Request(new URL(kind === "v" ? "/view" : "/", url), { headers: request.headers }));
  let t = null;
  try {
    if (kind === "t" && /^[a-z0-9]{6,12}$/.test(key || "") && await allowed(env.AUTH_LIMITER, "pv:" + (request.headers.get("cf-connecting-ip") || "local"))) {
      await ensureSchema(env.DB);
      t = await tripInfo(env.DB, "t.id", key);
    }
    if (kind === "v" && /^[a-z0-9]{16}$/.test(key || "")) { await ensureSchema(env.DB); t = await tripInfo(env.DB, "t.share_token", key); }
  } catch { t = null; }
  let text = previewText(t, kind === "v" ? "view" : "invite");
  const origin = /^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? url.origin : `https://${url.host}`;
  // Listed in the gallery: a page search engines may show, with the plan written in
  const seo = kind === "v" && t ? await listedView(env.DB, key, origin).catch(() => null) : null;
  if (seo) text = { title: seo.title, description: seo.description };
  // One shared day (/v/<link>?day=2): its own title and the day's stops
  const day = kind === "v" && t ? parseInt(url.searchParams.get("day") || "", 10) : NaN;
  if (day >= 1 && day <= 30) {
    const d = await publicTrip(env.DB, key).catch(() => null);
    const stops = d?.plan?.days?.[day - 1]?.stops?.map((id) => d.places.find((p) => p.id === id)?.name).filter(Boolean) || [];
    if (stops.length) text = { title: `Day ${day} of ${t.name} · Roamies`, description: `${t.destination}: ${stops.slice(0, 6).join(" → ")}${stops.length > 6 ? " and more" : ""}` };
  }
  // Never put the invite id in a view-only page's tags: the picture is fetched by the view link instead.
  const image = t?.og ? `${origin}/api/og/${kind === "v" ? `v/${key}` : key}.jpg?h=${t.og}` : `${origin}/og.png`;
  const page = `${origin}${url.pathname}${url.searchParams.get("day") ? `?day=${encodeURIComponent(url.searchParams.get("day"))}` : ""}`;
  const set = (sel, value) => ({ element(e) { e.setAttribute("content", value); } });
  const res = new HTMLRewriter()
    .on("title", { element(e) { e.setInnerContent(text.title); } })
    .on('meta[name="description"]', set("", text.description))
    .on('meta[property="og:title"]', set("", text.title))
    .on('meta[property="og:description"]', set("", text.description))
    .on('meta[property="og:image"]', set("", image))
    .on('meta[property="og:url"]', set("", page))
    .on('meta[name="twitter:title"]', set("", text.title))
    .on('meta[name="twitter:description"]', set("", text.description))
    .on('meta[name="twitter:image"]', set("", image))
    .on('meta[name="robots"]', set("", seo ? "index, follow" : "noindex"))
    .on("head", { element(e) { if (seo) e.append(`<link rel="canonical" href="${seo.url}"><script type="application/ld+json">${JSON.stringify(seo.ld).replace(/</g, "\\u003c")}</script>`, { html: true }); } })
    .on("#vwBody", { element(e) { if (seo) e.setInnerContent(seo.body, { html: true }); } })
    .transform(asset);
  const h = new Headers(res.headers); h.set("cache-control", "no-store"); h.delete("content-length");
  if (!seo) h.set("x-robots-tag", "noindex"); // invite links and unlisted view-only pages stay out of search
  return new Response(res.body, { status: 200, headers: h });
}

// GET /api/og/<trip>.jpg or /api/og/v/<token>.jpg -> the trip's picture (or the general one)
export async function serveOg(db, url, parts) {
  const fallback = Response.redirect(`${url.origin}/og.png`, 302);
  let row = null;
  if (parts[1] === "v" && /^[a-z0-9]{16}\.jpg$/.test(parts[2] || "")) row = await db.prepare("SELECT o.data FROM og_images o JOIN trips t ON t.id = o.trip_id WHERE t.share_token = ?").bind(parts[2].slice(0, 16)).first();
  else if (/^[a-z0-9]{6,12}\.jpg$/.test(parts[1] || "")) row = await db.prepare("SELECT data FROM og_images WHERE trip_id = ?").bind(parts[1].replace(/\.jpg$/, "")).first();
  if (!row) return fallback;
  return new Response(row.data instanceof ArrayBuffer ? row.data : new Uint8Array(row.data), {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" },
  });
}

// PUT /api/trips/:id/og?h=<hash> (raw JPEG, any member): the app draws the trip's card and keeps it fresh.
export async function saveOg(db, tripId, request, url) {
  const hash = String(url.searchParams.get("h") || "").slice(0, 32);
  if (!/^[a-z0-9]{4,32}$/.test(hash)) return { error: "Bad picture", status: 400 };
  if ((request.headers.get("content-type") || "").split(";")[0].trim() !== "image/jpeg") return { error: "The picture must be a JPG", status: 400 };
  const ab = await request.arrayBuffer();
  const b = new Uint8Array(ab);
  if (b.length < 1000 || b.length > 400_000) return { error: "The picture is too big", status: 413 };
  if (!(b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9)) return { error: "That isn't a JPG", status: 400 };
  await db.prepare("INSERT OR REPLACE INTO og_images (trip_id, hash, data, updated_at) VALUES (?, ?, ?, ?)").bind(tripId, hash, ab, new Date().toISOString()).run();
  return { ok: true };
}
export const ogHashFor = async (db, tripId) => (await db.prepare("SELECT hash FROM og_images WHERE trip_id = ?").bind(tripId).first())?.hash || null;
