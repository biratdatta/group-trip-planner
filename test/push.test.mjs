import { test } from "node:test";
import assert from "node:assert/strict";
import { encryptPayload, vapidPublic, pushHostOk } from "../src/push.js";

const b64u = (buf) => Buffer.from(buf).toString("base64url");
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

// Play the phone: make a subscription key pair, then decrypt what the server sends (RFC 8291).
test("a phone can decrypt the server's message", async () => {
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const msg = JSON.stringify({ title: "Goa 2026", body: "Checkout at 11 ☀️" });
  const body = await encryptPayload(msg, b64u(uaPublic), b64u(auth));

  const salt = body.slice(0, 16), rs = new DataView(body.buffer).getUint32(16), idlen = body[20];
  assert.equal(rs, 4096); assert.equal(idlen, 65);
  const asPublic = body.slice(21, 86), ct = body.slice(86);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
  const te = new TextEncoder();
  const info = new Uint8Array([...te.encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(auth, shared, info, 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, ct));
  assert.equal(pt[pt.length - 1], 2);
  assert.equal(new TextDecoder().decode(pt.slice(0, -1)), msg);
});
test("works out the public key browsers need", async () => {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const j = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  assert.equal(vapidPublic({ VAPID_JWK: JSON.stringify(j) }), b64u(pub));
  assert.equal(vapidPublic({}), null);
  assert.equal(vapidPublic({ VAPID_JWK: "nonsense" }), null);
});
test("only sends to real push services", () => {
  assert.ok(pushHostOk("https://fcm.googleapis.com/fcm/send/abc"));
  assert.ok(pushHostOk("https://web.push.apple.com/QK1"));
  assert.ok(pushHostOk("https://updates.push.services.mozilla.com/wpush/v2/x"));
  assert.ok(!pushHostOk("https://evil.example.com/fcm.googleapis.com"));
  assert.ok(!pushHostOk("http://fcm.googleapis.com/x"));
  assert.ok(!pushHostOk("not a url"));
});
