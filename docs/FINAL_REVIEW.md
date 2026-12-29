# USEME final code review

Review date: 2026-12-23  
Reviewed source baseline: `fac6343` plus the hardening changes committed with this review.

## Verification performed

- `npm run check`: passed.
- `npm test`: 22 passed, 0 failed, 0 skipped.
- Runtime smoke test: `/`, `/admin`, `/travel`, `/protection`, `/pool`, `/manifest.webmanifest` and `/api/health` returned HTTP 200.
- Targeted security probes reproduced and then verified fixes for malformed session cookies, non-file database URL fallback and insecure production cookies.
- PostgreSQL migrations and Prisma model/table mapping were statically reviewed. The 50 Prisma models all map to tables present in migrations; 30 additional SQL tables do not have Prisma models, consistent with some future-schema areas.

## Fixes made during this review

1. Malformed percent-encoded cookies previously threw `URIError` and returned HTTP 500. They are now treated as invalid session cookies and return HTTP 401.
2. A non-file `DATABASE_URL` (for example PostgreSQL) previously fell through to a local SQLite file. The app now fails at startup with an explicit error rather than silently writing to the wrong database.
3. `NODE_ENV=production` with `COOKIE_SECURE=false` was accepted. Production configuration now refuses insecure session cookies.
4. PostgreSQL migration `009_platform_operations.sql` is now wrapped in a transaction to prevent partial application.

## Launch blockers — not complete in this source

- Runtime persistence is SQLite only. PostgreSQL/PostGIS and Prisma are not wired into the API runtime; migrations and Prisma schema were not executed/validated by a live PostgreSQL/Prisma toolchain.
- The previous progress message about a separate compliance/moderation/fraud/disaster-recovery/accessibility/AI-governance/safeguarding layer is not reflected in this supplied source archive. Those domains need implementation and tests.
- Native Android/iOS is an Expo scaffold only. Windows packaging is not started.
- No production payment gateway, refunds, payouts, reconciliation, GST/TCS invoicing or tax engine. Revenue rules are disabled configuration, not a collection pipeline.
- No live GPS/routing, external ticket inventory/issuance, insurer/TPA policy or claim connection, masked-call carrier, email/SMS provider, in-app messaging, push delivery or AI service.
- Uploaded files remain `BASIC_VALIDATED_UNSCANNED`; no malware scanner, metadata stripping, re-encoding/transcoding or automatic retention cleanup exists. Provider visibility correctly fails closed in production until clean scan status exists, but the scanner workflow itself is absent.
- Distributed rate limiting, MFA, account recovery, staff permission tiers, production observability, backups/restore drills, load tests, accessibility audit, external security review and penetration testing remain outstanding.
- Matrimony, jobs, property, education, healthcare discovery, vehicle sales/rentals and PULSE are not complete marketplace divisions.
- Compliance workflows, legal assessments, insurance, licensing, regional approval and staffed emergency/support operations are not equivalent to actual regulatory approval or service coverage.

## Financial finding

This build does not collect payments. Revenue rules are seeded disabled with zero fee/commission values, and the ledger is an accounting-record feature, not a payment processor or settlement proof. Recorded live revenue is therefore not established; profit and break-even cannot be calculated from this repository.

Use this model once real business data exists:

`Contribution per completed booking = gross booking value × effective take rate + customer/platform fees − payment costs − refunds/chargebacks − worker incentives − variable support/safety costs.`

`Monthly operating profit = total contribution + subscription/sponsorship/partner income − payroll − cloud/maps/SMS − insurance subsidy − compliance/legal − other fixed costs.`

`Break-even completed bookings = monthly fixed operating costs ÷ contribution per completed booking.`

## Verdict

**PASS for a development prototype; NOT READY for public production launch.** The tested local slice is functional, but production readiness depends on the blockers above. Do not advertise insurance coverage, live ticketing, masked calls, secure scanned media, live navigation, AI or live payments until those integrations are actually deployed, independently tested and contractually authorized.
