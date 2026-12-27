// Day planner: splits the chosen places into days by area, then orders each
// day so the drive is as short as possible. Pure functions, no network.
// `cost(i, j)` returns travel cost between points (0 = base, 1..n = places).

export function haversineKm(a, b) {
  const R = 6371, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Rough road estimate when no routing service answers: roads wind (x1.35)
// and average about 28 km/h in towns and on coastal roads.
export function estimateDrive(km) {
  const roadKm = km * 1.35;
  return { km: roadKm, minutes: (roadKm / 28) * 60 };
}

export function matrixFromPoints(points) {
  return points.map((a) => points.map((b) => haversineKm(a, b)));
}

// Split place indexes (1..n) into `days` groups of similar size, keeping each
// group close together. Balanced k-means with a size cap.
export function clusterIntoDays(points, days, cost) {
  const n = points.length - 1; // points[0] is the base
  const idx = Array.from({ length: n }, (_, i) => i + 1);
  const k = Math.max(1, Math.min(days, n));
  if (n === 0) return Array.from({ length: days }, () => []);
  // Soft size limit: a far-away place may get a day of its own, but no day
  // gets far more stops than the others.
  const cap = Math.max(Math.ceil(n / k) + 1, Math.ceil((n / k) * 1.5));

  // Farthest-point start: first centre is the place farthest from base.
  let centres = [idx.reduce((best, i) => (cost(0, i) > cost(0, best) ? i : best), idx[0])];
  while (centres.length < k) {
    let pick = idx[0], far = -1;
    for (const i of idx) {
      if (centres.includes(i)) continue;
      const d = Math.min(...centres.map((c) => cost(c, i)));
      if (d > far) { far = d; pick = i; }
    }
    centres.push(pick);
  }
  let centrePts = centres.map((c) => ({ lat: points[c].lat, lon: points[c].lon }));

  let groups = [];
  for (let iter = 0; iter < 25; iter++) {
    // Assign the most "decided" places first (biggest gap between best and second-best centre).
    const dist = (i, c) => haversineKm(points[i], centrePts[c]);
    const order = idx
      .map((i) => {
        const ds = centrePts.map((_, c) => dist(i, c)).sort((a, b) => a - b);
        return { i, regret: (ds[1] ?? ds[0]) - ds[0] };
      })
      .sort((a, b) => b.regret - a.regret)
      .map((o) => o.i);
    groups = centrePts.map(() => []);
    for (const i of order) {
      const choices = centrePts.map((_, c) => c).sort((a, b) => dist(i, a) - dist(i, b));
      const c = choices.find((c) => groups[c].length < cap) ?? choices[0];
      groups[c].push(i);
    }
    // No empty days while there are enough places: take the stop that fits its
    // current day worst from the biggest day.
    for (let c = 0; c < groups.length; c++) {
      if (groups[c].length) continue;
      const big = groups.reduce((bi, g, i) => (g.length > groups[bi].length ? i : bi), 0);
      if (groups[big].length < 2) break;
      const worst = groups[big].reduce((w, i) => (dist(i, big) > dist(w, big) ? i : w), groups[big][0]);
      groups[big] = groups[big].filter((i) => i !== worst);
      groups[c].push(worst);
    }
    const next = groups.map((g, c) =>
      g.length ? { lat: avg(g.map((i) => points[i].lat)), lon: avg(g.map((i) => points[i].lon)) } : centrePts[c]
    );
    const moved = next.some((p, c) => haversineKm(p, centrePts[c]) > 0.01);
    centrePts = next;
    if (!moved) break;
  }
  while (groups.length < days) groups.push([]);
  return groups;
}

const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// Order the stops of one day: nearest neighbour from the base, then 2-opt.
// With a base the day is a loop (base -> stops -> base); without, an open path.
export function orderDay(stops, cost, hasBase) {
  if (stops.length <= 1) return stops.slice();
  const left = new Set(stops);
  const route = [];
  let cur = hasBase ? 0 : stops[0];
  if (!hasBase) { route.push(cur); left.delete(cur); }
  while (left.size) {
    let best = null, bd = Infinity;
    for (const s of left) if (cost(cur, s) < bd) { bd = cost(cur, s); best = s; }
    route.push(best); left.delete(best); cur = best;
  }
  const full = hasBase ? [0, ...route, 0] : route;
  const len = (r) => r.slice(1).reduce((s, x, i) => s + cost(r[i], x), 0);
  let improved = true, guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    const lo = hasBase ? 1 : 0, hi = hasBase ? full.length - 1 : full.length;
    for (let i = lo; i < hi - 1; i++) {
      for (let j = i + 1; j < hi; j++) {
        const cand = [...full.slice(0, i), ...full.slice(i, j + 1).reverse(), ...full.slice(j + 1)];
        if (len(cand) + 1e-9 < len(full)) { full.splice(0, full.length, ...cand); improved = true; }
      }
    }
  }
  return hasBase ? full.slice(1, -1) : full;
}

// Sort days so the trip starts with the area closest to the base.
export function planDays({ base, places, days, matrix }) {
  const hasBase = !!base;
  const origin = base || centroid(places);
  const points = [origin, ...places];
  const m = matrix || matrixFromPoints(points);
  const cost = (i, j) => m[i][j];
  const groups = clusterIntoDays(points, days, cost);
  const ordered = groups.map((g) => orderDay(g, cost, hasBase));
  const dayCost = (r) => {
    if (!r.length) return 0;
    const seq = hasBase ? [0, ...r, 0] : r;
    return seq.slice(1).reduce((s, x, i) => s + cost(seq[i], x), 0);
  };
  const withMeta = ordered.map((r) => ({ stops: r.map((i) => places[i - 1].id), cost: dayCost(r), first: r[0] }));
  withMeta.sort((a, b) => {
    if (!a.stops.length) return 1;
    if (!b.stops.length) return -1;
    return cost(0, a.first) - cost(0, b.first);
  });
  return withMeta.map(({ stops, cost }) => ({ stops, cost }));
}

function centroid(places) {
  if (!places.length) return { lat: 0, lon: 0 };
  return { lat: avg(places.map((p) => p.lat)), lon: avg(places.map((p) => p.lon)) };
}

// Vote tally helpers shared by the page and tests.
export function tally(placeId, votes) {
  let yes = 0, no = 0;
  const yesBy = [], noBy = [];
  for (const v of votes) {
    if (v.place_id !== placeId) continue;
    if (v.value > 0) { yes++; yesBy.push(v.voter); } else if (v.value < 0) { no++; noBy.push(v.voter); }
  }
  const status = yes > no ? "in" : no > yes ? "out" : "undecided";
  return { yes, no, yesBy, noBy, status };
}
