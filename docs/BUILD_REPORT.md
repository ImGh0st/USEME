# USEME build report

Snapshot date: 2027-01-02

## Latest CI-verified status (2 January 2027)

The main branch now passes [USEME CI #832](https://github.com/ImGh0st/USEME/actions/runs/53316528371) and [CodeQL #554](https://github.com/ImGh0st/USEME/actions/runs/53316528393). Main CI verifies JavaScript syntax and automated tests, clean PostGIS migrations/Prisma schema checks, and Expo mobile typechecking plus Android/iOS JavaScript bundle exports. The Expo dependency tree is committed in `apps/mobile/package-lock.json`; CI uses `npm ci` and an npm audit gate.

A separate NestJS/Prisma PostgreSQL API runtime exists on draft [PR #21](https://github.com/ImGh0st/USEME/pull/21). Its [PR CI #825](https://github.com/ImGh0st/USEME/actions/runs/53315903093) and [push CI #824](https://github.com/ImGh0st/USEME/actions/runs/53315901324) passed the migrated API's Postgres/Redis live HTTP smoke suite, Docker build, mobile exports and Prisma checks. It includes booking conversations and notifications with Redis-backed SSE.

These are code/CI verifications, not proof of a public production deployment. The root `apps/api/server.mjs` and existing web application remain SQLite-backed; PR #21 is draft and is not a full domain/client cutover. See `docs/IMPLEMENTATION_MATRIX.md` and `docs/DEPLOYMENT.md` for remaining release gates.

## Delivered in this repository

This is a working development vertical slice, not the completed global platform. The API and web client run together from one Node.js process. Local persistence uses the built-in SQLite adapter; the PostgreSQL/PostGIS schema and Prisma core models are checked in as the intended production database foundation.

- Universal user identity with additive customer, worker and business capabilities.
- Password signup/signin, hashed server-side sessions, HttpOnly cookies, logout and active-role switching.
- Business registration and owner membership.
- Dynamic service-category API and administrator create/enable/disable controls.
- Worker practical-skill profile and category-based opportunity discovery.
- Customer service request, worker quotations, customer selection and worker progress state machine.
- Exact service address hidden from unassigned providers and providers who merely submitted a quotation.
- Priced additional-work proposal requiring explicit customer approval or rejection.
- Two-sided reviews after completion, provider rating aggregates and administrator moderation.
- Responsive same-origin web client, administrative dashboard foundation and PWA manifest/service-worker shell.
- PostgreSQL/PostGIS migration foundation, Prisma core models, Docker/Compose configuration, OpenAPI, CI workflow and security/deployment documentation.
- Private booking evidence: JPEG/PNG/WebP plus one 1–45 second MP4/QuickTime video, worker preview, HTTP byte ranges, booking ACL and consent gates.
- Worker Protection foundation: work incident intake, encrypted incident description/location, consent records and human claim-support cases; no policy/claim integration.
- Travel Connect: customer itinerary requests, explicit sharing consent, travel agency verification, authorized ticketing-partner registry, quote selection, external booking references and support cases.
- USEME Pool: passenger and goods pooling, encrypted vehicle-registration fields, driver/vehicle document gates, region-by-vehicle-class authorization, draft/public listing distinction, capacity requests, transactional acceptance and trip cancellation handling.
- Monetization configuration: eight disabled-by-default rules, including service/travel/business/sponsored/pool/membership/pay-per-use. Passenger-pool commission configuration is capped at 20% if the aggregator driver-payout requirement applies.
- Phone ownership verification adapter, private-call request adapter, signed time-bounded/idempotent telephony callback, reverse-direction call lock and regression fix excluding phone numbers from public account responses.
- Shared platform-operations control plane: double-entry accounting journal with payload-bound idempotency and external-event deduplication; partner onboarding/authorization; trust-verification cases; encrypted human grievance and safety workflows; append-only consent history and privacy requests; provider-issued service warranties/claims; operational analytics without fabricated cash or payout totals.

## Verification performed in the available environment

Historical local verification on 23 December 2026 used Node.js 22.16.0 and npm 10.9.3 when Docker, PostgreSQL, Redis and the npm registry were unavailable. Those constraints have since been addressed in GitHub Actions for clean PostGIS/Redis and the separate PostgreSQL API branch; the original local SQLite results below remain historical development-runtime evidence.

| Check | Result |
|---|---|
| `npm run check` | Passed (JavaScript syntax checks) |
| Final security/config regression tests | Passed: malformed cookie handling, PostgreSQL URL fail-closed, production secure-cookie requirement |
| `npm test` | Passed: 22 tests, 0 failures |
| Full booking lifecycle | Passed: request, quotation, selection, arrival, inspection, change approval and completion |
| Extra-work rejection | Passed: prior status and original agreed price restored |
| Two-sided reviews | Passed: both sides can review; duplicate review rejected |
| Media evidence | Passed: private attachment ACL, opt-in sharing, 12-second MP4 duration parsing, 45-second upper limit and authenticated byte-range playback |
| Worker Protection | Passed: consent, encrypted incident data, authorized worker read, human support case and admin audit; no insurance coverage or insurer claim is fabricated |
| Travel Connect | Passed: agency consent boundary, verification, partner authorization, quote selection, masked external booking reference and support workflow |
| USEME Pool | Passed: market/legal gate, vehicle-registration privacy, required document review, passenger seat request/acceptance, trip cancellation, freight permits and cargo capacity |
| Revenue rules | Passed: 8 disabled defaults, authorization notes, travel partner gate, passenger pool commission cap and optional membership/pay-per-use configuration |
| Private Connect | Passed with deterministic test provider: phone OTP, no phone-number disclosure in registration/login/account/booking responses, reverse-call lock, signed callback rejection, status regression protection and callback replay idempotency |
| Review moderation | Passed: hidden reviews removed from public rating aggregates |
| Role / resource authorization | Passed: customer cannot update worker progress; unrelated account cannot read booking; non-admin denied admin routes |
| Same identity role expansion | Passed: worker capability added without creating another user |
| Legacy SQLite migration | Passed: old four-division revenue configuration migrated without loss of existing settings; new divisions seeded disabled |
| Platform operations | Passed: partner verification/authorization separation, evidence-gated trust decisions, encrypted participant-only grievances, restricted safety follow-up, append-only privacy consent and controlled deletion requests, warranty claims, balanced immutable journals, mismatched-idempotency rejection and external-event deduplication, and analytics with no fabricated cash totals |
| Runtime smoke test | Passed: `/`, `/admin`, `/travel`, `/protection`, `/pool`, `/manifest.webmanifest` and `/api/health`, `/api/travel/partners`, `/api/pool/rules`, `/api/revenue/disclosures` plus platform-operations admin and user endpoints returned HTTP 200 |
| Local `.env` loading | Passed: `npm start` loaded port/database/admin bootstrap settings; admin login and overview succeeded |
| API smoke test | Passed: registration, `/api/me`, category discovery; unauthorized admin request returned HTTP 403 |
| Demo seeder | Passed against an isolated temporary SQLite database |

SQLite emits Node's experimental-feature warning in this Node release. The temporary smoke-test database was outside the repository and is not included in the source archive.

## Environment constraints and unverified integrations

- Main CI has applied and validated all PostgreSQL migrations against a clean PostGIS service and successfully validated/generated the Prisma client.
- Draft PR #21 has built its dedicated NestJS/Prisma API Docker image and run live PostgreSQL/Redis smoke workflows. This is not full root-domain parity or a production deployment.
- A production Compose profile has been validated in CI; no live cloud deployment, production secret manager, DNS/TLS, production database or production Redis instance has been configured.
- Expo mobile typechecking and Android/iOS JavaScript bundle exports pass in CI; signed native binaries, physical-device QA and store submissions/signing have not been verified.
- Live telephony/virtual-number service and production SMS OTP vendor are not connected; the adapter contract is tested only with a deterministic fake provider. No real customer/worker call can be bridged until a vendor is approved and configured. Until a separate secure messaging module ships, the unconfigured state directs users to booking updates or platform support rather than exposing numbers.
- Payment gateway, maps/navigation, GPS tracking, production object storage, identity verification, AI and PULSE OSINT integrations are not connected.
- No production security certification, independent penetration test, load test, accessibility audit or legal review has been performed.

## Recommended next engineering increment

1. Complete root-domain PostgreSQL/Prisma parity, migrate the connected web/mobile/admin clients, and prove safe data migration/rollback. The separate API slice on draft PR #21 is not a production cutover.
2. Connect an approved Indian SMS/telephony provider to the Private Connect adapter; then add MFA, email verification, account recovery and Redis-backed rate limits.
3. Implement notifications, conversations and authenticated Socket.IO channels.
4. Add the vehicle/automotive domain and business team-management workflows.
5. Add provider adapters for Razorpay and Google Maps only after sandbox credentials, merchant approval, API enablement and legal/operational review are available.
6. Build and test the Expo clients on Android/iOS devices, then prepare store signing and compliance assets.
