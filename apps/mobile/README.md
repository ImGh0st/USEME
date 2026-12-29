# Native mobile client scaffold

The shared API contract and PWA client are implemented in this first slice. This folder is the planned Expo / React Native entry point; a native app has **not** been built, installed on a simulator, or tested on Android/iOS in this environment.

To bootstrap once the npm registry and Expo tooling are available:

```bash
npx create-expo-app@latest . --template blank-typescript
```

Then add the shared API client, auth/session handling, native secure token storage, permission-gated geolocation, push notifications and the design tokens from `docs/ARCHITECTURE.md`. Native clients should use short-lived access tokens with refresh-token rotation stored in Keychain/Android Keystore; do not copy the browser cookie strategy into a native application.
