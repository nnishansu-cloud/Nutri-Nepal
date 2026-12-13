# NutriNepal V2 implementation record

| Phase | Deliverable | Verification |
| --- | --- | --- |
| 1 | Audited production read-only, recovered public V1 release, verified Git bundle and isolated V2 branch | Counted 226 published routes, 101 recipes in each language and 134 food entries |
| 2 | Passkey account flows, profile, dashboard, weight and water | Worker passkey registrations and wellness profiles exercised with Chromium virtual credentials |
| 3 | 7-, 14- and 30-day plans, meal portions, diary, grocery aggregation | Unit tests cover plan duration, date handling, allergy gating and portion estimates |
| 4 | Manual activity and workout logs, workout library, weekly schedule, progress | Browser session checks exercise activity-related sync and mobile navigation |
| 5 | On-device retail barcode scanning, rule-based assistant, professional application and scoped consultations | Unit tests exercise retail formats, conversion and missing-value handling. Role verification and revoked consent tested against the Worker with SQLite. Full provider UI needs acceptance testing |
| 6 | Opt-in offline IndexedDB, revisions, mutation IDs, tombstones, sync and API authorization | Tests cover duplicate writes, conflicting revisions, unauthenticated access and cross-account isolation |
| 7 | Separate staging Worker and D1 applied migrations | Deployment and browser suite results reported separately |

## Migration summary

1. `0001_wellness.sql` adds isolated accounts, sessions, rate buckets, indexed versioned user records, consent relationships, consultation entries and catalogue schema.
2. `0002_passkeys.sql` adds public credential and expiring challenge tables. Password columns are retained to keep the already-applied staging migration additive. Passkey accounts have random unusable password placeholders. The application has no password sign-in endpoint.

## Gaps before production

- Test physical iPhone and Android installation, biometric prompts, device-to-device passkey transfer and physical mobile camera scanning and torch behaviour. Test professional verification and consent workflows with multiple roles before opening the service to clinicians.
- The V1 snapshot retains publicly delivered functionality and data. A browser-local V1 record import and original Git history require the original source/data access or an explicit supported export format.
- Email/password registration, email ownership verification, email recovery and reminder delivery are absent. Passkey recovery depends on retained devices and credentials.
- Admin UI supports the verification queue; user, recipe, food, workout, reports and usage management screens and structured dietitian plan assignments are incomplete. Consultation requests/messages are asynchronous entries without calendar integration, push delivery or end-to-end encryption.
- No direct PWA access to Apple Health or Health Connect. A future native app can request minimum read permissions using HealthKit and Health Connect, then upload user-consented aggregates through a device-authorized API.
- Workout illustration and video catalogue, dashboard profile-photo management, micronutrients, verified per-recipe allergen metadata, ingredient-level dietary certification and fully audited bilingual terminology are incomplete. Budget is recorded as a preference and plans do not forecast store prices. No photo-based food recognition.
- Legacy route smoke coverage does not cover every original interaction. No formal clinical, external penetration, accessibility, high-concurrency or storage exhaustion audit has been performed.

## Physical device acceptance

1. Open staging in Safari on an iPhone with a configured device passcode and a passkey provider. Create a synthetic test account and continue with a passkey. Complete the device verification prompt, which may offer Face ID or the device passcode. The website only receives the WebAuthn response.
2. In Safari's Share menu select Add to Home Screen. Reopen from the icon. Sign in and enrol another passkey if available. On Android, open staging in Chrome and use the installation action under the browser menu.
3. Turn on offline storage in Settings. Log a drink, a meal and a workout with Airplane Mode enabled. Close the app, reopen it and check these records. Reconnect, open the same account in another client with its passkey, and verify the logs and an edit or deletion appear after the next sync.
4. Scan an English package label in good light and compare all values with the actual per-100-g column. On iPhone, use an exported JPEG if the selected source is HEIC. Check the layout, large text, safe areas and screen reader behaviour on real hardware.
