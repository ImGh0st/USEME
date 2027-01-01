# USEME native application (Expo)

This folder now contains a connected React Native / Expo client for the first customer and independent-worker journeys. It uses the existing USEME API; it does not create a separate account system or bypass the API's role checks.

## Included in this slice

- Email/password login and account registration against the native API endpoints.
- Short-lived access tokens held in memory and rotated refresh tokens stored with Expo SecureStore.
- Customer service discovery, service request creation and booking activity.
- Additive worker capability on the same user identity, service selection, matching opportunities and itemized quotation submission.
- API-backed role switching and local sign-out.
- Pull-to-refresh and clear API error handling.

The Expo SDK and its native packages must stay on a compatible version set. The checked-in manifest targets Expo SDK 58 / React Native 0.88 / React 19.3.0. CI validates dependencies, TypeScript and Android/iOS JavaScript bundle export. A successful bundle export is not a signed app binary or a device/store approval.

## Setup

Use Node.js 22.13 or newer:

```sh
cd apps/mobile
npm install
npx expo install --check
npx tsc --noEmit
```

Set the API origin before starting Metro:

```sh
# macOS / Linux
EXPO_PUBLIC_API_BASE_URL=https://api.your-domain.example npm start

# Windows PowerShell
$env:EXPO_PUBLIC_API_BASE_URL="https://api.your-domain.example"
npm start
```

For a physical Android/iOS device, use an API URL reachable from that device. Do not use `localhost` unless the API server runs on the same device. Non-development deployments must use HTTPS.

## Production API origin

A production EAS build (`EAS_BUILD_PROFILE=production`) requires `EXPO_PUBLIC_API_BASE_URL` to be an absolute HTTPS API origin on a non-local, non-placeholder DNS hostname. App configuration fails the build when it is missing or invalid; local development retains the `http://localhost:4100` default. Set the variable in the production EAS environment, never in a committed file. CI exercises both rejected and accepted configurations.

## Build/export

```sh
npx expo export --platform android --output-dir dist-android
npx expo export --platform ios --output-dir dist-ios
```

These commands produce JavaScript/assets for native platforms. Production binaries still require a configured native build service or native build environment, application signing, real-device verification, privacy disclosures, store assets and store review.

## Authentication contract

- `POST /api/auth/native/register`
- `POST /api/auth/native/login`
- `POST /api/auth/native/refresh`
- `POST /api/auth/native/logout`

The API stores only SHA-256 hashes of random bearer tokens. Access tokens expire after 15 minutes. Refresh tokens rotate once and expire at the end of their 30-day device family. Reuse of a previously rotated token revokes the active family. The client serializes refresh calls to avoid racing its own one-time token rotation.

The refresh token is stored with platform-backed SecureStore (Android Keystore / iOS Keychain through the platform APIs); access tokens remain in memory. This is a foundational session implementation, not a substitute for an independent mobile security review, MFA, account recovery, device-management UI or a penetration test.

## Current limitations

- The native UI is currently English; API language preferences and currency formatting foundations are not a claim that every mobile screen has been localized. Translation packs and native-speaker QA are required.
- Worker quotation entry currently accepts INR. Multi-currency quotes, tax rules and payment execution must be implemented before global money flows are enabled.
- Business operations, administrator operations, messaging, live maps/GPS, media scanning, push notifications, in-app calls and offline sync are not part of this native slice.
- Test API URL and production credentials must be configured externally. No fake SMS, maps, payment or identity provider is included.
