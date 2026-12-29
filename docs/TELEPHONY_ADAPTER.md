# USEME Private Connect — telephony adapter contract

## Purpose and launch status

Private Connect is the only supported way for a customer and selected worker to call each other from a booking without disclosing personal numbers. The API foundation and adapter contract are implemented and tested with a deterministic fake provider. **No real Indian telecom/virtual-number provider is connected in this repository.** Calling stays disabled until an approved provider, commercial account, KYC, number inventory, privacy/data-processing terms, and operational support are configured.

A UI-only phone-number mask is not sufficient. The actual voice path must be bridged by a carrier/telephony provider using a proxy/virtual number, call bridging, or a provider-supported equivalent. If the provider fails or is not configured, USEME returns an error; it must never fall back to revealing a real number. Until a separate secure messaging module ships, users should use booking updates or platform support.

## Required configuration

```dotenv
CALL_BRIDGE_ADAPTER_URL=https://your-controlled-adapter.example/api/useme/events
CALL_BRIDGE_SECRET=<at-least-32-random-bytes>
CALL_BRIDGE_PROVIDER=<approved-provider-key>
CALL_SESSION_MINUTES=20
```

The URL must be HTTPS. The secret must be high entropy and kept only in server-side secret storage. Do not put it in web/mobile bundles or source control. The adapter should use a separate provider credential vault and least-privileged credentials.

## USEME → adapter events

Every outbound request is JSON with `Content-Type: application/json`, `X-USEME-Event`, and `X-USEME-Signature: sha256=<hex>`. The HMAC-SHA256 is calculated over the exact raw JSON body using `CALL_BRIDGE_SECRET`.

### 1. Start a masked voice call

```json
{
  "event": "start_masked_call",
  "sessionId": "<USEME call session UUID>",
  "bookingId": "<booking UUID>",
  "fromE164": "+919876543210",
  "toE164": "+919123456789",
  "expiresAt": "2026-12-23T12:00:00.000Z"
}
```

The provider adapter must make the two-leg call using its proxy/virtual number. The adapter must not expose the opposite participant's mobile in caller ID, SIP headers visible to clients, SMS notifications, call-detail exports available to the opposite party, or error text. Enforce the supplied expiry at the carrier/adapter layer; do not keep a proxy mapping alive after expiry or after the booking ends. Return only:

```json
{ "accepted": true, "providerReference": "provider-call-reference", "status": "INITIATED" }
```

### 2. Start phone ownership verification

```json
{
  "event": "start_phone_verification",
  "challengeId": "<challenge UUID>",
  "userId": "<user UUID>",
  "phoneE164": "+919876543210",
  "expiresAt": "2026-12-23T12:00:00.000Z"
}
```

Return `{ "accepted": true, "providerReference": "provider-otp-reference" }`. The SMS/verification provider stores the challenge securely and must enforce the challenge expiry and attempt policy. USEME never stores the OTP code.

### 3. Verify a phone code

```json
{
  "event": "verify_phone_code",
  "challengeId": "<challenge UUID>",
  "providerReference": "provider-otp-reference",
  "phoneE164": "+919876543210",
  "code": "123456"
}
```

Return `{ "verified": true }` only after authoritative verification. Never return or log the submitted code.

## Adapter → USEME status callbacks

Send a POST to `/api/webhooks/telephony` with `X-USEME-Signature: sha256=<HMAC-SHA256 of exact raw body>`. The callback secret is the same shared secret for this simple adapter contract; a production adapter may put a signature-verifying gateway in front, but it must preserve equivalent authenticity and replay guarantees.

```json
{
  "eventId": "unique-provider-event-id",
  "occurredAt": "2026-12-23T11:40:00.000Z",
  "providerReference": "provider-call-reference",
  "status": "CONNECTED"
}
```

Allowed statuses: `RINGING`, `CONNECTED`, `COMPLETED`, `FAILED`, `CANCELLED`, `EXPIRED`. `eventId` must be unique (8–120 safe characters); `occurredAt` must be within five minutes of server time. Duplicate event IDs are ignored. State regression such as `CONNECTED → RINGING` is rejected. Provider callbacks must be retried safely when USEME is temporarily unavailable.

## Non-negotiable controls

- Use verified phone ownership for both sides before initiating a call.
- Authorize only the booking customer and assigned worker; do not accept arbitrary destination numbers from clients.
- Restrict the feature to active bookings and one live call per booking pair, in either call direction.
- Enforce per-account limits, session expiry and booking-terminal cleanup at the adapter/carrier.
- Keep personal numbers out of client responses, analytics events, logs, call-session records, audit metadata and support dashboards by default.
- Retain only provider references and call status metadata in USEME. Do not record audio by default. Recording, transcription or AI analysis requires a distinct informed consent and legal/privacy review.
- Require data-processing terms, security controls, incident reporting, India telecom/commercial permissions and documented provider subprocessors before activation.
- Before production launch, provide secure in-app messaging as an alternative and allow either party to report harassment or block further calls. This messaging module is not implemented in the current development slice.

## Provider evaluation checklist

Before choosing a provider (for example, an Exotel-backed adapter or another compliant provider), validate actual India availability, KYC and business eligibility, virtual-number inventory, caller-ID masking on both directions, coverage by telecom circle, call-quality SLAs, per-minute and number rental pricing, concurrency limits, recording defaults, support/escalation, data retention, subprocessors, contractual use restrictions and regulatory approvals. The existence of a virtual-number product does not prove that a particular USEME workflow is approved or available.
