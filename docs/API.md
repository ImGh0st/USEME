# API contract (implemented routes)

Base path: `/api`. JSON request and response bodies. Browser mutations require `X-USEME-Client: web` and use the HttpOnly `useme_session` cookie. Native clients will use an independently designed token flow. All IDs in the local adapter are UUID strings.

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/health` | Public | API liveness and development database indicator |
| POST | `/auth/register` | Public | Create one account and initial role capabilities |
| POST | `/auth/login` | Public | Verify credentials and issue server-side session |
| POST | `/auth/logout` | Session optional | Revoke current session |
| GET | `/me` | Session | Return current public account, roles and memberships; raw mobile numbers are excluded |
| POST | `/me/phone-verification/start` | Session | Start a time-limited OTP verification through the configured provider adapter |
| POST | `/me/phone-verification/confirm` | Session | Verify OTP and store the normalized mobile as verified; response exposes only last four digits |
| POST | `/me/roles` | Session | Add worker or business capability to the same identity |
| POST | `/me/active-role` | Session | Switch current account mode |
| GET | `/marketplace/categories` | Public | Active hierarchical divisions/services with parent, activation status, eligibility note and search aliases |
| POST | `/marketplace/category-interest` | Customer | Register/reopen interest in a gated service; not a booking |
| GET | `/providers?categoryId=` | Public | Discover active worker profiles |
| PUT | `/worker/profile` | Worker | Save worker description and service categories |
| GET | `/worker/opportunities` | Worker | Match open requests to worker service categories |
| POST | `/bookings` | Customer | Post a service request |
| GET | `/bookings` | Session | List own bookings and quote relationships |
| GET | `/bookings/{id}` | Participant | Read an authorized booking and its offers/events |
| POST | `/bookings/{id}/offers` | Worker | Submit one quotation for a matching request |
| POST | `/bookings/{id}/select-offer` | Requesting customer | Accept one quotation |
| POST | `/bookings/{id}/change-requests` | Assigned worker | Propose priced additional work; booking pauses for customer decision |
| POST | `/bookings/{id}/change-requests/{changeId}/respond` | Requesting customer | Explicitly approve or reject additional work |
| POST | `/bookings/{id}/calls` | Booking customer or selected worker | Request a booking-scoped masked call; both numbers must be verified |
| POST | `/webhooks/telephony` | Provider-signed callback | Apply authenticated, time-bounded and idempotent call status events |
| POST | `/bookings/{id}/reviews` | Booking participant | Submit one review after completion; both sides supported |
| POST | `/bookings/{id}/status` | Booking participant / assigned worker | Advance allowed booking state or cancel |
| GET | `/admin/overview` | Admin | Platform counters and recent booking data |
| GET | `/admin/users` | Admin | Recent people and role assignments |
| GET | `/admin/bookings` | Admin | Recent bookings |
| GET | `/admin/reviews` | Admin | Review moderation queue |
| PATCH | `/admin/reviews/{id}` | Admin | Publish, hide or return a review to pending moderation |
| POST | `/admin/categories` | Admin | Create a dynamic service category |
| PATCH | `/admin/categories/{id}` | Admin | Enable/disable a category |
| GET | `/admin/category-interests` | Admin | Review customer demand for gated services |
| PATCH | `/admin/categories/{id}/launch-status` | Admin | Change a service activation gate with mandatory review note |
| PATCH | `/admin/category-interests/{id}` | Admin | Update a customer interest status with audit note |

## PostgreSQL draft API additions — Google Routes (PR #21 only)

| Method | Endpoint | Access | Behaviour |
|---|---|---|---|
| GET | `/maps/capabilities` | Session | Reports whether server-side Google Routes requests are configured; it never exposes the API key. |
| POST | `/maps/routes/compute` | Session | Computes a route from validated origin/destination coordinates using the selected travel mode and optional avoid-toll/highway/ferry modifiers. Requires `consentToShareLocationWithGoogle: true` on each request. |

Required server-only variable: `GOOGLE_MAPS_API_KEY`. Restrict the key to the Routes API and the backend's allowed egress/IP. The adapter requests only distance, duration, static duration and encoded polyline fields, uses a 15-second timeout, does not persist coordinates and returns the required Google attribution string. The feature is unavailable until the key, Routes API and billing are enabled. Two-wheeler coverage and other travel modes depend on Google regional availability.

This does **not** implement map rendering, web/native Maps SDKs, geocoding, live/on-duty worker GPS, background tracking, turn-by-turn navigation, vehicle-specific restrictions or a production location-consent control centre. It is a backend route-calculation adapter, not a live maps launch.

## Registration request

```json
{
  "email": "worker@example.com",
  "displayName": "Example Worker",
  "password": "AtLeast10Characters",
  "phone": "+919876543210",
  "role": "worker"
}
```

Supported initial roles are `customer`, `worker`, and `business`. Worker and business accounts also receive the customer capability. Worker category selection is saved through `PUT /worker/profile` after registration.

## Service catalogue and activation gates

`GET /marketplace/categories` returns a hierarchical catalogue. Each row includes `parentId`, `parentName`, `availabilityStatus`, `eligibilityNote` and `searchKeywords`. Divisions are not selectable as services. Individual service entries can be:

- `AVAILABLE`: booking allowed.
- `VERIFICATION_REQUIRED`, `LICENSE_REQUIRED`, `PARTNER_REQUIRED` or `REGION_REVIEW_REQUIRED`: visible/searchable but booking blocked. A signed-in customer can `POST /marketplace/category-interest` with `{ "categoryId": "<uuid>", "note": "optional" }` to request notification.
- `CATEGORY`: division heading only.
- `DISABLED`: administrator-disabled.

The server checks the category status again during booking creation. The admin activation endpoint requires `{ "launchStatus": "AVAILABLE", "reviewNote": "At least 20 characters describing completed checks." }`; it does not itself verify a licence or create a partner. Human operations must check the evidence before opening a regulated service. Customer interest records are one-per-user/category and can be reopened after resolution. See `docs/SERVICE_CATALOG.md` for the complete service list and service-specific safeguards.

## Booking request

```json
{
  "categoryId": "<service-category-uuid>",
  "title": "Kitchen tap leaking",
  "description": "Water dripping under the sink.",
  "serviceAddress": "Area, city and landmark",
  "urgency": "NORMAL"
}
```

Urgency values: `LOW`, `NORMAL`, `HIGH`, `EMERGENCY`. Coordinates are optional and validated when supplied. The current local client stores an address only; no live location is collected.

## Quotation request

```json
{
  "amountPaise": 85000,
  "estimatedMinMinutes": 45,
  "estimatedMaxMinutes": 90,
  "message": "Can inspect and repair the tap."
}
```

Amounts are integer paise for INR. Estimated time is a worker-provided on-site range in minutes; both ends must be supplied together and maximum must be at least minimum. The legacy `estimatedMinutes` single value remains accepted for backward compatibility. This endpoint stores a quotation only; it does not collect money or initiate a payout.

## Additional work approval

The assigned provider may propose additional work only after arrival. The request includes a description and positive amount in integer paise. The booking enters `AWAITING_APPROVAL`; the worker cannot resume progress until the customer explicitly approves or rejects the request. Approval adds the exact proposed amount to the agreed total. Rejection restores the previous job state.

## Two-sided reviews

After a booking is `COMPLETED`, either participant may submit one review about the other participant. Ratings are integers from 1 to 5. Reviews are published in the development slice and can be hidden or returned to pending moderation by an administrator. Provider list aggregates use published reviews only.


## Phone verification and private calling

`POST /me/phone-verification/start` accepts `{ "phone": "+919876543210" }`. It returns a challenge ID, expiry and a masked hint only. `POST /me/phone-verification/confirm` accepts `{ "challengeId": "...", "code": "..." }`. Codes are not stored by USEME; the configured adapter sends and verifies them. The current adapter contract caps challenges at five minutes, five attempts, three sends per account and three sends per number per hour.

`POST /bookings/{id}/calls` can be used only by the customer or assigned worker while the booking is active. Both phone numbers must be verified. A provider-issued proxy/virtual number or provider call-bridging flow is required to hide real caller IDs at the telecom layer. The endpoint never returns either personal number. If the adapter is missing or unavailable, the call is rejected without falling back to exposing a phone number. One live call is allowed per booking pair in either direction.

The provider callback `POST /webhooks/telephony` must carry `X-USEME-Signature: sha256=<hex HMAC-SHA256>` over the exact raw request body, using the shared secret. Callback JSON must include a unique `eventId`, ISO `occurredAt` within five minutes of server time, `providerReference` and an allowed status. Replays are idempotently ignored; out-of-order state regressions are rejected. See `docs/TELEPHONY_ADAPTER.md`.

## Evidence uploads

Photo limits are 8 MB each; one MP4/QuickTime clip is allowed per booking, 20 MB and 45 seconds maximum. MP4 duration is parsed from its movie header and videos are delivered with authenticated HTTP byte-range support. In production, media sharing to providers fails closed unless a scanner sets `SCANNED_CLEAN`. The development adapter does not perform malware scanning, metadata stripping or transcoding.

## Worker Protection (development workflow only)

The Worker Protection module is an incident and support workflow, not an insurance policy, policy-administration system or insurer claim API.

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/worker-protection/options` | Public | Display available protection products and their partner-required status |
| GET | `/worker-protection/me` | Worker | Read own protection interests, incident reports and support cases |
| POST | `/worker-protection/interests` | Worker | Register interest with `{ "productCode": "WORK_ACCIDENT", "consent": true }`; does not activate cover |
| POST | `/worker-protection/incidents` | Worker | Report an incident with type, time, description, location and optional assigned booking ID |
| POST | `/worker-protection/incidents/{id}/claim-help` | Reporting worker | Open a human assistance case for insurance guidance, medical-expense support, documents or appeal guidance; not an insurer submission |
| GET | `/admin/worker-incidents` | Admin | Review incident queue; sensitive narratives are decrypted only in this privileged workflow |
| PATCH | `/admin/worker-incidents/{id}` | Admin | Update incident support status with an audit event |
| GET | `/admin/worker-support-cases` | Admin | List human support cases |
| PATCH | `/admin/worker-support-cases/{id}` | Admin | Update human case status and resolution note |

Incident descriptions and location text are encrypted using the configured `SENSITIVE_DATA_KEY`. Production must use a managed KMS/envelope-encryption strategy, access logging, retention schedules and an authorized insurer/TPA channel. No cover is active and no claim has been filed with an insurer in this development release.

## Travel Connect (middleman workflow)

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/travel/partners` | Public | Show ticketing partner names, permitted integration modes and activation status |
| POST | `/travel/requests` | Customer | Create a TRAIN/BUS/FLIGHT request; explicit `shareWithVerifiedAgencies: true` consent is required |
| GET | `/travel/requests` | Customer | List own travel requests |
| GET | `/travel/requests/{id}` | Request owner | View own request, itemized offers and support cases |
| POST | `/travel/agencies` | Business | Apply as an agency with registration type and accreditation/licence reference; pending review |
| GET | `/travel/agent/requests` | Verified travel agency | View requests only after traveller consent |
| POST | `/travel/requests/{id}/offers` | Verified travel agency | Submit a quote for an active partner with fare, taxes, service fee, live availability-check time, expiry and cancellation summary |
| POST | `/travel/requests/{id}/select-offer` | Request owner | Select an unexpired offer |
| POST | `/travel/requests/{id}/confirm-booking` | Verified travel agency | Record an external booking reference; this is an agent-reported reference, not independent ticket/PNR validation |
| POST | `/travel/requests/{id}/support` | Request owner | Open cancellation/refund/disruption/support case |
| GET | `/admin/travel/agencies` | Admin | Agency verification queue |
| GET | `/admin/travel/partners` | Admin | Partner status and integration modes |
| PATCH | `/admin/travel/agencies/{id}` | Admin | Verify/reject an agency with a review note |
| PATCH | `/admin/travel/partners/{code}` | Admin | Change partner authorization status and evidence |
| GET | `/admin/travel/support-cases` | Admin | Review travel support cases |
| PATCH | `/admin/travel/support-cases/{id}` | Admin | Update a travel support case |

Travel request example:

```json
{
  "travelMode": "TRAIN",
  "origin": "Vijayawada",
  "destination": "Hyderabad",
  "departureDate": "2027-01-20",
  "returnDate": null,
  "adults": 1,
  "children": 0,
  "notes": "Lower berth preferred",
  "shareWithVerifiedAgencies": true
}
```

Only partners with `ACTIVE` status can be selected for a quote. All seeded partners are `PARTNER_REQUIRED`; there is no live timetable, fare inventory, ticket issuance, PNR validation or payment integration.

## USEME Pool — passenger seats and shared goods capacity

Passenger ride-sharing and goods pooling are separate request types. `region` defaults to `IN-AP` for local development. Market rules are seeded as `PENDING_LEGAL_REVIEW`; trips are drafts until a market/vehicle rule and all required vehicle documents are approved.

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/pool/rules?region=IN-AP` | Public | Read market/vehicle-class availability gates |
| GET | `/pool/trips?region=IN-AP&origin=&destination=&date=YYYY-MM-DD&kind=PASSENGER` | Public | Search enabled future trip listings |
| POST | `/pool/vehicles` | Worker | Register a vehicle; registration is encrypted and only last four characters are returned |
| GET | `/pool/vehicles/me` | Worker | List own registered vehicles |
| POST | `/pool/vehicles/{id}/documents` | Vehicle owner | Attach a private-vault object reference and expiry for review; this endpoint does not upload a file or provide a document vault |
| POST | `/pool/trips` | Worker | Create a passenger or goods-pooling trip; publish only if the relevant market rule and vehicle documents are approved |
| GET | `/pool/trips/me` | Session | List hosted and joined trips plus incoming requests |
| GET | `/pool/trips/{id}` | Session | Read a published trip; host sees incoming join requests |
| POST | `/pool/trips/{id}/requests` | Customer | Request a number of seats or cargo kilograms |
| POST | `/pool/trips/{id}/requests/{requestId}/respond` | Hosting worker | Accept or reject a pending request |
| POST | `/pool/trips/{id}/cancel` | Hosting worker | Cancel a trip and all pending/accepted join records |
| GET | `/admin/pool/rules` | Admin | Read region/type/vehicle authorization rules |
| PATCH | `/admin/pool/rules/{region}/{kind}/{vehicleClass}` | Admin | Activate/suspend/disable a legal market rule with authority, licence, insurance and review evidence |
| GET | `/admin/pool/vehicles` | Admin | List vehicle verification queue |
| GET | `/admin/pool/vehicles/{id}/documents` | Admin | View document metadata (not public file URLs) |
| PATCH | `/admin/pool/vehicles/{id}/documents/{documentId}` | Admin | Approve/reject a document with review metadata |

Vehicle registration example:

```json
{
  "vehicleClass": "CAR",
  "usageType": "PRIVATE_NON_TRANSPORT",
  "registrationNumber": "AP00AB1234",
  "seatCapacity": 5
}
```

Passenger trip example:

```json
{
  "vehicleId": "<vehicle-uuid>",
  "regionCode": "IN-AP",
  "poolKind": "PASSENGER",
  "originArea": "Benz Circle, Vijayawada",
  "destinationArea": "Gachibowli, Hyderabad",
  "departureAt": "2027-01-20T04:30:00.000Z",
  "contributionMode": "COST_SHARE",
  "contributionAmountPaise": 50000,
  "estimatedTripCostPaise": 200000,
  "seatsOffered": 2
}
```

For goods pooling, use `poolKind: "GOODS"`, `cargoCapacityKg`, a commercial transport vehicle, and the applicable goods-carriage permit and goods-in-transit insurance document records. `quantity` on a join request means seats for passenger trips and kilograms for goods trips. No payment is collected, no external authority validates documents and no GPS/ETA/route tracking is active.

An administrator may set a market rule to `ACTIVE` only after providing legal review, transport authority, licence/authorization and insurance references plus a reasoned review note. The development seed keeps `IN-AP` rules disabled pending written legal and State authority review. Do not use this workflow to offer real passenger or freight transport until the applicable permissions and systems are operational.

## Revenue configuration and disclosures

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/revenue/disclosures` | Public | Show current platform-fee/commission disclosures for configured divisions |
| GET | `/admin/revenue-rules` | Admin | Read the eight revenue-rule configurations |
| PATCH | `/admin/revenue-rules/{division}` | Admin | Update disabled/authorized fee rule, commission, fixed fee and disclosure |

Divisions: `SERVICE`, `TRAVEL`, `BUSINESS_SUBSCRIPTION`, `FEATURED_LISTING`, `POOL_PASSENGER`, `POOL_GOODS`, `MEMBERSHIP`, `PAY_PER_USE`. Every rule is disabled by default. These are configurations only; no payment capture, accounting ledger, provider settlement, refunds, tax invoice or reconciliation runs yet. Insurance distribution/referral remuneration is not configured and must not be enabled without the required IRDAI intermediary authorization and insurer agreement.


## Cross-division platform operations (new)

The following domains are shared infrastructure. They coordinate workflows but do not replace licensed providers, regulated financial services, insurer decisions, emergency services, or legal advice.

### Partner network and trust

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/partners?division=&region=` | Public | List only partners in `ACTIVE` status with explicit authorization confirmed |
| POST | `/partners/apply` | Business | Apply to become a platform partner and nominate divisions |
| GET | `/partners/me` | Session | Read own partner application |
| POST | `/trust/verifications` | Session | Request USER/BUSINESS/PARTNER verification; evidence must be an opaque private-vault reference |
| GET | `/trust/verifications/me` | Session | List own verification cases |
| GET | `/admin/partners` | Admin | Review partner network applications |
| PATCH | `/admin/partners/{id}` | Admin | Mark `VERIFIED`, then separately `ACTIVE` only with authorization confirmation and due-diligence note |
| GET | `/admin/verifications` | Admin | Review identity, skill, licence, bank, vehicle and business verification requests |
| PATCH | `/admin/verifications/{id}` | Admin | Require an attached private-vault reference and explicit evidence review before `VERIFIED` |

The application stores no raw identity documents in these tables. The object-storage vault, malware scanning, source verification and provider integrations remain deployment dependencies.

### Human grievances and safety

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| POST | `/support/cases` | Session | Open a support case optionally tied to a booking the requester can access |
| GET | `/support/cases` | Session | List own support cases and non-internal messages |
| POST | `/support/cases/{id}/messages` | Case participant / Admin | Add an encrypted message; only admins can mark internal |
| GET | `/admin/support/cases` | Admin | Review grievance queue |
| PATCH | `/admin/support/cases/{id}` | Admin | Assign/update case status; resolution requires a reasoned summary |
| POST | `/safety/incidents` | Session | Report a cross-division incident with encrypted details/location |
| GET | `/safety/incidents` | Session | List own incident metadata |
| GET | `/admin/safety/incidents` | Admin | Read restricted safety queue without narrative/location |
| GET/PATCH | `/admin/safety/incidents/{id}` | Admin | Open restricted encrypted detail or record human follow-up |

A safety incident record does not place a call, dispatch emergency services or guarantee a human response. Deploy a staffed, tested emergency operating procedure before enabling an SOS promise.

### Privacy, aftercare, ledger and analytics

| Method | Path | Auth / capability | Purpose |
|---|---|---|---|
| GET | `/privacy/consents` | Session | Read latest consent by purpose |
| PUT | `/privacy/consents/{purpose}` | Session | Append an explicit grant/withdrawal event; purposes are optional and purpose-limited |
| POST/GET | `/privacy/requests` | Session | Create/list data-export or deletion requests; deletion requires retention review |
| GET | `/privacy/export` | Session | Download a core-account JSON export with scope and exclusions stated |
| POST | `/warranties` | Assigned worker | Issue provider-described workmanship terms after booking completion |
| GET | `/warranties` | Booking customer/provider | List own warranties |
| POST | `/warranties/{id}/claims` | Warranty customer | Open a claim during the active warranty period |
| POST | `/warranty-claims/{id}/provider-response` | Original worker | Record provider response |
| GET/PATCH | `/admin/warranty-claims[/{id}]` | Admin | Review and resolve claims with a reason |
| GET | `/me/ledger` | Session | Read own ledger entries; informational only |
| POST/GET | `/admin/ledger/journals` | Admin | Record/read balanced, idempotent accounting journals |
| GET | `/admin/analytics` | Admin | View database-derived marketplace/operations metrics; cash and payout values are null until settlement integration |
| GET | `/admin/privacy/requests` | Admin | Review data-rights requests |
| PATCH | `/admin/privacy/requests/{id}` | Admin | Record retention/legal review; account deletion cannot be marked fulfilled until an erasure job is integrated |

Ledger journal posting is limited to administrators in this development version. Production must replace manual posting with signed, idempotent PSP webhook handlers, independent settlement reconciliation, approval separation and a controlled chart of accounts. A journal never proves that money moved.

## Globalization and regional preferences

| Method | Path | Access | Behaviour |
|---|---|---|---|
| GET | `/global-markets/capabilities` | Public | Reports current language, UI translation, currency registry, machine-translation, voice and FX integration coverage |
| GET | `/global-markets/currencies?locale=en-IN` | Public | Lists runtime-supported ISO 4217 currency codes with localized names, symbols and minor-unit precision |
| GET | `/me/preferences` | Session | Reads the signed-in account's regional preferences |
| PATCH | `/me/preferences` | Session + `X-USEME-Client: web` | Partially updates country, BCP 47 locale, currency preference, IANA time zone and language-purpose preferences |

Language purpose keys are `display`, `reading`, `speaking`, `translationTarget`, `voiceAssistant`, `search`, `notifications` and `subtitles`. Language tags are canonicalized using the runtime's BCP 47 support. The catalogue intentionally reports English as the only complete web UI translation pack; accepting a Telugu, Hindi, Arabic or other language preference does not claim that UI copy has been translated. Translation and voice APIs remain unconfigured.

The currency registry uses the runtime ICU/ECMA-402 currency set and locale data. A preferred currency is a preference, not an exchange-rate quote: no FX rate is returned or inferred, and a transaction must continue to display in its actual charged currency. Live rates and payment settlement require separately configured, validated providers.


## AI assistance

| Method | Path | Access | Behaviour |
|---|---|---|---|
| POST | `/ai/assist` | Session + explicit consent + same-origin mutation header | Runs a bounded text-assistance task only when a server-side provider key is configured. Supported tasks: `SERVICE_REQUEST_DRAFT`, `NEED_CLARIFICATION`, `ACCESSIBLE_REWRITE`, `TRANSLATE`. |

Request body fields:
- `task`: one of the supported task identifiers.
- `text`: user-supplied text, max 6,000 characters.
- `targetLanguage`: required BCP 47 language tag for `TRANSLATE`.
- `aiProcessingConsent`: must be `true` for this request.

The endpoint rejects protected or unsupported decision tasks. USEME does not persist the submitted prompt or response; the provider request uses `store: false`. The user must review all generated text. API credentials remain server-side. The current per-user limit is process-local and must be replaced with a Redis-backed limit before multi-instance production deployment. This service is text-only; it does not process booking attachments, addresses or account profile fields.


## PostgreSQL draft API additions (PR #21 — not on the main runtime)

The following routes are implemented only in the separate NestJS/Prisma runtime under `apps/api-production/`. They are not exposed by the legacy SQLite root server and are not a production launch claim. Browser mutations still require same-origin `X-USEME-Client: web`; native mutations use bearer tokens and `X-USEME-Client: mobile`.

### Booking conversations and notifications

| Method | Endpoint | Access | Behaviour |
|---|---|---|---|
| GET | `/bookings/{id}/conversation` | Customer or assigned worker | Opens/returns the booking conversation and member state. |
| GET | `/bookings/{id}/conversation/messages?limit=50&before=` | Conversation participant | Returns paginated, decrypted messages for that participant only. |
| POST | `/bookings/{id}/conversation/messages` | Conversation participant | Sends a message (max 4,000 characters); optional dedupe key makes retries idempotent. |
| PATCH | `/bookings/{id}/conversation/read` | Conversation participant | Updates the caller's read receipt. |
| GET | `/bookings/{id}/conversation/stream` | Conversation participant | Redis-backed server-sent events; message history remains authoritative. |
| GET | `/notifications`, `/notifications/unread-count` | Session | Read the caller's in-app inbox and unread count. |
| PATCH | `/notifications/{id}/read`, `/notifications/read-all` | Session | Mark only the caller's notifications as read. |

Messages are booking-scoped, stored encrypted at rest by the API, and only the customer and assigned worker are members. The web client uses the SSE stream; native supports refresh-based message history. Push, SMS/email delivery and Socket.IO presence are not implemented.

### Razorpay INR payment foundation

| Method | Endpoint | Access | Behaviour |
|---|---|---|---|
| GET | `/bookings/{id}/payments` | Booking customer or assigned worker | Returns payment status history without provider secrets, plus `onlineCheckoutAvailable`; the web client must not show a payment action unless this is `true`. |
| POST | `/bookings/{id}/payments/razorpay-order` | Booking customer | Creates an INR provider order for the unpaid balance of the persisted, customer-approved amount; requires an assigned worker, safe amount, server-side key ID/secret and idempotency key. |
| POST | `/bookings/{id}/payments/razorpay/verify` | Booking customer | Verifies checkout HMAC using the order ID retrieved from the database and server-held key secret; records `AUTHORIZED`, not capture. |
| POST | `/webhooks/razorpay` | Razorpay signed callback | Verifies HMAC-SHA256 over the exact raw body using `RAZORPAY_WEBHOOK_SECRET`, validates provider order/amount/currency and idempotently records capture; failed attempts do not close the order and can retry the same order. |

Required server-only variables: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. The public key ID is returned only for checkout initialization; key secret and webhook secret are never returned. The web client now includes a checkout action that creates a server-side order and posts the returned payment proof for server-side signature verification. The native client does not yet include the Razorpay native SDK. Capture remains confirmed by the signed webhook; a client checkout callback alone never marks a booking as paid. The API supports additional approved-balance payments after prior captures. Refunds, chargebacks, payouts, settlements, reconciliation, taxes and merchant activation remain unimplemented. Do not represent this foundation as a live PSP connection or collect real money until all release gates pass.

## Native mobile authentication

The React Native client uses bearer authentication instead of browser cookies.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/native/register` | Create a customer/worker/business account and native session |
| POST | `/api/auth/native/login` | Verify credentials and create a native session |
| POST | `/api/auth/native/refresh` | Rotate a one-time refresh token and issue a short-lived access token |
| POST | `/api/auth/native/logout` | Revoke the device refresh-token family and access session |

Access tokens expire after 15 minutes. Refresh tokens have a 30-day absolute lifetime; each refresh invalidates the prior token. Only token hashes are stored. Reuse of a rotated refresh token revokes the active refresh-token family. Native write requests require a valid bearer session; the browser's separate same-origin mutation guard remains in place. Refresh-token family history is retained until expiration for replay detection.

The native client must send an HTTPS API origin outside local development. The API does not grant native clients any administrator capability or bypass existing role/booking authorization checks.
