// The Games side of the Crew tab: the trip's points, games happening now, and every game's screen.
// Shared games (everyone on their own phone) are stored on the server and checked every few seconds
// while you're looking; pass-the-phone games run on one phone and only save the points at the end.
import * as GC from "./gamecore.js";
import { BINGO, bingoKind, CHARADES, ANTAKSHARI_LETTERS, LIKELY, AWARDS, challengeFor, WHEEL_PRESETS } from "./gamedata.js";

let A = null; // what the app lends us: S, $, esc, ti, toast, busy, dialog, avatar, isOrg, money, goPhotos
const G = { list: [], board: {}, loaded: false, at: 0, poll: null, open: null, err: false };
export function initGames(api) { A = api; }
const S = () => A.S;
const members = () => (S().data?.members || []).map((m) => m.name);
const esc = (s) => A.esc(s);
const ti = (n, c) => A.ti(n, c);
const store = () => S().store;
const me = () => S().me;
const firstName = (n) => String(n || "").split(" ")[0];

export const GAMES = {
  mafia: { name: "Mafia", icon: "spy", blurb: "Secret roles on everyone's phone. Find the mafia before they find you.", shared: true, min: 4 },
  likely: { name: "Who's most likely to…", icon: "hand-finger", blurb: "Everyone secretly votes for a friend. Then the big reveal.", shared: true },
  truths: { name: "Two truths and a lie", icon: "messages", blurb: "Write three things about you. Can they spot the lie?", shared: true },
  bill: { name: "Guess the bill", icon: "receipt", blurb: "Everyone guesses the total before it comes. Closest wins.", shared: true },
  awards: { name: "Trip awards", icon: "award", blurb: "Vote for Always late, Best photographer and more. Shown in Trip Wrapped.", shared: true },
  bingo: { name: "Travel bingo", icon: "grid-dots", blurb: "Spot things on the way and tick them off. Everyone gets their own card." },
  charades: { name: "Dumb charades", icon: "masks-theater", blurb: "Act it out, no talking. The phone keeps time and score." },
  antakshari: { name: "Antakshari", icon: "music", blurb: "Sing a song starting with the letter. The phone keeps score." },
  trivia: { name: "Trip trivia", icon: "help-circle", blurb: "How well do you know this trip? Six quick questions." },
  wheel: { name: "Spin the wheel", icon: "chart-pie", blurb: "Who picks dinner? Who sits in front? Let the wheel decide." },
};
const PLAY_TOGETHER = ["mafia", "likely", "truths", "bill", "awards"];
const PASS_PHONE = ["bingo", "charades", "antakshari", "trivia", "wheel"];

// ---- loading and the few-second check -------------------------------------------------------------
export async function loadGames(force) {
  if (!S().tripId || !store().listGames) return;
  if (G.trip !== S().tripId) { G.trip = S().tripId; G.list = []; G.board = {}; G.loaded = false; G.at = 0; }
  if (!force && Date.now() - G.at < 1500) return;
  G.at = Date.now();
  try {
    const r = await store().listGames(S().tripId, me());
    const changed = JSON.stringify(r.games.map((g) => [g.id, g.updated_at, g.status])) !== JSON.stringify(G.list.map((g) => [g.id, g.updated_at, g.status]));
    G.list = r.games; G.board = r.board || {}; G.loaded = true; G.err = false;
    if (changed || force) { if (gamesVisible()) renderGames(); refreshOpen(); A.onGames?.(); }
  } catch (e) { if (!G.loaded) { G.err = true; if (gamesVisible()) renderGames(); } }
}
const gamesVisible = () => S().tab === "photos" && S().funPart === "games" && !A.$("tab-photos").hidden;
export function syncGamePoll() {
  const want = gamesVisible() || (G.open && GAMES[G.open.kind]?.shared && !A.$("dialog").hidden);
  if (want && !G.poll) { G.poll = setInterval(() => { if (document.visibilityState === "visible") loadGames(); }, 2500); loadGames(true); }
  if (!want && G.poll) { clearInterval(G.poll); G.poll = null; }
}
export const gameList = () => G.list;
export const tripPoints = () => G.board;
// A shared game that's waiting for me (for the banner on Home)
export function waitingForMe() {
  return G.list.find((g) => g.status === "open" && GAMES[g.kind]?.shared && needsMe(g));
}
function needsMe(g) {
  const s = g.state, m = me();
  if (g.kind === "likely") return s.mine == null;
  if (g.kind === "truths") return g.by !== m && s.mine == null;
  if (g.kind === "bill") return g.by !== m && s.mine == null;
  if (g.kind === "awards") return Object.keys(s.mine || {}).length < s.categories.length;
  if (g.kind === "mafia") return s.phase === "lobby" ? !s.players.includes(m) : s.me?.alive && ((s.phase === "night" && s.me.role !== "villager" && s.me.picked == null) || (s.phase === "day" && s.me.vote === undefined));
  return false;
}
function liveLine(g) {
  const s = g.state, by = firstName(g.by);
  if (g.kind === "mafia") return s.phase === "lobby" ? `${by} is gathering players · ${s.players.length} in` : s.phase === "over" ? `${s.winner === "mafia" ? "The mafia" : "The village"} won` : `Round ${s.round + 1} · ${s.phase === "night" ? "night" : "day"} · ${s.alive.length} left`;
  if (g.kind === "likely") return g.status === "done" ? `${esc(s.q)}` : `${s.voted.length} of ${members().length} voted`;
  if (g.kind === "truths") return g.status === "done" ? `${by}'s lie: "${s.statements[s.lie]}"` : `${by}'s three · ${s.voted.length} guessed`;
  if (g.kind === "bill") return g.status === "done" ? `${s.label}: ${A.money(s.actual, s.currency)}` : `${s.label} · ${s.guessed.length} guessed`;
  if (g.kind === "awards") return g.status === "done" ? `${s.categories.length} awards revealed` : `${s.categories.length} awards · ${s.voted.length} voted`;
  if (g.kind === "wheel") return `${s.title}: ${s.options[s.result]}`;
  if (g.kind === "score") return `${GC.SCORE_GAMES[s.game]}${s.note ? ` · ${s.note}` : ""}`;
  return "";
}
const gameName = (g) => g.kind === "score" ? GC.SCORE_GAMES[g.state.game] : GAMES[g.kind]?.name || "Game";
const gameIcon = (g) => g.kind === "score" ? (GAMES[g.state.game]?.icon || (g.state.game === "challenge" ? "camera" : "trophy")) : GAMES[g.kind]?.icon || "dice-5";

// ---- the Games page ------------------------------------------------------------------------------
export function renderGames() {
  const root = A.$("funGames"); if (!root) return;
  const board = Object.entries(G.board).sort((a, b) => b[1] - a[1]);
  const live = G.list.filter((g) => g.status === "open");
  const recent = G.list.filter((g) => g.status === "done" && g.kind !== "score").slice(0, 6);
  const tile = (k) => `<button class="gm-tile" data-game="${k}"><span class="gm-ic">${ti(GAMES[k].icon)}</span><span class="gm-t"><b>${esc(GAMES[k].name)}</b><small>${esc(GAMES[k].blurb)}</small></span></button>`;
  const today = new Date().toISOString().slice(0, 10);
  const ch = challengeFor(today, S().tripId), chDone = localGet(`gtp-ch-${S().tripId}-${today}`);
  root.innerHTML = `
    <div class="gm-board card-soft">
      <div class="gm-board-h"><span class="gm-ic">${ti("trophy")}</span><div class="grow"><b>Trip points</b><small>${board.length ? "From every game played on this trip" : "Play any game to get on the board"}</small></div></div>
      ${board.length ? `<ol class="gm-rank">${board.slice(0, 5).map(([n, p], i) => `<li class="${i === 0 ? "top" : ""}">${A.avatar(n, "sm")}<span class="grow">${esc(n)}${n === me() ? " <small>(you)</small>" : ""}</span>${i === 0 ? `<span class="gm-crown" aria-label="Leading">${ti("crown")}</span>` : ""}<b>${p}</b></li>`).join("")}</ol>${board.length > 5 ? `<button class="link gm-all" id="gmAll">See everyone</button>` : ""}` : ""}
    </div>
    ${live.length ? `<h2 class="h2 gm-h">Happening now</h2><div class="gm-live">${live.map((g) => `<button class="gm-live-row" data-open="${g.id}"><span class="gm-ic">${ti(gameIcon(g))}</span><span class="grow"><b>${esc(gameName(g))}</b><small>${esc(liveLine(g))}</small></span>${needsMe(g) ? `<span class="pill-n warn">Your turn</span>` : ti("chevron-right")}</button>`).join("")}</div>` : ""}
    <div class="gm-challenge card-soft">
      <div class="gm-board-h"><span class="gm-ic">${ti("camera")}</span><div class="grow"><b>Today's photo challenge</b><small>${esc(ch)}</small></div></div>
      ${chDone ? `<p class="hint gm-done">${ti("check")} Done today. New one tomorrow.</p>` : `<div class="gm-acts"><button class="btn orange small" data-challenge>We did it</button><button class="btn ghost small" data-photos>Upload the photo</button></div>`}
    </div>
    <h2 class="h2 gm-h">Play together</h2><p class="hint gm-sub">Everyone plays on their own phone.</p>
    <div class="gm-grid">${PLAY_TOGETHER.map(tile).join("")}</div>
    <h2 class="h2 gm-h">Pass the phone</h2><p class="hint gm-sub">One phone is enough. Works offline too.</p>
    <div class="gm-grid">${PASS_PHONE.map(tile).join("")}</div>
    ${recent.length ? `<h2 class="h2 gm-h">Recent results</h2><div class="gm-live">${recent.map((g) => `<button class="gm-live-row done" data-open="${g.id}"><span class="gm-ic">${ti(gameIcon(g))}</span><span class="grow"><b>${esc(gameName(g))}</b><small>${esc(liveLine(g))}</small></span>${ti("chevron-right")}</button>`).join("")}</div>` : ""}
    ${G.err ? `<p class="hint">Games couldn't load. Check your connection.</p>` : ""}`;
  root.querySelectorAll("[data-game]").forEach((b) => (b.onclick = () => startGame(b.dataset.game)));
  root.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openGame(b.dataset.open)));
  root.querySelector("[data-challenge]")?.addEventListener("click", challengeDone);
  root.querySelector("[data-photos]")?.addEventListener("click", () => A.goPhotos(true));
  A.$("gmAll")?.addEventListener("click", showBoard);
}
function showBoard() {
  const board = Object.entries(G.board).sort((a, b) => b[1] - a[1]);
  A.dialog(`<h2 class="h2">Trip points</h2><ol class="gm-rank">${board.map(([n, p], i) => `<li class="${i === 0 ? "top" : ""}">${A.avatar(n, "sm")}<span class="grow">${esc(n)}</span><b>${p}</b></li>`).join("")}</ol><button class="btn ghost big" data-x>Close</button>`, (close) => (A.$("dialogBody").querySelector("[data-x]").onclick = close));
}

// The photo challenge card also shows in Photos
export function challengeCardHtml() {
  const today = new Date().toISOString().slice(0, 10);
  if (localGet(`gtp-ch-${S().tripId}-${today}`)) return "";
  return `<div class="gm-challenge card-soft ph-ch"><div class="gm-board-h"><span class="gm-ic">${ti("camera")}</span><div class="grow"><b>Today's photo challenge</b><small>${esc(challengeFor(today, S().tripId))}</small></div></div><div class="gm-acts"><button class="btn orange small" data-challenge>We did it</button></div></div>`;
}
export function wireChallenge(root) { root.querySelector("[data-challenge]")?.addEventListener("click", challengeDone); }
function challengeDone() {
  const today = new Date().toISOString().slice(0, 10), ms = members();
  A.dialog(`<h2 class="h2">Who was in the photo?</h2><p class="hint">Everyone in it gets 2 points.</p>
    <div class="gm-chips" id="chWho">${ms.map((n) => `<button class="chip on" data-n="${esc(n)}" aria-pressed="true">${esc(n)}</button>`).join("")}</div>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="chGo">Save points</button></div>`, (close) => {
    const body = A.$("dialogBody");
    body.querySelectorAll("#chWho .chip").forEach((c) => (c.onclick = () => { c.classList.toggle("on"); c.setAttribute("aria-pressed", String(c.classList.contains("on"))); }));
    body.querySelector("[data-x]").onclick = close;
    A.$("chGo").onclick = (e) => A.busy(e.currentTarget, async () => {
      const who = [...body.querySelectorAll("#chWho .chip.on")].map((c) => c.dataset.n);
      if (!who.length) return A.toast("Pick who was in it");
      await saveScore("challenge", Object.fromEntries(who.map((n) => [n, 2])), challengeFor(today, S().tripId).slice(0, 60));
      localSet(`gtp-ch-${S().tripId}-${today}`, "1"); close(); A.toast("Nice one! Points saved.");
      document.querySelectorAll(".ph-ch").forEach((el) => el.remove()); renderGames(); A.onGames?.();
    });
  });
}

// ---- opening games ---------------------------------------------------------------------------------
export function startGame(kind) {
  if (!me()) return A.toast("Join the trip first");
  ({ mafia: newMafia, likely: newLikely, truths: newTruths, bill: newBill, awards: newAwards, bingo: playBingo, charades: playCharades, antakshari: playAntakshari, trivia: () => playTrivia(), wheel: newWheel })[kind]?.();
}
async function create(setup) {
  const r = await store().newGame(S().tripId, setup, me());
  G.list.unshift(r.game); G.at = 0; loadGames(true);
  return r.game;
}
async function move(g, m) {
  const r = await store().gameMove(S().tripId, g.id, m, me());
  const i = G.list.findIndex((x) => x.id === g.id); if (i >= 0) G.list[i] = r.game;
  G.open = r.game; drawOpen(); loadGames(true);
  return r.game;
}
async function saveScore(game, points, note) {
  const clean = Object.fromEntries(Object.entries(points).filter(([, p]) => p > 0));
  if (!Object.keys(clean).length) return null;
  try { return await create({ kind: "score", game, points: clean, note }); }
  catch (e) { A.toast(e.offline ? "You're offline. Points weren't saved this time." : e.message); return null; }
}
export function openGame(id) {
  const g = G.list.find((x) => x.id === id); if (!g) return;
  G.open = g; drawOpen(true);
}
function refreshOpen() {
  if (!G.open || A.$("dialog").hidden || !A.$("dialogBody").querySelector("[data-gid]")) return;
  const fresh = G.list.find((x) => x.id === G.open.id);
  if (!fresh) return;
  if (fresh.updated_at !== G.open.updated_at || fresh.status !== G.open.status) { G.open = fresh; drawOpen(); }
}
// Draw the open shared game into the dialog (keeps the dialog open when it updates)
function drawOpen(first) {
  const g = G.open; if (!g) return;
  if (!first && (A.$("dialog").hidden || A.$("dialogBody").querySelector("[data-gid]")?.dataset.gid !== g.id)) return;
  const html = `<div class="gm-dlg" data-gid="${g.id}">${({ likely: likelyHtml, truths: truthsHtml, bill: billHtml, awards: awardsHtml, mafia: mafiaHtml, wheel: wheelDoneHtml, score: scoreHtml })[g.kind](g)}</div>`;
  const wire = (close) => {
    const body = A.$("dialogBody");
    body.querySelector("[data-x]")?.addEventListener("click", close);
    body.querySelector("[data-del]")?.addEventListener("click", (e) => A.busy(e.currentTarget, async () => { await store().deleteGame(S().tripId, g.id, me()); G.list = G.list.filter((x) => x.id !== g.id); close(); renderGames(); }));
    ({ likely: wireLikely, truths: wireTruths, bill: wireBill, awards: wireAwards, mafia: wireMafia })[g.kind]?.(g, body, close);
  };
  if (first || A.$("dialog").hidden) { A.dialog(html, wire); watchClose(); }
  else {
    const y = A.$("dialogBody").scrollTop;
    const focusKey = document.activeElement?.dataset?.k;
    A.$("dialogBody").innerHTML = html; wire(() => (A.$("dialog").hidden = true));
    A.$("dialogBody").scrollTop = y;
    if (focusKey) A.$("dialogBody").querySelector(`[data-k="${CSS.escape(focusKey)}"]`)?.focus();
  }
  syncGamePoll();
}
let watching = null;
function watchClose() {
  watching?.disconnect();
  watching = new MutationObserver(() => { if (A.$("dialog").hidden) { watching.disconnect(); watching = null; G.open = null; syncGamePoll(); } });
  watching.observe(A.$("dialog"), { attributes: true, attributeFilter: ["hidden"] });
}
const boss = (g) => g.by === me() || A.isOrg();
const head = (g, sub) => `<div class="gm-dlg-h"><span class="gm-ic">${ti(gameIcon(g))}</span><div class="grow"><h2 class="h2">${esc(gameName(g))}</h2><small>${sub || `Started by ${esc(g.by)}`}</small></div></div>`;
const foot = (g, extra = "") => `<div class="dlg-actions">${boss(g) ? `<button class="btn ghost danger-text" data-del>Remove</button>` : ""}${extra}<button class="btn ghost" data-x>Close</button></div>`;
const personBtn = (n, on, k = "t", extra = "", short = false) => `<button class="gm-person${on ? " on" : ""}" data-${k}="${esc(n)}" data-k="${k}-${esc(n)}" aria-pressed="${on}" ${extra}>${A.avatar(n, "sm")}<span>${esc(n === me() && !short ? `${n} (you)` : n)}</span></button>`;
const bar = (label, n, max, win) => `<div class="gm-bar${win ? " win" : ""}"><span class="gm-bar-l">${label}</span><span class="gm-bar-t"><i style="width:${max ? Math.round((n / max) * 100) : 0}%"></i></span><b>${n}</b></div>`;
const progress = (done, total, word = "voted") => `<p class="gm-prog"><b>${done}</b> of ${total} ${word}</p>`;

// ---- Who's most likely to… ---------------------------------------------------------------------------
function newLikely() {
  const q = LIKELY[Math.floor(Math.random() * LIKELY.length)];
  A.dialog(`<h2 class="h2">Who's most likely to…</h2><p class="hint">Pick a question or write your own. Everyone votes in secret, then it's revealed.</p>
    <label>Question<input id="lkQ" maxlength="120" value="${esc(q)}"></label>
    <button class="btn ghost small" id="lkNew">${ti("dice-5")}Another question</button>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="lkGo">Ask everyone</button></div>`, (close) => {
    A.$("dialogBody").querySelector("[data-x]").onclick = close;
    A.$("lkNew").onclick = () => { A.$("lkQ").value = LIKELY[Math.floor(Math.random() * LIKELY.length)]; };
    A.$("lkGo").onclick = (e) => A.busy(e.currentTarget, async () => { const g = await create({ kind: "likely", question: A.$("lkQ").value }); G.open = g; drawOpen(true); });
  });
}
function likelyHtml(g) {
  const s = g.state, ms = members();
  if (!s.revealed) return `${head(g)}<p class="gm-q">${esc(s.q)}</p>${progress(s.voted.length, ms.length)}
    <div class="gm-people">${ms.map((n) => personBtn(n, s.mine === n)).join("")}</div>
    <p class="hint">${s.mine ? `You picked ${esc(s.mine)}. You can change it until everyone votes.` : "Tap a name. Nobody sees your vote."}</p>
    ${foot(g, boss(g) ? `<button class="btn orange" data-reveal>Reveal now</button>` : "")}`;
  const n = GC.tally(s.votes), rows = Object.entries(n).sort((a, b) => b[1] - a[1]), max = rows[0]?.[1] || 0;
  return `${head(g, "The results are in")}<p class="gm-q">${esc(s.q)}</p>
    ${rows.length ? `<div class="gm-winner">${A.avatar(rows[0][0])}<b>${esc(rows[0][0])}</b><small>${rows[0][1]} vote${rows[0][1] === 1 ? "" : "s"}${rows[1]?.[1] === max ? " (a tie!)" : ""}</small></div>${rows.map(([p, c]) => bar(esc(p), c, max, c === max)).join("")}` : `<p class="hint">Nobody voted.</p>`}
    <div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" data-again>Another question</button></div>`;
}
function wireLikely(g, body, close) {
  body.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => A.busy(b, () => move(g, { type: "vote", target: b.dataset.t }))));
  body.querySelector("[data-reveal]")?.addEventListener("click", (e) => A.busy(e.currentTarget, () => move(g, { type: "reveal" })));
  body.querySelector("[data-again]")?.addEventListener("click", () => { close(); newLikely(); });
}

// ---- Two truths and a lie ------------------------------------------------------------------------------
function newTruths() {
  A.dialog(`<h2 class="h2">Two truths and a lie</h2><p class="hint">Write three things about you: two true, one made up. Tap the lie so we know. The order gets shuffled.</p>
    <div class="gm-truth-form">${[0, 1, 2].map((i) => `<div class="gm-truth-in"><input id="tr${i}" maxlength="120" placeholder="${["I once…", "I have never…", "My secret talent is…"][i]}"><button class="chip" data-lie="${i}" aria-pressed="false">Lie</button></div>`).join("")}</div>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="trGo">Share with everyone</button></div>`, (close) => {
    const body = A.$("dialogBody"); let lie = null;
    body.querySelector("[data-x]").onclick = close;
    body.querySelectorAll("[data-lie]").forEach((b) => (b.onclick = () => { lie = Number(b.dataset.lie); body.querySelectorAll("[data-lie]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); }));
    A.$("trGo").onclick = (e) => A.busy(e.currentTarget, async () => {
      if (lie == null) return A.toast("Tap \"Lie\" next to the made-up one");
      const g = await create({ kind: "truths", statements: [0, 1, 2].map((i) => A.$(`tr${i}`).value), lie }); G.open = g; drawOpen(true);
    });
  });
}
function truthsHtml(g) {
  const s = g.state, mine = g.by === me(), others = members().filter((m) => m !== g.by).length;
  if (!s.revealed) return `${head(g, `${esc(g.by)}'s three. Which one is the lie?`)}${progress(s.voted.length, others, "guessed")}
    <div class="gm-opts">${s.statements.map((t, i) => `<button class="gm-opt${s.mine === i ? " on" : ""}" data-c="${i}" data-k="c-${i}" ${mine ? "disabled" : ""}>${esc(t)}</button>`).join("")}</div>
    <p class="hint">${mine ? "Wait for everyone to guess, then reveal it." : s.mine != null ? "Guess saved. You can change it until the reveal." : "Tap the one you think is made up. 2 points if you're right."}</p>
    ${foot(g, mine || A.isOrg() ? `<button class="btn orange" data-reveal>Reveal the lie</button>` : "")}`;
  const n = {}; for (const c of Object.values(s.votes)) n[c] = (n[c] || 0) + 1;
  const right = Object.entries(s.votes).filter(([, c]) => c === s.lie).map(([v]) => v);
  return `${head(g, `${esc(g.by)}'s lie, revealed`)}<div class="gm-opts">${s.statements.map((t, i) => `<div class="gm-opt ${i === s.lie ? "lie" : "truth"}"><span class="gm-tag">${i === s.lie ? "Lie" : "True"}</span>${esc(t)}<small>${n[i] || 0} guess${n[i] === 1 ? "" : "es"}</small></div>`).join("")}</div>
    <p class="hint">${right.length ? `Spotted it: ${right.map(esc).join(", ")} (+2 each).` : "Nobody spotted it!"} ${g.points[g.by] ? `${esc(g.by)} fooled ${g.points[g.by]} (+${g.points[g.by]}).` : ""}</p>
    <div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" data-again>Write your own</button></div>`;
}
function wireTruths(g, body, close) {
  body.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => A.busy(b, () => move(g, { type: "vote", choice: Number(b.dataset.c) }))));
  body.querySelector("[data-reveal]")?.addEventListener("click", (e) => A.busy(e.currentTarget, () => move(g, { type: "reveal" })));
  body.querySelector("[data-again]")?.addEventListener("click", () => { close(); newTruths(); });
}

// ---- Guess the bill ----------------------------------------------------------------------------------
export function newBill(label = "") {
  if (!me()) return A.toast("Join the trip first");
  const cur = S().data?.trip?.currency || "INR";
  A.dialog(`<h2 class="h2">Guess the bill</h2><p class="hint">Before the bill comes, everyone guesses the total. When it arrives, you enter the real amount. Closest gets 3 points.</p>
    <label>What's the bill for?<input id="blL" maxlength="60" value="${esc(label)}" placeholder="Dinner at the beach shack"></label>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="blGo">Start guessing</button></div>`, (close) => {
    A.$("dialogBody").querySelector("[data-x]").onclick = close;
    A.$("blGo").onclick = (e) => A.busy(e.currentTarget, async () => { const g = await create({ kind: "bill", label: A.$("blL").value, currency: cur }); G.open = g; drawOpen(true); });
  });
}
function billHtml(g) {
  const s = g.state, mine = g.by === me(), cur = s.currency;
  if (s.actual == null) return `${head(g, esc(s.label))}${progress(s.guessed.length, members().length - 1, "guessed")}
    ${mine ? "" : `<form class="gm-row" id="blForm"><input id="blAmt" type="number" inputmode="decimal" min="1" step="any" placeholder="Your guess (${esc(cur)})" value="${s.mine != null ? s.mine / 100 : ""}" aria-label="Your guess"><button class="btn orange">${s.mine != null ? "Change" : "Guess"}</button></form>`}
    <div class="gm-chips">${s.guessed.map((n) => `<span class="chip on">${ti("check")}${esc(n)}</span>`).join("") || `<span class="hint">No guesses yet.</span>`}</div>
    ${mine || A.isOrg() ? `<form class="gm-row gm-close" id="blClose"><input id="blReal" type="number" inputmode="decimal" min="1" step="any" placeholder="Real total (${esc(cur)})" aria-label="Real total"><button class="btn orange">Show results</button></form>` : `<p class="hint">Guesses stay hidden until ${esc(g.by)} enters the real total.</p>`}
    ${foot(g)}`;
  const rows = Object.entries(s.guesses).sort((a, b) => Math.abs(a[1] - s.actual) - Math.abs(b[1] - s.actual));
  return `${head(g, esc(s.label))}<div class="gm-winner"><small>The real total</small><b>${A.money(s.actual, cur)}</b></div>
    <ol class="gm-rank">${rows.map(([n, v]) => `<li class="${g.points[n] === 3 ? "top" : ""}">${A.avatar(n, "sm")}<span class="grow">${esc(n)}<small> guessed ${A.money(v, cur)}</small></span><b>${g.points[n] ? `+${g.points[n]}` : ""}</b></li>`).join("")}</ol>
    <div class="dlg-actions"><button class="btn ghost" data-x>Close</button></div>`;
}
function wireBill(g, body) {
  body.querySelector("#blForm")?.addEventListener("submit", (e) => { e.preventDefault(); A.busy(e.submitter, () => move(g, { type: "guess", amount: A.$("blAmt").value })); });
  body.querySelector("#blClose")?.addEventListener("submit", (e) => { e.preventDefault(); A.busy(e.submitter, () => move(g, { type: "close", amount: A.$("blReal").value })); });
}

// ---- Trip awards ---------------------------------------------------------------------------------------
function newAwards() {
  const picked = new Set(AWARDS.slice(0, 6));
  A.dialog(`<h2 class="h2">Trip awards</h2><p class="hint">Pick the awards. Everyone votes for each one, then you reveal the winners. They show up in Trip Wrapped.</p>
    <div class="gm-chips" id="awPick">${AWARDS.map((a) => `<button class="chip${picked.has(a) ? " on" : ""}" aria-pressed="${picked.has(a)}">${esc(a)}</button>`).join("")}</div>
    <label>Add your own<input id="awOwn" maxlength="50" placeholder="Best singer in the car"></label>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="awGo">Start voting</button></div>`, (close) => {
    const body = A.$("dialogBody");
    body.querySelector("[data-x]").onclick = close;
    body.querySelectorAll("#awPick .chip").forEach((c) => (c.onclick = () => { c.classList.toggle("on"); c.setAttribute("aria-pressed", String(c.classList.contains("on"))); }));
    A.$("awGo").onclick = (e) => A.busy(e.currentTarget, async () => {
      const cats = [...body.querySelectorAll("#awPick .chip.on")].map((c) => c.textContent);
      if (A.$("awOwn").value.trim()) cats.push(A.$("awOwn").value.trim());
      const g = await create({ kind: "awards", categories: cats }); G.open = g; drawOpen(true);
    });
  });
}
function awardsHtml(g) {
  const s = g.state, ms = members();
  if (!s.revealed) {
    const doneN = Object.keys(s.mine || {}).length;
    return `${head(g, `${doneN} of ${s.categories.length} picked by you`)}${progress(s.voted.length, ms.length, "have voted")}
      <div class="gm-awards">${s.categories.map((c, i) => `<div class="gm-award"><b>${ti("award")}${esc(c)}</b><div class="gm-people small">${ms.map((n) => personBtn(n, (s.mine || {})[i] === n, "t", `data-cat="${i}"`, true).replace(`data-k="t-`, `data-k="t${i}-`)).join("")}</div></div>`).join("")}</div>
      ${foot(g, boss(g) ? `<button class="btn orange" data-reveal>Reveal winners</button>` : "")}`;
  }
  return `${head(g, "And the winners are…")}<div class="gm-awards">${GC.awardResults(s).map((r) => `<div class="gm-award won"><small>${esc(r.category)}</small>${r.winners.length ? `<div class="gm-award-w">${r.winners.map((w) => `${A.avatar(w, "sm")}<b>${esc(w)}</b>`).join("")}<span class="gm-vn">${r.votes} vote${r.votes === 1 ? "" : "s"}</span></div>` : `<span class="hint gm-none">No votes</span>`}</div>`).join("")}</div>
    <div class="dlg-actions"><button class="btn ghost" data-x>Close</button></div>`;
}
function wireAwards(g, body) {
  body.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => A.busy(b, () => move(g, { type: "vote", category: Number(b.dataset.cat), target: b.dataset.t }))));
  body.querySelector("[data-reveal]")?.addEventListener("click", (e) => A.busy(e.currentTarget, () => move(g, { type: "reveal" })));
}
// Award winners from the latest revealed awards, for Trip Wrapped
export function awardWinners() {
  const g = G.list.find((x) => x.kind === "awards" && x.state.revealed);
  return g ? GC.awardResults(g.state).filter((r) => r.winners.length) : [];
}

// ---- Mafia -------------------------------------------------------------------------------------------
const ROLE = { mafia: ["Mafia", "spy", "Each night, pick someone to take out. Act normal in the day!"], doctor: ["Doctor", "heart", "Each night, pick someone to save. You can pick yourself."], detective: ["Detective", "eye", "Each night, check if someone is in the mafia."], villager: ["Villager", "users", "Sleep at night. In the day, find the mafia and vote them out."] };
function newMafia() {
  const open = G.list.find((g) => g.kind === "mafia" && g.status === "open");
  if (open) return openGame(open.id);
  A.dialog(`<h2 class="h2">Mafia</h2><p class="hint">Everyone gets a secret role on their phone: mafia, doctor, detective or villager. At night the mafia take someone out. In the day, everyone votes on who they think is mafia. You need at least ${GC.MAFIA_MIN} players, best with 6 or more, sitting together.</p>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="mfGo">Gather players</button></div>`, (close) => {
    A.$("dialogBody").querySelector("[data-x]").onclick = close;
    A.$("mfGo").onclick = (e) => A.busy(e.currentTarget, async () => { const g = await create({ kind: "mafia" }); G.open = g; drawOpen(true); });
  });
}
const mafiaLog = (s) => s.log.length ? `<ul class="gm-log">${[...s.log].reverse().map((l) => `<li>${l.when === "night" ? ti("moon") : ti("sun")}<span>${l.t === "out" ? `<b>${esc(l.who)}</b> ${l.when === "night" ? "was taken out in the night" : `was voted out${l.role ? ` (${ROLE[l.role][0].toLowerCase()})` : ""}`}` : l.t === "saved" ? "The doctor saved someone!" : l.t === "tie" ? "A tie: nobody was voted out" : "A quiet night"}</span></li>`).join("")}</ul>` : "";
function mafiaHtml(g) {
  const s = g.state, m = me(), isBoss = boss(g);
  if (s.phase === "lobby") {
    const inGame = s.players.includes(m);
    return `${head(g, `${s.players.length} player${s.players.length === 1 ? "" : "s"} so far`)}<div class="gm-chips">${s.players.map((p) => `<span class="chip on">${esc(p)}</span>`).join("")}</div>
      <p class="hint">${s.players.length < GC.MAFIA_MIN ? `Waiting for at least ${GC.MAFIA_MIN} players. Everyone opens Crew → Games and taps Join.` : isBoss ? "Everyone in? Start the game when you're ready." : `Waiting for ${esc(g.by)} to start.`}</p>
      ${foot(g, `${inGame ? (m !== g.by ? `<button class="btn ghost" data-leave>Leave</button>` : "") : `<button class="btn orange" data-join>Join</button>`}${isBoss ? `<button class="btn orange" data-start ${s.players.length < GC.MAFIA_MIN ? "disabled" : ""}>Start game</button>` : ""}`)}`;
  }
  if (s.phase === "over") return `${head(g, "Game over")}<div class="gm-winner"><span class="gm-ic big">${ti(s.winner === "mafia" ? "spy" : "users")}</span><b>${s.winner === "mafia" ? "The mafia win!" : "The village wins!"}</b><small>Winners get 5 points each</small></div>
      <ul class="gm-roles">${s.players.map((p) => `<li>${A.avatar(p, "sm")}<span class="grow">${esc(p)}</span><span class="gm-role ${s.roles[p]}">${ROLE[s.roles[p]][0]}</span></li>`).join("")}</ul>${mafiaLog(s)}
      <div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" data-again>Play again</button></div>`;
  const r = s.me.role, playing = !!r;
  const roleCard = playing ? `<details class="gm-rolecard ${r}"><summary>${ti("eye")}Tap to see your role <small>(hide it from others)</small></summary><div><span class="gm-ic big">${ti(ROLE[r][1])}</span><b>You're the ${ROLE[r][0].toLowerCase()}</b><small>${ROLE[r][2]}</small>${s.me.team.length > 1 ? `<small>Your team: ${s.me.team.map(esc).join(", ")}</small>` : ""}${s.me.checks.length ? `<ul class="gm-checks">${s.me.checks.map((c) => `<li>${esc(c.who)}: ${c.mafia ? "<b>mafia</b>" : "not mafia"}</li>`).join("")}</ul>` : ""}</div></details>` : `<p class="hint">You're watching this game.</p>`;
  const alive = s.alive, outNote = playing && !s.me.alive ? `<p class="gm-out">You're out. Watch quietly and don't give anything away!</p>` : "";
  let act = "";
  if (s.phase === "night") {
    const can = playing && s.me.alive && r !== "villager";
    const pool = alive.filter((p) => r === "mafia" ? !s.me.team.includes(p) : r === "detective" ? p !== m : true);
    act = `<div class="gm-phase night">${ti("moon")}<div><b>Night ${s.round + 1}</b><small>${s.waiting ? `Waiting for ${s.waiting} secret pick${s.waiting === 1 ? "" : "s"}…` : "Morning is coming…"}</small></div></div>
      ${can ? `<p class="gm-q small">${r === "mafia" ? "Who do you take out?" : r === "doctor" ? "Who do you save?" : "Who do you check?"}</p><div class="gm-people">${pool.map((p) => personBtn(p, s.me.picked === p)).join("")}</div>` : playing && s.me.alive ? `<p class="hint">Close your eyes. Pretend to tap something so nobody can tell your role.</p><div class="gm-people">${alive.map((p) => personBtn(p, false, "fake")).join("")}</div>` : ""}`;
  } else {
    const can = playing && s.me.alive;
    act = `<div class="gm-phase day">${ti("sun")}<div><b>Day ${s.round}</b><small>Talk it over, then vote. ${s.voted.length} of ${alive.length} voted.</small></div></div>
      ${can ? `<div class="gm-people">${alive.filter((p) => p !== m).map((p) => personBtn(p, s.me.vote === p)).join("")}<button class="gm-person skip${s.me.vote === null ? " on" : ""}" data-skip data-k="skip">${ti("x")}<span>Skip vote</span></button></div>` : ""}`;
  }
  return `${head(g, `${alive.length} still in · ${s.players.length} playing`)}${roleCard}${outNote}${act}${mafiaLog(s)}
    ${foot(g, isBoss ? `<button class="btn ghost" data-next title="If someone isn't picking">${ti("player-skip-forward")}Move on</button>` : "")}`;
}
function wireMafia(g, body, close) {
  const go = (b, mv) => A.busy(b, () => move(g, mv));
  body.querySelector("[data-join]")?.addEventListener("click", (e) => go(e.currentTarget, { type: "join" }));
  body.querySelector("[data-leave]")?.addEventListener("click", (e) => go(e.currentTarget, { type: "leave" }));
  body.querySelector("[data-start]")?.addEventListener("click", (e) => go(e.currentTarget, { type: "start" }));
  body.querySelector("[data-next]")?.addEventListener("click", (e) => go(e.currentTarget, { type: "next" }));
  body.querySelector("[data-skip]")?.addEventListener("click", (e) => go(e.currentTarget, { type: "vote", target: null }));
  body.querySelectorAll("[data-fake]").forEach((b) => (b.onclick = () => { body.querySelectorAll("[data-fake]").forEach((x) => x.classList.toggle("on", x === b)); }));
  body.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => go(b, { type: g.state.phase === "night" ? "night" : "vote", target: b.dataset.t })));
  body.querySelector("[data-again]")?.addEventListener("click", () => { close(); newMafia(); });
}

// ---- Spin the wheel ------------------------------------------------------------------------------------
function newWheel() {
  const ms = members();
  A.dialog(`<h2 class="h2">Spin the wheel</h2>
    <div class="gm-chips" id="whPre">${Object.keys(WHEEL_PRESETS).map((t) => `<button class="chip">${esc(t)}</button>`).join("")}</div>
    <label>Question<input id="whT" maxlength="60" value="Who picks dinner?"></label>
    <label>On the wheel, one per line<textarea id="whO" rows="5" maxlength="700">${esc(ms.join("\n"))}</textarea></label>
    <div class="dlg-actions"><button class="btn ghost" data-x>Cancel</button><button class="btn orange" id="whGo">${ti("chart-pie")}Spin</button></div>`, (close) => {
    const body = A.$("dialogBody");
    body.querySelector("[data-x]").onclick = close;
    body.querySelectorAll("#whPre .chip").forEach((c) => (c.onclick = () => { A.$("whT").value = c.textContent; A.$("whO").value = (WHEEL_PRESETS[c.textContent] || ms).join("\n"); }));
    A.$("whGo").onclick = (e) => A.busy(e.currentTarget, async () => {
      const options = A.$("whO").value.split("\n").map((x) => x.trim()).filter(Boolean);
      let g;
      try { g = await create({ kind: "wheel", title: A.$("whT").value, options }); }
      catch (err) { if (!err.offline) throw err; g = { id: "local", kind: "wheel", by: me(), status: "done", points: {}, state: GC.create("wheel", { title: A.$("whT").value, options }, me(), { members: ms }).state }; }
      if (!g.state) return;
      showSpin(g);
    });
  });
}
function wheelSvg(opts) {
  const n = opts.length, R = 120, cols = ["#f2a65a", "#5b8def", "#9b6ad6", "#3fae74", "#e6b422", "#e3609a", "#2ba3ad", "#a1795d"];
  const seg = (i) => { const a0 = (i / n) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2; return `M0 0 L${R * Math.cos(a0)} ${R * Math.sin(a0)} A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)}Z`; };
  return `<svg viewBox="-130 -130 260 260" class="wh-svg" aria-hidden="true"><g class="wh-rot">${opts.map((o, i) => { const mid = ((i + 0.5) / n) * 360 - 90; return `<path d="${seg(i)}" fill="${cols[i % cols.length]}" stroke="#fff" stroke-width="2"/><text transform="rotate(${mid}) translate(${R * 0.58} 0)" text-anchor="middle" dominant-baseline="middle" font-size="${n > 10 ? 9 : 12}" font-weight="700" fill="#fff">${esc(String(o).slice(0, 12))}</text>`; }).join("")}</g><circle r="16" fill="#fff"/><path d="M-9 -138 L9 -138 L0 -116Z" fill="#16191d"/></svg>`;
}
function showSpin(g) {
  const s = g.state, n = s.options.length;
  A.dialog(`<div class="gm-dlg" data-gid="${g.id}"><h2 class="h2">${esc(s.title)}</h2><div class="wh-box">${wheelSvg(s.options)}</div><p class="gm-q" id="whRes" aria-live="polite">&nbsp;</p><div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" id="whAgain">Spin again</button></div></div>`, (close) => {
    A.$("dialogBody").querySelector("[data-x]").onclick = close;
    A.$("whAgain").onclick = () => { close(); newWheel(); };
    const rot = A.$("dialogBody").querySelector(".wh-rot");
    const target = 360 * 5 + (360 - ((s.result + 0.5) / n) * 360);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rot.style.transition = reduce ? "none" : "transform 3.2s cubic-bezier(.17,.67,.2,1)";
    requestAnimationFrame(() => requestAnimationFrame(() => { rot.style.transform = `rotate(${target}deg)`; }));
    setTimeout(() => { const el = A.$("whRes"); if (el) el.innerHTML = `${ti("confetti")} <b>${esc(s.options[s.result])}</b>`; }, reduce ? 50 : 3300);
  });
}
function wheelDoneHtml(g) { const s = g.state; return `${head(g)}<p class="gm-q">${esc(s.title)}</p><div class="gm-winner"><b>${esc(s.options[s.result])}</b><small>out of ${s.options.length}</small></div><div class="dlg-actions"><button class="btn ghost" data-x>Close</button></div>`; }
function scoreHtml(g) { return `${head(g)}<ol class="gm-rank">${Object.entries(g.points).map(([n, p]) => `<li>${A.avatar(n, "sm")}<span class="grow">${esc(n)}</span><b>+${p}</b></li>`).join("")}</ol><div class="dlg-actions"><button class="btn ghost" data-x>Close</button></div>`; }

// ---- Travel bingo (each person's own card) -------------------------------------------------------------
function seeded(seedStr) { let h = 2166136261; for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
function bingoCard(kind) {
  const day = new Date().toISOString().slice(0, 10), r = seeded(`${S().tripId}|${me()}|${day}|${kind}`);
  const pool = [...BINGO[kind], ...BINGO.road].filter((x, i, a) => a.indexOf(x) === i);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const cells = pool.slice(0, 24); cells.splice(12, 0, "FREE");
  return { day, cells };
}
const LINES = (() => { const L = []; for (let i = 0; i < 5; i++) { L.push([0, 1, 2, 3, 4].map((j) => i * 5 + j)); L.push([0, 1, 2, 3, 4].map((j) => j * 5 + i)); } L.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]); return L; })();
function playBingo(kind = bingoKind(S().data?.trip?.destination || "", S().data?.places || [])) {
  const { day, cells } = bingoCard(kind), key = `gtp-bingo-${S().tripId}-${day}-${kind}`;
  const marked = new Set(JSON.parse(localGet(key) || "[12]")), claimed = () => localGet(key + "-won");
  const draw = () => {
    const lines = LINES.filter((l) => l.every((i) => marked.has(i))).length;
    A.$("dialogBody").innerHTML = `<h2 class="h2">Travel bingo</h2><div class="seg small" id="bgKind">${["road", "beach", "hills", "city"].map((k) => `<button class="${k === kind ? "on" : ""}" data-kind="${k}" aria-pressed="${k === kind}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
      <p class="hint">Your own card for today. Tap a square when you spot it. A full line (across, down or corner to corner) wins 5 points.</p>
      <div class="bg-grid" role="grid">${cells.map((c, i) => `<button class="bg-cell${marked.has(i) ? " on" : ""}${i === 12 ? " free" : ""}" data-i="${i}" aria-pressed="${marked.has(i)}" ${i === 12 ? "disabled" : ""}>${i === 12 ? ti("star") : esc(c)}</button>`).join("")}</div>
      ${lines ? `<div class="gm-winner bingo">${ti("confetti")}<b>BINGO!</b><small>${lines} line${lines === 1 ? "" : "s"}</small>${claimed() ? `<small>Points saved</small>` : `<button class="btn orange" id="bgClaim">Save 5 points</button>`}</div>` : ""}
      <div class="dlg-actions"><button class="btn ghost" id="bgReset">Clear card</button><button class="btn ghost" data-x>Close</button></div>`;
    wire();
  };
  const wire = () => {
    const body = A.$("dialogBody");
    body.querySelector("[data-x]").onclick = () => (A.$("dialog").hidden = true);
    body.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => { const i = Number(b.dataset.i); marked.has(i) ? marked.delete(i) : marked.add(i); localSet(key, JSON.stringify([...marked])); draw(); }));
    body.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => playBingo(b.dataset.kind)));
    A.$("bgReset").onclick = () => { marked.clear(); marked.add(12); localSet(key, "[12]"); draw(); };
    A.$("bgClaim")?.addEventListener("click", (e) => A.busy(e.currentTarget, async () => { if (await saveScore("bingo", { [me()]: 5 }, `${kind} card`)) { localSet(key + "-won", "1"); A.toast("Bingo! 5 points saved."); draw(); } }));
  };
  A.dialog("<div></div>"); draw();
}

// ---- teams for charades and antakshari ---------------------------------------------------------------
function splitTeams(names) { const a = [...names]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return [a.filter((_, i) => i % 2 === 0), a.filter((_, i) => i % 2 === 1)]; }
function teamSetup(title, intro, extra, onGo) {
  let teams = splitTeams(members());
  const draw = () => {
    A.$("dialogBody").innerHTML = `<h2 class="h2">${esc(title)}</h2><p class="hint">${esc(intro)}</p>
      <div class="gm-teams">${teams.map((t, i) => `<div class="gm-team t${i}"><b>Team ${i + 1}</b>${t.map((n) => `<button class="chip" data-mv="${esc(n)}" title="Move to the other team">${esc(n)}</button>`).join("") || `<span class="hint">Nobody</span>`}</div>`).join("")}</div>
      <p class="hint small">Tap a name to move it to the other team.</p>${extra || ""}
      <div class="dlg-actions"><button class="btn ghost" id="tmShuf">${ti("dice-5")}Shuffle</button><button class="btn orange" id="tmGo">Start</button></div>`;
    const body = A.$("dialogBody");
    body.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => { const n = b.dataset.mv, from = teams[0].includes(n) ? 0 : 1; teams[from] = teams[from].filter((x) => x !== n); teams[1 - from].push(n); draw(); }));
    A.$("tmShuf").onclick = () => { teams = splitTeams(members()); draw(); };
    A.$("tmGo").onclick = () => { if (!teams[0].length || !teams[1].length) return A.toast("Each team needs someone"); onGo(teams, body); };
  };
  A.dialog("<div></div>"); draw();
}
function timer(sec, el, onEnd) {
  let left = sec; el.textContent = left;
  const t = setInterval(() => { if (A.$("dialog").hidden) return clearInterval(t); left--; el.textContent = Math.max(0, left); el.classList.toggle("warn", left <= 10); if (left <= 0) { clearInterval(t); onEnd(); } }, 1000);
  return () => clearInterval(t);
}
async function saveTeams(game, teams, score, note) {
  const points = {}; teams.forEach((t, i) => t.forEach((n) => (points[n] = Math.min(30, score[i]))));
  const r = await saveScore(game, points, note);
  if (r) A.toast("Points saved for both teams");
}
const resultHtml = (teams, score) => `<div class="gm-score">${teams.map((t, i) => `<div class="gm-team t${i}${score[i] > score[1 - i] ? " win" : ""}"><small>Team ${i + 1}</small><b>${score[i]}</b><span>${t.map(esc).join(", ")}</span></div>`).join("")}</div>`;

// ---- Dumb charades -----------------------------------------------------------------------------------
function playCharades() {
  teamSetup("Dumb charades", "Each turn, one person acts out what's on the phone for their team. No talking! 60 seconds a turn.",
    `<label>What to act out<select id="chCat">${Object.keys(CHARADES).map((c) => `<option>${esc(c)}</option>`).join("")}<option value="mix">A mix of everything</option></select></label>`,
    (teams, body) => {
      const cat = body.querySelector("#chCat").value;
      const words = (cat === "mix" ? Object.values(CHARADES).flat() : CHARADES[cat]).slice().sort(() => Math.random() - 0.5);
      const score = [0, 0]; let turn = 0, round = 1; const ROUNDS = 3;
      const next = () => words.length ? words.pop() : "You've done them all!";
      const between = () => {
        const done = round > ROUNDS && turn === 0;
        A.$("dialogBody").innerHTML = `<h2 class="h2">${done ? "Final score" : `Round ${round} of ${ROUNDS}`}</h2>${resultHtml(teams, score)}
          ${done ? `<div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" id="chSave">Save points</button></div>` : `<p class="gm-q small">Team ${turn + 1}, pick someone to act. Pass them the phone, words hidden.</p><div class="dlg-actions"><button class="btn ghost" id="chEnd">End game</button><button class="btn orange big" id="chTurn">Start 60 seconds</button></div>`}`;
        const b = A.$("dialogBody");
        b.querySelector("[data-x]")?.addEventListener("click", () => (A.$("dialog").hidden = true));
        A.$("chSave")?.addEventListener("click", async (e) => A.busy(e.currentTarget, async () => { await saveTeams("charades", teams, score, cat === "mix" ? "Everything" : cat); A.$("dialog").hidden = true; }));
        A.$("chEnd")?.addEventListener("click", () => { round = ROUNDS + 1; turn = 0; between(); });
        A.$("chTurn")?.addEventListener("click", play);
      };
      const play = () => {
        let word = next();
        A.$("dialogBody").innerHTML = `<div class="gm-act t${turn}"><div class="gm-act-top"><small>Team ${turn + 1} acting</small><span class="gm-timer" id="chT" role="timer" aria-live="off">60</span></div><p class="gm-word" id="chW">${esc(word)}</p><small class="gm-act-n">Got: <b id="chN">0</b></small>
          <div class="gm-act-btns"><button class="btn ghost big" id="chSkip">Skip</button><button class="btn orange big" id="chGot">${ti("check")}Got it</button></div></div>`;
        let got = 0;
        const stop = timer(60, A.$("chT"), () => { score[turn] += got; if (turn === 1) round++; turn = 1 - turn; between(); });
        A.$("chGot").onclick = () => { got++; A.$("chN").textContent = got; word = next(); A.$("chW").textContent = word; navigator.vibrate?.(30); };
        A.$("chSkip").onclick = () => { word = next(); A.$("chW").textContent = word; };
        void stop;
      };
      between();
    });
}

// ---- Antakshari scorekeeper --------------------------------------------------------------------------
function playAntakshari() {
  teamSetup("Antakshari", "Teams take turns singing a song that starts with the letter on screen. 30 seconds to start singing. No lyrics here, just the score.", "", (teams) => {
    const score = [0, 0]; let turn = 0, letter = null, stop = null;
    const newLetter = () => { let l; do { l = ANTAKSHARI_LETTERS[Math.floor(Math.random() * ANTAKSHARI_LETTERS.length)]; } while (l === letter); letter = l; };
    const draw = () => {
      A.$("dialogBody").innerHTML = `<div class="gm-act t${turn}"><div class="gm-act-top"><small>Team ${turn + 1}'s turn</small><span class="gm-timer" id="anT" role="timer">30</span></div>
        <p class="gm-word letter">${esc(letter)}</p><small class="gm-act-n">Sing a song starting with this letter</small>
        <div class="gm-act-btns"><button class="btn ghost big" id="anMiss">Couldn't</button><button class="btn orange big" id="anSang">${ti("music")}Sang it</button></div></div>
        ${resultHtml(teams, score)}
        <div class="dlg-actions"><button class="btn ghost" id="anEnd">End and save points</button></div>`;
      stop?.(); stop = timer(30, A.$("anT"), () => { A.toast(`Time's up for team ${turn + 1}`); turn = 1 - turn; newLetter(); draw(); });
      A.$("anSang").onclick = () => { score[turn]++; turn = 1 - turn; newLetter(); draw(); };
      A.$("anMiss").onclick = () => { turn = 1 - turn; newLetter(); draw(); };
      A.$("anEnd").onclick = (e) => { stop?.(); A.busy(e.currentTarget, async () => { await saveTeams("antakshari", teams, score, ""); A.$("dialog").hidden = true; }); };
    };
    newLetter(); draw();
  });
}

// ---- Trip trivia ---------------------------------------------------------------------------------------
const CAT_WORD = { beach: "Beach", food: "Food and drink", sight: "Sight", nature: "Nature", night: "Nightlife", shop: "Shopping", stay: "Stay", activity: "Activity", other: "Other" };
function triviaQuestions(placeId) {
  const d = S().data, ms = members(), places = (d.places || []).filter((p) => p.category !== "stay"), plan = d.trip.plan;
  const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const opts = (right, pool, n = 4) => shuffle([right, ...shuffle(pool.filter((x) => x !== right)).slice(0, n - 1)]);
  const Q = [];
  const focus = placeId ? places.filter((p) => p.id === placeId) : [];
  for (const p of [...focus, ...shuffle(places)]) {
    if (p.added_by && ms.length > 1) Q.push({ q: `Who added ${p.name}?`, a: p.added_by, o: opts(p.added_by, ms), place: p.id });
    const day = plan?.days?.findIndex((x) => x.stops?.includes(p.id));
    if (day >= 0 && plan.days.length > 1) Q.push({ q: `Which day is ${p.name} planned for?`, a: `Day ${day + 1}`, o: opts(`Day ${day + 1}`, plan.days.map((_, i) => `Day ${i + 1}`)), place: p.id });
    if (CAT_WORD[p.category]) Q.push({ q: `What kind of place is ${p.name}?`, a: CAT_WORD[p.category], o: opts(CAT_WORD[p.category], Object.values(CAT_WORD).slice(0, 7)), place: p.id });
  }
  const likes = {}; for (const v of d.votes || []) if (v.value > 0) likes[v.place_id] = (likes[v.place_id] || 0) + 1;
  const top = Object.entries(likes).sort((a, b) => b[1] - a[1]);
  if (top.length > 2 && top[0][1] > top[1][1]) { const p = places.find((x) => x.id === top[0][0]); if (p) Q.push({ q: "Which place got the most likes?", a: p.name, o: opts(p.name, places.map((x) => x.name)) }); }
  const paid = {}; for (const e of d.expenses || []) if (e.kind !== "payment" && e.paid_by) paid[e.paid_by] = (paid[e.paid_by] || 0) + (e.amount || 0);
  const tp = Object.entries(paid).sort((a, b) => b[1] - a[1]);
  if (tp.length > 1 && tp[0][1] > tp[1][1]) Q.push({ q: "Who has paid the most so far?", a: tp[0][0], o: opts(tp[0][0], ms) });
  if (places.length > 3) { const n = places.length; Q.push({ q: "How many places are on the trip's list?", a: String(n), o: shuffle([n, n + 2, Math.max(1, n - 3), n + 5].map(String)) }); }
  const seen = new Set(), out = [], usedPlaces = {};
  for (const q of Q) { if (seen.has(q.q) || q.o.length < 2) continue; if (q.place && (usedPlaces[q.place] || 0) >= (q.place === placeId ? 3 : 1)) continue; seen.add(q.q); usedPlaces[q.place] = (usedPlaces[q.place] || 0) + 1; out.push(q); }
  const focusQs = out.filter((q) => q.place === placeId), rest = shuffle(out.filter((q) => q.place !== placeId || !placeId));
  return [...focusQs, ...rest].slice(0, 6);
}
export function playTrivia(placeId) {
  if (!me()) return A.toast("Join the trip first");
  const qs = triviaQuestions(placeId);
  if (qs.length < 3) return A.toast("Add a few more places first. The questions come from your trip.");
  let i = 0, right = 0;
  const draw = (picked) => {
    const q = qs[i];
    A.$("dialogBody").innerHTML = `<div class="gm-dlg"><div class="gm-dlg-h"><span class="gm-ic">${ti("help-circle")}</span><div class="grow"><h2 class="h2">Trip trivia</h2><small>Question ${i + 1} of ${qs.length} · ${right} right</small></div></div>
      <p class="gm-q">${esc(q.q)}</p><div class="gm-opts">${q.o.map((o) => `<button class="gm-opt${picked != null ? (o === q.a ? " right" : o === picked ? " wrong" : "") : ""}" data-o="${esc(o)}" ${picked != null ? "disabled" : ""}>${esc(o)}</button>`).join("")}</div>
      <div class="dlg-actions"><button class="btn ghost" data-x>Quit</button>${picked != null ? `<button class="btn orange" id="tvNext">${i + 1 < qs.length ? "Next" : "See score"}</button>` : ""}</div></div>`;
    const body = A.$("dialogBody");
    body.querySelector("[data-x]").onclick = () => (A.$("dialog").hidden = true);
    body.querySelectorAll("[data-o]").forEach((b) => (b.onclick = () => { if (b.dataset.o === q.a) { right++; navigator.vibrate?.(30); } draw(b.dataset.o); }));
    A.$("tvNext")?.addEventListener("click", () => { i++; if (i < qs.length) draw(); else end(); });
  };
  const end = () => {
    A.$("dialogBody").innerHTML = `<div class="gm-dlg"><h2 class="h2">Trip trivia</h2><div class="gm-winner"><b>${right} / ${qs.length}</b><small>${right === qs.length ? "Perfect! You know this trip inside out." : right >= qs.length / 2 ? "Not bad at all." : "Time to read the plan again!"}</small></div>
      <div class="dlg-actions"><button class="btn ghost" data-x>Close</button><button class="btn orange" id="tvAgain">Play again</button></div></div>`;
    A.$("dialogBody").querySelector("[data-x]").onclick = () => (A.$("dialog").hidden = true);
    A.$("tvAgain").onclick = () => playTrivia(placeId);
    if (right) saveScore("trivia", { [me()]: right }, `${right} of ${qs.length}`).then((r) => r && A.toast(`${right} point${right === 1 ? "" : "s"} saved`));
  };
  A.dialog("<div></div>"); draw();
}

function localGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localSet(k, v) { try { localStorage.setItem(k, v); } catch {} }
