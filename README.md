# Bubl landing — app.debubl.com

Static Astro site whose sole purpose is to route visitors to the App Store or Play Store, and — if the app is installed — open it directly via Universal Links / App Links.

## Stack

- Astro 4 (static output)
- Tailwind CSS
- Deployed to GitHub Pages with custom domain `app.debubl.com`

## Develop

```bash
npm install
npm run dev       # http://localhost:4321
npm run build
npm run preview
npm test          # node:test; Node 22.18+ strips the .ts files' types (it doesn't type-check them)
```

## Deep linking

Self-hosted association files live in `public/.well-known/`:

- `apple-app-site-association` (no extension, JSON body)
- `assetlinks.json`

Before these work in production you must fill in the placeholders:

- `apple-app-site-association` → replace `TEAMID.com.debubl.app` with your real `<AppleTeamID>.<iOSBundleID>`
- `assetlinks.json` → replace `com.debubl.app` and the SHA256 fingerprint with your Android package name and release signing cert fingerprint

Also update `src/config.ts`, which has one entry per app under `apps` (`customer` → `/`, `runner` → `/lavaderos`):

- `ios.url` / `ios.appId` — App Store listing URL and id (the id feeds the Smart App Banner)
- `android.url` / `android.packageName` — Play Store listing URL and package
- `deepLink` — the App Link URL the app claims (must match an `applinks.details.paths` entry and the Android intent-filter)

The Bubl app itself must declare:

- iOS: Associated Domain `applinks:app.debubl.com`
- Android: intent-filter with `android:host="app.debubl.com"` and `android:autoVerify="true"`

### TV pairing link (`/runner/panel/vincular`)

The QR on a shop TV encodes `https://app.debubl.com/runner/panel/vincular?c=<6-digit code>`. The runner app claims it through `/runner/panel/*` in `apple-app-site-association` (iOS) and `android:pathPrefix="/runner/panel"` in its own AndroidManifest (Android). Deploy the AASA change before the runner build that handles the link: Apple's CDN caches the file and can take a while to pick up a new path. When it opens in a browser instead, `src/pages/runner/panel/vincular.astro` shows the runner's store badges and the code, read client-side from `?c=` and never sent anywhere. The page is `noindex, nofollow` and `no-referrer`. The site loads no analytics today; any added later must skip this page or drop the query, since the code pairs the TV with whichever lavadero enters it.

### App links opened without the app (`404.astro`)

The customer app's links live under `/main`, `/auth` and `/onboarding`: on Android the app claims those three prefixes, and on iOS every path but `/runner/*` and `/pagopar/*`. When the app doesn't open one of those links (it isn't installed, or an in-app browser or a remembered «open in Safari» keeps the link), GitHub Pages serves `404.html`, and [`src/scripts/fallback-routes.ts`](src/scripts/fallback-routes.ts) decides what the visitor sees:

| Path | Without the app |
|------|-----------------|
| `/main/lavadero/<slug>`, with a slug that passes the API's rules | `location.replace` to `https://link.debubl.com/<slug>?app=0`, the carwash's web page (bubl-link). `?app=0` tells the page the app didn't open, so it offers the store instead of «Abrir en la app» again: no loop. |
| Any other path under `/main`, `/auth` or `/onboarding` (`/main/provider/:id/:locationId`, or a carwash link with a slug the web can't use, among others) | «Abrilo con Bubl»: the customer app's store buttons and «Ir al inicio», plus «Volver» when the visitor came from another page in the tab. In Android Chrome, Play opens the app at the same link when it is installed. In-app browsers (WebViews) get the plain store link. |
| `/pagopar/*` | Pagopar's return, [below](#pagopars-return-pagoparhash). |
| Anything else | The 404. |

- The slug is checked with bubl-api's rules (`src/common/utils/slug.ts`: 3–40 characters of lowercase kebab-case, not only digits, not reserved), copied into `fallback-routes.ts`. Keep the two identical: the tests hold their own copy of the reserved slugs, so a change on one side alone fails them. Capitals are lowercased (ASCII only), and a percent-encoded character is never decoded into the slug.
- Only the path is used: `?serviceId=` and the rest of the query stay behind, since the carwash page doesn't read them.
- The page is always production's, `link.debubl.com`: the site has no sandbox copy.
- An inline script in `404.astro` picks the view from the path before the first paint, so an app link never flashes «Página no encontrada». `start()` then confirms or corrects it. Without JavaScript, the plain 404 shows.
- The app's links need nothing from the association files: the fallback only runs when the OS didn't hand the link to the app.
- Tests: [`tests/fallback-routes.test.mjs`](tests/fallback-routes.test.mjs).

### Pagopar's return (`/pagopar/<hash>`)

After a payment, Pagopar sends the browser to the result URL set in its panel, `https://app.debubl.com/pagopar/($hash)`. The customer app intercepts that address inside its payment WebView and never loads it (bubl-app `PAGOPAR_NAVIGATION_POLICY`: origin `https://app.debubl.com`, path `/pagopar/<one segment>`, the query ignored). A payment started on a carwash's web page (bubl-link) lands here in the browser, and `404.astro` runs [`src/scripts/payment-return.ts`](src/scripts/payment-return.ts):

1. «Confirmando tu pago…». The inline script picks the view before the first paint, as for the app's links.
2. When the hash passes bubl-api's rule (hex, 16 to 128 characters, any case), one `GET <API>/public/payment-returns/<hash>`, answered within 4 s or abandoned. It sends no credentials and no referrer, and only an `Accept` header: a simple CORS request, with no preflight.
3. The API answers `{ "data": { "redirectUrl": … } }` only for a payment started on its own environment's bubl-link. The page then `location.replace`s to `<bubl-link>/pago/<hash>`, an address it builds itself, and only when `redirectUrl` is exactly that string. Another host or path, a query, or the other environment's bubl-link is ignored, so the page is never an open redirect.
4. Anything else (a payment from the app, an unknown or invalid hash, an error, CORS, the 4 s running out) shows «Volvé a tu reserva», also the tab's title from then on:
   - «Pagaste desde la app»: `bublapp://main/activity/list`, the app's activity list. A sandbox app's «Abrir en navegador» lands here.
   - «Reservaste desde la web»: `<bubl-link>/pago/<hash>`, built without the API, for a valid hash only. bubl-link finds the booking there, from the browser's own record or the customer's phone.
   - «Ir al inicio».

The site has one deploy, so it knows both environments (`RETURN_ENVIRONMENTS`, no build setting). Sandbox payments say so in their result URL:

| Environment | Pagopar's «URL de redireccionamiento» | API asked | Goes back to |
|-------------|---------------------------------------|-----------|--------------|
| Production | `https://app.debubl.com/pagopar/($hash)` | `https://api.debubl.com` | `https://link.debubl.com/pago/<hash>` |
| Sandbox (the development key pair) | `https://app.debubl.com/pagopar/($hash)?env=sandbox` | `https://api-test.debubl.com` | `https://link-sandbox.debubl.com/pago/<hash>` |

- Only exactly one `env=sandbox` picks sandbox; anything else is production. Each API's answer may only name its own bubl-link.
- Each API must list `https://app.debubl.com` in `ALLOWED_ORIGINS`, and its `PUBLIC_LINK_BASE_URL` must be the bubl-link above. Otherwise the browser never gets an answer, and every return shows the choices.
- Keep the copies in step with bubl-api: the hash rule (`PAYMENT_RETURN_HASH_PATTERN`, `src/api/payments/payment-returns.ts`), the return address (`buildPaymentReturnUrl`, `src/common/utils/public-links.ts`) and the hosts. The tests hold their own copy of the rule, so a change on one side alone fails them.
- On iOS the AASA leaves `/pagopar/*` to Safari (`"NOT /pagopar/*"` before `"*"`), so an iPhone with the app stays on this page. The app never needed the universal link, and Android's intent filter never claimed the path. Apple's CDN caches the AASA: after a deploy, check that `https://app-site-association.cdn-apple.com/a/v1/app.debubl.com` shows the exclusion, and update or reinstall the app, before testing on an iPhone.
- GitHub Pages answers with a 404 status, as for every path `404.html` serves; browsers draw and run the page all the same. It's `noindex`.
- This page must run in any browser that pays on bubl-link, so the site's scripts build for bubl-link's oldest browsers (`astro.config.mjs`: Chrome 63, Edge 79, Firefox 78, Safari 14). Astro's default leaves `?.` and `??`, which Chrome before 80 can't parse: the module wouldn't run, and the return would stay on «Confirmando tu pago…». The CSS keeps Astro's default.
- Tests: [`tests/payment-return.test.mjs`](tests/payment-return.test.mjs), [`tests/association.test.mjs`](tests/association.test.mjs) (both association files parse, and which app claims what), [`tests/fallback-routes.test.mjs`](tests/fallback-routes.test.mjs) and [`tests/build.test.mjs`](tests/build.test.mjs) (the build's target, and `404.astro`'s module built for it parses as ES2018).

## Verify association files after deploy

```bash
curl -I https://app.debubl.com/.well-known/apple-app-site-association
curl https://app.debubl.com/.well-known/assetlinks.json | jq
```

Apple validator: `https://app-site-association.cdn-apple.com/a/v1/app.debubl.com`

Google validator:
`https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://app.debubl.com&relation=delegate_permission/common.handle_all_urls`

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`, which runs the tests, builds Astro and publishes `dist/` to GitHub Pages. Pull requests run the same tests and build (`.github/workflows/ci.yml`). The `public/CNAME` file pins the custom domain.

First-time setup in GitHub repo:

1. Settings → Pages → Source: **GitHub Actions**
2. Settings → Pages → Custom domain: `app.debubl.com` (Enforce HTTPS)
3. DNS: `CNAME app.debubl.com → <user>.github.io`
