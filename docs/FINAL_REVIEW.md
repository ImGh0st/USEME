# USEME final code review

Review date: 2027-01-02  
Reviewed main baseline: `672b171d02eb1af1245d6a068db6330ad2150cf0` plus the subsequent documentation and encryption-boundary hardening commits.

## Verification performed

- Main [CI #832](https://github.com/ImGh0st/USEME/actions/runs/53316528371) passed all three main jobs: syntax/automated tests, clean PostGIS migrations/Prisma schema checks, and Expo mobile typecheck plus Android/iOS bundle exports.
- Main [CodeQL #554](https://github.com/ImGh0st/USEME/actions/runs/53316528393) passed.
- [Draft PR #21 CI #825](https://github.com/ImGh0st/USEME/actions/runs/53315903093) and push run [#824](https://github.com/ImGh0st/USEME/actions/runs/53315901324) passed the separate PostgreSQL API runtime integration, Prisma generation, dependency audit, Docker image build, live HTTP workflows and Redis realtime tests.
- Main mobile CI installs the committed npm-generated lockfile using `npm ci`; Expo SDK compatibility, typecheck, release-config validation and Android/iOS JS bundle exports passed in CI.
- Encryption key boundaries require at least 32 UTF-8 bytes in the sensitive platform-operations, worker-protection, content-rights and pooling helpers. Root production configuration separately rejects known development/example placeholders; regression tests verify module key length and production placeholder rejection.
- These checks verify source/build/integration paths only. They do not verify a live production cloud environment, legal/provider approvals, production security certification or store release.

## Fixes made during this review

1. Malformed percent-encoded cookies previously threw `URIError` and returned HTTP 500. They are now treated as invalid session cookies and return HTTP 401.
2. A non-file `DATABASE_URL` (for example PostgreSQL) previously fell through to a local SQLite file. The app now fails at startup with an explicit error rather than silently writing to the wrong database.
3. `NODE_ENV=production` with `COOKIE_SECURE=false` was accepted. Production configuration now refuses insecure session cookies.
4. PostgreSQL migration `009_platform_operations.sql` is now wrapped in a transaction to prevent partial application.

## Launch blockers — not complete in this source

- The root `apps/api/server.mjs` and current web application still use SQLite. Draft PR #21 adds a separately tested NestJS/Prisma/PostgreSQL/Redis API slice for migrated modules, but not full root-domain and client parity, data migration/rollback or production cutover.
- The previous progress message about a separate compliance/moderation/fraud/disaster-recovery/accessibility/AI-governance/safeguarding layer is not reflected in this supplied source archive. Those domains need implementation and tests.
- Expo mobile foundation passes CI typecheck and Android/iOS JavaScript bundle exports. Signed APK/AAB/IPA builds, physical-device QA, complete platform parity and Microsoft Store packaging/signing remain unverified.
- No production payment gateway, refunds, payouts, reconciliation, GST/TCS invoicing or tax engine. Revenue rules are disabled configuration, not a collection pipeline.
- No live GPS/routing, external ticket inventory/issuance, insurer/TPA policy or claim connection, masked-call carrier, email/SMS provider, production push delivery or configured AI provider. Booking conversations and notifications exist only in the separate PR #21 API slice; existing clients are not fully switched to it.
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

**PASS for main-branch CI and the separately tested PostgreSQL API integration slice; NOT READY for public production launch.** Full root-domain PostgreSQL cutover, client parity, external providers, deployment/restore verification, legal operations and independent security/device testing remain open. Do not advertise insurance coverage, live ticketing, masked calls, secure scanned media, live navigation, AI or live payments until those integrations are actually deployed, independently tested and contractually authorized.
