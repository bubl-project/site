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

The customer app's links live under `/main`, `/auth` and `/onboarding`: on Android the app claims those three prefixes, and on iOS every path but `/runner/*`. When the app doesn't open one of those links (it isn't installed, or an in-app browser or a remembered «open in Safari» keeps the link), GitHub Pages serves `404.html`, and [`src/scripts/fallback-routes.ts`](src/scripts/fallback-routes.ts) decides what the visitor sees:

| Path | Without the app |
|------|-----------------|
| `/main/lavadero/<slug>`, with a slug that passes the API's rules | `location.replace` to `https://link.debubl.com/<slug>?app=0`, the carwash's web page (bubl-link). `?app=0` tells the page the app didn't open, so it offers the store instead of «Abrir en la app» again: no loop. |
| Any other path under `/main`, `/auth` or `/onboarding` (`/main/provider/:id/:locationId`, or a carwash link with a slug the web can't use, among others) | «Abrilo con Bubl»: the customer app's store buttons and «Ir al inicio», plus «Volver» when the visitor came from another page in the tab. In Android Chrome, Play opens the app at the same link when it is installed. In-app browsers (WebViews) get the plain store link. |
| Anything else | The 404. |

- The slug is checked with bubl-api's rules (`src/common/utils/slug.ts`: 3–40 characters of lowercase kebab-case, not only digits, not reserved), copied into `fallback-routes.ts`. Keep the two identical: the tests hold their own copy of the reserved slugs, so a change on one side alone fails them. Capitals are lowercased (ASCII only), and a percent-encoded character is never decoded into the slug.
- Only the path is used: `?serviceId=` and the rest of the query stay behind, since the carwash page doesn't read them.
- The page is always production's, `link.debubl.com`: the site has no sandbox copy.
- An inline script in `404.astro` picks the view from the path before the first paint, so an app link never flashes «Página no encontrada». `start()` then confirms or corrects it. Without JavaScript, the plain 404 shows.
- The association files don't change. The fallback only runs when the OS didn't hand the link to the app.
- Tests: [`tests/fallback-routes.test.mjs`](tests/fallback-routes.test.mjs).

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
