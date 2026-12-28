// Group games: the rules, shared by the server (src/games.js), the demo and the tests.
// Every game is { kind, state, status: "open"|"done", points: {name: n} }. Pure functions only:
// create(kind, setup, who, ctx) and act(game, who, action, ctx) return a new game or { error }.
// view(game, who) hides what that person mustn't see (others' guesses, roles, the lie).
// ctx = { members: [names], isOrganizer, rand: () => 0..1 }

export const SHARED = ["wheel", "likely", "truths", "bill", "awards", "mafia"];
export const SCORE_GAMES = { bingo: "Travel bingo", charades: "Dumb charades", antakshari: "Antakshari", trivia: "Trip trivia", challenge: "Photo challenge" };
const MAX_SCORE = 30;
const str = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const pick = (arr, rand) => arr[Math.floor(rand() * arr.length)];
function shuffle(arr, rand) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const clone = (x) => JSON.parse(JSON.stringify(x));
const isMember = (ctx, n) => (ctx.members || []).includes(n);
// Plurality winner of {voter: target}; null on a tie or no votes.
export function topOf(votes) {
  const n = {}; for (const t of Object.values(votes || {})) if (t != null) n[t] = (n[t] || 0) + 1;
  const sorted = Object.entries(n).sort((a, b) => b[1] - a[1]);
  if (!sorted.length || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
  return sorted[0][0];
}
export function tally(votes) { const n = {}; for (const t of Object.values(votes || {})) if (t != null) n[t] = (n[t] || 0) + 1; return n; }

export function create(kind, setup = {}, who, ctx) {
  const rand = ctx.rand || Math.random;
  if (!who) return { error: "Join the trip first" };
  const g = { kind, status: "open", points: {}, by: who };
  if (kind === "wheel") {
    const options = [...new Set((setup.options || []).map((o) => str(o, 40)).filter(Boolean))].slice(0, 16);
    if (options.length < 2) return { error: "Add at least two things to spin" };
    return { ...g, status: "done", state: { title: str(setup.title, 60) || "Spin the wheel", options, result: Math.floor(rand() * options.length) } };
  }
  if (kind === "likely") {
    const q = str(setup.question, 120); if (!q) return { error: "Write the question" };
    return { ...g, state: { q, votes: {}, revealed: false } };
  }
  if (kind === "truths") {
    const st = (setup.statements || []).map((s) => str(s, 120));
    if (st.length !== 3 || st.some((s) => !s)) return { error: "Write all three" };
    const lie = Number(setup.lie); if (![0, 1, 2].includes(lie)) return { error: "Pick which one is the lie" };
    const order = shuffle([0, 1, 2], rand);
    return { ...g, state: { statements: order.map((i) => st[i]), lie: order.indexOf(lie), votes: {}, revealed: false } };
  }
  if (kind === "bill") {
    return { ...g, state: { label: str(setup.label, 60) || "This bill", currency: str(setup.currency, 3).toUpperCase() || "INR", guesses: {}, actual: null } };
  }
  if (kind === "awards") {
    const cats = [...new Set((setup.categories || []).map((c) => str(c, 50)).filter(Boolean))].slice(0, 12);
    if (cats.length < 1) return { error: "Pick at least one award" };
    return { ...g, state: { categories: cats, votes: {}, revealed: false } };
  }
  if (kind === "mafia") return { ...g, state: { phase: "lobby", players: [who], roles: {}, alive: [], round: 0, night: {}, votes: {}, checks: {}, log: [], winner: null } };
  if (kind === "score") {
    const game = SCORE_GAMES[setup.game] ? setup.game : null; if (!game) return { error: "Unknown game" };
    const points = {};
    for (const [name, p] of Object.entries(setup.points || {})) {
      const n = Math.max(0, Math.min(MAX_SCORE, Math.round(Number(p) || 0)));
      if (n && isMember(ctx, name)) points[name] = n;
    }
    if (!Object.keys(points).length) return { error: "No points to save" };
    return { ...g, status: "done", points, state: { game, note: str(setup.note, 80) } };
  }
  return { error: "Unknown game" };
}

export function act(game, who, a = {}, ctx) {
  const rand = ctx.rand || Math.random;
  if (!who) return { error: "Join the trip first" };
  const g = clone(game), s = g.state;
  const boss = who === g.by || ctx.isOrganizer;
  if (g.status === "done" && a.type !== "noop") return { error: "This game has finished" };
  switch (g.kind) {
    case "likely": {
      if (a.type === "vote") { if (!isMember(ctx, a.target)) return { error: "Pick someone in the trip" }; s.votes[who] = a.target; }
      else if (a.type === "reveal") { if (!boss && Object.keys(s.votes).length < (ctx.members || []).length) return { error: "Waiting for everyone to vote" }; }
      else return { error: "Unknown move" };
      if (a.type === "reveal" || Object.keys(s.votes).length >= (ctx.members || []).length) { s.revealed = true; g.status = "done"; }
      return g;
    }
    case "truths": {
      if (a.type === "vote") {
        if (who === g.by) return { error: "You know the answer!" };
        if (![0, 1, 2].includes(Number(a.choice))) return { error: "Pick one" };
        s.votes[who] = Number(a.choice);
      } else if (a.type !== "reveal" || !boss) return { error: "Only whoever wrote them can reveal" };
      const others = (ctx.members || []).filter((m) => m !== g.by).length;
      if (a.type === "reveal" || Object.keys(s.votes).length >= others) {
        s.revealed = true; g.status = "done";
        for (const [v, c] of Object.entries(s.votes)) if (c === s.lie) g.points[v] = (g.points[v] || 0) + 2; else g.points[g.by] = (g.points[g.by] || 0) + 1;
      }
      return g;
    }
    case "bill": {
      if (a.type === "guess") { const n = Math.round(Number(a.amount) * 100); if (!(n > 0) || n > 1e11) return { error: "Guess an amount" }; s.guesses[who] = n; return g; }
      if (a.type === "close") {
        if (!boss) return { error: "Only whoever started it can enter the real total" };
        const n = Math.round(Number(a.amount) * 100); if (!(n > 0)) return { error: "Enter the real total" };
        s.actual = n; g.status = "done";
        const ranked = Object.entries(s.guesses).sort((x, y) => Math.abs(x[1] - n) - Math.abs(y[1] - n));
        if (ranked[0]) g.points[ranked[0][0]] = 3;
        if (ranked[1] && Math.abs(ranked[1][1] - n) !== Math.abs(ranked[0][1] - n)) g.points[ranked[1][0]] = 1;
        else if (ranked[1]) g.points[ranked[1][0]] = 3; // a tie for closest: both win
        return g;
      }
      return { error: "Unknown move" };
    }
    case "awards": {
      if (a.type === "vote") {
        const i = Number(a.category); if (!(i >= 0 && i < s.categories.length)) return { error: "Unknown award" };
        if (!isMember(ctx, a.target)) return { error: "Pick someone in the trip" };
        (s.votes[who] ||= {})[i] = a.target; return g;
      }
      if (a.type === "reveal") { if (!boss) return { error: "Only whoever started the awards can reveal them" }; s.revealed = true; g.status = "done"; return g; }
      return { error: "Unknown move" };
    }
    case "mafia": return mafiaAct(g, who, a, ctx, rand, boss);
  }
  return { error: "Nothing to do in this game" };
}

// Who won each award, once revealed: [{ category, winner, votes }]
export function awardResults(state) {
  return state.categories.map((category, i) => {
    const v = {}; for (const [voter, picks] of Object.entries(state.votes || {})) if (picks[i] != null) v[voter] = picks[i];
    const n = tally(v), top = Math.max(0, ...Object.values(n));
    const winners = Object.keys(n).filter((k) => n[k] === top && top > 0);
    return { category, winners, votes: top };
  });
}

// ---- Mafia ----------------------------------------------------------------------------------------
// Roles: mafia (1, or 2 from 7 players), doctor, detective, the rest villagers.
// Night: mafia pick someone, the doctor saves someone, the detective checks someone. When everyone with
// a job has picked (or whoever started presses "Move on"), the night ends. Day: everyone alive votes; the
// most votes is out (a tie means nobody). Mafia win when they're as many as everyone else; village wins
// when no mafia are left.
export const MAFIA_MIN = 4;
function mafiaWinner(s) {
  const m = s.alive.filter((p) => s.roles[p] === "mafia").length;
  if (!m) return "village";
  if (m >= s.alive.length - m) return "mafia";
  return null;
}
function endNight(s) {
  const { kill, save } = s.night;
  s.round++;
  if (kill && kill !== save) { s.alive = s.alive.filter((p) => p !== kill); s.log.push({ r: s.round, t: "out", who: kill, when: "night" }); }
  else s.log.push({ r: s.round, t: kill ? "saved" : "quiet", when: "night" });
  if (s.night.check) s.checks[s.night.check.by] = [...(s.checks[s.night.check.by] || []), { who: s.night.check.who, mafia: s.roles[s.night.check.who] === "mafia" }];
  s.night = {}; s.votes = {}; s.phase = "day";
}
function endDay(s) {
  const out = topOf(Object.fromEntries(Object.entries(s.votes).filter(([v]) => s.alive.includes(v))));
  if (out) { s.alive = s.alive.filter((p) => p !== out); s.log.push({ r: s.round, t: "out", who: out, when: "day", role: s.roles[out] }); }
  else s.log.push({ r: s.round, t: "tie", when: "day" });
  s.votes = {}; s.phase = "night";
}
function nightReady(s) {
  const alive = (r) => s.alive.some((p) => s.roles[p] === r);
  return !!s.night.kill && (!alive("doctor") || s.night.save !== undefined) && (!alive("detective") || !!s.night.check);
}
function finish(g) {
  const s = g.state, w = mafiaWinner(s);
  if (!w) return;
  s.winner = w; s.phase = "over"; g.status = "done";
  for (const p of s.players) if ((s.roles[p] === "mafia") === (w === "mafia")) g.points[p] = 5;
}
function mafiaAct(g, who, a, ctx, rand, boss) {
  const s = g.state;
  if (a.type === "join") {
    if (s.phase !== "lobby") return { error: "The game has started" };
    if (!isMember(ctx, who)) return { error: "Join the trip first" };
    if (!s.players.includes(who)) { if (s.players.length >= 20) return { error: "The game is full" }; s.players.push(who); }
    return g;
  }
  if (a.type === "leave") { if (s.phase !== "lobby") return { error: "The game has started" }; s.players = s.players.filter((p) => p !== who); return g; }
  if (a.type === "start") {
    if (!boss) return { error: "Only whoever started the game can begin it" };
    if (s.phase !== "lobby") return { error: "Already started" };
    if (s.players.length < MAFIA_MIN) return { error: `You need at least ${MAFIA_MIN} players` };
    const order = shuffle(s.players, rand), nm = s.players.length >= 7 ? 2 : 1;
    order.forEach((p, i) => { s.roles[p] = i < nm ? "mafia" : i === nm ? "doctor" : i === nm + 1 ? "detective" : "villager"; });
    s.alive = [...s.players]; s.phase = "night"; s.round = 0;
    return g;
  }
  if (!s.players.includes(who) && a.type !== "next") return { error: "You're not in this game" };
  const role = s.roles[who], alive = s.alive.includes(who);
  if (a.type === "night") {
    if (s.phase !== "night") return { error: "It's not night" };
    if (!alive) return { error: "You're out of the game" };
    if (!s.alive.includes(a.target)) return { error: "Pick someone still in the game" };
    if (role === "mafia") { if (s.roles[a.target] === "mafia") return { error: "Pick someone outside the mafia" }; s.night.kill = a.target; }
    else if (role === "doctor") s.night.save = a.target;
    else if (role === "detective") { if (a.target === who) return { error: "Check someone else" }; s.night.check = { by: who, who: a.target }; }
    else return { error: "Villagers sleep at night" };
    if (nightReady(s)) { endNight(s); finish(g); }
    return g;
  }
  if (a.type === "vote") {
    if (s.phase !== "day") return { error: "Voting is during the day" };
    if (!alive) return { error: "You're out of the game" };
    if (a.target !== null && !s.alive.includes(a.target)) return { error: "Pick someone still in the game" };
    s.votes[who] = a.target;
    if (s.alive.every((p) => p in s.votes)) { endDay(s); finish(g); }
    return g;
  }
  if (a.type === "next") {
    if (!boss) return { error: "Only whoever started the game can move it on" };
    if (s.phase === "night") { if (!s.night.kill) s.night.kill = null; endNight(s); finish(g); }
    else if (s.phase === "day") { endDay(s); finish(g); }
    else return { error: "Nothing to move on" };
    return g;
  }
  return { error: "Unknown move" };
}

// What one person may see of a game.
export function view(game, who) {
  const g = clone(game), s = g.state;
  if (g.kind === "truths" && !s.revealed) { delete s.lie; s.voted = Object.keys(s.votes); s.mine = s.votes[who] ?? null; delete s.votes; }
  if (g.kind === "likely" && !s.revealed) { s.voted = Object.keys(s.votes); s.mine = s.votes[who] ?? null; delete s.votes; }
  if (g.kind === "bill" && s.actual == null) { s.guessed = Object.keys(s.guesses); s.mine = s.guesses[who] ?? null; delete s.guesses; }
  if (g.kind === "awards" && !s.revealed) { s.voted = Object.keys(s.votes); s.mine = s.votes[who] || {}; delete s.votes; }
  if (g.kind === "mafia" && s.phase !== "over") {
    const role = s.roles[who] || null;
    s.me = { role, alive: s.alive.includes(who), team: role === "mafia" ? s.players.filter((p) => s.roles[p] === "mafia") : [], checks: s.checks[who] || [] };
    if (s.phase === "night") {
      s.me.picked = role === "mafia" ? s.night.kill ?? null : role === "doctor" ? s.night.save ?? null : role === "detective" ? s.night.check?.who ?? null : null;
      s.waiting = ["mafia", "doctor", "detective"].filter((r) => s.alive.some((p) => s.roles[p] === r) && (r === "mafia" ? !s.night.kill : r === "doctor" ? s.night.save === undefined : !s.night.check)).length;
    }
    if (s.phase === "day") { s.voted = Object.keys(s.votes); s.me.vote = s.votes[who] ?? undefined; delete s.votes; }
    delete s.roles; delete s.night; delete s.checks;
    if (s.phase === "night") delete s.votes;
  }
  return g;
}

export function board(games) {
  const b = {};
  for (const g of games) if (g.status === "done") for (const [n, p] of Object.entries(g.points || {})) b[n] = (b[n] || 0) + p;
  return b;
}
