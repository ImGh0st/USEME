# USEME public-launch build report

**Build branch:** `feature/public-launch-copyright`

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

## Not verified / not complete

- PostgreSQL runtime adapter and live migration application.
- Docker image/compose boot and production cloud hosting.
- Redis-backed rate limits and distributed queues. Copyright report rate limiting is process-local and must be replaced before multi-instance/public launch.
- Verified email and SMS, MFA/account recovery, staffed grievance/copyright inboxes and notification delivery.
- Formal statutory notice/counter-notice processing, claimant identity verification, notice delivery to uploaders and restoration workflow.
- Copyright registration filing, trademark search/clearance/filing, or chain-of-title legal review.
- Payment gateway, settlement/reconciliation, taxes, maps, live telephony, insurance, travel and other third-party integrations.
- SAST/SCA/SBOM, DAST, independent penetration test, load testing, accessibility certification, signed mobile apps, backup/restore and disaster-recovery drills.

## Release decision

This branch is a development milestone, **not a public production release**. Keep public service onboarding and all regulated divisions disabled until the production database, security, legal, provider, support and operational gates have evidence of completion. Use `docs/PUBLIC_PILOT_RELEASE_PLAN.md` as the launch checklist.
