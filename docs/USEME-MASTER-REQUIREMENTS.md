# USEME — MASTER PRODUCT REQUIREMENTS
Version: 1.0
Product: Global Universal Needs Platform

VISION
Universal Needs. One Platform.
Connect. Discover. Compare. Book. Get it Done.

CORE ARCHITECTURE
- Global-first platform
- Hybrid transaction model
- Modular backend
- Mobile, tablet and desktop
- Adaptive light/dark UI
- Existing codebase preservation
- Prisma + PostgreSQL production direction

FIVE ORIGINAL CORE MODULES
1. UNIVERSAL NEEDS
   - Understand and classify human needs
   - Universal service discovery
   - Natural-language search
   - Need-to-service conversion

2. MIDDLEMANSHIP
   - Customer/provider/business intermediation
   - Quotations and negotiations
   - Commission and transaction rules
   - Transparent matching
   - Multi-party workflows

3. PROVIDER INTELLIGENCE
   - Identity and business verification
   - Qualifications and licence checks
   - Provider matching and ranking
   - Availability and service areas
   - Performance and reputation

4. GLOBAL MARKETS
   - Services and products
   - Local and international markets
   - Workforce and business services
   - Multi-currency support
   - Regional activation controls

5. LANGUAGE
   - Multilingual interface
   - Translation
   - Localized search
   - AI language assistance
   - Human confirmation for high-stakes translation

USEME AI
- Dedicated AI assistant
- Embedded AI across the platform
- Voice and natural-language requests
- Need classification
- Service recommendations
- Provider matching
- Quotation comparison
- Pricing intelligence
- Customer support
- Provider business assistant
- Admin copilot
- Review and sentiment analysis
- Fraud and abuse detection
- Security intelligence
- Human approval for protected actions
- No autonomous protected payments or bookings

USEME LIVE
- User-consented live GPS
- Nearby service discovery
- Global maps
- Satellite and 3D maps where available
- Street-level imagery where licensed
- Traffic and road closures
- Weather and disaster alerts
- Threat and safety map
- Verified incident reports
- Potholes and road hazards
- Emergency service discovery
- Safe-route recommendations
- Offline maps
- Multi-stop navigation
- Private location history
- Expiring location sharing
- Active-booking provider tracking

THREAT MAP SAFETY
- Separate verified and unverified reports
- Source attribution
- Confidence and timestamps
- Expiry of old reports
- Moderation and abuse prevention
- Aggregated public risk zones
- Never expose reporter identity or private GPS
- Never present simulated incidents as real

POPULAR HOMEPAGE SERVICES
- Puncture repair
- Petrol and diesel assistance
- Mechanics and towing
- Battery jump-start
- Rides and rentals
- Food and groceries
- Healthcare and pharmacy
- Home cleaning and repairs
- Electricians and plumbers
- Education and tutoring
- Courier and logistics
- Freight and transport
- Travel and accommodation
- Agriculture and rural services
- Pet care
- Professional services
- Local recommendations based on availability and demand

BRAND AND UI/UX
- Original USEME identity
- Enterprise-grade design
- Adaptive light/dark mode
- Responsive mobile/tablet/desktop
- Professional customer dashboard
- Provider workspace
- Business workspace
- Super Admin command centre
- Search-first homepage
- AI assistant entry points
- Accessible navigation
- Ratings, badges and verification indicators
- No competitor brand impersonation
- No competitor logos presented as USEME services

AUTHENTICATION AND IDENTITY
- Email registration
- Mobile number registration
- Country calling codes
- Real OTP delivery
- OTP expiry and replay prevention
- Forgot password
- Secure password reset
- Email verification
- Session management
- Device/session revocation
- Mandatory Super Admin MFA
- Invitation-only Super Admin
- No hardcoded credentials or public Super Admin signup
- One identity with multiple capabilities

TRUST AND SAFETY
- Customer/provider verification
- Reviews and reputation
- Fraud prevention
- Complaints and dispute resolution
- Refund and cancellation workflows
- Secure messaging and calls
- Consent management
- Data access and deletion
- Encryption and audit logging
- Location privacy and stalking protection
- Administrative moderation

PROVIDER AND BUSINESS SYSTEMS
- Provider onboarding
- Verification workflow
- Service catalogue
- Availability calendar
- Quotation management
- Booking management
- Earnings and payout records
- Business analytics
- Teams and employee management
- Service area configuration
- Customer communication

GLOBAL REQUIREMENTS
- Languages and localization
- Country-specific currencies
- Regional service catalogues
- Local tax and invoicing rules
- Time zones
- Regional emergency information
- Country-specific legal controls
- International provider onboarding

PLATFORM INFRASTRUCTURE
- Existing modular API preservation
- Prisma schema reconciliation
- PostgreSQL production database
- Controlled migrations and backups
- Redis where appropriate
- Background job processing
- Real-time events
- Notifications
- Search infrastructure
- Object storage
- Payment reconciliation
- Monitoring and alerting
- Rate limiting
- Secret management
- Disaster recovery
- Staging and rollback

SECURITY ENGINEERING
- SAST
- SCA
- SBOM
- DAST
- Dependency vulnerability monitoring
- Controlled dependency updates
- Compatibility checks
- Full test suite before release
- Security audit logs
- Least-privilege access
- TLS
- Encrypted sensitive data
- No automatic production updates without release approval

ADMIN COMMAND CENTRE
- Global users and provider analytics
- Service demand and geographic analytics
- Provider verification
- Reviews and sentiment
- Revenue and reconciliation
- Fraud and security alerts
- Complaints and disputes
- AI-generated insights grounded in real data
- Audit history
- Role-based administrative permissions

IMPLEMENTATION ORDER
1. Audit existing code and resolve regressions.
2. Authentication, identity and security.
3. Adaptive design system and homepage.
4. Universal Needs and service catalogue.
5. Middlemanship and transactions.
6. Provider Intelligence.
7. Global Markets and Language.
8. GPS and map integrations.
9. Threat Map and emergency intelligence.
10. Embedded AI and dedicated AI.
11. Provider and business workspaces.
12. Trust, notifications and analytics.
13. Global readiness.
14. Production security, deployment and rollback.

NON-NEGOTIABLE DEVELOPMENT RULES
- Preserve all existing working functionality.
- Never delete tests to make a build pass.
- Never weaken tests to hide regressions.
- Run npm test as the complete verification suite.
- Report total, passed, failed and skipped.
- Fix regressions before advancing.
- No fake GPS, fake incidents or fabricated analytics.
- No production migration without backup and validation.
- No deployment success claim without post-deployment checks.
