# USEME

**Your Need. Their Skills. Our Responsibility.**

USEME is a universal service, employment and middlemanship marketplace. This repository contains a runnable first vertical slice with a persistent development database, same-origin web/PWA client, universal account roles, service discovery, quotations, booking lifecycle, and a protected admin foundation.

> **Delivery status:** Core service-booking and shared control-plane foundations are implemented for local development. The public-launch branch adds legal-policy pages, production identity/contact gates and a rights-report intake, but this is still not a production launch. Payment, Google Maps, identity verification, AI, OSINT and native store integrations are not connected; only environment placeholders and setup notes are included where appropriate.

## PostgreSQL / Prisma status

The repository has a separate NestJS runtime at `apps/api-production`, wired to Prisma ORM 7.10.1, PostgreSQL/PostGIS and Redis. Its current implemented scope is authentication/accounts/preferences, service catalogue, worker skills/availability and the customer-to-worker booking/quotation lifecycle. It is **not** a complete migration of every existing USEME domain, and it is not yet a drop-in replacement for the legacy API.

The root/local API entry point (`npm run dev`, port 4100) continues to use the SQLite development adapter and rejects PostgreSQL URLs rather than silently switching databases. The production API has its own Dockerfile and a Compose `production` profile; see [deployment notes](docs/DEPLOYMENT.md). SQL migrations and Prisma schema are validated in CI against a clean PostgreSQL/PostGIS instance, and the live NestJS checks run against PostgreSQL and Redis.

The NestJS auth runtime has 15-minute native access tokens and a 90-day absolute refresh-token family with one-time rotation, replay-triggered family/session revocation, logout/password/session revocation, and append-only, secret-free replay security events. Authentication responses are marked non-cacheable. The backend flow is CI-tested; the Expo shell does not yet implement secure refresh-token storage or refresh coordination.

## Requirements

- Node.js 22.9+ (the development adapter uses the built-in `node:sqlite` module)
- No npm packages are required for the local development slice.
- PostgreSQL 16+ with PostGIS and Redis are specified for the production architecture; neither service is required for local SQLite development.

## Run locally

```bash
cp .env.example .env
npm run dev
```

Open `http://localhost:4100`. The API health check is `http://localhost:4100/api/health`.

The first run creates `data/useme.sqlite` and seeds the service categories. To enable the first administrator, set both `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` in `.env` before starting the server. A demo dataset can be created with `npm run db:seed` (see below). The sample `SENSITIVE_DATA_KEY` is for local development only; replace it with a high-entropy secret from a managed secrets/KMS service before production and design key rotation before storing real worker incident information.

### Optional demo dataset

```bash
npm run db:seed
```

This creates clearly-labelled demo customer, worker and business accounts only in the local database. The script prints the demo passwords after seeding. Do not use demo credentials or demo data in a deployed environment.

See `docs/SERVICE_CATALOG.md` for the complete service tree, activation controls, safety rules and PostgreSQL seed. See `docs/PUBLIC_PILOT_RELEASE_PLAN.md` for the bounded rollout gates, `docs/IP_OWNERSHIP_AND_COPYRIGHT.md` for brand/code/content provenance and IP reporting, and `docs/COPYRIGHT_REGISTRATION_PREPARATION.md` for the Indian software-copyright filing checklist. See `docs/IMPLEMENTATION_MATRIX.md` for feature status, `docs/BUILD_REPORT.md` for execution/test evidence, and `docs/REAL_WORLD_GAP_ANALYSIS.md` for research-backed customer/worker protections and launch priorities. See `docs/POOLING_REVENUE_AND_INSURANCE.md` for Worker Protection, ticket-booking intermediation, passenger/freight pooling and monetization scope.

## AI assistance foundation

The API includes an optional, server-side text assistant using the Responses API. It can help draft a clearer service request, ask clarification questions, simplify wording or translate text into a chosen BCP 47 language. Every request requires explicit consent, credentials remain on the server, prompts/responses are not persisted by USEME, and the user must review any suggestion. Payments, refunds, legal/safety decisions, worker ranking/suspension, identity/licence verification and automated booking are blocked tasks. The provider remains disabled until `AI_PROVIDER_API_KEY` is configured; no fake AI response is returned. See [AI assistance and safety boundaries](docs/AI_ASSISTANCE.md).

## Globalization foundation

Account-level country, locale, currency preference, time zone and eight language-purpose preferences are available through `/api/me/preferences`. The public currency catalogue uses Node's ICU/ECMA-402 runtime data for ISO currency names, symbols and minor-unit precision. Valid BCP 47 tags can be stored across the language-purpose fields.

This is a foundation, not a claim of completed worldwide localization: the web/PWA currently has initial UI starter packs for 11 languages across its primary journeys; visitors may choose a display language before registration and sync device-stored guest preferences after signing in. Other pages and dynamic content may fall back to English; native-speaker review and terminology QA are still required before public launch. Machine translation and voice providers are not connected by default; live FX conversion is not configured. Existing transaction values must remain in their original transaction currency until a trusted rate and conversion/rounding policy is integrated.

See [Globalization and regional preferences](docs/GLOBALIZATION.md) for data rules and integration boundaries.

## Test and validate

```bash
npm test
npm run check
```

Tests use Node's built-in test runner and temporary SQLite databases. The current suite includes the platform-operations integration coverage for partner authorization, verification evidence, encrypted human support and safety cases, consent history, deletion holds, warranties, immutable balanced ledger journals and analytics. Run `npm test` for the current result. No external service is contacted; adapter tests use a deterministic fake provider.

## First vertical slice

- One person/account identity with additive `customer`, `worker`, and `business` roles.
- Signup and login with scrypt password hashing, opaque server-side sessions and HttpOnly cookies.
- PostgreSQL NestJS API native-session foundation: short-lived access tokens, rotating hashed refresh-token families, replay revocation and append-only security-event records (backend only; native secure storage/client refresh integration remains outstanding).
- Customer/worker mode switching without duplicate identities.
- Hierarchical service discovery with 23 divisions and 105 individual service entries, searchable aliases and server-enforced activation gates. See `docs/SERVICE_CATALOG.md`.
- Booking creation, provider quotations, customer offer selection and authorized booking status transitions.
- Customer approval/rejection of priced additional work; the worker cannot resume until approval.
- Two-sided post-completion reviews and published-rating aggregates, with admin moderation.
- Business registration and membership records.
- Protected administrative overview, user listing, category controls, service activation review and customer service-interest queue.
- Responsive web UI and PWA installation metadata.
- API request validation, same-origin mutation guard, rate limiting, resource ownership checks, security headers and audit events.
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

## Important implementation boundaries

- Local SQLite is a development adapter. The PostgreSQL/PostGIS schema and migrations under `db/postgres/` define the intended production database foundation, including `009_platform_operations.sql` and `011_service_catalog_and_interest.sql`; seed it with `db/postgres/seeds/001_service_catalog.sql`; the runtime does not automatically connect to PostgreSQL yet.
- Password/session authentication is functional for this slice. Phone ownership verification is implemented against a provider adapter contract and tested with a fake provider; production SMS delivery, MFA, recovery, social login and external identity proofing are not connected.
- Quotations, travel requests and pool join requests are coordination records; no money is collected. Payment gateway integration, regulated settlement flows, refunds and commissions are not active.
- The map view is a location-data entry point only. It does not fabricate live GPS, traffic, route ETAs, Street View or 3D imagery. Google Maps credentials and provider licensing are required before those features can be enabled.
- AI/OSINT output is not fabricated. Provider contracts, provenance and human-review flows are documented as future modules.
- Matrimony, recruitment, real estate and other secondary marketplaces remain planned modules with separate consent/moderation requirements. The new partner, grievance, safety, privacy, warranty and accounting systems provide reusable shared infrastructure, not finished regulatory or external-provider integrations.

## Repository layout

```text
apps/
  api/                 Node HTTP API, modular domain services and SQLite adapter
  web/public/          Responsive web/PWA client and admin shell
  mobile/              Expo-ready native app scaffold (not yet built or tested)
db/postgres/           PostgreSQL production schema and migrations
docs/                  Architecture, API, security and implementation matrix
tests/                 Integration tests for auth, booking, media, private calls, worker protection, travel and pooling
scripts/               Local demo data seeder
```

## Production deployment direction

The production direction remains a complete modular platform: NestJS API + PostgreSQL/PostGIS + Redis/BullMQ + Socket.IO + private object storage + web and native clients. The separately deployable NestJS runtime is an initial vertical slice, not the completed global platform. The root SQLite API remains the local development entry point. Persistent production PostgreSQL upgrades need a controlled migration job; the PostGIS container's init scripts run only for a newly initialized volume.

Before production: complete PostgreSQL domain parity and mobile/web client integration; implement secure native key storage and refresh coordination; add a controlled production migration and restore process; complete India counsel review and insert the real legal entity/contact information; clear the USEME trademark and establish IP chain-of-title; configure secrets and real email/SMS providers; connect approved payment, map, identity and messaging vendors; conduct independent security/privacy reviews; complete accessibility/load testing; and obtain required legal/operational approvals.

The shared operations layer includes partner and verification workflows, encrypted grievance/safety cases, consent and privacy requests, workmanship warranties, operational metrics, an append-only double-entry accounting journal, and encrypted copyright/IP report intake with administrator review. The journal rejects a reused idempotency key with a different payload and prevents one external event from being posted twice; it does not process payments or prove settlement.

## Upload to GitHub from Android Termux

For a history-preserving upload from an Android phone, follow [`docs/TERMUX_GITHUB_UPLOAD.md`](docs/TERMUX_GITHUB_UPLOAD.md) and run `bash scripts/termux-publish.sh` from the cloned repository. Keep the GitHub repository private until legal ownership and third-party licence reviews are complete. Never commit `.env`, API keys, private keys, production databases or customer uploads.
