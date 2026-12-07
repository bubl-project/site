import test from "node:test";
import assert from "node:assert/strict";

// Import-free, so Node loads the .ts as it is, without its types.
const routes = await import("../src/scripts/fallback-routes.ts");
const { resolveFallback, isCarwashSlug, isValidSlug, RESERVED_SLUGS, start } = routes;

const page = (slug) => ({ kind: "page", url: `https://link.debubl.com/${slug}?app=0` });
const app = { kind: "app" };
const payment = { kind: "payment" };

const HASH = "ab".repeat(32); // a Pagopar order hash

/** The path a browser hands the page for a link: resolved, percent-encoded, dot segments gone. */
const pathOf = (link) => new URL(link, "https://app.debubl.com").pathname;

// --- /main/lavadero/<slug> -------------------------------------------------------------------

test("a carwash link goes to its web page with ?app=0", () => {
  assert.deepEqual(resolveFallback("/main/lavadero/lavadero-sol"), page("lavadero-sol"));
  assert.deepEqual(resolveFallback("/main/lavadero/lavadero-sol/"), page("lavadero-sol"));
  assert.deepEqual(resolveFallback("/main/lavadero/auto-spa-2"), page("auto-spa-2"));
});

test("a carwash link as the browser hands it over: the query and hash stay behind", () => {
  assert.deepEqual(resolveFallback(pathOf("/main/lavadero/lavadero-sol?serviceId=21#x")), page("lavadero-sol"));
  assert.deepEqual(resolveFallback(pathOf("/main/x/../lavadero/lavadero-sol")), page("lavadero-sol"));
});

test("a carwash link in capitals goes to the lowercase page", () => {
  assert.deepEqual(resolveFallback("/main/lavadero/Lavadero-Sol"), page("lavadero-sol"));
});

test("only ASCII is lowercased: the Kelvin sign doesn't become a «k»", () => {
  assert.equal(pathOf("/main/lavadero/Kar-wash"), "/main/lavadero/%E2%84%AAar-wash");
  assert.deepEqual(resolveFallback(pathOf("/main/lavadero/Kar-wash")), app);
  assert.deepEqual(resolveFallback("/main/lavadero/Kar-wash"), app);
});

test("the longest slug passes", () => {
  const slug = `a${"-b".repeat(19)}c`; // 40 characters
  assert.equal(slug.length, 40);
  assert.deepEqual(resolveFallback(`/main/lavadero/${slug}`), page(slug));
});

test("a carwash link the web can't use shows «Abrilo con Bubl», never another page", () => {
  for (const path of [
    "/main/lavadero",
    "/main/lavadero/",
    "/main/lavadero//",
    "/main/lavadero/lavadero-sol/extra",
    "/main/lavadero/lavadero-sol//",
    "/main/lavadero/ab", // too short
    `/main/lavadero/${"a".repeat(41)}`, // too long
    "/main/lavadero/12345", // only digits
    "/main/lavadero/12-34",
    "/main/lavadero/-sol",
    "/main/lavadero/sol-",
    "/main/lavadero/lavadero--sol",
    "/main/lavadero/lavadero_sol",
    "/main/lavadero/lavadero.sol",
    pathOf("/main/lavadero/lavadero%2Fsol"), // an encoded slash is never decoded into the slug
    pathOf("/main/lavadero/lavadero sol"),
    pathOf("/main/lavadero/%6Cavadero-sol"), // an encoded letter neither
    pathOf("/main/lavadero/lavadero-ñandú"),
    "/main/lavadero/panel", // reserved: bubl-link's own path
    "/main/lavadero/track",
  ]) {
    assert.deepEqual(resolveFallback(path), app, path);
  }
});

// --- The app's other links -------------------------------------------------------------------

test("every other path of the app shows «Abrilo con Bubl»", () => {
  for (const path of [
    "/main",
    "/main/",
    "/main/home",
    "/main/provider/4/12",
    "/main/provider/4/12/",
    "/main/activity/list",
    "/main/activity/purchase/9",
    "/main/account/benefits/coupon/BUBL10",
    "/main/lavaderos", // not a carwash link: a path the app doesn't know
    "/auth",
    "/auth/reset-password",
    "/onboarding",
    "/onboarding/terms",
  ]) {
    assert.deepEqual(resolveFallback(path), app, path);
  }
});

test("paths outside the app's get the 404", () => {
  for (const path of [
    "/",
    "/mainframe",
    "/main-street",
    "/authors",
    "/onboardings",
    "/Main/home", // app links are case-sensitive, on iOS and Android
    "/runner/service-requests",
    "/runner/panel/vincular",
    "/terminos/x",
    "/lavadero/lavadero-sol",
    "/x/main/home",
    "/pagoparx",
    `/Pagopar/${HASH}`, // Pagopar's return is lowercase, as the app's rule
    `/pago/${HASH}`, // bubl-link's page, not the site's
    `/x/pagopar/${HASH}`,
  ]) {
    assert.equal(resolveFallback(path), null, path);
  }
});

// --- Pagopar's return (/pagopar/<hash>) ------------------------------------------------------

test("Pagopar's return, a valid hash or not: payment-return.ts takes over", () => {
  for (const path of [
    `/pagopar/${HASH}`,
    `/pagopar/${HASH}/`,
    pathOf(`/pagopar/${HASH}?env=sandbox`),
    "/pagopar",
    "/pagopar/",
    "/pagopar/xyz",
    `/pagopar/${HASH}/extra`,
  ]) {
    assert.deepEqual(resolveFallback(path), payment, path);
  }
});

// --- Slug rules (bubl-api src/common/utils/slug.ts) ------------------------------------------

test("slug rules: the API's", () => {
  assert.equal(isValidSlug("lavadero-sol"), true);
  assert.equal(isValidSlug("sol"), true);
  assert.equal(isValidSlug("a1b"), true);
  assert.equal(isValidSlug("so"), false);
  assert.equal(isValidSlug("123"), false);
  assert.equal(isValidSlug("1-2-3"), false);
  assert.equal(isValidSlug("Sol"), false);
  assert.equal(isValidSlug(undefined), false);
  assert.equal(isValidSlug(42), false);
});

// bubl-api's RESERVED_SLUGS, copied here on its own: a change on either side must show up.
const API_RESERVED_SLUGS = [
  "admin", "afiche", "api", "app", "assets", "book", "brand", "healthz", "lavaderos", "main", "mis-reservas",
  "pago", "pagopar", "panel", "privacidad", "reservar", "runner", "static", "terminos", "track", "www",
];

test("slug rules: the API's reserved slugs, valid but no carwash's", () => {
  assert.deepEqual([...RESERVED_SLUGS].sort(), [...API_RESERVED_SLUGS].sort());
  for (const slug of API_RESERVED_SLUGS) {
    assert.equal(isValidSlug(slug), true, slug);
    assert.equal(isCarwashSlug(slug), false, slug);
    assert.deepEqual(resolveFallback(`/main/lavadero/${slug}`), app, slug);
  }
});

// --- start(): the page -----------------------------------------------------------------------

/** The parts of `window` start() reads, recording what it does with them. */
function fakeWindow({ pathname, referrer = "", historyLength = 1, fallback } = {}) {
  const calls = { replace: [], back: 0 };
  const listeners = {};
  const back = {
    hidden: true,
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
  };
  const win = {
    location: { pathname, replace: (url) => calls.replace.push(url) },
    history: { length: historyLength, back: () => (calls.back += 1) },
    document: {
      title: "Página no encontrada — Bubl",
      referrer,
      documentElement: { dataset: fallback ? { fallback } : {} },
      querySelector: (selector) => (selector === "[data-fallback-back]" ? back : null),
    },
  };
  return { win, calls, back, listeners };
}

test("start: a carwash link replaces this page with the carwash's", () => {
  const { win, calls } = fakeWindow({ pathname: "/main/lavadero/lavadero-sol", fallback: "page" });
  start(win);
  assert.deepEqual(calls.replace, ["https://link.debubl.com/lavadero-sol?app=0"]);
  assert.equal(win.document.documentElement.dataset.fallback, "page");
});

test("start: another app link shows «Abrilo con Bubl» and its title", () => {
  const { win, calls } = fakeWindow({ pathname: "/main/provider/4/12" });
  start(win);
  assert.equal(win.document.documentElement.dataset.fallback, "app");
  assert.equal(win.document.title, "Abrilo con Bubl");
  assert.deepEqual(calls.replace, []);
});

test("start: corrects the inline script's guess for a carwash link the web can't use", () => {
  const { win, calls } = fakeWindow({ pathname: "/main/lavadero/panel", fallback: "page" });
  start(win);
  assert.equal(win.document.documentElement.dataset.fallback, "app");
  assert.deepEqual(calls.replace, []);
});

test("start: Pagopar's return shows «Confirmando tu pago…» and hands over", () => {
  const { win, calls, back, listeners } = fakeWindow({
    pathname: `/pagopar/${HASH}`,
    referrer: "https://www.pagopar.com/",
    historyLength: 3,
    fallback: "payment",
  });
  assert.deepEqual(start(win), payment);
  assert.equal(win.document.documentElement.dataset.fallback, "payment");
  assert.equal(win.document.title, "Confirmando tu pago — Bubl");
  assert.deepEqual(calls.replace, []);
  assert.equal(back.hidden, true);
  assert.equal(listeners.click, undefined);
});

test("start: returns what it resolved, null for the 404", () => {
  assert.deepEqual(start(fakeWindow({ pathname: "/main/home" }).win), app);
  assert.deepEqual(start(fakeWindow({ pathname: "/main/lavadero/lavadero-sol" }).win), page("lavadero-sol"));
  assert.equal(start(fakeWindow({ pathname: "/no-existe" }).win), null);
});

test("start: any other path keeps the 404", () => {
  const { win } = fakeWindow({ pathname: "/no-existe", fallback: "app" });
  start(win);
  assert.equal("fallback" in win.document.documentElement.dataset, false);
  assert.equal(win.document.title, "Página no encontrada — Bubl");
});

test("start: «Volver» shows, and goes back, when the visitor came from another page", () => {
  const { win, calls, back, listeners } = fakeWindow({
    pathname: "/main/provider/4/12",
    referrer: "https://link.debubl.com/",
    historyLength: 3,
  });
  start(win);
  assert.equal(back.hidden, false);
  listeners.click();
  assert.equal(calls.back, 1);
});

test("start: without a page to go back to, «Volver» stays hidden", () => {
  for (const options of [
    { referrer: "", historyLength: 3 }, // opened from another app
    { referrer: "https://link.debubl.com/", historyLength: 1 }, // a new tab
  ]) {
    const { win, back, listeners } = fakeWindow({ pathname: "/main/home", ...options });
    start(win);
    assert.equal(back.hidden, true);
    assert.equal(listeners.click, undefined);
  }
});

test("start: a carwash link wires no «Volver»: its page is on the way", () => {
  const { win, back, listeners } = fakeWindow({
    pathname: "/main/lavadero/lavadero-sol",
    referrer: "https://link.debubl.com/",
    historyLength: 3,
  });
  start(win);
  assert.equal(back.hidden, true);
  assert.equal(listeners.click, undefined);
});
