/**
 * Pagopar's return on app.debubl.com: `/pagopar/<hash>`, the result URL set
 * in Pagopar's panel. The app intercepts it inside its WebView and never loads
 * it; a browser lands here after paying from a carwash's web page (bubl-link),
 * and this page sends it back there.
 *
 * 1. «Confirmando tu pago…» (404.astro, `data-fallback="payment"`).
 * 2. `GET <API>/public/payment-returns/<hash>` (bubl-api), within 4 s.
 * 3. The answer only says the payment started on the web: the page goes to
 *    the address it builds itself, `<bubl-link>/pago/<hash>`, and only when
 *    the API named exactly that one. Never anywhere else.
 * 4. Otherwise (an app payment, an unknown hash, no answer): «Volvé a tu
 *    reserva», with «Pagaste desde la app» and «Reservaste desde la web».
 *
 * The site has one deploy, so sandbox payments return here too: their result
 * URL ends in `?env=sandbox` (Pagopar's development key pair), and the page
 * asks the sandbox API and goes to sandbox's bubl-link.
 *
 * No imports, so node:test loads it as it is (tests/payment-return.test.mjs).
 */

// --- The hash: bubl-api `PAYMENT_RETURN_HASH_PATTERN` (src/api/payments/payment-returns.ts). Keep it identical. ---

/** A Pagopar order hash as the API's return routes take it: hex, 16 to 128 characters. */
export const PAYMENT_RETURN_HASH_PATTERN = /^[0-9a-f]{16,128}$/i;

/**
 * One path segment after `/pagopar/`, with an optional trailing slash: the
 * app's completion rule (bubl-app `PAGOPAR_NAVIGATION_POLICY`).
 */
const PAYMENT_RETURN_PATH = /^\/pagopar\/([^/]+)\/?$/;

// --- The environments ---

/**
 * Each environment's API, and the only bubl-link origin its answer may send
 * the browser to (bubl-api `PUBLIC_LINK_BASE_URL`). Fixed here, not set at
 * build time: the one deploy serves both.
 */
export const RETURN_ENVIRONMENTS = Object.freeze({
  production: Object.freeze({ api: "https://api.debubl.com", page: "https://link.debubl.com" }),
  sandbox: Object.freeze({ api: "https://api-test.debubl.com", page: "https://link-sandbox.debubl.com" }),
});

export type ReturnEnvironment = keyof typeof RETURN_ENVIRONMENTS;

/** How long the page waits for the API before it offers the choices. */
export const RETURN_TIMEOUT_MS = 4000;

/** «Mis actividades» in the customer app (bubl-app `linking.ts`: MainStack › ActivityStack › Activities). */
export const APP_ACTIVITY_URL = "bublapp://main/activity/list";

/** The tab's title once the page offers the choices: their heading, no longer «Confirmando tu pago». */
export const PAYMENT_CHOICES_TITLE = "Volvé a tu reserva — Bubl";

/**
 * The hash a `/pagopar/<hash>` path carries, or null. The path is
 * `location.pathname`, still percent-encoded, so an encoded character fails
 * the rule instead of being decoded into the hash.
 */
export function paymentHashFromPath(pathname: string): string | null {
  const segment = PAYMENT_RETURN_PATH.exec(pathname)?.[1] ?? "";
  return PAYMENT_RETURN_HASH_PATTERN.test(segment) ? segment : null;
}

/** Sandbox only for exactly one `env=sandbox` in the query; anything else is production. */
export function returnEnvironment(search: string): ReturnEnvironment {
  const values = new URLSearchParams(search).getAll("env");
  return values.length === 1 && values[0] === "sandbox" ? "sandbox" : "production";
}

/** The API's `GET /public/payment-returns/:hash` in an environment. */
export function paymentReturnApiUrl(env: ReturnEnvironment, hash: string): string {
  return `${RETURN_ENVIRONMENTS[env].api}/public/payment-returns/${hash}`;
}

/** The payment's page on the environment's bubl-link: the only place this page sends a browser to. */
export function webPaymentPageUrl(env: ReturnEnvironment, hash: string): string {
  return `${RETURN_ENVIRONMENTS[env].page}/pago/${hash}`;
}

/**
 * The API's `redirectUrl`, accepted only when it is exactly the address the
 * page builds itself: https, the environment's bubl-link, `/pago/<the same
 * hash>`, and nothing more. The API builds it the same way (bubl-api
 * `buildPaymentReturnUrl`), so a payment from the web always matches.
 */
export function acceptRedirect(value: unknown, env: ReturnEnvironment, hash: string): string | null {
  const expected = webPaymentPageUrl(env, hash);
  return value === expected ? expected : null;
}

// --- The request ---

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Where the payment's browser goes back to, or null: one request, answered
 * within `timeoutMs`. A timer aborts the request and settles the race, so the
 * budget holds where an abort isn't honored. Every failure is null: an error
 * status, a network or CORS error, bad JSON, a forged address, no answer.
 */
export async function resolvePaymentReturn(
  hash: string,
  env: ReturnEnvironment,
  fetchImpl: FetchLike,
  timeoutMs: number = RETURN_TIMEOUT_MS,
): Promise<string | null> {
  // No AbortSignal.timeout(): Safari has it from 16 only.
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller?.abort();
      resolve(null);
    }, timeoutMs);
  });

  const ask = (async (): Promise<string | null> => {
    try {
      const response = await fetchImpl(paymentReturnApiUrl(env, hash), {
        signal: controller?.signal,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        // The URL carries the hash: it never travels as a Referer.
        referrerPolicy: "no-referrer",
        // Only a safelisted header: a simple request, with no preflight.
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      const data = (body as { data?: { redirectUrl?: unknown } } | null)?.data;
      return acceptRedirect(data?.redirectUrl, env, hash);
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([ask, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// --- The page ---

/**
 * Runs the return on 404.html, once `start()` (fallback-routes.ts) settled
 * the `payment` view: goes to the payment's page on bubl-link, or shows the
 * choices (`<html data-payment="choices">`, and their title). A path without
 * a valid hash asks nothing and offers no web page. `win` is the window; tests
 * pass a fake one.
 */
export async function startPaymentReturn(
  win: Window = window,
  fetchImpl: FetchLike = (url, init) => win.fetch(url, init),
): Promise<void> {
  const { document, location } = win;
  const hash = paymentHashFromPath(location.pathname);
  const env = returnEnvironment(location.search);

  const url = hash ? await resolvePaymentReturn(hash, env, fetchImpl) : null;
  if (url) {
    // replace(): "back" from the payment's page skips this one.
    location.replace(url);
    return;
  }

  const web = document.querySelector<HTMLAnchorElement>("[data-payment-web]");
  if (web && hash) {
    web.href = webPaymentPageUrl(env, hash);
    web.hidden = false;
  }
  document.title = PAYMENT_CHOICES_TITLE;
  document.documentElement.dataset.payment = "choices";
}
