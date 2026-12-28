// Test trips for the app's owner: a real trip, owned by the admin, filled with made-up friends,
// places, votes, money, packing, polls, notes and reminders. It lives apart from everyone's trips
// (other people only see a trip if they have its link), stays out of the admin numbers, never sends
// phone notifications, and is deleted like any other trip.
export const SAMPLE_SCHEMA = [`CREATE TABLE IF NOT EXISTS sample_trips (trip_id TEXT PRIMARY KEY, owner_id TEXT, created_at TEXT NOT NULL)`];
export const NOT_SAMPLE = "trip_id NOT IN (SELECT trip_id FROM sample_trips)";
export async function sampleIds(db) {
  return new Set((await db.prepare("SELECT trip_id FROM sample_trips").all().catch(() => ({ results: [] }))).results.map((r) => r.trip_id));
}

const rid = (n = 12) => { const a = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of b) s += a[x % 32]; return s; };
const FRIENDS = ["Kabir", "Meera", "Rohan", "Tara"];
const PLACES = [
  ["baga", "Baga Beach", "beach", 15.5553, 73.7517, "Baga, North Goa", "Kabir"],
  ["chap", "Chapora Fort", "sight", 15.6060, 73.7368, "Vagator, North Goa", "Kabir"],
  ["agua", "Fort Aguada", "sight", 15.4925, 73.7736, "Candolim, North Goa", "Meera"],
  ["bomj", "Basilica of Bom Jesus", "sight", 15.5009, 73.9116, "Old Goa", "Rohan"],
  ["font", "Fontainhas Latin Quarter", "sight", 15.4960, 73.8330, "Panaji", "Tara"],
  ["anju", "Anjuna Beach", "beach", 15.5733, 73.7405, "Anjuna, North Goa", "Kabir"],
  ["mapu", "Mapusa Friday Market", "shopping", 15.5920, 73.8100, "Mapusa, North Goa", "ME"],
  ["shak", "Seafood shack lunch, Calangute", "food", 15.5470, 73.7560, "Calangute, North Goa", "Rohan"],
  ["dudh", "Dudhsagar Falls", "nature", 15.3144, 74.3143, "Sonaulim, South Goa", "Meera"],
  ["palo", "Palolem Beach", "beach", 15.0100, 74.0233, "Palolem, South Goa", "Tara"],
  ["dona", "Dona Paula Viewpoint", "sight", 15.4560, 73.8040, "Dona Paula, Panaji", "ME"],
  ["nigh", "Night market, Arpora", "shopping", 15.5640, 73.7600, "Arpora, North Goa", "Kabir"],
  ["thal", "Goan thali dinner, Panaji", "food", 15.4980, 73.8270, "Panaji", "Meera"],
  ["cafe", "Cafe breakfast, Assagao", "food", 15.5930, 73.7650, "Assagao, North Goa", "ME"],
  ["aram", "Arambol Beach", "beach", 15.6870, 73.7040, "Arambol, North Goa", "Tara"],
  ["mang", "Mangueshi Temple", "sight", 15.4440, 73.9680, "Priol, Ponda", "Rohan"],
];
// who votes yes / no (ME = you). A few are left for you to vote on.
const VOTES = {
  baga: ["ME Kabir Meera Rohan", "Tara"], chap: ["Kabir Tara ME", ""], agua: ["Meera Rohan ME", ""], bomj: ["Rohan Meera Tara", "Kabir"],
  font: ["Tara ME Meera Rohan", ""], anju: ["Kabir ME", "Meera"], mapu: ["ME", "Kabir Rohan"], shak: ["Rohan Kabir ME Tara Meera", ""],
  dudh: ["Meera Tara", "Rohan Kabir"], palo: ["Tara Meera", "Kabir"], dona: ["ME", ""], nigh: ["Kabir Rohan Tara", ""],
  thal: ["Meera ME Rohan", ""], cafe: ["ME Tara", ""], aram: ["Tara", ""], mang: ["Rohan", ""],
};
const istDay = (offsetDays) => new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);

// when: "now" = the trip started yesterday (Today card, tickets, weather where you are), "soon" = starts in 12 days
export async function makeSample(db, user, memberName, when = "now") {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM sample_trips WHERE owner_id = ?").bind(user.id).first();
  if ((n?.n || 0) >= 5) return { error: "You already have 5 test trips. Delete one first." };
  const id = rid(12), now = new Date().toISOString();
  const start = when === "soon" ? istDay(12) : istDay(-1);
  await db.prepare(`INSERT INTO trips (id, name, destination, center_lat, center_lon, bbox, days, start_date, group_size, base_json, created_at, owner_id, currency)
    VALUES (?, ?, ?, ?, ?, ?, 4, ?, 5, ?, ?, ?, 'INR')`).bind(id, when === "soon" ? "Test trip: Goa (upcoming)" : "Test trip: Goa (happening now)", "Goa, India", 15.4, 73.95,
    JSON.stringify([73.65, 14.88, 74.35, 15.82]), start, JSON.stringify({ name: "Our villa, Candolim", lat: 15.518, lon: 73.762 }), now, user.id).run();
  const me = await memberName(db, id, user);
  const who = (w) => (w === "ME" ? me : w);
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const pid = Object.fromEntries(PLACES.map(([k]) => [k, rid(10)]));
  const S = [];
  S.push(db.prepare("UPDATE members SET joined_at = ? WHERE trip_id = ? AND name = ?").bind(ago(10000), id, me));
  S.push(db.prepare("INSERT INTO sample_trips (trip_id, owner_id, created_at) VALUES (?, ?, ?)").bind(id, user.id, now));
  const roles = { Kabir: "co", Meera: "money" };
  FRIENDS.forEach((f, i) => S.push(db.prepare("INSERT INTO members (trip_id, name, joined_at, role, upi) VALUES (?, ?, ?, ?, ?)").bind(id, f, ago(9000 - i * 300), roles[f] || null, f === "Meera" ? "meera@okaxis" : null)));
  PLACES.forEach(([k, name, cat, lat, lon, addr, by], i) => S.push(db.prepare("INSERT INTO places (id, trip_id, name, category, lat, lon, address, source_id, note, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)")
    .bind(pid[k], id, name, cat, lat, lon, addr, "test-" + k, who(by), ago(8000 - i * 200))));
  for (const [k, [yes, no]] of Object.entries(VOTES)) {
    for (const v of yes.split(" ").filter(Boolean)) S.push(db.prepare("INSERT INTO votes (trip_id, place_id, voter, value) VALUES (?, ?, ?, 1)").bind(id, pid[k], who(v)));
    for (const v of no.split(" ").filter(Boolean)) S.push(db.prepare("INSERT INTO votes (trip_id, place_id, voter, value) VALUES (?, ?, ?, -1)").bind(id, pid[k], who(v)));
  }
  // Money (paise). Equal splits unless listed.
  const everyone = [me, ...FRIENDS];
  const split = (amount, names) => { const b = Math.floor(amount / names.length); let r = amount - b * names.length; return names.map((name) => ({ name, share: b + (r-- > 0 ? 1 : 0) })); };
  const exp = (desc, cat, amount, paid, names, dayOff, kind = "expense") => S.push(db.prepare(`INSERT INTO expenses (id, trip_id, kind, description, amount, paid_by, split_json, category, spent_on, created_by, created_at, split_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(rid(10), id, kind, desc, amount, paid, JSON.stringify(split(amount, names)), kind === "payment" ? null : cat, dayOff == null ? null : istDay(dayOff), paid, ago(5000 - S.length), kind === "payment" ? null : "equal"));
  const d0 = when === "soon" ? -3 : -1;
  exp("Villa in Candolim, 4 nights", "stay", 4800000, me, everyone, d0 - 20);
  exp("Train tickets to Madgaon", "travel", 1250000, "Kabir", everyone, d0 - 15);
  exp("Scooter rental", "travel", 600000, "Rohan", everyone, d0);
  exp("Seafood lunch at the shack", "food", 384000, "Meera", [me, "Kabir", "Meera", "Rohan"], d0);
  exp("Fort Aguada tickets", "fun", 50000, "Tara", everyone, d0);
  exp("Groceries for the villa", "food", 215000, me, everyone, d0);
  exp("Paid back for the villa", null, 500000, "Rohan", [me], d0, "payment");
  // Packing list
  [["Speaker", "Kabir", 1], ["First aid kit", "Meera", 1], ["Sunscreen", me, 0], ["Power bank", null, 0], ["Playing cards", "Tara", 0], ["Snacks for the train", me, 1], ["Beach towels", null, 0]]
    .forEach(([t, c, done], i) => S.push(db.prepare("INSERT INTO packing (id, trip_id, text, claimed_by, done, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(rid(10), id, t, c, done, i % 2 ? "Meera" : me, ago(4000 - i * 30))));
  // Polls: one open (you haven't voted), one finished
  const p1 = rid(10), p2 = rid(10);
  S.push(db.prepare("INSERT INTO polls (id, trip_id, question, options_json, closes_at, closed, created_by, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)").bind(p1, id, "Dinner on the last night?", JSON.stringify(["Beach shack", "Fancy place in Panaji", "Cook at the villa"]), new Date(Date.now() + 2 * 86400000).toISOString(), "Tara", ago(300)));
  [["Tara", 0], ["Kabir", 0], ["Meera", 1]].forEach(([m, c]) => S.push(db.prepare("INSERT INTO poll_votes (poll_id, trip_id, member, choice, voted_at) VALUES (?, ?, ?, ?, ?)").bind(p1, id, m, c, ago(200))));
  S.push(db.prepare("INSERT INTO polls (id, trip_id, question, options_json, closes_at, closed, created_by, created_at) VALUES (?, ?, ?, ?, NULL, 1, ?, ?)").bind(p2, id, "Scooters or a car?", JSON.stringify(["Scooters", "Rent a car"]), "Kabir", ago(6000)));
  [[me, 0], ["Kabir", 0], ["Rohan", 0], ["Tara", 1], ["Meera", 1]].forEach(([m, c]) => S.push(db.prepare("INSERT INTO poll_votes (poll_id, trip_id, member, choice, voted_at) VALUES (?, ?, ?, ?, ?)").bind(p2, id, m, c, ago(5800))));
  // Notes on places
  [["agua", "Meera", "Go before 5 for the light. Tickets are ₹25."], ["shak", "Rohan", "Ask for the kingfish thali, it's the best thing there."], ["dudh", "Kabir", "It's a full day trip. Worth it only if the jeeps are running."], ["baga", me, "Sunset here on the first evening?"]]
    .forEach(([k, m, t], i) => S.push(db.prepare("INSERT INTO place_comments (id, trip_id, place_id, member, text, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(rid(10), id, pid[k], m, t, ago(3000 - i * 40))));
  // Trip notes
  [[me, "Villa Wi-Fi: CandolimVilla_5G\nPassword: sunset2027", 1], ["Kabir", "Meeting point every morning: villa gate at 9:30. Scooter keys are on the hook by the door.", 0], ["Meera", "Emergency: Manipal Hospital Panaji, 0832 303 9999\nVilla caretaker Joseph: +91 98220 00000", 0]]
    .forEach(([m, t, pin], i) => S.push(db.prepare("INSERT INTO trip_notes (id, trip_id, member, text, pinned, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(rid(10), id, m, t, pin, ago(2500 - i * 60))));
  // Reminders (shown in the app; test trips never send notifications)
  const at = (dayOff, hhmm) => new Date(`${istDay(dayOff)}T${hhmm}:00+05:30`).toISOString();
  const tripDay = when === "soon" ? 12 : 0;
  [["Check out by 11, keys to Joseph", tripDay + 3 - (when === "soon" ? 0 : 1), "10:00"], ["Leave for the night market", tripDay, "18:30"], ["Book the jeep for Dudhsagar", tripDay + 1, "09:00"]]
    .forEach(([t, d, h]) => S.push(db.prepare("INSERT INTO reminders (id, trip_id, text, fire_at, created_by, created_at, sent) VALUES (?, ?, ?, ?, ?, ?, 0)").bind(rid(10), id, t, at(d, h), me, now)));
  // Reactions on the days
  S.push(db.prepare("INSERT INTO plan_feedback (id, trip_id, day, author, kind, text, created_at) VALUES (?, ?, 0, 'Tara', 'up', NULL, ?)").bind(rid(10), id, ago(100)));
  S.push(db.prepare("INSERT INTO plan_feedback (id, trip_id, day, author, kind, text, created_at) VALUES (?, ?, 1, 'Kabir', 'comment', ?, ?)").bind(rid(10), id, "Can we start a bit later on day 2? Long night planned 😄", ago(90)));
  // Already been to a few places (prints their trip tickets)
  if (when !== "soon") [["baga", me], ["baga", "Kabir"], ["agua", me], ["shak", "Rohan"]].forEach(([k, m]) => S.push(db.prepare("INSERT INTO visits (trip_id, place_id, member, visited_at) VALUES (?, ?, ?, ?)").bind(id, pid[k], m, ago(900))));
  await db.batch(S);
  return { id };
}
