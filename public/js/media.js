// Trip photos and videos: read when and where each was taken, and sort it into a trip day and a planned place.
// Used by the browser (before upload) and by the Worker (to pick the Drive folder).

// ---- when and where a photo was taken (JPEG EXIF) ------------------------------------
export function readExif(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return {};
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);
    if ((marker & 0xff00) !== 0xff00 || len < 2) break;
    off += 2 + len;
  }
  return {};
}
function parseTiff(v, start) {
  if (start + 8 > v.byteLength) return {};
  const le = v.getUint16(start) === 0x4949;
  const u16 = (o) => v.getUint16(start + o, le), u32 = (o) => v.getUint32(start + o, le);
  const ifd = (o) => { const out = {}; if (start + o + 2 > v.byteLength) return out; const n = u16(o); for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; if (start + e + 12 > v.byteLength) break; out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 }; } return out; };
  const str = (t) => { const o = t.count > 4 ? u32(t.at) : t.at; let s = ""; for (let i = 0; i < t.count - 1 && start + o + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(start + o + i)); return s; };
  const rats = (t) => { const o = u32(t.at), r = []; for (let i = 0; i < t.count; i++) { const n = u32(o + i * 8), d = u32(o + i * 8 + 4); r.push(d ? n / d : 0); } return r; };
  const main = ifd(u32(4));
  const out = {};
  const exifPtr = main[0x8769], gpsPtr = main[0x8825];
  const exif = exifPtr ? ifd(u32(exifPtr.at)) : {};
  const when = exif[0x9003] || exif[0x9004] || main[0x0132];
  if (when) out.taken = exifDate(str(when));
  if (gpsPtr) {
    const g = ifd(u32(gpsPtr.at));
    if (g[2] && g[4]) {
      const dms = (a) => a[0] + a[1] / 60 + a[2] / 3600;
      let lat = dms(rats(g[2])), lon = dms(rats(g[4]));
      if (g[1] && str(g[1]).startsWith("S")) lat = -lat;
      if (g[3] && str(g[3]).startsWith("W")) lon = -lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) { out.lat = +lat.toFixed(6); out.lon = +lon.toFixed(6); }
    }
  }
  return out;
}
// "2027:01:15 18:42:07" -> "2027-01-15T18:42:07" (the camera's local time)
export function exifDate(s) {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || "");
  return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
}

// ---- when and where a video was taken (MP4 / MOV) -------------------------------------
// head and tail are the first and last few MB of the file: the "mvhd" box holds the date, "©xyz" the place.
export function readVideoMeta(head, tail) {
  const out = {};
  for (const buf of [head, tail].filter(Boolean)) {
    const b = new Uint8Array(buf);
    if (!out.taken) {
      const i = find(b, [0x6d, 0x76, 0x68, 0x64]); // mvhd
      if (i >= 0 && i + 16 < b.length) {
        const ver = b[i + 4];
        const secs = ver === 1 ? Number(new DataView(buf).getBigUint64(i + 8)) : new DataView(buf).getUint32(i + 8);
        const ms = (secs - 2082844800) * 1000; // seconds since 1904
        if (secs > 2082844800 + 946684800 && ms < Date.now() + 86400000 * 400) out.taken = new Date(ms).toISOString().slice(0, 19) + "Z";
      }
    }
    if (out.lat == null) {
      const i = find(b, [0xa9, 0x78, 0x79, 0x7a]); // ©xyz
      if (i >= 0) {
        const txt = String.fromCharCode(...b.slice(i + 4, i + 60));
        const m = /([+-]\d{1,2}\.\d+)([+-]\d{1,3}\.\d+)/.exec(txt);
        if (m) { out.lat = +(+m[1]).toFixed(6); out.lon = +(+m[2]).toFixed(6); }
      }
    }
  }
  return out;
}
function find(b, pat) { outer: for (let i = 0; i <= b.length - pat.length; i++) { for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer; return i; } return -1; }

// ---- sorting ------------------------------------------------------------------------
const dayMs = 86400000;
// Which trip day a local date ("2027-01-16..." ) falls on: 0-based, or "before" / "after" / null
export function dayFor(taken, startDate, days) {
  if (!taken || !/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return null;
  const d = Date.UTC(+taken.slice(0, 4), +taken.slice(5, 7) - 1, +taken.slice(8, 10));
  const s = Date.UTC(+startDate.slice(0, 4), +startDate.slice(5, 7) - 1, +startDate.slice(8, 10));
  const i = Math.round((d - s) / dayMs);
  if (!Number.isFinite(i)) return null;
  return i < 0 ? "before" : i >= days ? "after" : i;
}
const toRad = (x) => (x * Math.PI) / 180;
export function km(a, b) {
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// The planned place a photo was taken at: the nearest one within 500 m (a stay counts too)
export function placeFor(lat, lon, places, maxKm = 0.5) {
  if (lat == null || lon == null) return null;
  let best = null, bd = maxKm;
  for (const p of places || []) { if (p.lat == null) continue; const d = km({ lat, lon }, p); if (d <= bd) { bd = d; best = p; } }
  return best;
}
// The Drive folder a file goes in
export function folderFor(day, startDate) {
  if (day === "before") return "Before the trip";
  if (day === "after") return "After the trip";
  if (day == null) return "No date";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "")) return `Day ${day + 1}`;
  const d = new Date(Date.UTC(+startDate.slice(0, 4), +startDate.slice(5, 7) - 1, +startDate.slice(8, 10)) + day * dayMs);
  const label = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
  return `Day ${day + 1} - ${label}`;
}
// Group items for the gallery: by "day", "place" or "person"
export function groupMedia(items, by, { places = [], startDate, days = 1 } = {}) {
  const groups = new Map();
  const add = (key, label, sort, it) => { if (!groups.has(key)) groups.set(key, { key, label, sort, items: [] }); groups.get(key).items.push(it); };
  for (const it of items) {
    if (by === "place") { const p = places.find((x) => x.id === it.place_id); add(p ? p.id : "~", p ? p.name : "Other places", p ? 0 : 1, it); }
    else if (by === "person") add("u:" + it.uploader, it.uploader || "Someone", 0, it);
    else { const d = it.day; const k = d === "before" ? -1 : d === "after" ? 1e3 : d == null ? 1e4 : +d; add("d:" + k, folderFor(d == null ? null : isNaN(+d) ? d : +d, startDate), k, it); }
  }
  const out = [...groups.values()];
  out.sort((a, b) => a.sort - b.sort || (by === "place" ? b.items.length - a.items.length : 0) || a.label.localeCompare(b.label));
  for (const g of out) g.items.sort((a, b) => String(a.taken_at || a.created_at).localeCompare(String(b.taken_at || b.created_at)));
  return out;
}
