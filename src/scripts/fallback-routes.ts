/**
 * What app.debubl.com does with one of the customer app's links when the app
 * didn't open it: Bubl isn't installed, or the browser kept the link (an
 * in-app browser, or an iPhone set to open the site in Safari). GitHub Pages
 * serves 404.html for every path the site has no page for, and 404.astro runs
 * `start()`:
 *
 * - `/main/lavadero/<slug>` with a valid slug: the carwash's web page, with
 *   `?app=0`. The page then offers the store instead of «Abrir en la app»
 *   again, so there is no loop (bubl-link `useAppEnvironment`, `links.ts`).
 * - Any other path of the app (`/main`, `/auth`, `/onboarding`), a carwash link
 *   with a slug the web can't use among them: «Abrilo con Bubl», with the
 *   stores. The app opens those too, and says when a carwash isn't available.
 * - Anything else: the 404.
 *
 * The app keeps opening these links itself: the AASA and the Android intent
 * filter claim them, so a phone with Bubl never loads this page for them.
 *
 * No imports, so node:test loads it as it is (tests/fallback-routes.test.mjs).
 */

/**
 * The paths the customer app claims on Android (bubl-app `AndroidManifest.xml`,
 * `pathPrefix`) and routes (`src/navigation/linking.ts`). iOS claims every path
 * but `/runner/*`; these are the ones that mean something in the app.
 */
export const APP_PATH_PREFIXES: readonly string[] = Object.freeze(["/main", "/auth", "/onboarding"]);

/** A carwash by its slug: `/main/lavadero/<slug>` (bubl-app `ProviderLink`). */
export const CARWASH_PATH_PREFIX = "/main/lavadero";

/**
 * Where carwash pages live (bubl-link). Always production's: the site has no
 * sandbox copy (decided on 2026-12-06).
 */
export const CARWASH_PAGE_ORIGIN = "https://link.debubl.com";

/** The query that tells the carwash page opening the app just failed (bubl-link `takeAppFailed`). */
const APP_FAILED_QUERY = "app=0";

/** The tab's title on «Abrilo con Bubl». */
export const APP_VIEW_TITLE = "Abrilo con Bubl";

// --- Slug rules: bubl-api `src/common/utils/slug.ts`. Keep them identical. ---

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 40;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DIGITS_ONLY = /^[0-9-]+$/;

/** Paths bubl-link, the site and the API route on by themselves: no carwash holds one. */
export const RESERVED_SLUGS: ReadonlySet<string> = Object.freeze(
  new Set([
    "admin",
    "afiche",
    "api",
    "app",
    "assets",
    "book",
    "brand",
    "healthz",
    "lavaderos",
    "main",
    "mis-reservas",
    "pago",
    "pagopar",
    "panel",
    "privacidad",
    "reservar",
    "runner",
    "static",
    "terminos",
    "track",
    "www",
  ]),
);

/** 3 to 40 characters of lowercase kebab-case, not only digits. Reserved slugs pass, as in the API. */
export function isValidSlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length >= SLUG_MIN_LENGTH &&
    slug.length <= SLUG_MAX_LENGTH &&
    SLUG_PATTERN.test(slug) &&
    !DIGITS_ONLY.test(slug)
  );
}

/** A slug a carwash can hold: valid, and not one of bubl-link's own paths. */
export function isCarwashSlug(slug: string): boolean {
  return isValidSlug(slug) && !RESERVED_SLUGS.has(slug);
}

// --- Routes ---

/** One path segment after `/main/lavadero/`, with an optional trailing slash. */
const CARWASH_PATH = /^\/main\/lavadero\/([^/]+)\/?$/;

/**
 * The letters a slug may carry before it's lowercased. Lowercasing anything
 * else could turn it into ASCII: «K», the Kelvin sign, becomes «k».
 */
const ASCII_SLUG_CHARACTERS = /^[A-Za-z0-9-]+$/;

/** Whether a path is `prefix` itself or under it, by whole segments: `/main/x`, not `/mainx`. */
function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Whether a path is one of the customer app's links. */
export function isAppPath(pathname: string): boolean {
  return APP_PATH_PREFIXES.some((prefix) => isUnder(pathname, prefix));
}

/**
 * The carwash a `/main/lavadero/<slug>` path names, or null. The path is
 * `location.pathname`, still percent-encoded, so an encoded character fails
 * the rules instead of being decoded into the slug. Capitals are lowercased, as
 * bubl-link does for its own addresses.
 */
export function carwashSlugFromPath(pathname: string): string | null {
  const segment = CARWASH_PATH.exec(pathname)?.[1] ?? "";
  if (!ASCII_SLUG_CHARACTERS.test(segment)) return null;
  const slug = segment.toLowerCase();
  return isCarwashSlug(slug) ? slug : null;
}

/** The carwash's web page, telling it the app didn't open. */
export function carwashPageUrl(slug: string): string {
  return `${CARWASH_PAGE_ORIGIN}/${slug}?${APP_FAILED_QUERY}`;
}

export type Fallback =
  /** Go to the carwash's web page. */
  | { kind: "page"; url: string }
  /** Show «Abrilo con Bubl». */
  | { kind: "app" };

/** What a path the site has no page for gets, or null for the 404. */
export function resolveFallback(pathname: string): Fallback | null {
  const slug = carwashSlugFromPath(pathname);
  if (slug) return { kind: "page", url: carwashPageUrl(slug) };
  return isAppPath(pathname) ? { kind: "app" } : null;
}

// --- The page ---

/**
 * Which view 404.html shows, on `<html data-fallback>`: `page` while it goes
 * to the carwash's page, `app` for «Abrilo con Bubl», none for the 404. An
 * inline script in 404.astro guesses it from the path before the first paint
 * (`page` for anything under `/main/lavadero`); `start()` settles it.
 */
export type FallbackView = Fallback["kind"];

/**
 * Runs the fallback on 404.html: goes to the carwash's page, or settles the
 * view and wires «Volver». `win` is the window; tests pass a fake one.
 */
export function start(win: Window = window): void {
  const { document, location } = win;
  const root = document.documentElement;
  const fallback = resolveFallback(location.pathname);

  if (!fallback) {
    delete root.dataset.fallback;
    return;
  }
  root.dataset.fallback = fallback.kind;

  if (fallback.kind === "page") {
    // replace(): "back" from the carwash's page skips this one.
    location.replace(fallback.url);
    return;
  }

  document.title = APP_VIEW_TITLE;
  wireBack(win);
}

/**
 * Shows «Volver» when the visitor likely came from another page in this tab,
 * such as the carwash's page after «Abrir en la app». A link opened from
 * another app has no referrer, and a new tab has no history, so it stays
 * hidden. Neither check is certain (a reloaded tab keeps both), so «Ir al
 * inicio» always shows beside it.
 */
function wireBack(win: Window): void {
  const button = win.document.querySelector<HTMLButtonElement>("[data-fallback-back]");
  if (!button || !win.document.referrer || win.history.length < 2) return;

  button.hidden = false;
  button.addEventListener("click", () => win.history.back());
}
