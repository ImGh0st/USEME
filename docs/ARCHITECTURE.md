# USEME architecture and delivery boundaries

## Architecture target

The target deployment is a modular service platform rather than one monolithic controller:

- **Experience:** Next.js responsive web/PWA and Expo React Native Android/iOS clients using shared API contracts and design tokens.
- **API edge:** NestJS REST/OpenAPI endpoints, session/token authentication, rate limiting, request validation and resource-level authorization.
- **Domain modules:** Identity & access, worker profiles/verification, service catalog, matching, booking/quotation, business workspace, payments/ledger, reviews, messaging, geo/dispatch, worker protection, travel intermediation, passenger and goods pooling, AI, PULSE intelligence, safety, admin and independent secondary marketplaces.
- **Data:** PostgreSQL + PostGIS as system of record, Redis for cache/rate limits/queues/presence, object storage for private uploads, immutable audit exports and encrypted backups.
- **Realtime/background:** Socket.IO gateways with per-booking authorization; BullMQ jobs for notifications, matching, reconciliation, indexing and report ingestion.
- **Observability:** structured JSON logs, request/trace IDs, metrics, error reporting, audit trails and alert policies.

The current root application uses Node's built-in HTTP server and `node:sqlite` for local development. It is a working compatibility runtime, not the final production database architecture. PostgreSQL/PostGIS + Prisma is the intended system of record, and the migration must preserve all existing domain behavior before the local SQLite adapter is retired.

## Context and trust boundaries

1. Browser/mobile clients are untrusted. All prices, role checks, IDs, file metadata and state transitions are validated server-side.
2. A user identity is unique. `user_roles` is additive, and a user may be both a customer and worker without a second account.
3. Business roles are scoped by `business_memberships`; an employee does not inherit organization-owner privileges.
4. Verification records distinguish identity, skill assessment, certificates and legal licences. An identity check is never interpreted as skill proof.
5. Booking data is participant-scoped. A worker can view a request only where eligible/assigned/offered; customers see their own requests and all offers.
6. Precise GPS is limited to a time-bounded `location_access_grant` associated with a legitimate purpose (normally an active booking). Off-duty location is not collected.
7. Payment records store provider references and amounts, not card CVVs or UPI PINs. Settlement, split payouts or escrow-like arrangements remain disabled until supported by a regulated PSP arrangement.
8. Public-information intelligence stores source and publication timestamps, source URL, collection time, location and confidence. Reports are not treated as verified fact without review.
9. Insurance products are issued/underwritten and claims decided only by authorized insurers/administrators; USEME incident reports and support cases are not insurance claims.
10. Travel Connect is a ticket-booking intermediary. It uses authorized PSP/agent/API contracts or official provider handoff; it does not scrape consumer apps, collect third-party passwords or report a ticket issued before provider confirmation.
11. USEME Pool separates passenger seats from goods capacity. Market/vehicle classes remain unpublished until the specific State, licence, driver/vehicle documents, insurance and payment model pass review; no private contact numbers are exposed in trip discovery.

12. Cross-division operations share partner due-diligence, verification queues, encrypted grievances, safety reporting, consent history, privacy requests, provider-issued warranties and an immutable double-entry ledger. Partner verification and legal authorization are separate states; a support/safety workflow does not itself contact emergency services; deletion requests are held for retention review; warranty cover is not insurance; ledger records are not payment/settlement confirmation.

## Booking state machine

`REQUESTED -> OFFERS_RECEIVED -> CONFIRMED -> EN_ROUTE -> ARRIVED -> INSPECTION -> IN_PROGRESS -> COMPLETED`; when priced extra work is proposed, the booking pauses in `AWAITING_APPROVAL` until the customer approves (adding the agreed amount) or rejects (restoring the previous status).

Participants may cancel permitted pre-completion states. A worker can progress only an assignment selected by the requesting customer. A customer may select one pending quotation; other pending quotations are rejected transactionally. State transitions are recorded in booking_events and audit_logs. Both customer and assigned worker may review the other participant after completion; public provider aggregates include published reviews only.

## PostgreSQL migration boundary

The checked-in PostgreSQL 16/PostGIS migrations and Prisma schema form the target data contract. CI applies the migrations to a clean PostgreSQL service and validates Prisma. The root `apps/api/server.mjs` still composes synchronous SQLite-backed domain services. Do not point it at a PostgreSQL URL or route production traffic to an incomplete backend. Each domain must be ported to asynchronous PostgreSQL repositories with transactional, authorization, compatibility and concurrency tests; web/mobile/admin contracts must be verified against the unified runtime before SQLite retirement.

## Production hardening still required

- Port every remaining domain repository and runtime path to PostgreSQL/PostGIS, then verify full route/client parity and a recoverable SQLite-to-PostgreSQL data migration before removing SQLite.
- Add MFA, email/phone verification, account recovery and secure device management.
- Add object upload scanning/quarantine, private object storage and retention/deletion jobs.
- Configure CSRF/session strategy for native clients, reverse proxy trust, CSP/nonces, HSTS and origin policy.
- Deploy Redis for distributed rate limits, queues, online presence and WebSocket fan-out.
- Add idempotent Razorpay integration with signed webhook validation, independent settlement reconciliation and provider payouts; connect external payment events to the double-entry ledger.
- Add Google Maps provider adapter, API key restrictions, billing budgets and local licensing/coverage checks.
- Add private evidence-vault upload/scanning and authorized identity/licence checks; human-review regulated service/partner gates for every jurisdiction.
- Deploy staffed grievance and emergency response operations, privacy retention/deletion jobs, warranty policy/legal templates and support escalation SLAs.
- Perform independent threat modelling, ASVS review, API authorization testing, mobile assessment, penetration and load testing.
