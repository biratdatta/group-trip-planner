// Free map data sources, called straight from the browser.
//  - Search:  Photon (photon.komoot.io), built on OpenStreetMap. No key.
//  - Routes:  OSRM public server (router.project-osrm.org). No key.
//  - Ideas:   Overpass API (overpass-api.de), OpenStreetMap points of interest. No key.
//  - Photos:  Wikimedia Commons photos taken near the place. No key.
//  - Ratings: optional Google Places, through our own Worker, only if a key is set.
// Every call has a timeout and a small cache, and every caller has a fallback,
// so the app still works (with estimates) if a free service is busy.

const cache = new Map();
async function getJSON(url, { timeout = 9000, init } = {}) {
  const key = (init?.body || "") + url;
  if (cache.has(key)) return cache.get(key);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    cache.set(key, data);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return data;
  } finally {
    clearTimeout(t);
  }
}

// ---- categories ------------------------------------------------------------
export const CATEGORIES = {
  food: "Food & drink",
  sight: "Sight",
  beach: "Beach",
  nature: "Nature",
  nightlife: "Nightlife",
  shopping: "Shopping",
  stay: "Stay",
  other: "Other",
};

export function categoryFromOsm(key, value) {
  const v = value || "";
  if (key === "amenity" && /^(restaurant|cafe|fast_food|food_court|ice_cream|bakery)$/.test(v)) return "food";
  if (key === "shop" && /^(bakery|pastry|deli|confectionery)$/.test(v)) return "food";
  if ((key === "amenity" && /^(bar|pub|nightclub|biergarten)$/.test(v))) return "nightlife";
  if (key === "natural" && v === "beach") return "beach";
  if ((key === "natural" && /^(waterfall|peak|bay|cape|cliff|wood|water|spring|cave_entrance|volcano|hill)$/.test(v)) ||
      (key === "leisure" && /^(park|nature_reserve|garden)$/.test(v)) || key === "boundary" && v === "national_park") return "nature";
  if (key === "tourism" && /^(hotel|guest_house|hostel|resort|apartment|motel|camp_site|chalet)$/.test(v)) return "stay";
  if (key === "shop" || (key === "amenity" && v === "marketplace")) return "shopping";
  if (key === "historic" || key === "tourism" || (key === "amenity" && /^(place_of_worship|theatre|arts_centre)$/.test(v)) ||
      (key === "building" && /^(church|cathedral|temple|mosque)$/.test(v)) || key === "leisure") return "sight";
  return "other";
}

// ---- search (Photon) -----------------------------------------------------------
function photonLabel(p) {
  const parts = [p.street && (p.housenumber ? `${p.street} ${p.housenumber}` : p.street), p.district || p.locality, p.city || p.county, p.state, p.country];
  return [...new Set(parts.filter(Boolean))].filter((x) => x !== p.name).slice(0, 3).join(", ");
}

export async function searchPlaces(q, { center, bbox, limit = 8, layer } = {}) {
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", q);
  u.searchParams.set("limit", String(limit));
  u.searchParams.set("lang", "en");
  if (center) { u.searchParams.set("lat", center[0].toFixed(4)); u.searchParams.set("lon", center[1].toFixed(4)); }
  if (bbox) u.searchParams.set("bbox", bbox.map((n) => n.toFixed(4)).join(","));
  if (layer) for (const l of layer) u.searchParams.append("layer", l);
  const data = await getJSON(u.toString());
  return (data.features || []).map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry.coordinates;
    // Photon's extent is [minLon, maxLat, maxLon, minLat].
    const ext = Array.isArray(p.extent) ? [p.extent[0], p.extent[3], p.extent[2], p.extent[1]] : null;
    return {
      name: p.name || p.street || q,
      lat, lon,
      address: photonLabel(p),
      kind: (p.osm_value || "").replace(/_/g, " "),
      category: categoryFromOsm(p.osm_key, p.osm_value),
      sourceId: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : null,
      bbox: ext, // [minLon, minLat, maxLon, maxLat]
    };
  });
}

// ---- routes (OSRM) ---------------------------------------------------------------
const OSRM = "https://router.project-osrm.org";
const coordStr = (pts) => pts.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";");

// Road route through points in order. Returns {km, minutes, geometry:[[lat,lon]...]}.
export async function routeThrough(points) {
  if (points.length < 2) return { km: 0, minutes: 0, geometry: points.map((p) => [p.lat, p.lon]) };
  const chunks = [];
  for (let i = 0; i < points.length - 1; i += 24) chunks.push(points.slice(i, i + 25));
  let km = 0, minutes = 0, geometry = [];
  const legs = [];
  for (const c of chunks) {
    const d = await getJSON(`${OSRM}/route/v1/driving/${coordStr(c)}?overview=full&geometries=geojson`, { timeout: 12000 });
    if (d.code !== "Ok" || !d.routes?.[0]) throw new Error("No route");
    const r = d.routes[0];
    km += r.distance / 1000;
    minutes += r.duration / 60;
    geometry = geometry.concat(r.geometry.coordinates.map(([lo, la]) => [la, lo]));
    for (const l of r.legs || []) legs.push({ km: l.distance / 1000, minutes: l.duration / 60 });
  }
  return { km, minutes, geometry, legs };
}

// Road distance and time from one point to many (one call). Returns [{km, minutes}] in the same order.
export async function distancesFrom(origin, points) {
  if (!points.length) return [];
  if (points.length > 90) throw new Error("Too many points");
  const d = await getJSON(`${OSRM}/table/v1/driving/${coordStr([origin, ...points])}?sources=0&annotations=duration,distance`, { timeout: 15000 });
  if (d.code !== "Ok") throw new Error("No table");
  return points.map((_, i) => ({ km: d.distances?.[0]?.[i + 1] == null ? null : d.distances[0][i + 1] / 1000, minutes: d.durations?.[0]?.[i + 1] == null ? null : d.durations[0][i + 1] / 60 }));
}

// Travel-time matrix (minutes) between all points, for the planner.
export async function travelMatrix(points) {
  if (points.length > 80) throw new Error("Too many points for one table");
  const d = await getJSON(`${OSRM}/table/v1/driving/${coordStr(points)}?annotations=duration`, { timeout: 15000 });
  if (d.code !== "Ok") throw new Error("No table");
  return d.durations.map((row) => row.map((s) => (s == null ? 1e6 : s / 60)));
}

// ---- photos (Wikimedia Commons) --------------------------------------------------
export async function photosNear(lat, lon, radius = 250) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  const params = {
    action: "query", generator: "geosearch", ggscoord: `${lat}|${lon}`, ggsradius: String(radius),
    ggsnamespace: "6", ggslimit: "12", prop: "imageinfo", iiprop: "url|mime", iiurlwidth: "500", // Wikimedia only serves its standard thumbnail sizes (w.wiki/GHai) to other sites
    format: "json", origin: "*",
  };
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const d = await getJSON(u.toString());
  const pages = Object.values(d.query?.pages || {});
  return pages
    .map((p) => ({ title: p.title, info: p.imageinfo?.[0] }))
    .filter((p) => p.info && /^image\/(jpeg|png|webp)$/.test(p.info.mime || "") && !/map|plan|logo|flag|coat of arms|\.svg/i.test(p.title))
    .slice(0, 6)
    .map((p) => ({ src: p.info.thumburl || p.info.url, link: p.info.descriptionurl, title: p.title.replace(/^File:/, "").replace(/\.\w+$/, "") }));
}

// ---- ideas (Overpass) --------------------------------------------------------------
const IDEA_FILTERS = [
  `["tourism"~"^(attraction|viewpoint|museum|gallery|zoo|theme_park|aquarium)$"]`,
  `["historic"~"^(castle|fort|monument|ruins|memorial|archaeological_site|building|church)$"]`,
  `["natural"~"^(beach|waterfall|peak|cave_entrance)$"]`,
  `["amenity"~"^(restaurant|cafe|bar|pub)$"]`,
  `["amenity"="place_of_worship"]["wikidata"]`,
  `["leisure"~"^(park|nature_reserve|water_park)$"]["wikidata"]`,
];

function overpassItems(d, from) {
  const seen = new Set();
  return (d.elements || [])
    .map((e) => {
      const t = e.tags || {};
      const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (!t.name || lat == null) return null;
      const key = ["amenity", "natural", "historic", "tourism", "leisure", "shop"].find((k) => t[k]);
      const name = t["name:en"] || t.name;
      if (seen.has(name)) return null;
      seen.add(name);
      // A notable place has a Wikidata/Wikipedia link; that is our free "popularity" signal.
      const notable = (t.wikidata ? 2 : 0) + (t.wikipedia ? 1 : 0) + (t.website || t["contact:website"] ? 0.5 : 0) + (t.cuisine ? 0.3 : 0);
      return {
        name, lat, lon,
        category: categoryFromOsm(key, t[key]),
        kind: (t.cuisine ? `${t[key]} · ${t.cuisine.replace(/;/g, ", ")}` : t[key] || "").replace(/_/g, " "),
        sourceId: `${e.type[0].toUpperCase()}${e.id}`,
        notable,
        distKm: from ? Math.hypot(lat - from.lat, (lon - from.lon) * Math.cos((lat * Math.PI) / 180)) * 111 : 0,
      };
    })
    .filter(Boolean);
}

export async function ideasNear(lat, lon, radiusM = 1500) {
  const body = `[out:json][timeout:20];(${IDEA_FILTERS.map((f) => `nwr(around:${radiusM},${lat},${lon})${f}["name"];`).join("")});out center 80;`;
  const d = await getJSON("https://overpass-api.de/api/interpreter", {
    timeout: 25000,
    init: { method: "POST", body: "data=" + encodeURIComponent(body), headers: { "content-type": "application/x-www-form-urlencoded" } },
  });
  return overpassItems(d, { lat, lon })
    .sort((a, b) => b.notable - a.notable || a.distKm - b.distKm)
    .slice(0, 15);
}

// Best-known spots across a whole destination (only places with a Wikidata link).
export async function ideasInArea(bbox) {
  const [w, s, e, n] = bbox; // minLon, minLat, maxLon, maxLat
  const area = `(${s},${w},${n},${e})`;
  const filters = [
    `["tourism"~"^(attraction|viewpoint|museum|gallery|zoo|theme_park|aquarium)$"]["wikidata"]`,
    `["historic"]["wikidata"]`,
    `["natural"~"^(beach|waterfall|peak)$"]["wikidata"]`,
    `["amenity"="place_of_worship"]["wikidata"]["tourism"]`,
  ];
  const body = `[out:json][timeout:25];(${filters.map((f) => `nwr${f}["name"]${area};`).join("")});out center 120;`;
  const d = await getJSON("https://overpass-api.de/api/interpreter", {
    timeout: 30000,
    init: { method: "POST", body: "data=" + encodeURIComponent(body), headers: { "content-type": "application/x-www-form-urlencoded" } },
  });
  return overpassItems(d, null).sort((a, b) => b.notable - a.notable).slice(0, 40);
}

// ---- optional Google rating (only when the Worker has a key) ------------------------
export async function googleInfo(place) {
  const u = `/api/google?name=${encodeURIComponent(place.name)}&lat=${place.lat}&lon=${place.lon}`;
  return getJSON(u, { timeout: 8000 });
}

// ---- links that open Google Maps (free, no key) --------------------------------------
export function googleSearchLink(place, destination) {
  const q = `${place.name}${destination ? ", " + destination : ""}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
export function googleDirectionsLink(from, stops) {
  const u = new URL("https://www.google.com/maps/dir/");
  u.searchParams.set("api", "1");
  const ll = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  const last = stops[stops.length - 1];
  if (from) u.searchParams.set("origin", ll(from));
  u.searchParams.set("destination", ll(last));
  const mid = stops.slice(0, -1).slice(0, 9);
  if (mid.length) u.searchParams.set("waypoints", mid.map(ll).join("|"));
  u.searchParams.set("travelmode", "driving");
  return u.toString();
}

// ---- weather now (Open-Meteo, free, no key) -----------------------------------------
const WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog",
  51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
  61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
  71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow", 80: "Showers", 81: "Showers", 82: "Heavy showers",
  85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm" };
export async function weatherAt(lat, lon) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,weather_code,is_day&timezone=auto`;
  const d = await getJSON(u, { timeout: 8000 });
  const c = d.current;
  if (!c) throw new Error("No weather");
  const code = c.weather_code;
  const kind = code <= 1 ? "sun" : code <= 3 ? "cloud" : code <= 48 ? "fog" : code <= 67 || (code >= 80 && code <= 82) ? "rain" : code <= 86 ? "snow" : "storm";
  return { temp: Math.round(c.temperature_2m), label: WMO[code] || "Weather", kind, isDay: !!c.is_day, localTime: c.time };
}

// ---- a place from its coordinates (Photon reverse) -------------------------------------------
export async function placeAt(lat, lon) {
  const d = await getJSON(`https://photon.komoot.io/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&lang=en&limit=1`);
  const f = (d.features || [])[0]; if (!f) return null;
  const p = f.properties || {}; const [plon, plat] = f.geometry.coordinates;
  return { name: p.name || p.street || null, lat: plat, lon: plon, address: photonLabel(p), kind: (p.osm_value || "").replace(/_/g, " "),
    category: categoryFromOsm(p.osm_key, p.osm_value), sourceId: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : null };
}

// ---- opening hours for places found through search (OpenStreetMap ids like N123, W456) ----------
const OH_KEY = "gtp-oh-v1";
export async function openingHoursFor(sourceIds) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(OH_KEY) || "{}"); } catch {}
  const week = 7 * 86400000, now = Date.now();
  const want = [...new Set(sourceIds.filter((s) => /^[NWR]\d+$/.test(s || "")))].filter((s) => !(saved[s] && now - saved[s].t < week));
  if (want.length) {
    const by = { N: [], W: [], R: [] };
    for (const s of want.slice(0, 120)) by[s[0]].push(s.slice(1));
    const q = `[out:json][timeout:20];(${by.N.length ? `node(id:${by.N.join(",")});` : ""}${by.W.length ? `way(id:${by.W.join(",")});` : ""}${by.R.length ? `relation(id:${by.R.join(",")});` : ""});out tags;`;
    const d = await getJSON("https://overpass-api.de/api/interpreter", { timeout: 25000, init: { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "content-type": "application/x-www-form-urlencoded" } } });
    const got = new Map((d.elements || []).map((e) => [`${e.type[0].toUpperCase()}${e.id}`, e.tags?.opening_hours || null]));
    for (const s of want.slice(0, 120)) saved[s] = { h: got.get(s) || null, t: now };
    try { localStorage.setItem(OH_KEY, JSON.stringify(saved)); } catch {}
  }
  return Object.fromEntries(sourceIds.map((s) => [s, saved[s]?.h || null]));
}

// ---- nearest hospitals (for the emergency card) -----------------------------------------------
export async function hospitalsNear(lat, lon, radiusM = 15000) {
  const q = `[out:json][timeout:20];(nwr(around:${radiusM},${lat},${lon})["amenity"="hospital"]["name"];);out center tags 40;`;
  const d = await getJSON("https://overpass-api.de/api/interpreter", { timeout: 25000, init: { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "content-type": "application/x-www-form-urlencoded" } } });
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const km = (a, b) => 2 * R * Math.asin(Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2));
  return (d.elements || []).map((e) => {
    const c = e.center || e; const t = e.tags || {};
    return { name: t["name:en"] || t.name, lat: c.lat, lon: c.lon, phone: t.phone || t["contact:phone"] || null, emergency: t.emergency === "yes", km: km({ lat, lon }, { lat: c.lat, lon: c.lon }) };
  }).filter((h) => h.name && h.lat != null).sort((a, b) => (b.emergency - a.emergency) || a.km - b.km).slice(0, 4).sort((a, b) => a.km - b.km);
}
