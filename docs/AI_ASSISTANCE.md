# USEME AI assistance

## Provider boundary

The optional assistant uses the OpenAI Responses API from the server. The API key must be supplied through `AI_PROVIDER_API_KEY` in the server secret manager or local server environment. Never place it in a browser bundle, mobile `EXPO_PUBLIC_*` variable, repository, or logs. A provider-supported model must be explicitly configured with `AI_MODEL` whenever credentials are present; USEME does not guess or ship an assumed model name. `AI_ENDPOINT` must be HTTPS and its exact hostname must appear in `AI_ALLOWED_ENDPOINT_HOSTS` (default: `api.openai.com`). Redirects are rejected so the server-held bearer key is not forwarded through an endpoint redirect. The request timeout is configurable with `AI_REQUEST_TIMEOUT_MS`. The request sets `store: false` so the Responses API does not retain a stored response object for application-state retrieval; this is not a blanket zero-retention guarantee. Provider abuse-monitoring and applicable data-control policies may still apply. A launch handling sensitive personal data must complete provider privacy/legal review and confirm the required data-retention controls for its organization.

## Supported tasks

- `SERVICE_REQUEST_DRAFT`: clarify wording without inventing symptoms, causes or repair advice.
- `NEED_CLARIFICATION`: suggest neutral follow-up questions, not diagnosis or provider matching.
- `ACCESSIBLE_REWRITE`: simplify language without changing meaning.
- `TRANSLATE`: translate text to a valid BCP 47 target language.

All tasks are suggestions only. The UI requires a per-request consent tick. Only the text explicitly submitted in the request is sent. Do not send booking addresses, attachments, identity documents, phone numbers, payment information or other account data. USEME does not store the text prompt or model response, and the provider request sets `store: false`.

## Prohibited task families

Medical diagnosis, legal decisions, safety decisions, payment capture, refunds, payouts, provider ranking/suspension, identity/licence verification, account recovery, legal acceptance, market activation and automated booking are not permitted by this assistant. AI output cannot approve a booking, change a quote, decide a dispute or make an enforcement decision.

## Consent and operations

The `AI_ASSISTANCE` consent purpose is appended to the account consent ledger after an explicit request. It can be withdrawn using the existing privacy consent endpoint. Withdrawing consent prevents future requests when enforced by the client; the service endpoint still requires the explicit consent flag on every call. An implementation should check the latest consent record on every request before forwarding data. (The initial web control is per-request; account-level revocation is in the privacy ledger.)

The current rate limiter is process-local, 10 calls per user per 10 minutes. Before multiple production API instances, move rate limiting to Redis and add cost budgets, provider monitoring, usage alerts, evaluation and abuse detection. The current adapter logs only task/model/length metadata; it does not log prompt or response content.

## Capability limits

The adapter is disabled until a server-side key is configured. The project does not ship a key or return a canned substitute. Translation quality, supported language coverage and safety evaluation are not yet certified. The web/PWA has initial starter packs for English, Telugu, Hindi, Tamil, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi and Urdu across primary journeys; other pages and dynamic content may remain in English. Visual AI, image/video diagnosis, smart ETA, worker scoring, autonomous decisions and AI-driven moderation remain separate blocked projects.

## Current API

`POST /api/ai/assist` requires a signed-in session, `X-USEME-Client: web`, and body field `aiProcessingConsent: true`. Supported fields are `task`, `text` and for `TRANSLATE`, `targetLanguage`. Text is limited to 6,000 characters. Responses always include `requiresHumanReview: true`.


## PostgreSQL migration backend

The intermediate PostgreSQL API also exposes authenticated `GET /api/ai/capabilities` and `POST /api/ai/assist`. The latter requires `aiProcessingConsent: true` on every request. It applies a Redis-backed quota of 10 requests per account per 10 minutes, appends an `AI_ASSISTANCE` consent event, uses the validated server-side `AI_PROVIDER_API_KEY` / `AI_MODEL` configuration, enforces the exact HTTPS host allowlist, rejects redirects and applies the bounded request timeout.

The PostgreSQL API writes only task/model/language/response identifier/output-length metadata to its audit log. It does not write the submitted text or generated completion to USEME storage. Provider requests set `store: false`; provider-side abuse monitoring and contractual retention policies must still be reviewed. When the key or model is absent, capabilities report `UNCONFIGURED` and the endpoint returns 503 without a network request or substitute response. CI verifies this credential-free fail-closed behavior; it does not verify an actual external provider account or model.

The current root SQLite development runtime remains a separate compatibility entry point and uses its in-process rate limiter. Do not infer that the PostgreSQL implementation has replaced that root runtime until all existing API domains and clients have been migrated and regression-tested.
