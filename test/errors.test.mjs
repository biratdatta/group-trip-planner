import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanReport, browserOf, serverWhere, logError } from "../src/errors.js";

test("reports keep only the file and line, never the host or query", () => {
  const r = cleanReport({ message: "x is undefined", stack: "TypeError: x\n    at render (https://roamies.biratdatta.tech/js/app.js?v=2:1234:56)\n    at y", page: "app" }, "");
  assert.equal(r.source, "/js/app.js:1234:56");
  assert.equal(r.page, "app");
});
test("browser names are short", () => {
  assert.equal(browserOf("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"), "Chrome 131 on Android");
  assert.equal(browserOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605 Version/18.1 Mobile/15E148 Safari/604.1"), "Safari 18 on iOS");
});
test("server routes hide trip ids", () => {
  assert.equal(serverWhere("PUT", "/api/trips/ab12cd34ef56/places/x9y8z7w6v5"), "PUT /api/trips/:id/places/:id");
  assert.equal(serverWhere("GET", "/api/admin"), "GET /api/admin");
});
test("messages lose emails, codes and long numbers before they're stored", async () => {
  let stored;
  const db = { prepare: (sql) => ({ bind: (...a) => ({ run: async () => { if (sql.startsWith("INSERT INTO error_log")) stored = a; return {}; }, first: async () => ({ count: 2 }) }), run: async () => ({}), first: async () => ({}) }) };
  await logError({ DB: db }, { kind: "browser", message: "Failed for birat@example.com on trip ab12cd34ef56 with token abcdefghijkmnpqr23 and phone 9822012345", source: "/js/app.js:1", page: "app" });
  const msg = stored[2];
  assert.ok(!/birat@|ab12cd34ef56|abcdefghijkmnpqr23|9822012345/.test(msg), msg);
  assert.match(msg, /\[email\].*\[id\].*\[code\].*\[n\]/);
});
