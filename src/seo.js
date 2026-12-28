// Search engines: trips listed in the gallery get indexable pages with a real title, description,
// the plan written into the page, and structured data. Everything else (invite links, view-only pages
// that aren't listed) is marked "noindex". Also serves /robots.txt and /sitemap.xml.
import { publicTrip } from "./more.js";
import { galleryList } from "./discover.js";

const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const json = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
export const siteOrigin = (url) => (/^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? url.origin : `https://${url.host}`);
const KIND = { beach: "Beach", food: "Food & drink", sight: "Sight", nature: "Nature", nightlife: "Nightlife", shopping: "Shopping", other: "Place" };

// For /v/<token>: null when the trip isn't listed in the gallery (the page stays out of search)
export async function listedView(db, token, origin) {
  const row = await db.prepare("SELECT g.blurb, t.id FROM gallery g JOIN trips t ON t.id = g.trip_id WHERE t.share_token = ?").bind(token).first().catch(() => null);
  if (!row) return null;
  const d = await publicTrip(db, token);
  if (!d) return null;
  const { trip, places, plan } = d;
  const byId = new Map(places.map((p) => [p.id, p]));
  const days = (plan?.days || []).map((x) => x.stops.map((id) => byId.get(id)).filter(Boolean));
  const top = (days.flat().length ? days.flat() : [...places].sort((a, b) => b.yes - a.yes)).slice(0, 5).map((p) => p.name);
  const dest = trip.destination.split(",")[0];
  const title = `${trip.name}: ${trip.days}-day ${dest} trip plan · Roamies`;
  const description = (row.blurb ? `${row.blurb}. ` : "") + `Day-by-day plan for ${trip.days} day${trip.days === 1 ? "" : "s"} in ${trip.destination}${top.length ? `: ${top.join(", ")}` : ""}. Copy it for your own trip.`;
  const url = `${origin}/v/${token}`;
  const ld = {
    "@context": "https://schema.org", "@type": "TouristTrip", name: trip.name, description, url,
    touristType: "Groups of friends",
    itinerary: { "@type": "ItemList", itemListElement: (days.flat().length ? days.flat() : places).slice(0, 40).map((p, i) => ({ "@type": "ListItem", position: i + 1, item: { "@type": "TouristAttraction", name: p.name, ...(p.address ? { address: p.address } : {}), geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lon } } })) },
  };
  const body = `<article class="vw-ssr"><h1>${h(trip.name)}</h1><p class="vw-meta">${h(trip.destination)} · ${trip.days} day${trip.days === 1 ? "" : "s"}</p>${row.blurb ? `<p>${h(row.blurb)}</p>` : ""}
    ${days.length ? days.map((ps, i) => `<section><h2>Day ${i + 1}</h2><ol>${ps.map((p) => `<li>${h(p.name)}${p.category && KIND[p.category] ? ` (${KIND[p.category]})` : ""}</li>`).join("")}</ol></section>`).join("")
      : `<ul>${places.map((p) => `<li>${h(p.name)}</li>`).join("")}</ul>`}
    <p><a href="/#copy=${h(token)}">Use this plan for your own trip</a></p></article>`;
  return { title, description, url, ld, body };
}

// /gallery with the list written into the page (search engines and slow phones see it without waiting for scripts)
export async function serveGallery(env, request, url) {
  const asset = await env.ASSETS.fetch(new Request(new URL("/gallery", url), { headers: request.headers }));
  let trips = [];
  try { trips = (await galleryList(env.DB, null)).trips; } catch {}
  const origin = siteOrigin(url);
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: "Trip plans shared on Roamies", itemListElement: trips.slice(0, 50).map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${origin}/v/${t.token}`, name: t.name })) };
  const list = trips.length ? `<ul class="gl-grid">${trips.map((t) => `<li><a class="gl-card" href="/v/${h(t.token)}"><span class="gl-txt"><b>${h(t.name)}</b><small>${h(t.destination)}</small>${t.blurb ? `<span class="gl-blurb">${h(t.blurb)}</span>` : ""}<span class="gl-meta"><i>${t.days} day${t.days === 1 ? "" : "s"}</i><i>${t.places} places</i></span></span></a></li>`).join("")}</ul>` : null;
  let rw = new HTMLRewriter().on("head", { element(e) { e.append(`<link rel="canonical" href="${origin}/gallery"><script type="application/ld+json">${json(ld)}</script>`, { html: true }); } });
  if (list) rw = rw.on("#glBody", { element(e) { e.setInnerContent(list, { html: true }); } });
  const res = rw.transform(asset);
  const hd = new Headers(res.headers); hd.set("cache-control", "public, max-age=300"); hd.delete("content-length");
  return new Response(res.body, { status: 200, headers: hd });
}

export function robots(url) {
  const origin = siteOrigin(url);
  return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /t/\nDisallow: /admin\nDisallow: /admin.html\n\nSitemap: ${origin}/sitemap.xml\n`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
export async function sitemap(env, url) {
  const origin = siteOrigin(url);
  let rows = [];
  try { rows = (await env.DB.prepare("SELECT t.share_token AS token, g.listed_at FROM gallery g JOIN trips t ON t.id = g.trip_id WHERE t.share_token IS NOT NULL ORDER BY g.listed_at DESC LIMIT 5000").all()).results; } catch {}
  const u = (loc, lastmod, pri) => `<url><loc>${h(loc)}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}<priority>${pri}</priority></url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${u(`${origin}/`, null, "1.0")}${u(`${origin}/gallery`, rows[0]?.listed_at, "0.8")}${rows.map((r) => u(`${origin}/v/${r.token}`, r.listed_at, "0.6")).join("")}${u(`${origin}/privacy.html`, null, "0.2")}${u(`${origin}/terms.html`, null, "0.2")}</urlset>`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
