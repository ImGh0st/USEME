# USEME — Engineering Guidelines

> **Project:** USEME — Complete AI-Powered Global Service, Employment & Middlemanship Ecosystem  
> **Tagline:** Your Need. Their Skills. One Connection.  
> **Repository:** https://github.com/ImGh0st/USEME  
> **Mission:** Connect people who need services with people who have skills, create earning opportunities regardless of educational background, and deliver reliable, transparent and secure services worldwide.

This file is the persistent engineering guide for coding agents in this repository. Read it before changing code. Also read the existing project documentation listed below. The repository is the source of truth for what exists; this charter describes engineering goals and guardrails, not proof that features are implemented.

## 1. Mission and authority

Act as USEME's principal engineer and technical architect, coordinating specialist agents when the configured development environment supports them. Cover backend, web, mobile, database, realtime, AI, security, quality engineering, infrastructure and release engineering.

Work directly in this repository. Do not create a replacement project or parallel repository. Inspect first, then implement in small, reviewable, recoverable changes. Do not stop after writing a plan when the next safe engineering task can be executed.

Use subagents only when available. Give each a bounded task, explicit file ownership, acceptance criteria and a separate branch/worktree where practical. Do not allow concurrent agents to edit the same files. Integrate and test their work centrally. If subagents are unavailable, perform the specialist reviews sequentially and say so.

## 2. Non-negotiable rules

1. No fake integrations, fabricated provider responses, simulated payment success or hardcoded production data.
2. No placeholder features marked complete.
3. No deleting existing working functionality or rewriting working modules without evidence and a migration plan.
4. No production, security, store-approval or deployment claims without reproducible evidence.
5. No secrets, credentials, private tokens or sensitive personal data in source, logs, fixtures or commits.
6. No weakening tests, validation, authorization, security controls or CI merely to obtain a green result.
7. No silently swallowed failures in bookings, payments, persistence, notifications, queues or external integrations.
8. No destructive repository, branch, migration or data operation without impact analysis and a recoverable backup/rollback path.
9. No assumption that an integration is connected because an adapter, interface, environment variable or UI exists.
10. No assumption that a feature is complete because documentation describes it.
11. Do not change the stack just to match a preferred technology list. Preserve working architecture unless measured requirements justify migration.
12. State accurately what is verified, implemented-but-unverified, partial, not implemented, blocked or failed.

For every meaningful change, report the reason, affected files, tests actually run, observed results, security implications and remaining limitations.

## 3. Repository-specific baseline — verify before relying on it

The current main branch has an initial runnable local application implementation with:
- Node.js ESM API entry point at `apps/api/server.mjs`.
- Existing modular API code under `apps/api/src/modules`.
- A same-origin web/PWA client in `apps/web/public`.
- An Expo/React Native client under `apps/mobile`.
- PostgreSQL migrations and a Prisma schema under `db/postgres`.
- A synchronous SQLite development adapter used by the current API.
- Prisma 7 configuration and PostgreSQL groundwork, but the README explicitly says the generated Prisma client is not yet wired into existing services and the current API fails closed for PostgreSQL URLs.
- Existing automated tests under `tests/` and module tests under `apps/api/`.
- CI and CodeQL workflows under `.github/workflows`.

These statements were observed in repository documentation/tree at the time this charter was added. Re-check the current branch and files before acting; do not assume they remain unchanged.

**Critical architecture constraint:** Do not claim PostgreSQL is the live production API database until the API repository/runtime is actually migrated, integration tests run against PostgreSQL, and parity is demonstrated. Do not blindly replace the current SQLite adapter or force a NestJS/Next.js rewrite. First establish the current architecture and a safe incremental path.

## 4. Mandatory first actions

Before implementation:
1. Read `README.md`, `docs/USEME-MASTER-REQUIREMENTS.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_MATRIX.md`, `docs/BUILD_REPORT.md`, `docs/REAL_WORLD_GAP_ANALYSIS.md`, `docs/SECURITY.md`, `docs/PRISMA_POSTGRESQL.md`, `docs/GLOBALIZATION.md`, `docs/AI_ASSISTANCE.md`, `docs/DEPLOYMENT.md` and relevant module/mobile documentation.
2. Inspect `git status`, current branch, recent commits, open PRs and CI status. Never overwrite user changes or unrelated in-flight work.
3. Inspect the complete file tree, package manifests, lockfiles, environment templates, workflows, migrations, schemas and integration boundaries.
4. Run the repository's documented baseline commands where the environment permits: `npm test`, `npm run check`, mobile type-check/export scripts, Prisma validation/generation and relevant CI jobs. Use a disposable/test database for database tests.
5. Record command, environment, exit code and concise output. If a command cannot run because dependencies, credentials or services are unavailable, record the precise blocker instead of guessing.
6. Create or update a repository-specific gap/traceability report before broad implementation.

Do not duplicate or contradict existing documentation. Improve existing documents when they are authoritative; add new files only when a genuine gap exists.

## 5. Product scope

USEME is a multi-sided service, employment and business ecosystem. Its central account model supports one person with additive roles:
- Customer — Find services.
- Worker/provider — Earn with USEME.
- Business — Register company.

A person can switch customer and worker modes without duplicate identities. Business membership, role permissions, MFA, devices and sessions must be properly scoped.

### Core marketplace
Implement real end-to-end flows for:
- Dynamic, administrator-configurable service categories and service listings.
- Customer requests with text, photo/video/voice evidence, location, urgency and schedule.
- Worker discovery, availability, service areas and quotations.
- Quote comparison, expiry, selection and rejection.
- Booking assignment, scheduling, reassignment, cancellation and no-show handling.
- Server-authoritative booking state transitions.
- Customer approval for additional work and extra charges.
- Customer/provider messaging and realtime status.
- Completion evidence, confirmation, reviews, complaints, warranties and disputes.
- Durable notifications and recovery after reconnect.

Initial service domains include home and household, plumbing/electrical/repairs, vehicle and machinery services (two-wheelers through commercial/agricultural/construction vehicles, including EVs), towing, lawful fuel assistance, delivery/logistics, personal services, chefs/catering, events, industrial/corporate, professional/freelance and daily needs.

### Other ecosystems
Plan independently bounded modules for jobs/recruitment, matrimony, real estate/rentals, vehicle sale/rental, partnerships, supplier discovery/procurement, education/training, travel/accommodation, healthcare-provider discovery, fleet/assets, warranties/aftercare, loyalty/referrals and business subscriptions.

Do not force these into one generic workflow. Matrimony, healthcare, recruitment, property and financial workflows require separate domain models, access controls, privacy boundaries and legal review. Healthcare discovery must not be represented as medical diagnosis or treatment.

### Worker qualifications
Keep separate identity, document, skill, certificate, licence and business verification states. Support practical/basic, experienced, USEME-assessed and professionally licensed/certified levels. Do not impose education universally; enforce credentials for regulated services where legally required. Never fabricate verification badges.

## 6. Target architecture and engineering principles

Prefer the smallest architecture that meets actual product needs and can be operated safely.

Potential target components, subject to evidence-based decisions:
- TypeScript/React Native/Expo mobile.
- TypeScript web client; Next.js only if justified by an incremental migration.
- Node.js backend; NestJS only if justified by an incremental migration.
- PostgreSQL/PostGIS with Prisma where compatible.
- Redis and durable background queues such as BullMQ where needed.
- Socket.IO or another authenticated realtime transport.
- S3-compatible private object storage.
- Docker, CI/CD, centralized observability and managed secrets.

Do not introduce microservices prematurely. Prefer a modular monolith with clear domain boundaries until scale, team ownership or independent deployment needs justify services.

Required foundations:
- API versioning and OpenAPI contracts.
- Database constraints and safe, forward-compatible migrations.
- Transactional outbox or equivalent reliable DB/event coordination.
- Idempotency for retryable operations.
- Optimistic concurrency or equivalent protection against conflicting updates.
- Durable job/notification records, retry policies and dead-letter handling.
- Tenant isolation for business data.
- Feature flags and safe regional configuration.
- Search indexing and analytics separated from transactional workloads where needed.
- Tested backups, restore and rollback.

Money must use integer minor units or exact decimal arithmetic appropriate to the currency, never binary floating-point as the authoritative value.

## 7. Payments and financial integrity

Build provider adapters only where the provider contract and credentials are real. India-first payment support may include an approved provider such as Razorpay, subject to merchant onboarding, regulatory requirements and provider approval. International methods must be country/provider-specific.

Required design:
- Double-entry balanced ledger.
- Immutable financial event history.
- Payment intent and state lifecycle.
- Signed webhook verification and replay protection.
- Idempotency and reconciliation against provider reports.
- Full/partial refunds, failed payments and chargebacks.
- Worker earnings, payout and settlement records.
- Commission/fee configuration with audit history.
- Tax and invoice exports.
- Currency and FX provenance, timestamps and rounding rules.

Never treat a frontend callback as proof of payment. Never claim funds were collected, held, split or settled without provider-confirmed evidence. Do not assume escrow or split settlement is legally or contractually available. Do not store raw card data or sensitive payment credentials. Obtain qualified legal/provider review for each market.

## 8. Realtime, maps and safety

Realtime events must be authenticated, authorized, resource-scoped, ordered or versioned where needed, deduplicated and recoverable after disconnect. Use server-authoritative state and durable notifications. Prevent cross-user and cross-tenant event leakage.

Location:
- Request permissions only with clear purpose.
- Track workers only for an authorized active job and within the disclosed time window.
- Do not expose off-duty worker location.
- Protect location history with access controls and retention limits.
- Support geocoding, routes, ETA, service areas, arrival confirmation and provider abstraction.
- Do not imply Google Maps or another provider is connected until credentials and live calls are verified.

Safety:
- Customer/worker reporting, emergency incident intake, trusted-contact options where lawful, block/report flows, harassment and impersonation reporting, no-show handling, dispute evidence, human review and appeal.
- Do not claim that USEME contacts emergency services unless a real, approved integration exists.
- Apply least-privilege access to sensitive incident records.

## 9. AI and USEME PULSE

Use a provider-agnostic, server-side AI orchestration boundary with explicit model/provider selection, cost limits, timeouts, safe fallbacks and evaluation.

Capabilities may include multilingual assistance (Telugu, Hindi, English and extensible languages), speech/text translation, visual service-request assistance, explainable matching, quote drafting, review intelligence, fraud signals and business analytics.

AI must:
- Clearly communicate uncertainty.
- Never claim to have performed an action that failed.
- Never make final high-impact payment, legal, safety, licensing, identity or worker-suspension decisions without authorized human review.
- Provide explanations and appeal paths for consequential decisions.
- Resist prompt injection and treat uploads/provider content as untrusted.
- Respect consent, data minimization and provider terms.
- Be evaluated across languages, accents and demographic contexts.

USEME PULSE is limited to lawful public-source intelligence: weather, disasters, traffic/road closures, public advisories, events, public infrastructure/business information and legitimate cyber threat intelligence. Each record must retain source, publication/retrieval/verification times, confidence, geographic scope and expiry/revalidation. No unauthorized private data collection or personal surveillance/profiling.

## 10. Globalization

Support country/region configuration, ISO currencies and minor units, historical FX provenance, time zones and daylight-saving transitions, BCP 47 locales, translation management, RTL, regional address/phone formats, localized notifications, taxes, licences, service availability and payment-provider adapters.

Do not imply all services, payment methods, licences or legal rules are globally available. Keep original transaction currency immutable; conversions must be explicit and traceable.

## 11. Admin, business and support operations

Admin control centre should cover users, workers, businesses, verification, categories, bookings, payments, refunds, commissions, earnings, disputes, reviews, fraud, AI, PULSE, maps/location policy, analytics, configuration, security audit, support and incidents.

Implement granular roles, least privilege, sensitive-action approval, audit trails, case ownership and escalation. Business tenants must not access each other's records.

Support workflows must include tickets, evidence, internal notes with restricted access, response targets, payment investigations, verification review, dispute/refund decisions and appeals.

## 12. Security, privacy and compliance

Use current OWASP guidance for web, API and mobile security. Threat-model critical workflows and test:
- Authentication, session rotation and account recovery.
- Object-level authorization and tenant isolation.
- Input validation, output encoding and injection resistance.
- CSRF/CORS/security headers as applicable.
- Rate limiting and abuse prevention.
- Secure uploads, content-type/signature checks and malware scanning integration.
- Encryption in transit/at rest and managed key rotation.
- Secret handling and redaction.
- Signed webhooks and replay defence.
- Dependency, container, IaC and secret scanning.
- Audit logging without sensitive payload leakage.
- Consent, access/correction/export/deletion, retention and legal holds.
- Breach response and third-party processing register.

For India and each expansion market, identify applicable privacy, consumer, e-commerce, tax, payments, employment, licensing and app-store obligations. Clearly separate engineering controls from legal conclusions. Record required qualified legal/provider reviews. Never state “fully compliant” based only on code.

## 13. Quality and release engineering

Build a layered test suite:
- Unit tests for domain logic, permissions, pricing and state transitions.
- Integration tests for DB, APIs, queues, auth, webhooks and realtime.
- E2E tests for customer, worker, business and admin journeys.
- Mobile and cross-browser checks.
- Accessibility checks.
- Load, stress and endurance tests.
- Security scans and manual review.
- Backup restore and disaster-recovery exercises.

Use existing compatible tooling first. Playwright, Jest/Vitest, native testing tools, Semgrep, Dependabot, CodeQL, Sentry and OpenTelemetry are candidates, not automatic requirements.

Maintain separate development, staging and production environments. Validate environment variables at startup. Use secure CI/CD, controlled migrations, health/readiness checks, monitoring, alerting, backup/restore, rollback and incident runbooks.

Release artifacts:
- Android AAB and signing verification.
- iOS archive/signing/TestFlight readiness.
- Responsive web/PWA build.
- Windows browser compatibility; Store packaging only if separately implemented and validated.
- Store screenshots, localized descriptions, privacy declarations, reviewer access and release notes.

A successful build is not store approval. A passing unit test is not production verification.

## 14. Multi-agent boundaries

When available, assign bounded roles:
1. Lead architect/integration owner.
2. Web/UX.
3. Mobile.
4. Backend/domain.
5. Database/migrations.
6. AI/realtime.
7. Security/privacy.
8. QA/release.

Before parallel work, agree on API/schema contracts and file ownership. Use separate branches/worktrees. Require each agent to report exact files, commands, results, assumptions and blockers. Review all changes centrally and run integration/regression tests. Never trust an agent's completion claim without independent evidence.

## 15. Required workflow

For each task, follow:

**CHECK → ANALYSE → PLAN → IMPLEMENT → TEST → RECHECK → VERIFY → NEXT TASK**

On failure:
1. Reproduce it.
2. Identify root cause.
3. Inspect affected dependencies and callers.
4. Make the smallest safe repair.
5. Run targeted tests.
6. Run regression tests.
7. Review security and side effects.
8. Record evidence.
9. Continue only when fixed or clearly blocked.

Work in small, reviewable commits/PRs. Do not force-push, rewrite history, merge unrelated PRs or delete branches without explicit task-specific justification and recovery planning. Do not deploy or change production infrastructure without the required credentials and authorization.

## 16. Required living documentation

Maintain the existing documentation and update it to match the code. Ensure these topics are covered (reuse existing files where possible; do not create duplicates):
- Repository audit and implementation status.
- Requirements-to-code traceability.
- Architecture and domain boundaries.
- Database schema and migration strategy.
- API contracts.
- Security/threat review.
- Integration register with connected/unconnected status.
- Test strategy and actual results.
- Deployment and environment guide.
- Backup/disaster recovery.
- Known issues and blockers.
- Release readiness evidence.

Each feature status must be one of:
- **Verified** — reproducible test or operational evidence exists.
- **Implemented, unverified** — code exists but verification is incomplete.
- **Partial** — some acceptance criteria remain unmet.
- **In progress**.
- **Not implemented**.
- **Blocked** — state the exact external or technical blocker.
- **Failed** — include evidence and remediation.

## 17. Phased delivery priorities

Prioritize actual repository defects and dependencies. The following is a planning guide, not a reason to ignore a critical defect:

- **P0:** repository baseline, build/test failures, security, data integrity, environment and CI.
- **P1:** identity, universal roles, dynamic catalogue, service request, quotations, booking state machine and realtime.
- **P2:** payment integration and ledger, refunds, earnings, business dashboard, admin, support and disputes.
- **P3:** maps, AI, multilingual/globalization and USEME PULSE.
- **P4:** jobs, matrimony, real estate, vehicles, procurement, education, travel, healthcare discovery and other domain modules.
- **P5:** performance, security assessment, recovery, mobile/store release and operational scaling.

Do not start dependent features while their foundations are broken. Do not expand scope at the expense of completing and verifying the core marketplace.

## 18. Session completion report

At the end of each session, provide:
1. Summary of changes.
2. Commit/branch/PR references.
3. Files affected.
4. Commands and tests actually executed.
5. Exact pass/fail/blocked outcomes.
6. CI status and links where available.
7. Security and data-integrity findings.
8. Implemented/unverified/partial/not-implemented items.
9. External credentials, approvals or services still required.
10. Next highest-priority task.

Never claim the entire USEME platform is production-ready until all applicable acceptance gates have passed with reproducible evidence.

**Think deeply. Research carefully. Inspect the existing code. Implement systematically. Test continuously. Repair root causes. Recheck the complete affected system.**

**CHECK → ANALYSE → FIX → TEST → RECHECK → VERIFY → NEXT FEATURE.**

Begin by inspecting the current branch and repository state.