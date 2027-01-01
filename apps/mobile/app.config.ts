const rawApiBaseUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim();
const isReleaseBuild = process.env.EAS_BUILD_PROFILE === 'production'
  || process.env.USEME_MOBILE_RELEASE === 'true';

function resolveApiBaseUrl() {
  if (!rawApiBaseUrl) {
    if (isReleaseBuild) {
      throw new Error('EXPO_PUBLIC_API_BASE_URL must be set to the deployed HTTPS API origin for a production mobile build.');
    }
    return 'http://localhost:4100';
  }
  let parsed;
  try { parsed = new URL(rawApiBaseUrl); }
  catch { throw new Error('EXPO_PUBLIC_API_BASE_URL must be a valid absolute HTTP(S) URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('EXPO_PUBLIC_API_BASE_URL must be an API origin without credentials, path, query or fragment.');
  }
  if (isReleaseBuild) {
    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:'
      || hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname.endsWith('.local')
      || hostname.endsWith('.example')
      || hostname.endsWith('.test')
      || hostname.endsWith('.invalid')
      || /^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(hostname)
      || !hostname.includes('.')) {
      throw new Error('A production mobile build requires a public DNS API hostname over HTTPS, not a local or placeholder address.');
    }
  }
  return parsed.origin;
}

const apiBaseUrl = resolveApiBaseUrl();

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
    extra: { apiBaseUrl }
  }
};
