import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessSync, constants as fsConstants, mkdirSync } from 'node:fs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// Deployed Services (e.g. Prisma Compute) run from a read-only folder and can only write to /tmp.
// Keep the configured location when it is writable and fall back to /tmp otherwise.
function resolveWritable(filePath) {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    accessSync(path.dirname(filePath), fsConstants.W_OK);
    return filePath;
  } catch {
    return null;
  }
}

function boundedInteger(value, label, min, max) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(label + ' must be an integer between ' + min + ' and ' + max + '.');
  }
  return parsed;
}

function normalizeAiAllowedHosts(value) {
  const entries = Array.isArray(value) ? value : String(value ?? 'api.openai.com').split(',');
  const hosts = [...new Set(entries.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
  const validHost = (host) => {
    const labels = host.split('.');
    return host.length <= 253
      && host !== 'localhost'
      && !host.endsWith('.localhost')
      && !host.endsWith('.local')
      && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
      && labels.every((label) => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
  };
  if (!hosts.length || hosts.some((host) => !validHost(host))) {
    throw new Error('AI_ALLOWED_ENDPOINT_HOSTS must contain exact public hostnames; wildcards and local/IP hosts are not allowed.');
  }
  return hosts;
}

function validateAiEndpoint(value, allowedHosts) {
  let endpoint;
  try { endpoint = new URL(String(value)); }
  catch { throw new Error('AI_ENDPOINT must be a valid HTTPS URL.'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('AI_ENDPOINT must use HTTPS and must not contain credentials, query parameters or a fragment.');
  }
  if (!allowedHosts.includes(endpoint.hostname.toLowerCase())) {
    throw new Error('AI_ENDPOINT host is not in AI_ALLOWED_ENDPOINT_HOSTS. Add the exact provider hostname explicitly.');
  }
  return endpoint.toString();
}

export function loadConfig(overrides = {}) {
  const env = process.env;
  const databaseSetting = env.DATABASE_URL?.trim() || 'file:./data/useme.sqlite';
  let dbPath;
  if (overrides.dbPath) {
    dbPath = path.resolve(overrides.dbPath);
  } else if (databaseSetting.startsWith('file:')) {
    const candidate = path.resolve(rootDir, databaseSetting.slice(5));
    dbPath = resolveWritable(candidate) ?? resolveWritable(path.join('/tmp', 'useme', 'useme.sqlite'));
    if (!dbPath) throw new Error('No writable location is available for the SQLite database file.');
  } else {
    throw new Error('This build only supports the SQLite development adapter. A non-file DATABASE_URL was supplied, but the PostgreSQL runtime is not implemented; refusing to silently fall back to SQLite.');
  }
  const config = {
    rootDir,
    dbPath,
    uploadDir: overrides.uploadDir ?? resolveWritable(path.resolve(rootDir, env.UPLOAD_DIR ?? 'data/private-uploads')) ?? resolveWritable(path.join('/tmp', 'useme', 'private-uploads')),
    sensitiveDataKey: overrides.sensitiveDataKey ?? env.SENSITIVE_DATA_KEY ?? 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION',
    callBridgeAdapterUrl: overrides.callBridgeAdapterUrl ?? env.CALL_BRIDGE_ADAPTER_URL ?? '',
    callBridgeSecret: overrides.callBridgeSecret ?? env.CALL_BRIDGE_SECRET ?? '',
    callBridgeProvider: overrides.callBridgeProvider ?? env.CALL_BRIDGE_PROVIDER ?? 'unconfigured',
    callSessionMinutes: Number(overrides.callSessionMinutes ?? env.CALL_SESSION_MINUTES ?? 20),
    aiProviderApiKey: overrides.aiProviderApiKey ?? env.AI_PROVIDER_API_KEY?.trim() ?? '',
    aiModel: overrides.aiModel ?? env.AI_MODEL?.trim() ?? '',
    aiEndpoint: overrides.aiEndpoint ?? env.AI_ENDPOINT?.trim() ?? 'https://api.openai.com/v1/responses',
    aiAllowedEndpointHosts: overrides.aiAllowedEndpointHosts ?? env.AI_ALLOWED_ENDPOINT_HOSTS ?? 'api.openai.com',
    aiTimeoutMs: Number(overrides.aiTimeoutMs ?? env.AI_REQUEST_TIMEOUT_MS ?? 20000),
    nodeEnv: env.NODE_ENV ?? 'development',
    port: Number(env.PORT ?? 4100),
    host: env.HOST ?? '0.0.0.0',
    cookieSecure: (env.COOKIE_SECURE ?? (env.NODE_ENV === 'production' ? 'true' : 'false')) === 'true',
    sessionDays: Math.min(Math.max(Number(env.SESSION_DAYS ?? 30), 1), 90),
    bootstrapAdminEmail: env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ?? '',
    bootstrapAdminPassword: env.BOOTSTRAP_ADMIN_PASSWORD ?? '',
    requirePolicyAcceptance: env.REQUIRE_POLICY_ACCEPTANCE === 'true' || (overrides.nodeEnv ?? env.NODE_ENV) === 'production',
    publicBaseUrl: env.PUBLIC_BASE_URL?.trim() ?? '',
    legalEntityName: env.LEGAL_ENTITY_NAME?.trim() ?? '',
    legalEntityAddress: env.LEGAL_ENTITY_ADDRESS?.trim() ?? '',
    grievanceOfficerName: env.GRIEVANCE_OFFICER_NAME?.trim() ?? '',
    grievanceEmail: env.GRIEVANCE_EMAIL?.trim() ?? '',
    privacyEmail: env.PRIVACY_EMAIL?.trim() ?? '',
    copyrightContactEmail: env.COPYRIGHT_CONTACT_EMAIL?.trim() ?? '',
    safetyContactEmail: env.SAFETY_CONTACT_EMAIL?.trim() ?? '',
    legalReviewApproved: env.LEGAL_REVIEW_APPROVED === 'true',
    ...overrides,
  };
  config.port = boundedInteger(config.port, 'PORT', 1, 65535);
  config.sessionDays = boundedInteger(config.sessionDays, 'SESSION_DAYS', 1, 90);
  config.callSessionMinutes = boundedInteger(config.callSessionMinutes, 'CALL_SESSION_MINUTES', 1, 120);
  config.aiTimeoutMs = boundedInteger(config.aiTimeoutMs, 'AI_REQUEST_TIMEOUT_MS', 1000, 60000);
  config.aiProviderApiKey = String(config.aiProviderApiKey ?? '').trim();
  config.aiModel = String(config.aiModel ?? '').trim();
  config.aiAllowedEndpointHosts = normalizeAiAllowedHosts(config.aiAllowedEndpointHosts);
  config.aiEndpoint = validateAiEndpoint(config.aiEndpoint, config.aiAllowedEndpointHosts);
  if (config.aiProviderApiKey && !config.aiModel) {
    throw new Error('AI_MODEL must be explicitly configured with a provider-supported model when AI_PROVIDER_API_KEY is set.');
  }
  if (config.nodeEnv === 'production' && config.cookieSecure !== true) {
    throw new Error('COOKIE_SECURE=true is mandatory when NODE_ENV=production.');
  }
  if (config.nodeEnv === 'production') {
    const requiredPublicLaunch = ['publicBaseUrl', 'legalEntityName', 'legalEntityAddress', 'grievanceOfficerName', 'grievanceEmail', 'privacyEmail', 'copyrightContactEmail', 'safetyContactEmail'];
    const missing = requiredPublicLaunch.filter((key) => !String(config[key] ?? '').trim());
    if (missing.length) throw new Error(`Public launch identity and grievance contacts are required before production: ${missing.join(', ')}.`);
    let publicUrl;
    try { publicUrl = new URL(config.publicBaseUrl); } catch { throw new Error('PUBLIC_BASE_URL must be an HTTPS origin.'); }
    if (publicUrl.protocol !== 'https:' || publicUrl.username || publicUrl.password || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash) {
      throw new Error('PUBLIC_BASE_URL must be an HTTPS origin without credentials, path, query or fragment.');
    }
    const sensitiveKey = String(config.sensitiveDataKey ?? '');
    if (Buffer.byteLength(sensitiveKey, 'utf8') < 32 || /development-only|change-before-production|replace-me|example/i.test(sensitiveKey)) {
      throw new Error('SENSITIVE_DATA_KEY must be a non-placeholder secret of at least 32 UTF-8 bytes from a managed secret store.');
    }
    if (config.legalReviewApproved !== true) throw new Error('LEGAL_REVIEW_APPROVED=true is required only after India counsel has approved the public policies and launch scope.');
    if (![config.grievanceEmail, config.privacyEmail, config.copyrightContactEmail, config.safetyContactEmail].every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error('GRIEVANCE_EMAIL, PRIVACY_EMAIL, COPYRIGHT_CONTACT_EMAIL and SAFETY_CONTACT_EMAIL must be valid email addresses.');
    if (databaseSetting.startsWith('file:')) throw new Error('Public production is blocked: SQLite is a local development adapter. Complete and validate the PostgreSQL runtime before accepting public traffic.');
  }
  return config;
}
