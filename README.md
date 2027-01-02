# USEME

**Your Need. Their Skills. Our Responsibility.**

USEME is a universal service, employment and middlemanship marketplace. This repository contains working local application functionality for identity, service discovery, quotations, booking workflows, and administrative operations. The application is still under development: PostgreSQL runtime parity across every domain, complete web/mobile parity, real external-provider connections, and production deployment verification remain outstanding.

> **Delivery status:** Core service-booking and shared control-plane foundations are implemented for local development. The public-launch branch adds legal-policy pages, production identity/contact gates and a rights-report intake, but this is still not a production launch. Payment processing, Google Maps, identity verification, public-source intelligence and provider-based FX/translation are not production-connected. The Expo native client now has real customer/worker API journeys and a rotating native session foundation; signed store binaries and device QA are still pending.

## PostgreSQL / Prisma status

The PostgreSQL/PostGIS migration set is exercised in GitHub Actions against a clean database. Schema validation and client generation use the maintained Prisma ORM 7.10.1 toolchain, with `prisma.config.mjs` and the `prisma-client` TypeScript generator. To validate locally, set a PostgreSQL `DATABASE_URL` and run `npx prisma@7.10.1 validate --config=prisma.config.mjs` followed by `npx prisma@7.10.1 generate --config=prisma.config.mjs`.

**PostgreSQL migration status:** the legacy root API still uses the synchronous SQLite development adapter and deliberately rejects PostgreSQL URLs. An intermediate NestJS/Prisma backend is being integrated under `apps/api-production/`; CI applies migrations to PostGIS, builds/tests it, and exercises live PostgreSQL/Redis HTTP workflows. Its wired modules cover accounts/sessions, regional preferences, catalogue and gated-service interest/review, worker profiles, bookings/quotations, customer-owned needs/middlemanship, business workspace, a role-protected admin control API, bounded consent-gated AI assistance, partner applications, private-vault verification requests, encrypted support/safety workflows, consent/privacy requests and a limited core-account export. It does **not** yet replace every legacy domain or the complete web/mobile clients. The goal remains one unified application runtime; do not switch public traffic or retire SQLite until every domain and client has PostgreSQL parity, and data migration/rollback and regression evidence pass. See `docs/PRISMA_COMPUTE_DEPLOYMENT.md`.

## Draft PostgreSQL runtime additions (PR #21)

The open draft branch `codex/unified-postgres-runtime` adds booking-scoped encrypted conversations, a persistent notification inbox and web/mobile client surfaces. It also adds an **unactivated Razorpay INR payment foundation**: the web checkout can request a server-created order for the approved unpaid balance, verify the checkout HMAC against the order stored in PostgreSQL, and rely on the signed capture webhook to mark payment as captured. Payment order creation fails closed unless both server-side Razorpay API credentials and a webhook secret are configured; the payment-status endpoint reports whether checkout is available so the client does not display a misleading pay button. These changes are draft-branch code only, not part of `main`, do not imply a merchant account or provider sandbox has been approved, and have not processed real money. Native checkout SDK, refunds, disputes, payouts, settlement reconciliation and tax workflows remain incomplete. See `docs/API.md`, `docs/IMPLEMENTATION_MATRIX.md` and `docs/PRODUCTION_RELEASE_GATE.md`.

## Requirements

- Node.js 22.13.0+ (the development adapter uses the built-in `node:sqlite` module)
- The existing web/API local development runtime has no npm runtime dependencies. The Expo client has its own SDK 58 dependency set under `apps/mobile`.
- PostgreSQL 16+ with PostGIS and Redis are specified for the production architecture; neither service is required for local SQLite development.

## Run locally

```bash
cp .env.example .env
npm run dev
```

Open `http://localhost:4100`. The liveness probe is `http://localhost:4100/healthz`; database readiness is `http://localhost:4100/readyz` (the `/api/health` endpoint remains as a redacted compatibility alias). `npm start` respects the `NODE_ENV` supplied by the host; it no longer forces development mode.

The local development runtime creates `data/useme.sqlite` and seeds the service categories. To enable the first administrator, set both `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `.env` before starting the server. A demo dataset can be created with `npm run db:seed` (see below). The sample `SENSITIVE_DATA_KEY` is for local development only; replace it with a high-entropy secret from a managed secrets/KMS service before production and design key rotation before storing real worker incident information.

### Optional demo dataset

```bash
npm run db:seed
```

This creates clearly-labelled demo customer, worker and business accounts only in the local database. The script prints the demo passwords after seeding. Do not use demo credentials or demo data in a deployed environment.

See [`ENGINEERING_GUIDELINES.md`](ENGINEERING_GUIDELINES.md) for repository-wide implementation, security, testing and release requirements. See `docs/SERVICE_CATALOG.md` for the complete service tree, activation controls, safety rules and PostgreSQL seed. See `docs/PUBLIC_PILOT_RELEASE_PLAN.md` for the bounded rollout gates, `docs/IP_OWNERSHIP_AND_COPYRIGHT.md` for brand/code/content provenance and IP reporting, and `docs/COPYRIGHT_REGISTRATION_PREPARATION.md` for the Indian software-copyright filing checklist. See `docs/IMPLEMENTATION_MATRIX.md` for feature status, `docs/BUILD_REPORT.md` for execution/test evidence, and `docs/REAL_WORLD_GAP_ANALYSIS.md` for research-backed customer/worker protections and launch priorities. See `docs/POOLING_REVENUE_AND_INSURANCE.md` for Worker Protection, ticket-booking intermediation, passenger/freight pooling and monetization scope.

## AI assistance foundation

AI remains disabled unless server-side credentials **and an explicitly selected provider-supported `AI_MODEL`** are configured. The HTTPS endpoint hostname must be in `AI_ALLOWED_ENDPOINT_HOSTS` (default `api.openai.com`); endpoint redirects are rejected. No model name is assumed by the repository.

The API includes an optional, server-side text assistant using the Responses API. It can help draft a clearer service request, ask clarification questions, simplify wording or translate text into a chosen BCP 47 language. Every request requires explicit consent, credentials remain on the server, prompts/responses are not persisted by USEME, and the user must review any suggestion. Payments, refunds, legal/safety decisions, worker ranking/suspension, identity/licence verification and automated booking are blocked tasks. The provider remains disabled until `AI_PROVIDER_API_KEY` is configured; no fake AI response is returned. See [AI assistance and safety boundaries](docs/AI_ASSISTANCE.md).

## Globalization foundation

Account-level country, locale, currency preference, time zone and eight language-purpose preferences are available through `/api/me/preferences`. The public currency catalogue uses Node's ICU/ECMA-402 runtime data for ISO currency names, symbols and minor-unit precision. Valid BCP 47 tags can be stored across the language-purpose fields.

This is a foundation, not a claim of completed worldwide localization: the web/PWA currently has initial UI starter packs for 11 languages across its primary journeys; visitors may choose a display language before registration and sync device-stored guest preferences after signing in. Other pages and dynamic content may fall back to English; native-speaker review and terminology QA are still required before public launch. Machine translation and voice providers are not connected by default; live FX conversion is not configured. Existing transaction values must remain in their original transaction currency until a trusted rate and conversion/rounding policy is integrated.

New bookings now snapshot the selected currency; worker quotes, line items, booking totals and customer-approved additional work use currency-specific integer minor units, and the API rejects quotes that do not match the booking currency. This remains a booking-flow increment on the current SQLite runtime: foreign-exchange conversion and currency-aware payment settlement/refund/payout are not activated, and other financial modules still need end-to-end currency review.

See [Globalization and regional preferences](docs/GLOBALIZATION.md) for data rules and integration boundaries.

## Native mobile client

The Expo application under `apps/mobile` connects to the current API for registration/sign-in, service discovery, booking requests, activity and worker quotations. It stores a rotating refresh token with platform secure storage and keeps access tokens in memory. See [native app setup and known limits](apps/mobile/README.md). CI checks the Expo dependency set, TypeScript and Android/iOS bundle export; it does not create signed binaries or certify the app on physical devices.

## Test and validate

```bash
npm test
npm run check
```

Tests use Node's built-in test runner and temporary SQLite databases. The current suite includes the platform-operations integration coverage for partner authorization, verification evidence, encrypted human support and safety cases, consent history, deletion holds, warranties, immutable balanced ledger journals and analytics. Run `npm test` for the current result. No external service is contacted; adapter tests use a deterministic fake provider.

## Implemented core application functionality

- One person/account identity with additive `customer`, `worker`, and `business` roles.
- Signup and login with scrypt password hashing, opaque server-side sessions and HttpOnly cookies.
- Customer/worker mode switching without duplicate identities.
- Hierarchical service discovery with 23 divisions and 105 individual service entries, searchable aliases and server-enforced activation gates. See `docs/SERVICE_CATALOG.md`.
- Booking creation, provider quotations, customer offer selection and authorized booking status transitions.
- Customer approval/rejection of priced additional work; the worker cannot resume until approval.
- Two-sided post-completion reviews and published-rating aggregates, with admin moderation.
- Business registration and membership records.
- Protected administrative overview, user listing, category controls, service activation review and customer service-interest queue.
- Responsive web UI and PWA installation metadata.
- API request validation, fixed-base HTTP request parsing, same-origin mutation guard, bounded single-process rate limiting, resource ownership checks, security headers, safe health/readiness probes and audit events. CodeQL, Dependabot and mobile dependency-audit gates are configured; these do not guarantee that the app is vulnerability-free.
- Problem-evidence workflow: customers can attach up to five photos and one MP4/QuickTime clip (1–45 seconds) to a request, add a context note, and choose whether eligible workers may inspect evidence while quoting. Workers see an evidence gallery with video playback and can submit a minimum/maximum on-site time range in each quotation; customers see that range with the quote. Files use signature checks, per-booking limits, hourly account limits, private storage and authenticated byte-range preview. The development adapter marks media `BASIC_VALIDATED_UNSCANNED`; production malware scanning, server-side re-encoding/transcoding, metadata stripping and AI visual analysis are not connected.
- USEME Worker Protection foundation: work incident intake, encrypted incident narratives/locations, worker consent and human support/claim-guidance case tracking. Insurer, broker/TPA, policy issuance, premium collection and real claim APIs are not connected; the app never implies that cover is active.
- USEME Travel Connect: traveller requests, explicit agency-sharing consent, verified agency applications, authorized partner registry, itemized offers, agent-reported external booking references and refund/support cases. IRCTC, bus and airline inventory/issuance APIs remain disabled until authorized commercial integrations are approved.
- USEME Pool: passenger seat-sharing and shared goods-capacity workflows, encrypted vehicle registration, masked registration display, vehicle-document review, State/vehicle-class legal gates, capacity requests and cancellation history. Andhra Pradesh rules are pending review by default; secure vehicle-document upload, live Maps/ETA, masked calling for pool trips, trip payments and production transport authorization are not connected.
- Configurable monetization: service commission, authorized travel partner commission, business subscription, sponsored listings, passenger/goods pool commission, optional personal membership and pay-per-use fees. All new rules start disabled. Passenger pool commission is capped at 20% in the current configuration to protect an 80% driver fare share where applicable. No payment is collected.
- Cross-division partner network and trust workflow: business-only partner applications, division scopes, separate identity verification and commercial authorization, vault-reference verification cases, and audited admin reviews. The private evidence vault and external verification providers remain unconfigured.
- Human grievance and safety operations: encrypted support narratives and messages, internal support notes, participant-scoped cases, encrypted safety incident details/location, priority queues and explicit admin follow-up. Safety reports do not contact emergency services.
- Privacy control centre foundation: append-only consent history, per-purpose grant/withdrawal, core account export and deletion requests with human retention review. Automated erasure jobs are not enabled.
- Service warranty and aftercare: provider-issued warranties after completed bookings, customer claims, provider responses and administrator resolution. This is not insurance.
- Accounting ledger and operational analytics: immutable balanced double-entry journal records with idempotency, user-level ledger statements, and real database-derived operational metrics. This is not a payment processor or evidence of settled funds; actual cash/payout totals remain unavailable until payment gateway integrations and reconciliation are live.
- USEME Private Connect foundation: phone ownership OTP flow through a configurable HTTPS telephony adapter, booking-scoped masked-call request, verified numbers only, expiring call session, signed provider callback, replay event IDs, monotonic call-state validation and no raw phone numbers in public account responses, call-session rows or audit metadata. The actual telecom/virtual-number provider is not connected; private calls fail closed and direct users to booking updates or platform support when no adapter is configured. No direct-number fallback exists. See `docs/TELEPHONY_ADAPTER.md`.

## Maps route-calculation foundation (draft PostgreSQL branch)

The draft PostgreSQL API now contains a real Google Routes API adapter for server-side route calculation. It requires explicit per-request consent before forwarding coordinates, uses a server-only `GOOGLE_MAPS_API_KEY`, requests only the route fields needed, and does not store precise coordinates. No key or billing is configured, so the adapter stays disabled. Map UI/SDKs, geocoding, on-duty live GPS, navigation, vehicle restrictions and production location controls are still not implemented. See `docs/API.md` and `docs/PRODUCTION_RELEASE_GATE.md`.

## Important implementation boundaries

- The current root application uses a local SQLite development adapter. PostgreSQL/PostGIS migrations and Prisma schema are checked in and validated in CI, but the root API does not yet use PostgreSQL at runtime. SQLite must be retired only after every domain, web/mobile/admin workflow and data migration has PostgreSQL parity and rollback/regression evidence.
- Password/session authentication is functional in the current development runtime. Phone ownership verification is implemented against a provider adapter contract and tested with a fake provider; production SMS delivery, MFA, recovery, social login and external identity proofing are not connected.
- Quotations, travel requests and pool join requests are coordination records. A Razorpay INR order/checkout foundation exists only on the draft PostgreSQL branch; credentials and webhook secret are not configured, merchant activation is not verified and no money is collected. Refunds, disputes, payouts, settlement reconciliation and tax operations are not implemented. Revenue rules remain disabled by default.
- The map view is a location-data entry point only. It does not fabricate live GPS, traffic, route ETAs, Street View or 3D imagery. Google Maps credentials and provider licensing are required before those features can be enabled.
- AI/OSINT output is not fabricated. Provider contracts, provenance and human-review flows are documented as future modules.
- Matrimony, recruitment, real estate and other secondary marketplaces remain planned modules with separate consent/moderation requirements. The new partner, grievance, safety, privacy, warranty and accounting systems provide reusable shared infrastructure, not finished regulatory or external-provider integrations.

## Repository layout

```text
apps/
  api/                 Current Node HTTP API and modular domain services (SQLite development persistence)
  web/public/          Responsive web/PWA client and admin shell
  mobile/              Expo React Native application (CI type-check and Android/iOS JavaScript bundle exports pass; signed binaries and physical-device QA remain pending)
db/postgres/           PostgreSQL production schema and migrations
docs/                  Architecture, API, security and implementation matrix
tests/                 Integration tests for auth, booking, media, private calls, worker protection, travel and pooling
scripts/               Local demo data seeder
```

## Production deployment direction

The intended unified production application is a modular backend with PostgreSQL/PostGIS as the system of record, Redis-backed jobs/rate-limiting, authenticated realtime events, private object storage, a responsive web/admin client and the Expo React Native clients. The target must preserve the existing modules and public contracts while replacing SQLite. `docker-compose.yml` provisions PostgreSQL/PostGIS and Redis for environments with Docker installed. The current development API intentionally remains dependency-light so existing local workflows can run in restricted/offline development environments; this is not the final PostgreSQL deployment architecture.

Before production: complete India counsel review and insert the real legal entity/contact information; clear the USEME trademark and establish IP chain-of-title; replace the SQLite adapter with the PostgreSQL repository implementation, apply the SQL migration, deploy Redis, configure secrets and a real email/SMS provider, connect payment and map providers, conduct independent security/privacy reviews, complete accessibility/load testing, and obtain required legal/operational approvals.

The existing local runtime includes partner and verification workflows, encrypted grievance/safety cases, consent and privacy requests, workmanship warranties, operational metrics, an append-only double-entry accounting journal, and encrypted copyright/IP report intake with administrator review. The PostgreSQL migration backend now also exposes partner, verification, encrypted support/safety and privacy endpoints. It does not dispatch emergency services, run automatic erasure, activate insurance coverage or process payments. The journal rejects a reused idempotency key with a different payload and prevents one external event from being posted twice; it does not process payments or prove settlement.

## Publish the repository from Android

For a history-preserving upload from an Android phone, follow [`docs/GITHUB_UPLOAD_FROM_ANDROID.md`](docs/GITHUB_UPLOAD_FROM_ANDROID.md) and run `bash scripts/publish-repository-from-android.sh` from the cloned repository. Keep the GitHub repository private until legal ownership and third-party licence reviews are complete. Never commit `.env`, API keys, private keys, production databases or customer uploads.
