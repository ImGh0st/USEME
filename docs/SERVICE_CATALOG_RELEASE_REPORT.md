# USEME full service catalogue release report

**Tagline:** Your Need. Their Skills. Our Responsibility.

## Delivered in this revision

- Hierarchical catalogue: 23 parent divisions and 105 individual service entries (128 records total).
- Individual discovery entries for the services requested in the product brief, including puncture repair (search alias: “puncher”), electricians, plumbers, carpenters, welding, mechanical work, AC service/installation, washing-machine repair, laundry/wash/fold, bathroom and water-tank cleaning, cooking, caretaking, vehicle repair/washing, doctor home visits, physiotherapy, ambulance coordination, property and house rentals, gas/LPG connection assistance, packers and movers, drinking-water delivery, home haircut, massage, gardening, plantation, housekeeping, sweeping/cleaning, Xerox pickup/delivery, locksmiths/key duplication, event planning and function/venue coordination.
- Customer search and category browsing organised by divisions and individual service cards.
- Server-side activation gates: non-available services cannot be booked or advertised by workers. Customers may register interest in gated services.
- Admin review queue and auditable launch-status changes with a required review note.
- SQLite compatibility migration, PostgreSQL migration, Prisma model and deterministic PostgreSQL catalogue seed.
- Updated web/PWA, mobile scaffold branding, API/OpenAPI contract, README and catalogue documentation with the new tagline.

## Verification performed

- Automated suite: **29 tests passed, 0 failed**.
- `npm run check`: passed.
- `git diff --check`: passed.
- OpenAPI YAML parse: passed.
- Runtime smoke: `/api/health` succeeded; marketplace API returned exactly 128 records (23 divisions, 105 services).
- Static route smoke: 10/10 routes returned HTTP 200.
- Tagline scan: old tagline and misspelling not found in source files.

## Activation and production boundaries

The catalog makes the services discoverable, but does not claim that USEME has service providers, government licences, insurance cover, medical credentials, dispatch facilities or partner agreements in each region. Medical consultations, physiotherapy, nursing, ambulance, fuel/LPG, pest-control, catering/food, property brokerage and other sensitive services retain explicit launch gates pending their applicable credentials, partners and regional approvals. Locksmith and key services require a genuine customer-authority check before any real-world fulfilment; the current catalogue gate is not a substitute for that operational verification.

This release still uses the SQLite development runtime. The PostgreSQL migration and seed are authored but were not executed against a live PostgreSQL/PostGIS instance in this environment. The mobile app remains an Expo scaffold; Android/iOS release builds were not produced or tested. Payment gateway, refunds, payouts, tax reconciliation, live maps/GPS, telephony provider, insurer, ambulance dispatch and external partner integrations are not activated by this catalogue change. Do not deploy as a public production service until the existing production blockers in `docs/IMPLEMENTATION_MATRIX.md` are resolved and legal/security reviews are complete.
