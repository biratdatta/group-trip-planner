// Light / dark: "auto" follows the phone. Runs before the page paints, so there's no flash.
(function () {
  var t = "auto";
  try { t = localStorage.getItem("gtp-theme") || "auto"; } catch (e) {}
  var dark = t === "dark" || (t === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = dark ? "#121417" : "#ffffff";
})();
