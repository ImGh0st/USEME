export default {
  expo: {
    name: 'USEME',
    slug: 'useme',
    scheme: 'useme',
    version: '0.1.0',
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: { supportsTablet: true, bundleIdentifier: 'app.useme.mobile' },
    android: { package: 'app.useme.mobile', adaptiveIcon: { backgroundColor: '#172238' } },
    plugins: ['expo-secure-store'],
    runtimeVersion: { policy: 'appVersion' },
    extra: { apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:4100' }
  }
};
