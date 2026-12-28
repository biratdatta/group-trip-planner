import test from "node:test";
import assert from "node:assert/strict";
import { create, act, view, board, awardResults, topOf } from "../public/js/gamecore.js";
const members = ["Asha", "Kabir", "Meera", "Rohan", "Tara"];
let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ctx = { members, rand };
const ok = (g) => { assert.ok(!g.error, g.error); return g; };

test("wheel picks one of the options at once", () => {
  const g = ok(create("wheel", { options: ["Asha", "Kabir", ""] }, "Asha", ctx));
  assert.equal(g.status, "done"); assert.equal(g.state.options.length, 2); assert.ok(g.state.result < 2);
  assert.ok(create("wheel", { options: ["x"] }, "Asha", ctx).error);
});
test("who's most likely: votes hidden until everyone voted", () => {
  let g = ok(create("likely", { question: "Who will lose their phone?" }, "Asha", ctx));
  for (const m of members.slice(0, 4)) g = ok(act(g, m, { type: "vote", target: "Kabir" }, ctx));
  const v = view(g, "Asha"); assert.equal(v.state.votes, undefined); assert.equal(v.state.voted.length, 4); assert.equal(v.state.mine, "Kabir");
  assert.ok(act(g, "Kabir", { type: "reveal" }, ctx).error, "a non-starter can't reveal early");
  assert.ok(act(g, "Tara", { type: "vote", target: "Nobody" }, ctx).error);
  g = ok(act(g, "Tara", { type: "vote", target: "Meera" }, ctx));
  assert.equal(g.status, "done"); assert.equal(topOf(g.state.votes), "Kabir");
});
test("two truths: the lie stays hidden, points for spotting it", () => {
  let g = ok(create("truths", { statements: ["I can swim", "I've been to Goa", "I hate fish"], lie: 2 }, "Asha", ctx));
  assert.equal(g.state.statements[g.state.lie], "I hate fish");
  assert.equal(view(g, "Kabir").state.lie, undefined);
  assert.ok(act(g, "Asha", { type: "vote", choice: 0 }, ctx).error);
  const lie = g.state.lie, wrong = (lie + 1) % 3;
  g = ok(act(g, "Kabir", { type: "vote", choice: lie }, ctx));
  g = ok(act(g, "Meera", { type: "vote", choice: wrong }, ctx));
  g = ok(act(g, "Asha", { type: "reveal" }, ctx));
  assert.deepEqual(g.points, { Kabir: 2, Asha: 1 });
});
test("guess the bill: closest wins, guesses hidden until the total", () => {
  let g = ok(create("bill", { label: "Dinner" }, "Asha", ctx));
  g = ok(act(g, "Kabir", { type: "guess", amount: 2000 }, ctx));
  g = ok(act(g, "Meera", { type: "guess", amount: 3100 }, ctx));
  g = ok(act(g, "Rohan", { type: "guess", amount: 5000 }, ctx));
  assert.equal(view(g, "Kabir").state.guesses, undefined);
  assert.ok(act(g, "Kabir", { type: "close", amount: 3000 }, ctx).error);
  g = ok(act(g, "Asha", { type: "close", amount: 3000 }, ctx));
  assert.deepEqual(g.points, { Meera: 3, Kabir: 1 });
});
test("awards count votes per award", () => {
  let g = ok(create("awards", { categories: ["Always late", "Best photographer"] }, "Asha", ctx));
  g = ok(act(g, "Asha", { type: "vote", category: 0, target: "Rohan" }, ctx));
  g = ok(act(g, "Kabir", { type: "vote", category: 0, target: "Rohan" }, ctx));
  g = ok(act(g, "Kabir", { type: "vote", category: 1, target: "Tara" }, ctx));
  g = ok(act(g, "Asha", { type: "reveal" }, ctx));
  const r = awardResults(g.state); assert.deepEqual(r[0].winners, ["Rohan"]); assert.deepEqual(r[1].winners, ["Tara"]);
});
test("score games cap points and only count trip members", () => {
  const g = ok(create("score", { game: "bingo", points: { Asha: 99, Stranger: 5 } }, "Asha", ctx));
  assert.deepEqual(g.points, { Asha: 30 });
  assert.deepEqual(board([g, { status: "done", points: { Asha: 2, Kabir: 1 } }, { status: "open", points: { Kabir: 9 } }]), { Asha: 32, Kabir: 1 });
});
test("mafia: roles stay secret and the game reaches an end", () => {
  let g = ok(create("mafia", {}, "Asha", ctx));
  for (const m of members.slice(1)) g = ok(act(g, m, { type: "join" }, ctx));
  assert.ok(act(g, "Kabir", { type: "start" }, ctx).error);
  g = ok(act(g, "Asha", { type: "start" }, ctx));
  const roles = g.state.roles, mafia = members.find((m) => roles[m] === "mafia");
  const v = view(g, "Kabir"); assert.equal(v.state.roles, undefined); assert.equal(v.state.me.role, roles.Kabir);
  if (roles.Kabir !== "mafia") assert.deepEqual(v.state.me.team, []);
  for (let guard = 0; g.status !== "done" && guard < 20; guard++) {
    const s = g.state;
    if (s.phase === "night") {
      for (const p of s.alive) {
        const r = s.roles[p], other = s.alive.find((x) => x !== p && s.roles[x] !== "mafia");
        if (g.status === "done" || g.state.phase !== "night") break;
        if (r === "mafia") g = ok(act(g, p, { type: "night", target: other }, ctx));
        else if (r === "doctor") g = ok(act(g, p, { type: "night", target: p }, ctx));
        else if (r === "detective") g = ok(act(g, p, { type: "night", target: s.alive.find((x) => x !== p) }, ctx));
      }
    } else if (s.phase === "day") {
      for (const p of [...s.alive]) { if (g.state.phase !== "day") break; g = ok(act(g, p, { type: "vote", target: mafia }, ctx)); }
    }
  }
  assert.equal(g.status, "done"); assert.equal(g.state.winner, "village");
  assert.ok(Object.keys(g.points).length >= 3 && !g.points[mafia]);
  assert.ok(view(g, "Kabir").state.roles, "roles are shown once it's over");
});
