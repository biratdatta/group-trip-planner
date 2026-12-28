// Google sign-in for the Worker.
// The browser gets an ID token from Google ("Sign in with Google"). We check its
// signature against Google's public keys, then keep a session row in D1 and a
// random token in an HttpOnly cookie. No extra secret is needed.

const GOOGLE_CERTS = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
export const COOKIE = "gtp_session";
const SESSION_DAYS = 30;

const b64urlToBytes = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

let keyCache = { keys: null, until: 0 };
export async function googleKeys() {
  if (keyCache.keys && Date.now() < keyCache.until) return keyCache.keys;
  const r = await fetch(GOOGLE_CERTS);
  if (!r.ok) throw new Error("Couldn't reach Google to check the sign-in");
  const { keys } = await r.json();
  const age = Number((r.headers.get("cache-control") || "").match(/max-age=(\d+)/)?.[1] || 3600);
  keyCache = { keys, until: Date.now() + Math.min(age, 86400) * 1000 };
  return keys;
}

// Returns the token's claims if it is a valid Google ID token for this app, else throws.
export async function verifyGoogleIdToken(token, clientId, getKeys = googleKeys, now = Date.now()) {
  if (typeof token !== "string") throw new Error("No sign-in token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Sign-in token is malformed");
  const [h, p, s] = parts;
  let header;
  try { header = b64urlJson(h); } catch { throw new Error("Sign-in token is malformed"); }
  if (header.alg !== "RS256") throw new Error("Unexpected token type");
  const jwk = (await getKeys()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("Unknown signing key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("Sign-in token signature is wrong");
  let c;
  try { c = b64urlJson(p); } catch { throw new Error("Sign-in token is malformed"); }
  const t = Math.floor(now / 1000);
  if (!ISSUERS.has(c.iss)) throw new Error("Token not from Google");
  if (c.aud !== clientId) throw new Error("Token is for a different app");
  if (!(c.exp > t - 60)) throw new Error("Sign-in expired, try again");
  if (c.iat && c.iat > t + 300) throw new Error("Token from the future");
  if (!c.sub) throw new Error("Token has no user");
  if (c.email && c.email_verified === false) throw new Error("Google email not verified");
  return c;
}

export function readCookie(request, name = COOKIE) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export function sessionCookie(url, token, maxAge = SESSION_DAYS * 86400) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function createSession(db, claims) {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000);
  const name = String(claims.name || claims.given_name || (claims.email || "").split("@")[0] || "Friend").trim().slice(0, 40);
  await db.prepare(
    `INSERT INTO sessions (token, user_id, email, name, picture, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(token, claims.sub, claims.email || null, name, claims.picture || null, now.toISOString(), expires.toISOString()).run();
  // Remember who signed in (kept after sign-out, so you know who uses the app)
  await db.prepare(
    `INSERT INTO users (id, email, name, picture, first_seen, last_seen, sign_ins) VALUES (?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture, last_seen = excluded.last_seen, sign_ins = sign_ins + 1`
  ).bind(claims.sub, claims.email || null, name, claims.picture || null, now.toISOString(), now.toISOString()).run().catch(() => {});
  // Tidy old sessions now and then.
  if (Math.random() < 0.05) await db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now.toISOString()).run();
  return token;
}

export async function sessionUser(db, request) {
  const token = readCookie(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await db.prepare("SELECT user_id, email, name, picture FROM sessions WHERE token = ? AND expires_at > ?")
    .bind(token, new Date().toISOString()).first();
  return row ? { id: row.user_id, email: row.email, name: row.name, picture: row.picture, token } : null;
}
