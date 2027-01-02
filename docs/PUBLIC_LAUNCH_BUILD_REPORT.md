# USEME public-launch build report

**Current baseline:** `main` plus the separately tested draft PostgreSQL integration branch PR #21.

**Scope of this build:** public policy pages, registration notice acceptance, copyright/IP report intake and review, production configuration gates, copyright/trademark filing preparation, and regression hardening.

## Verified locally

- Node syntax check: passed.
- Integration suite: 26 tests passed, 0 failed.
- Public routes tested: `/terms`, `/privacy`, `/copyright`, `/community`, `/safety`, `/copyright/report`.
- All tested public policy routes returned 200 and did not expose unresolved template tokens.
- Copyright/IP reports encrypt claimant and evidence fields at rest; public status lookup excludes claimant data; administrator review requires authorization and a reasoned decision.
- Malformed JSON `null` payloads for the public IP report and administrator review are rejected as client errors rather than internal errors.
- SQLite schema duplicate-table declaration check passes.
- Production startup remains intentionally blocked on the SQLite adapter and missing legal identity/contact/counsel approval values.

## Latest CI verification (2 January 2027)

- Main CI #832 passed syntax/automated tests, clean PostGIS migrations/Prisma schema checks, Expo typecheck and Android/iOS JavaScript bundle exports.
- Main CodeQL #554 passed.
- Draft PR #21 CI #825 and push CI #824 passed the separate NestJS/Prisma API Docker build and live Postgres/Redis smoke suite for the modules included in that runtime.
- Main mobile dependency installation uses the committed npm lockfile and `npm ci`.

## Not verified / not complete

- Full root application PostgreSQL runtime cutover. Main root API still uses SQLite; the PostgreSQL runtime in draft PR #21 is not yet a complete replacement or wired to all existing clients.
- Production cloud hosting and production deployment validation (DNS/TLS/reverse proxy, secret manager, production DB/Redis, monitoring/alerting, PITR and restore drills).
- Redis-backed distributed rate limiting, durable job queues and notification delivery for the complete root application.
- Verified email and SMS, MFA/account recovery, staffed grievance/copyright inboxes and notification delivery.
- Formal statutory notice/counter-notice processing, claimant identity verification, notice delivery to uploaders and restoration workflow.
- Copyright registration filing, trademark search/clearance/filing, or chain-of-title legal review.
- Payment gateway, settlement/reconciliation, taxes, maps, live telephony, insurance, travel and other third-party integrations.
- SAST/SCA/SBOM, DAST, independent penetration test, load testing, accessibility certification, signed mobile apps, backup/restore and disaster-recovery drills.

## Release decision

This branch is a development milestone, **not a public production release**. Keep public service onboarding and all regulated divisions disabled until the production database, security, legal, provider, support and operational gates have evidence of completion. Use `docs/PUBLIC_PILOT_RELEASE_PLAN.md` as the launch checklist.
