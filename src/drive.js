// Google Drive storage for trip photos and videos.
// Roamies asks only for "drive.file": it can see and change the files it creates, nothing else in the Drive.
// Refresh tokens are encrypted (AES-GCM) before they go into the database.

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";

// ---- token encryption ---------------------------------------------------------
async function key(env) {
  const raw = env.DRIVE_TOKEN_KEY || env.GOOGLE_CLIENT_SECRET || "";
  if (!raw) throw new Error("Drive isn't set up on the server");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("roamies-drive:" + raw));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), new TextEncoder().encode(text));
  return b64(iv) + "." + b64(ct);
}
export async function unseal(env, sealed) {
  const [iv, ct] = String(sealed).split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(env), unb64(ct));
  return new TextDecoder().decode(pt);
}

// ---- OAuth -------------------------------------------------------------------
export function authUrl(env, redirectUri, state, loginHint) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email " + DRIVE_SCOPE);
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("include_granted_scopes", "true");
  // Always show the account picker, so any Google account can be the one that stores the photos
  u.searchParams.set("prompt", "select_account consent");
  u.searchParams.set("state", state);
  if (loginHint) u.searchParams.set("login_hint", loginHint);
  return u.toString();
}
export async function exchangeCode(env, code, redirectUri) {
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) { const e = new Error(d.error_description || "Google didn't connect the Drive"); e.code = d.error || "http_" + r.status; throw e; }
  if (!String(d.scope || "").includes(DRIVE_SCOPE)) throw new Error("Drive access wasn't allowed. Tick the Drive box when Google asks.");
  let email = null;
  try { email = JSON.parse(new TextDecoder().decode(unb64(d.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))).email || null; } catch {}
  return { access: d.access_token, refresh: d.refresh_token || null, expires: Date.now() + (d.expires_in || 3000) * 1000, email };
}
const cache = new Map(); // link id -> { access, expires }
export async function accessToken(env, link) {
  const c = cache.get(link.id);
  if (c && c.expires > Date.now() + 60_000) return c.access;
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || "", refresh_token: await unseal(env, link.refresh_token), grant_type: "refresh_token" }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    const e = new Error("The Google Drive connection stopped working. Connect it again.");
    e.code = d.error === "invalid_grant" ? "revoked" : "token";
    throw e;
  }
  cache.set(link.id, { access: d.access_token, expires: Date.now() + (d.expires_in || 3000) * 1000 });
  return d.access_token;
}

// ---- Drive calls ---------------------------------------------------------------
async function api(token, path, init = {}) {
  const r = await fetch(path.startsWith("http") ? path : API + path, { ...init, headers: { authorization: "Bearer " + token, ...(init.headers || {}) } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Google Drive said no (" + r.status + ")");
  return r.status === 204 ? {} : r.json();
}
const q = (s) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
// Find a folder Roamies made earlier, or make it
export async function ensureFolder(token, name, parent) {
  const query = `mimeType='application/vnd.google-apps.folder' and trashed=false and name='${q(name)}'` + (parent ? ` and '${q(parent)}' in parents` : "");
  const found = await api(token, "/files?fields=files(id)&pageSize=1&q=" + encodeURIComponent(query));
  if (found?.files?.[0]) return found.files[0].id;
  const made = await api(token, "/files?fields=id", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }),
  });
  return made.id;
}
// A resumable upload: the browser sends the file straight to Google with the returned address
export async function startUpload(token, { name, mime, size, parent, description, origin }) {
  const r = await fetch(UPLOAD + "/files?uploadType=resumable&fields=id,mimeType,size", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime, "x-upload-content-length": String(size), origin },
    body: JSON.stringify({ name, parents: [parent], description }),
  });
  if (!r.ok) throw new Error("Google Drive didn't accept the upload (" + r.status + ")");
  const loc = r.headers.get("location");
  if (!loc) throw new Error("Google Drive didn't give an upload address");
  return loc;
}
export const fileInfo = (token, id) => api(token, `/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,thumbnailLink,webViewLink,trashed,videoMediaMetadata,imageMediaMetadata`);
export const trashFile = (token, id) => api(token, `/files/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ trashed: true }) });
export function fetchMedia(token, id, range) {
  return fetch(`${API}/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: "Bearer " + token, ...(range ? { range } : {}) } });
}
export async function fetchThumb(token, id, size = 640) {
  const info = await fileInfo(token, id);
  if (!info?.thumbnailLink) return null;
  const link = info.thumbnailLink.replace(/=s\d+$/, "=s" + size);
  return fetch(link, { headers: { authorization: "Bearer " + token } });
}
