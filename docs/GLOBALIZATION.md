# USEME globalization foundation

## Scope implemented

- Country/market preference: two-letter ISO 3166-1 region code validated against runtime region names.
- Locale preference: canonical BCP 47 tags validated by ECMA-402.
- Currency preference: three-letter ISO 4217 code validated against the Node runtime currency registry.
- Time-zone preference: IANA identifier validated by `Intl.DateTimeFormat`.
- Language-purpose preferences: display, reading, speaking, translation target, voice assistant, search, notifications and subtitles.
- Currency catalogue: localized display name and symbol plus currency minor-unit precision from runtime ICU data.
- Authenticated, owner-scoped persistence and audit event on updates.
- SQLite development table, PostgreSQL migration 012 and Prisma model.

## API

- `GET /api/global-markets/capabilities`
- `GET /api/global-markets/currencies?locale=en-IN`
- `GET /api/me/preferences`
- `PATCH /api/me/preferences` (session required, same-origin mutation header required)

PATCH is partial. Omitted values are preserved. Invalid fields are rejected with HTTP 400; failed updates do not overwrite the current preference record.

## Important currency rules

A selected currency is a user preference, not permission to re-denominate existing transactions. Service quotations, agreed prices, ledger entries, payment records and refunds must carry their actual ISO currency and use integer minor units or exact decimal arithmetic. No live FX rate, currency conversion, payment capture, refund, or payout is provided by this feature. A future FX integration must supply the provider, rate timestamp, base/quote pair, precision, rounding policy and display disclosure.

## Currency-aware service quotations (current increment)

- New bookings snapshot the customer's validated ISO 4217 currency preference at creation time. Changing the preference later does not re-denominate an existing booking.
- Worker opportunities expose the booking currency. Quotes, line items, agreed booking totals and customer-approved additional work use integer `amountMinor` values with the currency's ECMA-402 minor-unit precision (including zero-decimal and three-decimal currencies).
- Quote currency is checked against the immutable booking currency. The old `amountPaise` API alias is provided only for INR; for non-INR bookings the legacy booking total is null so INR-only code cannot treat foreign minor units as paise.
- This increment does **not** activate FX conversion, cross-currency settlement, processor capture/refunds/payouts, tax computation or foreign-market legal compliance. The payments and other monetization surfaces still require currency-aware end-to-end review before a market is enabled. No live rates are fabricated.

## Language and translation rules

The API accepts valid BCP 47 tags for the language-purpose fields and canonicalizes their casing. The web/PWA ships initial UI starter packs for English, Telugu, Hindi, Tamil, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi and Urdu across the primary navigation, discovery, search, booking and regional-preferences flows. Other pages and dynamic content remain partially or wholly English. Visitors can choose a language before registration; guest preferences are kept in browser storage and are copied to the account after sign-in. Any valid BCP 47 tag may be saved, but an unsupported UI language falls back to English rather than implying a completed translation. Machine translation and voice-assistant providers remain unconfigured by default.

Future translation providers must preserve source text, language direction, provider/model and timestamp, confidence or quality evidence, and a human confirmation path for high-impact content. Safety, financial, legal, identity and employment decisions must not rely on an unreviewed machine translation.

## Runtime compatibility

The currency list is built from `Intl.supportedValuesOf('currency')` where available and formatted with ECMA-402. The project Node engine is 22.13 or later. A future mobile/web split should use the same server-provided preference contract and must not independently invent exchange rates or currency minor-unit rules.


## Optional language assistance

When the server-side AI provider is configured, the authenticated `POST /api/ai/assist` endpoint also supports a `TRANSLATE` task with a BCP 47 target-language tag. Translation is an optional per-request service, not a replacement for reviewed interface translation packs. The user must explicitly consent each time, and generated text always requires human review. USEME does not store the prompt or response. The web/PWA has reviewed starter packs for English, Telugu, Hindi, Tamil, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi and Urdu across primary journeys. Other pages and dynamic content may remain in English; unsupported UI packs fall back to English. The starter language strings are not professionally certified; native-speaker review and accessibility/terminology QA are required before public launch. Machine-translation quality across languages has not yet been validated.
