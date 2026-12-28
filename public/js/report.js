// Tells the app's owner when something breaks in this page: the error message and the file and line,
// nothing about you or your trip. At most 5 reports per page load; network hiccups aren't reported.
const sent = new Set();
const NOISE = /ResizeObserver loop|^Script error\.?$|Failed to fetch|NetworkError|Load failed|network error|AbortError|aborted|cancell?ed|Non-Error promise rejection|play\(\) request was interrupted/i;
const page = () => (location.pathname.startsWith("/v/") ? "view" : location.pathname.startsWith("/gallery") ? "gallery" : location.pathname.startsWith("/admin") ? "admin"
  : document.body?.classList.contains("landing-on") ? "landing" : "app");
function report(message, source, line, col, stack) {
  message = String(message || "").slice(0, 400);
  if (!message || NOISE.test(message) || sent.size >= 5) return;
  if (source && !String(source).startsWith(location.origin) && !String(source).startsWith("/")) return; // browser extensions and other sites
  const key = message + "|" + line;
  if (sent.has(key)) return;
  sent.add(key);
  try {
    fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, keepalive: true, credentials: "omit",
      body: JSON.stringify({ message, source, line, col, stack: String(stack || "").slice(0, 1500), page: page() }) }).catch(() => {});
  } catch {}
}
addEventListener("error", (e) => {
  if (e.target && e.target !== window) return; // a picture or script that didn't load: not a code error
  report(e.message, e.filename, e.lineno, e.colno, e.error?.stack);
});
addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  if (r && typeof r.status === "number" && r.status < 500) return; // "only organizers can…" and the like: shown to the person already
  report(r?.message || String(r), null, null, null, r?.stack);
});
