import { test } from "node:test";
import assert from "node:assert/strict";
import { readExif, exifDate, readVideoMeta, dayFor, placeFor, folderFor, groupMedia } from "../public/js/media.js";

// A tiny JPEG with an EXIF block: date taken and GPS (little-endian TIFF).
function jpegWithExif(date, [la, lo], ns = "N", ew = "E") {
  const t = new DataView(new ArrayBuffer(178));
  const u16 = (o, x) => t.setUint16(o, x, true), u32 = (o, x) => t.setUint32(o, x, true);
  const ent = (o, tag, type, count, val) => { u16(o, tag); u16(o + 2, type); u32(o + 4, count); u32(o + 8, val); };
  u16(0, 0x4949); u16(2, 42); u32(4, 8);
  u16(8, 2); ent(10, 0x8769, 4, 1, 38); ent(22, 0x8825, 4, 1, 56); u32(34, 0);
  u16(38, 1); ent(40, 0x9003, 2, 20, 110); u32(52, 0);
  u16(56, 4);
  ent(58, 1, 2, 2, ns.charCodeAt(0)); ent(70, 2, 5, 3, 130); ent(82, 3, 2, 2, ew.charCodeAt(0)); ent(94, 4, 5, 3, 154); u32(106, 0);
  [...date].forEach((c, i) => t.setUint8(110 + i, c.charCodeAt(0)));
  const dms = (o, x) => { const d = Math.floor(x), m = Math.floor((x - d) * 60), s = Math.round(((x - d) * 60 - m) * 60 * 100); u32(o, d); u32(o + 4, 1); u32(o + 8, m); u32(o + 12, 1); u32(o + 16, s); u32(o + 20, 100); };
  dms(130, la); dms(154, lo);
  const tiff = new Uint8Array(t.buffer);
  const out = new Uint8Array(4 + 2 + 6 + tiff.length + 2);
  out.set([0xff, 0xd8, 0xff, 0xe1, (8 + tiff.length) >> 8, (8 + tiff.length) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  out.set(tiff, 12); out.set([0xff, 0xd9], 12 + tiff.length);
  return out.buffer;
}

test("reads when and where a JPEG was taken", () => {
  const x = readExif(jpegWithExif("2027:01:16 18:42:07", [15.5527, 73.7517]));
  assert.equal(x.taken, "2027-01-16T18:42:07");
  assert.ok(Math.abs(x.lat - 15.5527) < 1e-3 && Math.abs(x.lon - 73.7517) < 1e-3);
  const s = readExif(jpegWithExif("2027:01:16 18:42:07", [33.86, 151.21], "S", "W"));
  assert.ok(s.lat < 0 && s.lon < 0);
});
test("ignores files that aren't JPEGs or have no EXIF", () => {
  assert.deepEqual(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]).buffer), {});
  assert.deepEqual(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0]).buffer), {});
  assert.equal(exifDate("0000:00:00 00:00:00"), null);
});
test("reads a video's date and place", () => {
  const b = new Uint8Array(200), dv = new DataView(b.buffer);
  b.set([0x6d, 0x76, 0x68, 0x64], 20); dv.setUint32(28, Date.UTC(2027, 0, 17, 9, 30) / 1000 + 2082844800);
  b.set([0xa9, 0x78, 0x79, 0x7a, 0, 18, 0x15, 0xc7], 80); [..."+15.5527+073.7517/"].forEach((c, i) => (b[88 + i] = c.charCodeAt(0)));
  const v = readVideoMeta(b.buffer, null);
  assert.equal(v.taken, "2027-01-17T09:30:00Z");
  assert.equal(v.lat, 15.5527); assert.equal(v.lon, 73.7517);
  assert.deepEqual(readVideoMeta(new Uint8Array(50).buffer, null), {});
});
test("puts each shot on its trip day", () => {
  assert.equal(dayFor("2027-01-15T08:00:00", "2027-01-15", 3), 0);
  assert.equal(dayFor("2027-01-17T23:59:00", "2027-01-15", 3), 2);
  assert.equal(dayFor("2027-01-14T23:00:00", "2027-01-15", 3), "before");
  assert.equal(dayFor("2027-01-18T00:10:00", "2027-01-15", 3), "after");
  assert.equal(dayFor(null, "2027-01-15", 3), null);
  assert.equal(dayFor("2027-01-15T08:00:00", null, 3), null);
});
test("matches a shot to the nearest planned place within 500 m", () => {
  const places = [{ id: "a", name: "Fort", lat: 15.5, lon: 73.75 }, { id: "b", name: "Beach", lat: 15.503, lon: 73.75 }];
  assert.equal(placeFor(15.5029, 73.75, places).id, "b");
  assert.equal(placeFor(15.6, 73.75, places), null);
  assert.equal(placeFor(null, null, places), null);
});
test("names the Drive folders", () => {
  assert.equal(folderFor(0, "2027-01-15"), "Day 1 - Fri 15 Jan");
  assert.equal(folderFor(2, null), "Day 3");
  assert.equal(folderFor("before", "2027-01-15"), "Before the trip");
  assert.equal(folderFor(null, "2027-01-15"), "No date");
});
test("groups the gallery by day, place and person", () => {
  const items = [
    { id: 1, day: "1", place_id: "a", uploader: "Asha", taken_at: "2027-01-16T10:00:00" },
    { id: 2, day: "0", place_id: "b", uploader: "Ravi", taken_at: "2027-01-15T10:00:00" },
    { id: 3, day: null, place_id: null, uploader: "Asha", created_at: "2027-01-20T10:00:00" },
    { id: 4, day: "before", place_id: "a", uploader: "Asha", taken_at: "2027-01-14T10:00:00" },
  ];
  const opts = { places: [{ id: "a", name: "Fort" }, { id: "b", name: "Beach" }], startDate: "2027-01-15", days: 3 };
  assert.deepEqual(groupMedia(items, "day", opts).map((g) => g.label), ["Before the trip", "Day 1 - Fri 15 Jan", "Day 2 - Sat 16 Jan", "No date"]);
  assert.deepEqual(groupMedia(items, "place", opts).map((g) => [g.label, g.items.length]), [["Fort", 2], ["Beach", 1], ["Other places", 1]]);
  assert.deepEqual(groupMedia(items, "person", opts).map((g) => g.label), ["Asha", "Ravi"]);
});
