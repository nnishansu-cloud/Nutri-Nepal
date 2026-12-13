# NutriNepal V2

[NutriNepal V2 staging](https://nutrinepal-v2-staging.nutrinepal.workers.dev) runs on its own Cloudflare Worker and D1 database. Use synthetic data on staging. Production and TripSplit are separate.

## Local development

Requires Node 24, npm and Python 3 only for rebuilding published nutrition data.

```sh
npm ci
npx wrangler d1 migrations apply nutrinepal-v2-staging --local
npm run dev
```

Open http://localhost:8787. The public dashboard opens without an account. Set up a profile for personal targets and meal plans. More contains recipes, the diary, the barcode scanner, groceries and Settings. Existing private-account holders can explicitly unlock their account from Settings.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Use `NN_TEST_ORIGIN` to point the browser suite at staging and `NN_CHROMIUM_PATH` to use a system Chromium. The test suite uses synthetic data and virtual authenticators. Physical-device checks are separate.

## Source and data

- `main` is a Git snapshot of the publicly served V1 release. It preserves 101 English/Nepali recipes, 134 food entries, static client code and the published HTML and Flight responses. The original V1 authoring files and Git history were unavailable. Retain the V1 Git bundle separately. The V1 browser origin's local storage does not automatically transfer to staging.
- `v2-development` adds `src/` (Worker API, record validation and passkeys), `public/app/` (V2 UI, nutrition rules and offline workspace), `public/sw.js` and `public/manifest.webmanifest` (PWA), `public/data/recipe-nutrition.json` (V1-derived nutrition), `migrations/`, `tests/` and `scripts/`.
- Recipe quantities come from the published ingredients and yield. Grams per serving estimate the sum of listed ingredient weights divided by batch servings. Cooked yields differ. Labels and planning targets are estimates. An allergy disclosure, safety flag, minor profile or underweight threshold pauses automatic nutrition planning. The unified app provides Nutrition Calculators and the Diet Plan. General and supported plans show flexible suggestions and estimated nutrition without personalised calorie targets.

## Device-only workspace

The default workspace saves records in IndexedDB under the current browser and site origin. It opens without a session request and does not send device-only records to D1. Account sync and consultations are unavailable in device-only mode. Settings exports a JSON backup to the device. Import validates a backup before replacing all local records. Export current records before replacing them. Keep backup files private because they may contain health data. Clearing site data can remove the local workspace. Existing private-account records stay separate. Backup and Restore can copy compatible early browser-local weight, hydration, activity and food diary history and export the complete earlier data archive without deleting it. Earlier saved plans and records outside current validation remain in that archive.

## Unified public routes

Previous planner, calculator, dashboard, tracker, food and recipe URLs redirect to equivalent V2 screens. Nepali redirects retain the language on arrival. The old HTML pages, React assets and legacy styling are retained in the historical Git snapshot and deployment backup. The live application uses the bilingual catalogue, recipe images and nutrition data directly.

## Authentication, sync and privacy

The Worker verifies WebAuthn origin, relying party, challenge and required user verification. D1 stores the public credential only. Passkeys can be enrolled from Settings while signed in. Where possible, add a second passkey or use a credential manager that syncs across your devices. Staging credentials are scoped to its hostname. An email is an account identifier and does not verify mailbox control. The staging email/password prototype failed on the deployed Worker and was removed. Email delivery and email-based recovery are unavailable. Losing every passkey and signed-in device can lock the user out.

Sessions use opaque tokens with hashed database values and Secure, HttpOnly, SameSite cookies. Sensitive API responses are excluded from HTTP and service worker caches. Private data is scoped to the signed-in account, with prepared queries and scoped professional consent. Account export stays in the browser; erasure requires a fresh passkey assertion. Offline storage is opt-in, browser-local and subject to OS/browser storage management. Other people who can use the same unlocked browser profile can access its offline storage.

Sync uses revision checks, stable record IDs, mutation IDs and tombstones. Visible windows poll every 15 seconds and on reconnect or refocus. A rejected concurrent update requires choosing a copy in Settings. Successful changes appear on other open sessions without manually reloading. Barcode decoding uses the Apache-licensed ZXing software decoder, loaded on the first camera or photo scan. The app sends only a product code to its same-origin lookup endpoint; it does not send camera frames or diary records to Open Food Facts. The Worker uses the documented Open Food Facts product endpoint with an identifying User-Agent and project contact URL. It caches found products for 24 hours and misses for 30 minutes per Cloudflare cache location, deduplicates in-flight lookups and limits upstream requests per runtime instance. Open Food Facts may enforce its own rate limits. The on-device cache holds up to 128 fetched products. Custom products and favourites are included in the local workspace backup. Product data is attributed to Open Food Facts under ODbL, and images are attributed under CC BY-SA 3.0. Product coverage varies by country. Users review serving measurements and can leave nutrition fields blank. Meal photos use a separately confirmed manual food identity and a bounded compressed JPEG. Keep staging test images nonsensitive.

## Staging deployment and rollback

`wrangler.jsonc` points to `nutrinepal-v2-staging` for both Worker and database. Verify that target before every remote command.

```sh
npx wrangler login
npx wrangler d1 migrations list nutrinepal-v2-staging --remote
npx wrangler d1 migrations apply nutrinepal-v2-staging --remote
npm run deploy
```

Record the Worker version ID on deployment. To roll back staging code, run `npx wrangler rollback VERSION_ID --name nutrinepal-v2-staging` with the known-good version. Keep additive D1 tables in place. Back up sensitive database data privately with `npx wrangler d1 export nutrinepal-v2-staging --remote --output /secure/private-path/nutrinepal.sql` only when needed and with appropriate access controls. Do not commit a database export. If a data restore is required, check Time Travel retention and rehearse restoration into an isolated database first.

## Production approval

Deploying V2 to production requires explicit approval after reviewing staging. Inventory the production Worker, routes, current version ID, database bindings and any browser-local data before touching production. Back up the old bundle and any actual database using private storage. Validate a separate production configuration and D1 database, rehearse migrations and rollback, and confirm how V1 browser-local data should be imported. Use a stable production relying-party hostname before any real passkeys are enrolled. Promote only the verified commit. If errors occur, roll back the Worker deployment to the prior production version and leave additive migrations intact until any affected data has been inspected and backed up.

## Infrastructure

Expected service cost is US$0 while the account stays within Cloudflare Free limits. Static assets normally bypass the Worker. Visible accounts poll four times per minute and each sync call spends D1 reads on session and change-index lookups. Multiple active devices and other Workers on the account share quotas. Watch requests, D1 storage, rows read and rows written in Cloudflare. At the free quota the application can report failed sync and hold opted-in offline writes locally. It does not upgrade billing. See [Workers Free limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
