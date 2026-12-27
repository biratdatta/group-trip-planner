import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyGoogleIdToken, readCookie, sessionCookie } from "../src/auth.js";

const CLIENT = "123-abc.apps.googleusercontent.com";
const b64url = (buf) => Buffer.from(buf).toString("base64url");

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
const keys = async () => [jwk];

async function sign(claims, { kid = "k1", key = privateKey } = {}) {
  const h = b64url(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
  const p = b64url(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(sig)}`;
}
const now = Math.floor(Date.now() / 1000);
const good = { iss: "https://accounts.google.com", aud: CLIENT, sub: "1001", email: "a@b.com", email_verified: true, name: "Asha", iat: now, exp: now + 3600 };

test("accepts a valid Google token", async () => {
  const c = await verifyGoogleIdToken(await sign(good), CLIENT, keys);
  assert.equal(c.sub, "1001");
  assert.equal(c.name, "Asha");
});
test("rejects a token for another app", async () => {
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, aud: "other" }), CLIENT, keys), /different app/);
});
test("rejects an expired token", async () => {
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, exp: now - 600 }), CLIENT, keys), /expired/);
});
test("rejects a wrong issuer", async () => {
  await assert.rejects(verifyGoogleIdToken(await sign({ ...good, iss: "evil.com" }), CLIENT, keys), /not from Google/);
});
test("rejects a tampered token", async () => {
  const t = await sign(good);
  const [h, , s] = t.split(".");
  const p = b64url(JSON.stringify({ ...good, sub: "9999" }));
  await assert.rejects(verifyGoogleIdToken(`${h}.${p}.${s}`, CLIENT, keys), /signature/);
});
test("rejects a token signed by another key", async () => {
  const other = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign"]);
  await assert.rejects(verifyGoogleIdToken(await sign(good, { key: other.privateKey }), CLIENT, keys), /signature/);
});
test("rejects an unknown key id and junk", async () => {
  await assert.rejects(verifyGoogleIdToken(await sign(good, { kid: "nope" }), CLIENT, keys), /Unknown signing key/);
  await assert.rejects(verifyGoogleIdToken("abc", CLIENT, keys), /malformed/);
});
test("cookies", () => {
  const req = new Request("http://x/", { headers: { cookie: "a=1; gtp_session=abc123; b=2" } });
  assert.equal(readCookie(req), "abc123");
  assert.match(sessionCookie(new URL("https://x.dev/"), "t"), /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  assert.doesNotMatch(sessionCookie(new URL("http://localhost:8787/"), "t"), /Secure/);
});
