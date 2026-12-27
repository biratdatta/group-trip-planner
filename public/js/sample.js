// Sample trip for the demo only. Positions are approximate and the friends'
// names are made up. A real trip starts empty and uses live map search.
const P = (id, name, category, lat, lon, address, by) => ({ id, name, category, lat, lon, address, source_id: "demo-" + id, note: null, added_by: by, created_at: "2026-12-20T10:00:00Z" });

export const SAMPLE_CATALOG = [
  ["Baga Beach", "beach", 15.5553, 73.7517, "Baga, North Goa"],
  ["Calangute Beach", "beach", 15.5440, 73.7550, "Calangute, North Goa"],
  ["Anjuna Beach", "beach", 15.5733, 73.7405, "Anjuna, North Goa"],
  ["Arambol Beach", "beach", 15.6870, 73.7040, "Arambol, North Goa"],
  ["Chapora Fort", "sight", 15.6060, 73.7368, "Vagator, North Goa"],
  ["Fort Aguada", "sight", 15.4925, 73.7736, "Candolim, North Goa"],
  ["Reis Magos Fort", "sight", 15.4965, 73.8090, "Verem, North Goa"],
  ["Fontainhas Latin Quarter", "sight", 15.4960, 73.8330, "Panaji"],
  ["Dona Paula Viewpoint", "sight", 15.4560, 73.8040, "Dona Paula, Panaji"],
  ["Basilica of Bom Jesus", "sight", 15.5009, 73.9116, "Old Goa"],
  ["Se Cathedral", "sight", 15.5039, 73.9126, "Old Goa"],
  ["Mangueshi Temple", "sight", 15.4440, 73.9680, "Priol, Ponda"],
  ["Mapusa Friday Market", "shopping", 15.5920, 73.8100, "Mapusa, North Goa"],
  ["Night market, Arpora", "shopping", 15.5640, 73.7600, "Arpora, North Goa"],
  ["Seafood shack lunch, Calangute", "food", 15.5470, 73.7560, "Calangute, North Goa"],
  ["Goan thali dinner, Panaji", "food", 15.4980, 73.8270, "Panaji"],
  ["Cafe breakfast, Assagao", "food", 15.5930, 73.7650, "Assagao, North Goa"],
  ["Colva Beach", "beach", 15.2790, 73.9220, "Colva, South Goa"],
  ["Palolem Beach", "beach", 15.0100, 74.0233, "Palolem, South Goa"],
  ["Dudhsagar Falls", "nature", 15.3144, 74.3143, "Sonaulim, South Goa"],
].map(([name, category, lat, lon, address]) => ({ name, category, lat, lon, address, kind: category, sourceId: "demo-" + name.toLowerCase().replace(/\W+/g, "-") }));

// Demo expense split equally (amounts in paise).
function exp(id, description, category, amount, paid_by, names, spent_on) {
  const base = Math.floor(amount / names.length);
  let rem = amount - base * names.length;
  const split = names.map((name) => ({ name, share: base + (rem-- > 0 ? 1 : 0) }));
  return { id, kind: "expense", description, category, amount, paid_by, split, spent_on, created_by: paid_by, created_at: spent_on + "T12:00:00Z" };
}

const pick = (name, id, by) => {
  const c = SAMPLE_CATALOG.find((x) => x.name === name);
  return { ...P(id, c.name, c.category, c.lat, c.lon, c.address, by), source_id: c.sourceId };
};

const places = [
  pick("Baga Beach", "p01", "Asha"),
  pick("Chapora Fort", "p02", "Kabir"),
  pick("Fort Aguada", "p03", "Meera"),
  pick("Basilica of Bom Jesus", "p04", "Rohan"),
  pick("Fontainhas Latin Quarter", "p05", "Tara"),
  pick("Anjuna Beach", "p06", "Kabir"),
  pick("Mapusa Friday Market", "p07", "Asha"),
  pick("Seafood shack lunch, Calangute", "p08", "Rohan"),
  pick("Dudhsagar Falls", "p09", "Meera"),
  pick("Palolem Beach", "p10", "Tara"),
  pick("Dona Paula Viewpoint", "p11", "Asha"),
  pick("Night market, Arpora", "p12", "Kabir"),
  pick("Goan thali dinner, Panaji", "p13", "Meera"),
];

const V = (place_id, voter, value) => ({ place_id, voter, value });
const yes = (p, ...who) => who.map((w) => V(p, w, 1));
const no = (p, ...who) => who.map((w) => V(p, w, -1));

export const SAMPLE_TRIP = {
  trip: {
    id: "goademo1",
    name: "Goa with friends",
    destination: "Goa, India",
    center: [15.4, 73.95],
    bbox: [73.65, 14.88, 74.35, 15.82],
    days: 4,
    startDate: "2027-01-15",
    groupSize: 9,
    base: { name: "Our stay, Candolim", lat: 15.518, lon: 73.762 },
    plan: null,
    version: 1,
  },
  places,
  votes: [
    ...yes("p01", "Asha", "Kabir", "Meera", "Rohan"), ...no("p01", "Tara"),
    ...yes("p02", "Kabir", "Asha", "Tara"),
    ...yes("p03", "Meera", "Rohan"),
    ...yes("p04", "Rohan", "Meera", "Tara"), ...no("p04", "Kabir"),
    ...yes("p05", "Tara", "Asha", "Meera", "Rohan"),
    ...yes("p06", "Kabir", "Asha"), ...no("p06", "Meera"),
    ...yes("p07", "Asha"), ...no("p07", "Kabir", "Rohan"),
    ...yes("p08", "Rohan", "Kabir", "Asha", "Tara", "Meera"),
    ...yes("p09", "Meera", "Tara"), ...no("p09", "Rohan", "Kabir", "Asha"),
    ...yes("p10", "Tara", "Meera"), ...no("p10", "Kabir"),
    ...yes("p11", "Asha"),
    ...yes("p12", "Kabir", "Rohan", "Tara"),
    ...yes("p13", "Meera", "Asha", "Rohan"),
  ],
  members: ["Asha", "Kabir", "Meera", "Rohan", "Tara"].map((name) => ({ name, joined_at: "2026-12-20T10:00:00Z" })),
  expenses: [
    exp("e1", "Villa in Candolim, 4 nights", "stay", 4800000, "Asha", ["Asha", "Kabir", "Meera", "Rohan", "Tara"], "2027-01-15"),
    exp("e2", "Scooter rental", "travel", 600000, "Kabir", ["Asha", "Kabir", "Meera", "Rohan", "Tara"], "2027-01-15"),
    exp("e3", "Seafood lunch at the shack", "food", 384000, "Meera", ["Asha", "Kabir", "Meera", "Rohan"], "2027-01-16"),
    exp("e4", "Fort Aguada tickets", "fun", 50000, "Rohan", ["Asha", "Kabir", "Meera", "Rohan", "Tara"], "2027-01-16"),
  ],
};
