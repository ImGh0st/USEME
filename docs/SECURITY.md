# Security baseline and current controls

## Additional hardening in the production-readiness branch

- HTTP request targets are restricted to origin-form, parsed against a fixed internal base rather than the client-controlled `Host` header, and malformed percent-encoding, NUL and backslash paths are rejected before route dispatch. Header size/count, header timeout, keep-alive timeout and per-socket request count are bounded.
- Production startup requires a non-placeholder `SENSITIVE_DATA_KEY` of at least 32 UTF-8 bytes, an HTTPS public origin with no path/query/fragment, valid bounded numeric settings and secure cookies.
- AI requests require an explicit provider-supported `AI_MODEL`. The HTTPS endpoint hostname must exactly match the `AI_ALLOWED_ENDPOINT_HOSTS` allowlist, and redirects are rejected. The default host allowlist contains only `api.openai.com`; alternate provider endpoints must be intentionally configured.
- Process-local authentication, content-rights and AI rate-limit buckets share one bounded store (50,000 keys); expired keys are pruned and new keys are denied when the store is full. This is safe for a single instance only; multi-instance deployments must use a shared Redis limiter.
- CI includes malformed-request, public-health-probe and bounded-rate-limiter regression tests, npm audit for installed mobile dependencies and a CodeQL JavaScript/TypeScript analysis workflow. Automated scanners are useful controls, not proof that no vulnerabilities exist.

## Implemented in the local vertical slice

- `scrypt` password hashing with random 128-bit salts and 64-byte derived keys.
- Random opaque session tokens; only SHA-256 token digests are stored in the database.
- HttpOnly, SameSite=Lax cookies; Secure flag enabled by default in production mode.
- Session expiry and logout revocation.
- In the separate NestJS/PostgreSQL API, native auth endpoints match the Expo client contract (`/api/auth/native/*`), use 15-minute access tokens and one-time 30-day refresh families, store only SHA-256 token hashes, revoke the family/session on refresh reuse, logout, password change or session revocation, and mark token responses `Cache-Control: no-store`. Replay events are stored without raw tokens in a PostgreSQL table with an UPDATE/DELETE rejection trigger. The route is CI-tested; the full mobile domain API is not yet at parity.
- Unique email/phone constraints and server-side input validation.
- Same-origin mutation header requirement. No cross-origin API CORS policy is enabled.
- The legacy SQLite root API still uses per-process login and registration rate limits. The separate NestJS/PostgreSQL API uses Redis-backed route limits for native and browser auth endpoints, including native refresh, and fails closed when Redis is unavailable.
- Resource-level booking access checks and role checks for worker/admin routes.
- Booking evidence is stored outside the web root with random storage keys, bounded sizes, server-side media signature checks, SHA-256 integrity hashes, booking/database quota triggers, an account upload rate limit and participant/consent-scoped retrieval. MP4/QuickTime duration is parsed server-side and limited to 45 seconds; byte-range preview is authenticated. Customer sharing with eligible quoting providers is opt-in; otherwise, the file is available only to the customer and selected provider after assignment.
- Raw personal phone numbers are excluded from public user/account JSON. Phone ownership verification is challenge-based and provider-backed; only the last four digits are returned. Private Connect sends verified phone numbers only from the server to a configured HTTPS telephony adapter, never to the browser/mobile client, call-session table or audit metadata. Calls are booking-scoped, time-limited, rate-limited and protected by signed provider callbacks with event IDs and state-transition validation.
- Parameterized SQL statements, foreign keys, CSP, nosniff, frame denial and referrer policy headers.
- Audit events for account creation, role changes, profile updates, booking creation, offer selection, booking progress and admin category changes.
- Private identity documents are not collected in this initial slice. Do not use booking attachments to submit Aadhaar, PAN, bank details or other identity documents.

## Not yet implemented / required before production

- MFA, verified email, recovery tokens and device/session management UI. Phone verification is adapter-ready but no production SMS/telephony vendor is connected.
- Centralized and distributed rate limits, bot defence, DDoS protection and abuse review.
- Reverse proxy configuration, HSTS, secure cookie/origin policy and trusted proxy handling.
- Independent security review of the new native session flow, access/refresh rotation, SecureStore use, certificate/network policy, and device/session-management UI. The current native slice issues 15-minute access tokens and one-time 30-day refresh tokens; only SHA-256 token hashes are persisted, rotated-token reuse revokes the device family, and integration tests cover login/register/refresh/replay/logout. This is not a substitute for MFA, recovery, device management or penetration testing.
- Malware/AV scanning is not connected; uploaded media is labelled `BASIC_VALIDATED_UNSCANNED`. Production must quarantine all untrusted media, scan in an isolated service, decode/re-encode images server-side, strip video metadata, transcode and inspect video duration/codecs, use private object storage and short-lived signed URLs before provider delivery. Apply storage quotas and automated deletion/retention policies. Provider access is fail-closed in production until the scanner marks a file `SCANNED_CLEAN`.
- Video metadata is not stripped in the current development implementation; users must review clips before sharing them with providers. A 20 MB limit does not prove a video is short; production must inspect duration and decode limits server-side.
- Encryption/KMS policies and external secret manager.
- Database least privilege, RLS, PITR backups, restore drills and retention automation.
- Real number-masking provider integration, Indian telecom/KYC/legal review, adapter replay/abuse testing, call timeout enforcement and provider data-processing agreement. Do not enable caller-ID masking via UI-only hiding.
- Payment signature verification, idempotency, reconciliation and provider-specific threat review.
- SAST, dependency/SBOM scanning, DAST, OWASP ASVS verification, API fuzzing and independent penetration testing.
- Incident response, vulnerability disclosure, breach response and audit-log export to append-only storage.

## Production privacy and grievance controls to add

- Consent receipts for every media/AI/location purpose; allow access revocation and scheduled deletion where there is no lawful retention reason. Do not use uploads to train models without a separate valid basis and notice.
- A customer/worker grievance register with case ID, copy of complaint, acknowledgement and resolution clocks, human escalation, appeal and auditable outcome. Counsel must map the rules effective 1 January 2027 to the platform's actual e-commerce status and NCH integration obligations.
- Worker due process before consequential account restrictions: clear reason, supporting evidence, human review, appeal and an emergency path for mistaken restrictions.

## Privacy invariants

- Identity verification, skill assessment and professional licensing must remain distinct states.
- Never expose national ID values, PAN numbers, raw identity scans or verifier credentials to public APIs.
- Raw phone number is stored only for account verification and server-side call bridging; never return it from `/me`, registration, login, marketplace or booking API responses. Keep telephony provider logs and data retention under a processor agreement. Do not record call audio by default; recording requires separate explicit consent and legal review.
- Precise GPS is unavailable in the current slice. When implemented it must require explicit permission, booking purpose, bounded expiry, recipient authorization and an access log.
- Off-duty worker location must not be collected or displayed.
- PULSE reports must retain source/publication/collection times and provenance; no individual stalking, private access or covert profiling.
