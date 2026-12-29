# USEME public pilot release plan

## Scope to expose first

The current application is a development prototype. Production startup now refuses the SQLite adapter. Complete and test the PostgreSQL runtime before any public traffic. A public pilot should be a small, geographically bounded service-booking pilot, not a simultaneous launch of every planned USEME division. Keep travel ticketing, vehicle pooling, insurance, healthcare, matrimony, recruitment, property, financial products and regulated categories disabled until the appropriate partner, licence, operational owner and insurance/compliance gates are actually verified.

## New in this release branch

- Public Terms, Privacy, Copyright/IP, Community and Safety pages.
- Registration acceptance for Terms, Privacy Notice and Community Guidelines; production configuration records accepted notice versions in the existing append-only consent history.
- Production configuration fails closed unless the HTTPS public base URL, registered legal entity/address, named grievance officer, monitored grievance/privacy/copyright/safety contacts and counsel-review flag are configured.
- Rights-holder reporting intake with encrypted claimant/evidence fields, limited public status lookup, admin queue, reasoned decisions and audit events.
- PostgreSQL migration `010_content_rights.sql` and Prisma model for the report record.

## Must be done before a public production deployment

1. Complete the PostgreSQL runtime adapter and execute all migrations against a fresh PostgreSQL/PostGIS instance; add migration rollback/forward-recovery procedures.
2. Configure Redis or equivalent shared rate limits/queues; the current login/report throttles are process-local and are not multi-instance controls.
3. Configure persistent private object storage, malware scanning, image/video re-encoding and metadata removal; the development attachment adapter is not a secure media pipeline for public user content.
4. Configure verified email and phone delivery, MFA/account recovery and monitored inbound support/grievance/copyright inboxes.
5. Add a trusted-proxy model, request/origin allow-list, TLS termination, CSP review, HSTS, security headers, backup encryption, PITR and restore drills.
6. Complete SAST/SCA, dependency SBOM and licence scan, DAST, authorization/IDOR tests, independent penetration test and accessibility/load testing.
7. Have Indian counsel review the platform classification, enabled service divisions, e-commerce disclosures, Consumer Protection/E-Commerce Rules, IT Rules, DPDP obligations and each regulated vertical. Assign actual operators to every inbox and safety escalation.
8. Obtain trademark clearance and written IP chain-of-title records; do not market USEME as a registered trademark until registration is granted. Use `™` only if counsel approves; do not use `®` before registration.
9. Connect payment aggregation, refunds, reconciliation, settlement, tax and provider payout only through authorized providers and approved contracts. Until then, keep in-app checkout disabled and disclose payment arrangements accurately.
10. Launch a closed pilot with invitation access and daily safety/quality review. Expand geography/categories only after response-time, completion, refund, complaint, worker earnings and incident metrics meet written release thresholds.

## Rollout stages

- **Stage A — internal:** staff and test accounts only; no real customer bookings.
- **Stage B — closed pilot:** invited users, one approved region, limited service categories, manually verified providers, staffed support and explicit off-platform payment disclosure.
- **Stage C — public pilot:** only after the above release gates and legal sign-offs are evidenced.
- **Stage D — wider launch:** division-by-division and region-by-region activation after provider, regulatory and operational checks.

No stage is considered complete merely because a feature appears in the UI or tests pass.
