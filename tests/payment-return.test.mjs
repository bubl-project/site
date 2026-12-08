import test from "node:test";
import assert from "node:assert/strict";

// Import-free, so Node loads the .ts as it is, without its types.
const {
  PAYMENT_RETURN_HASH_PATTERN,
  RETURN_ENVIRONMENTS,
  RETURN_TIMEOUT_MS,
  APP_ACTIVITY_URL,
  PAYMENT_CHOICES_TITLE,
  paymentHashFromPath,
  returnEnvironment,
  paymentReturnApiUrl,
  webPaymentPageUrl,
  acceptRedirect,
  resolvePaymentReturn,
  startPaymentReturn,
} = await import("../src/scripts/payment-return.ts");
const { resolveFallback, PAYMENT_VIEW_TITLE } = await import("../src/scripts/fallback-routes.ts");

const HASH = "ab".repeat(32); // 64 hex, as Pagopar's
const OTHER_HASH = "cd".repeat(32);

/** The path a browser hands the page for a link: resolved, percent-encoded, dot segments gone. */
const pathOf = (link) => new URL(link, "https://app.debubl.com").pathname;

/** A fetch that answers like bubl-api's `TransformResponseInterceptor`. */
const answering = (redirectUrl) => async () => ({
  ok: true,
  status: 200,
  json: async () => ({ data: { redirectUrl }, status: 200, message: "Request successful" }),
});

/** A fetch that answers with an error status, as the API does. */
const failing = (status) => async () => ({
  ok: false,
  status,
  json: async () => ({ data: [], status, message: "x", errors: ["x"] }),
});

// --- The hash (bubl-api src/api/payments/payment-returns.ts) ----------------------------------

// bubl-api's PAYMENT_RETURN_HASH_PATTERN, copied here on its own: a change on either side must show up.
const API_HASH_PATTERN = { source: "^[0-9a-f]{16,128}$", flags: "i" };

test("hash rule: a copy of the API's", () => {
  assert.equal(PAYMENT_RETURN_HASH_PATTERN.source, API_HASH_PATTERN.source);
  assert.equal(PAYMENT_RETURN_HASH_PATTERN.flags, API_HASH_PATTERN.flags);
});

test("hash: hex of 16 to 128 characters, any case, with an optional trailing slash", () => {
  for (const hash of [HASH, "a".repeat(16), "f".repeat(128), "0123456789ABCDEFabcdef"]) {
    assert.equal(paymentHashFromPath(`/pagopar/${hash}`), hash, hash);
  }
  assert.equal(paymentHashFromPath(`/pagopar/${HASH}/`), HASH);
  assert.equal(paymentHashFromPath(pathOf(`/pagopar/${HASH}?env=sandbox#x`)), HASH);
});

test("hash: anything else is none, and never decoded", () => {
  for (const path of [
    "/pagopar",
    "/pagopar/",
    "/pagopar//",
    `/pagopar/${"a".repeat(15)}`, // too short
    `/pagopar/${"a".repeat(129)}`, // too long
    `/pagopar/${"z".repeat(64)}`, // not hex
    `/pagopar/${HASH}/extra`,
    `/pagopar/${HASH}//`,
    `/pagopar/x/${HASH}`,
    pathOf(`/pagopar/${"ab".repeat(16)}%61%62`), // an encoded hex digit is never decoded
    pathOf(`/pagopar/${"ab".repeat(8)} ${"ab".repeat(8)}`),
    `/Pagopar/${HASH}`,
    `/pago/${HASH}`,
  ]) {
    assert.equal(paymentHashFromPath(path), null, path);
  }
});

test("every path with a hash is one 404.html routes to the return", () => {
  for (const path of [`/pagopar/${HASH}`, `/pagopar/${HASH}/`, `/pagopar/${"a".repeat(16)}`]) {
    assert.notEqual(paymentHashFromPath(path), null, path);
    assert.deepEqual(resolveFallback(path), { kind: "payment" }, path);
  }
});

// --- The environment --------------------------------------------------------------------------

test("environments: each API with its own bubl-link", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(RETURN_ENVIRONMENTS)), {
    production: { api: "https://api.debubl.com", page: "https://link.debubl.com" },
    sandbox: { api: "https://api-test.debubl.com", page: "https://link-sandbox.debubl.com" },
  });
  assert.equal(Object.isFrozen(RETURN_ENVIRONMENTS), true);
  assert.equal(Object.isFrozen(RETURN_ENVIRONMENTS.production), true);
  assert.equal(Object.isFrozen(RETURN_ENVIRONMENTS.sandbox), true);
  assert.equal(RETURN_TIMEOUT_MS, 4000);
  assert.equal(APP_ACTIVITY_URL, "bublapp://main/activity/list");
});

test("titles: «Confirmando tu pago» while it asks, the choices' heading after", () => {
  assert.equal(PAYMENT_VIEW_TITLE, "Confirmando tu pago — Bubl");
  assert.equal(PAYMENT_CHOICES_TITLE, "Volvé a tu reserva — Bubl");
});

test("environment: sandbox only for exactly one ?env=sandbox", () => {
  for (const search of ["?env=sandbox", "?x=1&env=sandbox", "env=sandbox"]) {
    assert.equal(returnEnvironment(search), "sandbox", search);
  }
  for (const search of [
    "",
    "?",
    "?env=",
    "?env=production",
    "?env=SANDBOX",
    "?env=sandbox ",
    "?env=https://evil.example",
    "?env=sandbox&env=x",
    "?env=sandbox&env=sandbox",
    "?environment=sandbox",
  ]) {
    assert.equal(returnEnvironment(search), "production", search);
  }
});

test("each environment's API and payment page", () => {
  assert.equal(paymentReturnApiUrl("production", HASH), `https://api.debubl.com/public/payment-returns/${HASH}`);
  assert.equal(paymentReturnApiUrl("sandbox", HASH), `https://api-test.debubl.com/public/payment-returns/${HASH}`);
  assert.equal(webPaymentPageUrl("production", HASH), `https://link.debubl.com/pago/${HASH}`);
  assert.equal(webPaymentPageUrl("sandbox", HASH), `https://link-sandbox.debubl.com/pago/${HASH}`);
});

// --- The redirect: only the address the page builds itself -----------------------------------

test("accepts the environment's /pago/<same hash>", () => {
  assert.equal(acceptRedirect(`https://link.debubl.com/pago/${HASH}`, "production", HASH), `https://link.debubl.com/pago/${HASH}`);
  assert.equal(
    acceptRedirect(`https://link-sandbox.debubl.com/pago/${HASH}`, "sandbox", HASH),
    `https://link-sandbox.debubl.com/pago/${HASH}`,
  );
});

test("a forged redirectUrl is ignored", () => {
  for (const forged of [
    `https://link-sandbox.debubl.com/pago/${HASH}`, // the other environment's bubl-link
    `http://link.debubl.com/pago/${HASH}`,
    `https://evil.example/pago/${HASH}`,
    `https://link.debubl.com.evil.example/pago/${HASH}`,
    `https://evil.example@link.debubl.com/pago/${HASH}`,
    `https://link.debubl.com:8443/pago/${HASH}`,
    `https://LINK.debubl.com/pago/${HASH}`,
    `https://link.debubl.com/pago/${OTHER_HASH}`,
    `https://link.debubl.com/pago/${HASH.toUpperCase()}`,
    "https://link.debubl.com/lavadero-sol",
    `https://link.debubl.com/lavadero-sol/pago/${HASH}`,
    `https://link.debubl.com/pago/${HASH}?x=1`,
    `https://link.debubl.com/pago/${HASH}#x`,
    `https://link.debubl.com/pago/${HASH}/`,
    ` https://link.debubl.com/pago/${HASH}`,
    `//evil.example/pago/${HASH}`,
    `/pago/${HASH}`,
    "javascript:alert(1)",
    "",
    42,
    null,
    undefined,
    { href: `https://link.debubl.com/pago/${HASH}` },
    [`https://link.debubl.com/pago/${HASH}`],
  ]) {
    assert.equal(acceptRedirect(forged, "production", HASH), null, String(forged));
  }
  assert.equal(acceptRedirect(`https://link.debubl.com/pago/${HASH}`, "sandbox", HASH), null);
});

// --- The request ------------------------------------------------------------------------------

test("resolve: the API's answer for a web payment", async () => {
  assert.equal(
    await resolvePaymentReturn(HASH, "production", answering(`https://link.debubl.com/pago/${HASH}`)),
    `https://link.debubl.com/pago/${HASH}`,
  );
  assert.equal(
    await resolvePaymentReturn(HASH, "sandbox", answering(`https://link-sandbox.debubl.com/pago/${HASH}`)),
    `https://link-sandbox.debubl.com/pago/${HASH}`,
  );
});

test("resolve: a forged answer, or a body without the address, is null", async () => {
  for (const forged of [`https://evil.example/pago/${HASH}`, `https://link-sandbox.debubl.com/pago/${HASH}`, 42]) {
    assert.equal(await resolvePaymentReturn(HASH, "production", answering(forged)), null, String(forged));
  }
  for (const body of [null, {}, { data: null }, { data: [] }, { redirectUrl: `https://link.debubl.com/pago/${HASH}` }, "x"]) {
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => body });
    assert.equal(await resolvePaymentReturn(HASH, "production", fetchImpl), null, JSON.stringify(body));
  }
});

test("resolve: an error status, a network or CORS error, bad JSON: null", async () => {
  for (const status of [404, 429, 500, 503]) {
    assert.equal(await resolvePaymentReturn(HASH, "production", failing(status)), null, String(status));
  }
  const rejecting = async () => {
    throw new TypeError("Failed to fetch");
  };
  const throwing = () => {
    throw new TypeError("fetch is not a function");
  };
  const badJson = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token");
    },
  });
  for (const fetchImpl of [rejecting, throwing, badJson]) {
    assert.equal(await resolvePaymentReturn(HASH, "production", fetchImpl), null);
  }
});

test("resolve: no answer within the budget is null, and the request is aborted", async () => {
  let signal;
  const hanging = (url, init) =>
    new Promise((_, reject) => {
      signal = init.signal;
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
  const started = Date.now();
  assert.equal(await resolvePaymentReturn(HASH, "production", hanging, 30), null);
  assert.ok(Date.now() - started < 1000);
  assert.equal(signal.aborted, true);
});

test("resolve: the budget holds where an abort isn't honored, and covers the body", async () => {
  const deaf = () => new Promise(() => {}); // ignores the signal
  assert.equal(await resolvePaymentReturn(HASH, "production", deaf, 30), null);

  const slowBody = async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
  assert.equal(await resolvePaymentReturn(HASH, "production", slowBody, 30), null);
});

test("resolve: one simple request to the environment's API, without credentials or referrer", async () => {
  const requests = [];
  const recording = async (url, init) => {
    requests.push({ url, init });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  await resolvePaymentReturn(HASH, "sandbox", recording);
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, `https://api-test.debubl.com/public/payment-returns/${HASH}`);
  assert.equal(init.method, undefined); // GET
  assert.equal(init.credentials, "omit");
  assert.equal(init.cache, "no-store");
  assert.equal(init.redirect, "error");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.deepEqual(init.headers, { Accept: "application/json" }); // safelisted: no preflight
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.signal.aborted, false);
});

// --- startPaymentReturn(): the page -----------------------------------------------------------

/** The parts of `window` startPaymentReturn() reads, recording what it does with them. */
function fakeWindow({ pathname, search = "" }) {
  const calls = { replace: [] };
  const web = { hidden: true, href: "" };
  const win = {
    location: { pathname, search, replace: (url) => calls.replace.push(url) },
    document: {
      title: PAYMENT_VIEW_TITLE, // as start() leaves it
      documentElement: { dataset: { fallback: "payment" } },
      querySelector: (selector) => (selector === "[data-payment-web]" ? web : null),
    },
  };
  return { win, calls, web };
}

/** A fetch that records the URLs it was asked for. */
function recordingFetch(respond) {
  const urls = [];
  const fetchImpl = async (url, init) => {
    urls.push(url);
    return respond(url, init);
  };
  return { fetchImpl, urls };
}

test("start: a web payment goes back to its page, and the choices never show", async () => {
  const { win, calls, web } = fakeWindow({ pathname: `/pagopar/${HASH}` });
  const { fetchImpl, urls } = recordingFetch(answering(`https://link.debubl.com/pago/${HASH}`));
  await startPaymentReturn(win, fetchImpl);
  assert.deepEqual(urls, [`https://api.debubl.com/public/payment-returns/${HASH}`]);
  assert.deepEqual(calls.replace, [`https://link.debubl.com/pago/${HASH}`]);
  assert.equal("payment" in win.document.documentElement.dataset, false);
  assert.equal(win.document.title, PAYMENT_VIEW_TITLE);
  assert.equal(web.hidden, true);
});

test("start: ?env=sandbox asks sandbox's API and goes to sandbox's bubl-link", async () => {
  const { win, calls } = fakeWindow({ pathname: `/pagopar/${HASH}/`, search: "?env=sandbox" });
  const { fetchImpl, urls } = recordingFetch(answering(`https://link-sandbox.debubl.com/pago/${HASH}`));
  await startPaymentReturn(win, fetchImpl);
  assert.deepEqual(urls, [`https://api-test.debubl.com/public/payment-returns/${HASH}`]);
  assert.deepEqual(calls.replace, [`https://link-sandbox.debubl.com/pago/${HASH}`]);
  assert.equal(win.document.title, PAYMENT_VIEW_TITLE);
});

test("start: without an answer, the choices, with the web payment's page", async () => {
  const { win, calls, web } = fakeWindow({ pathname: `/pagopar/${HASH}` });
  await startPaymentReturn(win, failing(404));
  assert.deepEqual(calls.replace, []);
  assert.equal(win.document.documentElement.dataset.payment, "choices");
  assert.equal(win.document.title, PAYMENT_CHOICES_TITLE);
  assert.equal(web.hidden, false);
  assert.equal(web.href, `https://link.debubl.com/pago/${HASH}`);
});

test("start: a forged answer shows the choices, and goes nowhere", async () => {
  const { win, calls, web } = fakeWindow({ pathname: `/pagopar/${HASH}`, search: "?env=sandbox" });
  await startPaymentReturn(win, answering(`https://evil.example/pago/${HASH}`));
  assert.deepEqual(calls.replace, []);
  assert.equal(win.document.documentElement.dataset.payment, "choices");
  assert.equal(win.document.title, PAYMENT_CHOICES_TITLE);
  assert.equal(web.href, `https://link-sandbox.debubl.com/pago/${HASH}`);
});

test("start: a path without a valid hash asks nothing, and offers no web page", async () => {
  for (const pathname of ["/pagopar", "/pagopar/", "/pagopar/not-a-hash", `/pagopar/${HASH}/extra`]) {
    const { win, calls, web } = fakeWindow({ pathname });
    const { fetchImpl, urls } = recordingFetch(answering(`https://link.debubl.com/pago/${HASH}`));
    await startPaymentReturn(win, fetchImpl);
    assert.deepEqual(urls, [], pathname);
    assert.deepEqual(calls.replace, [], pathname);
    assert.equal(win.document.documentElement.dataset.payment, "choices", pathname);
    assert.equal(win.document.title, PAYMENT_CHOICES_TITLE, pathname);
    assert.equal(web.hidden, true, pathname);
    assert.equal(web.href, "", pathname);
  }
});

test("start: by default it asks through the window's fetch", async () => {
  const { win, calls } = fakeWindow({ pathname: `/pagopar/${HASH}` });
  const { fetchImpl, urls } = recordingFetch(answering(`https://link.debubl.com/pago/${HASH}`));
  win.fetch = fetchImpl;
  await startPaymentReturn(win);
  assert.equal(urls.length, 1);
  assert.deepEqual(calls.replace, [`https://link.debubl.com/pago/${HASH}`]);
  assert.equal(win.document.title, PAYMENT_VIEW_TITLE);
});

test("start: a window without fetch still gets the choices", async () => {
  const { win, calls } = fakeWindow({ pathname: `/pagopar/${HASH}` });
  await startPaymentReturn(win);
  assert.deepEqual(calls.replace, []);
  assert.equal(win.document.documentElement.dataset.payment, "choices");
  assert.equal(win.document.title, PAYMENT_CHOICES_TITLE);
});
