# USEME production release gate

**Decision: NOT APPROVED FOR PUBLIC PRODUCTION**

Last evidence review: 2 January 2027. This document is the release gate, not a claim that the platform is deployed or certified. A row can move to PASS only when its listed evidence exists on the production release candidate and has been independently checked.

## Verified source and CI evidence

| Gate | Current evidence | Status |
|---|---|---|
| Main syntax and automated regression suite | Main CI #832 on commit `672b171d02eb1af1245d6a068db6330ad2150cf0` | PASS |
| Main PostGIS migrations and Prisma schema/client checks | Main CI #832 | PASS |
| Main Expo TypeScript check and Android/iOS JavaScript bundle exports | Main CI #832; committed `apps/mobile/package-lock.json`; CI uses `npm ci` | PASS |
| Main CodeQL analysis | CodeQL #554 | PASS |
| Separate PostgreSQL API slice | Draft PR #21; CI #825 and push CI #824 built the NestJS/Prisma image and passed Postgres/Redis live smoke tests for modules in that slice | PASS FOR SLICE ONLY |
| Full root API PostgreSQL cutover | Root `apps/api/server.mjs` still uses the SQLite adapter | BLOCKED |
| Full existing web/mobile/admin client parity against the PostgreSQL API | Not established by the separate API smoke suite | BLOCKED |
| Public cloud production deployment | No production environment, domain/TLS/reverse proxy, secrets manager or deployment evidence checked into this release | NOT VERIFIED |

## P0 — database and application cutover

- [ ] Migrate every root API route, service, scheduled task, seed path and admin operation to the PostgreSQL runtime.
- [ ] Preserve all existing invariants: identity/roles, sessions, refresh-token replay protection, bookings, immutable quote/event records, currency consistency, ledgers, privacy, audit, worker protection, travel, pooling, attachments, copyright, support and safety workflows.
- [ ] Run the complete existing API regression suite against PostgreSQL, including authorization failures, concurrency, transaction rollback, idempotency, replay, uniqueness and immutable-record tests.
- [ ] Prove a versioned data migration from existing SQLite installations, with row counts, checksums, reconciliation, rehearsal on a sanitized copy and tested rollback.
- [ ] Wire all existing web, mobile and admin clients to the unified API and prove role-specific end-to-end flows. Draft PR #21 now adds booking chat/notification UI and a Razorpay payment API foundation; these changes still need final CI evidence, API/client integration tests, full parity and a reviewed cutover.
- [ ] Keep the SQLite compatibility path until the migration and rollback plan is approved; never silently route a PostgreSQL URL to SQLite.
- [ ] Promote PR #21 from draft only after full parity and migration evidence exist. Its current green CI is evidence for a partial service, not cutover readiness.

## P0 — security, privacy and resilience

- [ ] Production secrets in a managed secret store; rotate and test database, Redis, encryption, session, webhook and provider credentials. Sensitive-data keys must be random, at least 32 bytes and never an example value.
- [ ] MFA, account recovery, email verification, device/session management and human-reviewed account recovery.
- [ ] Distributed rate limits, abuse/bot protection, alerting, DDoS controls and privileged staff permission tiers.
- [ ] Production private object storage, isolated malware scanning/quarantine, server-side image decoding/re-encoding, video inspection/transcoding/metadata stripping, signed download URLs and retention deletion. Unscanned media must stay hidden from workers.
- [ ] Database least-privilege roles, TLS in transit, encryption/key rotation, append-only audit export, backup/PITR and a witnessed restore drill.
- [ ] DAST, API fuzzing, SBOM/SCA policy checks, OWASP ASVS verification and independent penetration test with findings remediated.
- [ ] Incident response, vulnerability disclosure, breach response, grievance workflow staffing and tested escalation/appeal procedures.

## P0 — production deployment and operations

- [ ] Production domain, managed HTTPS, reverse proxy, strict origin/CORS policy, HSTS, trusted proxy configuration, secure cookies and rate-limited health endpoints.
- [ ] Production PostgreSQL/PostGIS and Redis provisioning, availability/failover, connection-pool limits, monitoring, metrics, traces, centralized redacted logs, alert routes and on-call ownership.
- [ ] CI/CD release approvals, immutable image provenance, rollback plan, migration job ordering and separate staging/production secrets.
- [ ] Load, soak, failover, restore, low-connectivity, accessibility and Android/iOS physical-device tests.
- [ ] Signed Android AAB/APK and iOS IPA/TestFlight/App Store release checks; Microsoft Store packaging/signing requires a separate track.

## P0 — external providers, legal approval and category activation

These must remain disabled until a real provider contract, credentials, regulatory basis and live sandbox/production evidence exist.

- [ ] Payment PSP: Razorpay INR order-creation and HMAC webhook code exists on draft PR #21 only; it is not enabled on main and no merchant account or credentials are asserted. Complete merchant activation, real sandbox test evidence, production key/webhook provisioning, browser/native checkout UX, payment-state regression tests, refund/chargeback workflows, idempotency/reconciliation, settlement files, payouts, GST/TCS/tax review and finance operations before any live collection.
- [ ] Maps/routing/GPS: a consent-gated Google Routes API backend exists in draft PR #21, but no Google key/billing is configured. Enable and restrict the key to Routes API, verify current regional coverage/pricing, complete map rendering/SDKs, geocoding, on-duty-only GPS permissions and retention limits, route/ETA accuracy, vehicle restrictions and incident controls before activation.
- [ ] Identity/licence verification: authorized verifier contracts, consent, scope, audit, revocation, retention and human review. Never infer verification from document upload.
- [ ] SMS/email/push/telephony: approved provider, sender registration, delivery callbacks, abuse limits, signed webhooks, privacy terms and failure handling. Private Connect must not claim number masking until a real carrier/adapter is configured and tested.
- [ ] AI: approved provider/model, spend limits, DPA/retention settings, redaction, consent, evaluation and human review. Do not enable high-stakes decisions or claim visual diagnosis.
- [ ] Legal counsel review for India and each launch geography; entity/contact/grievance details; consumer/e-commerce obligations; privacy/data protection; labour, transport, insurance, healthcare and other division-specific licensing.
- [ ] Operated support and safety desk with staffed hours, escalation contacts, response SLAs, incident drills and partner verification.
- [ ] Activate only service categories with complete provider coverage, legal, insurance, safety and operational approvals. Catalogue presence is not launch authorization.

## Release decision rule

A green GitHub workflow is necessary but not sufficient. Do not deploy public traffic, accept real payments, activate regulated divisions, remove the SQLite compatibility path, or label USEME production-ready until every applicable P0 checkbox above has attached evidence on the same release candidate and the release owner approves the cutover.
