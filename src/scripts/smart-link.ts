type Platform = "ios" | "android" | "other";

function detectPlatform(): Platform {
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) && !("MSStream" in window)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "other";
}

// Chrome intent URL: opens the app if the package is installed, otherwise
// the browser navigates to browser_fallback_url (the Play Store page).
function androidIntentUrl(deepLink: string, pkg: string, fallback: string) {
  const { host, pathname, search } = new URL(deepLink);
  return (
    `intent://${host}${pathname}${search}#Intent;scheme=https;package=${pkg};` +
    `S.browser_fallback_url=${encodeURIComponent(fallback)};end`
  );
}

function init() {
  const platform = detectPlatform();
  document.querySelectorAll<HTMLElement>("[data-store-buttons]").forEach((root) => {
    const matching = root.querySelector<HTMLAnchorElement>(
      `[data-store="${platform}"]`,
    );
    if (matching) {
      matching.classList.add("ring-2", "ring-secondary", "ring-offset-2");
    }

    // iOS: Universal Links never fire from a page on the same domain and JS
    // redirects don't trigger them, so the badge links straight to the App
    // Store (which shows "Abrir" when installed). The Smart App Banner in
    // Base.astro covers opening the app from Safari.
    //
    // Android (Chromium browsers): rewrite the Play badge to an intent:// URL
    // that opens the app when installed and falls back to the store.
    // `current`: the page's own address, on a page served at one of the app's
    // links (404.astro's «Abrilo con Bubl»), so the app opens where it points.
    const { androidPackage } = root.dataset;
    const deepLink =
      root.dataset.deepLink === "current" ? location.href : root.dataset.deepLink;
    if (platform !== "android" || !deepLink || !androidPackage) return;
    if (!/Chrome\//.test(navigator.userAgent)) return;
    // In-app browsers (Instagram, Facebook…) are WebViews: their user agent
    // says Chrome too, plus `wv`, and they may fail on intent:// instead of
    // following its fallback. The plain store link always works there.
    if (/\bwv\b/.test(navigator.userAgent)) return;

    root
      .querySelectorAll<HTMLAnchorElement>('a[data-store="android"]')
      .forEach((a) => {
        a.href = androidIntentUrl(deepLink, androidPackage, a.href);
      });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
