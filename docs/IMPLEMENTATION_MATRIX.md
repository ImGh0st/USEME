# USEME implementation matrix

Status key: **Complete (dev)**, **In progress**, **Blocked**, **Not started**. “Complete (dev)” means implemented and exercised in the local development runtime, not independently production-certified.

| Capability | Status | Evidence / dependency |
|---|---|---|
| Repository and modular domain layout | Complete (dev) | `apps/api`, `apps/web`, `apps/mobile`, `db`, `docs`, `tests` |
| Current local persistence | Implemented (development only) | The root API uses `node:sqlite` with WAL, foreign keys and local file persistence. SQLite is not the production target and remains scheduled for retirement after complete PostgreSQL domain parity, data migration/rollback and regression verification. |
| PostgreSQL/PostGIS schema | CI-verified (schema and migrations) | GitHub Actions applies the versioned migrations to a clean PostGIS service and validates required tables/extensions; this is not the root API's runtime database. |
| Prisma ORM tooling | CI-verified (schema/client foundation) | Prisma 7.10.1 config, generated client and schema validation run against the PostgreSQL schema in CI. The root API is not yet wired to that client; full PostgreSQL runtime parity remains in progress. |
| Universal identity + additive roles | Complete (dev) | Single users table + user_roles; add worker/business capability |
| Password authentication and sessions | Complete (development runtime; native session flow added) | scrypt password hashes, hashed opaque browser sessions, HttpOnly cookie; native short-lived access tokens, rotated hashed refresh tokens, replay-family revocation and logout integration tests. MFA, recovery and device-management flows pending |
| Phone ownership verification | Complete (dev, adapter) | Time-limited OTP challenge, verified phone flag, attempt limits and configurable provider adapter; production SMS vendor/KYC not connected |
| MFA / account recovery / device controls | Not started | Separate MFA, recovery and device-session flows remain required |
| Customer + worker role switch | Complete (dev) | `POST /api/me/active-role` |
| Business membership / owner bootstrap | Complete (dev) | Business creation and owner membership; team administration pending |
| Dynamic service catalog | Implemented (development) | 23 divisions, 105 individual service entries, search aliases, service-specific activation gates, customer interest queue, admin review notes and PostgreSQL seed; external provider coverage and legal approvals remain per-service launch blockers |
| Worker onboarding and practical skill profile | Complete (dev) | Worker profile and categories; document assessments pending |
| Customer service request | Complete (dev) | Persisted booking create/list/detail |
| Booking evidence: images and short video | Complete (dev, unscanned) | Private upload, consent-scoped access, MP4 duration (1–45s), byte-range video preview; production scanner/transcoding not connected |
| USEME Private Connect number masking | Complete (dev, adapter) | Verified phone ownership, booking-scoped bridge request, no phone in public account payloads, symmetric active-call lock, signed/idempotent callback flow; live telecom adapter/KYC not connected |
| Worker opportunities + quotation | Complete (dev) | Skill-category filter, itemised quote and minimum/maximum on-site time range; legacy single-time field is accepted |
| Offer selection + booking progress | Complete (dev) | Transactional selection and authorized state machine |
| Additional-work approval | Complete (dev) | Worker proposal, explicit customer decision, agreed total update and audit events |
| Two-sided ratings / reviews | Complete (dev) | One review per participant after completion; published-rating aggregates |
| Admin review moderation | Complete (dev) | Publish / hide / pending with audit record |
| Admin dashboard foundation | Implemented (development) | Admin overview, people, booking, hierarchical service catalogue, activation gates and customer service-interest review |
| Responsive web / installable PWA shell | Complete (dev) | Browser UI, manifest, basic shell service worker |
| Account regional preferences | Complete (development runtime) | Per-account country, locale, ISO currency preference, IANA time zone and eight BCP 47 language-purpose preferences; root API persistence remains SQLite and the PostgreSQL model/migration is prepared. |
| Runtime currency catalogue | Complete (runtime data) | Currency codes, localized names/symbols and minor-unit precision from Node ICU/ECMA-402; no exchange-rate conversion or payment settlement is implied |
| Booking currency snapshot and minor-unit quotations | Implemented (SQLite runtime only) | Booking captures validated currency at creation; offers, line items, agreed total and approved additional work use currency-specific integer minor units. INR paise aliases are limited to INR. Other money/ledger/payment surfaces and PostgreSQL runtime parity remain open |
| Global language preferences | In progress | Valid BCP 47 tags accepted for 8 language purposes; initial web UI starter packs for English, Telugu, Hindi, Tamil, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi and Urdu cover primary navigation/discovery/search/booking/preferences; other pages/dynamic content fall back to English; AI translation is optional and unconfigured by default |
| Native Android / iOS | In progress (connected client foundation) | Expo SDK 58 / React Native 0.88 customer discovery, booking requests, activity, worker mode, skills and quotations; SecureStore refresh-token flow; CI typecheck + Android/iOS bundle export. Signed binaries, physical-device QA, store compliance and full platform parity pending |
| Windows / Microsoft Store packaging | Not started | Requires packaged web/native build and signing |
| Vehicle profiles / repair history | Not started | PostgreSQL entities prepared; APIs and UI pending |
| Review responses / appeals / fraud scoring | Not started | Basic review moderation exists; appeals and review-response workflow pending |
| Secure in-app messaging / Socket.IO | Not started | Must ship before launch as fallback for unconfigured private calling; Redis/WebSocket infrastructure not available |
| Payment gateway / refunds / settlements | Blocked | No regulated PSP integration, capture/refund webhooks, bank reconciliation or payout execution. |
| Double-entry accounting ledger | Complete (dev accounting only) | Balanced immutable journals, payload-bound idempotency, duplicate external-event rejection and user-level ledger statements; only admin-recorded external references, no payment processing or settlement proof. |
| Revenue configuration | Complete (dev config only) | 8 disabled-by-default rules: services, travel, business subscription, sponsored listing, passenger pool, goods pool, membership and pay-per-use; no money collected |
| Partner network | Complete (dev workflow) | Business partner application, division scoping, partner due-diligence status and separate authorization confirmation; no external contract/credential verification integration. |
| Universal trust / verification requests | Complete (dev workflow) | User/business/partner verification cases, private-vault reference boundary, admin evidence-reviewed decisions; no DigiLocker/Aadhaar/licence/bank verifier connected. |
| Human grievance desk | Complete (dev workflow) | Encrypted case descriptions and messages, internal staff notes, participant access boundaries and audited resolution. No staffed support operation/SLA exists until deployed. |
| Cross-division safety reporting | Complete (dev workflow) | Encrypted reports and restricted admin access across divisions; no emergency-services dispatch or 24/7 human response integration. |
| Privacy consent and data-rights workflow | Complete (dev foundation) | Append-only consent history, core account export, deletion request and legal-retention review; no automated erasure/retention scheduler. |
| Service warranties / aftercare | Complete (dev workflow) | Provider-issued workmanship warranty after completed booking, customer claims, provider response and admin decision. Not insurance. |
| Operational analytics | Complete (dev metrics) | Booking conversion, cancellations, support/safety/warranty queues, partner/verification counts; no fabricated cash/earnings metrics. |
| Worker Protection / incident intake | Complete (dev foundation) | Consent, encrypted incidents, support cases and claim-guidance queue; no insurer, TPA, policy or claims integration |
| Travel Connect intermediation | Complete (dev workflow) | Traveller consent, agency verification, partner authorization, itemized offers, booking-report and support cases; ticketing APIs and live inventory remain blocked pending contracts |
| USEME Pool passenger rides | Complete (dev workflow; market-gated) | Multi-vehicle passenger trip drafts, authorization rules, vehicle documents, seat requests/capacity and host response; AP passenger listings remain off |
| USEME Pool shared goods | Complete (dev workflow; market-gated) | Commercial vehicle requirement, goods permits/insurance checks, cargo capacity requests and host acceptance; no freight payment or live route dispatch |
| Vehicle document secure intake | Blocked | Private object-storage upload, virus scanning, preview and trusted authority validation still required |
| Pool trip route matching / ETA | Not started | Google Maps Routes/Route Matrix, geocoding, geospatial index and verified navigation provider required |
| Live mapping / routing / navigation / GPS | Blocked | Google Maps keys, enabled APIs, billing, device permissions and provider SDKs |
| Identity / Aadhaar / DigiLocker / licence | Blocked | Authorized verifier agreements, consent and legal review |
| AI assistant text drafting / clarification / accessible rewrite / translation | In progress | Server-side Responses API adapter, per-request consent, bounded tasks, `store:false`, no USEME prompt/response persistence, human review required; provider key is unconfigured by default; language-quality evaluation still pending |
| AI visual diagnosis / smart ETA / autonomous decisions | Blocked | Separate visual-safety evaluation, maps/GPS providers, quality datasets, human review, and regulated decision prohibitions remain required |
| USEME PULSE public intelligence | Not started | Source register, provider terms, provenance and moderation pipeline pending |
| Matrimony / recruitment / property / other divisions | Not started | Separate consent, moderation, legal and domain workflows required |
| HTTP request parsing and security headers | Complete (dev) | Origin-form-only target parsing against a fixed base; malformed encoding/NUL/backslash/network-path rejection; bounded header/socket settings; strict CSP and security headers. |
| Liveness / readiness endpoints | Complete (dev) | Public `/healthz`, database-backed `/readyz`, and a redacted `/api/health` alias; no unauthenticated deployment/configuration details. |
| Local rate-limit memory bound | Complete (single process only) | Login, copyright-report and AI throttling share a capped 50,000-key store; expiry pruning and fail-closed capacity behavior. Redis-backed distributed limits remain required. |
| Production configuration gates | Complete (gate only) | Production rejects placeholder/short encryption secrets, malformed public origin, insecure cookies, invalid numeric settings and unsupported database runtime. This does not make the runtime production-ready. |
| AI endpoint boundary | Complete (guardrail) | Explicit provider-supported model required with credentials; HTTPS exact-host allowlist; endpoint credentials/query/fragment disallowed; redirects rejected. No provider model or API key is shipped. |
| Native release API origin | Complete (gate only) | Production Expo profile requires a public HTTPS API origin and rejects missing, local, IP-literal or placeholder origins; CI exercises valid and invalid config. Native screen localization and store QA remain pending. |
| CI test workflow | Complete (dev) | GitHub Actions runs syntax, API, security/config regression tests, clean PostGIS migration/Prisma validation and Expo typecheck/platform JS bundle exports. |
| Security scanning baseline | In progress | CodeQL JS/TS analysis, weekly Dependabot updates and mobile npm audit gate configured. SAST/DAST, SBOM/policy evaluation and independent penetration testing remain pending. |
| Production deployment / observability | Blocked / not verified | Root API remains SQLite-backed; PostgreSQL has not replaced the complete domain runtime. Real production DB/Redis, secret management, TLS, monitoring, alerting, backups/restore drills, external providers and operational readiness remain required. |
