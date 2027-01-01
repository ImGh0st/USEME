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

export function loadConfig(overrides = {}) {
  const env = process.env;
  const databaseSetting = env.DATABASE_URL?.trim() || 'file:./data/useme.sqlite';
  let dbPath = null;
  let databaseUrl = null;
  if (overrides.dbPath) {
    dbPath = path.resolve(overrides.dbPath);
  } else if (databaseSetting.startsWith('file:')) {
    const candidate = path.resolve(rootDir, databaseSetting.slice(5));
    dbPath = resolveWritable(candidate) ?? resolveWritable(path.join('/tmp', 'useme', 'useme.sqlite'));
    if (!dbPath) throw new Error('No writable location is available for the SQLite database file.');
  } else if (/^postgres(?:ql)?:\/\//i.test(databaseSetting)) {
    throw new Error('PostgreSQL runtime is not implemented for the current API repository adapter; refusing to silently fall back to SQLite.');
  } else {
    throw new Error('DATABASE_URL must use file:, postgres:// or postgresql://. Refusing to select a fallback database.');
  }
  const config = {
    rootDir,
    dbPath,
    databaseUrl,
    databaseMode: databaseUrl ? 'postgresql' : 'sqlite',
    postgresSslMode: String(env.PGSSL_MODE ?? (env.NODE_ENV === 'production' ? 'verify-full' : 'disable')).toLowerCase(),
    postgresSslCa: env.PGSSL_CA ?? '',
    uploadDir: overrides.uploadDir ?? resolveWritable(path.resolve(rootDir, env.UPLOAD_DIR ?? 'data/private-uploads')) ?? resolveWritable(path.join('/tmp', 'useme', 'private-uploads')),
    sensitiveDataKey: overrides.sensitiveDataKey ?? env.SENSITIVE_DATA_KEY ?? 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION',
    callBridgeAdapterUrl: overrides.callBridgeAdapterUrl ?? env.CALL_BRIDGE_ADAPTER_URL ?? '',
    callBridgeSecret: overrides.callBridgeSecret ?? env.CALL_BRIDGE_SECRET ?? '',
    callBridgeProvider: overrides.callBridgeProvider ?? env.CALL_BRIDGE_PROVIDER ?? 'unconfigured',
    callSessionMinutes: Number(overrides.callSessionMinutes ?? env.CALL_SESSION_MINUTES ?? 20),
    aiProviderApiKey: overrides.aiProviderApiKey ?? env.AI_PROVIDER_API_KEY?.trim() ?? '',
    aiModel: overrides.aiModel ?? env.AI_MODEL?.trim() ?? 'gpt-6-luna',
    aiEndpoint: overrides.aiEndpoint ?? env.AI_ENDPOINT?.trim() ?? 'https://api.openai.com/v1/responses',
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
  if (config.nodeEnv === 'production' && config.cookieSecure !== true) {
    throw new Error('COOKIE_SECURE=true is mandatory when NODE_ENV=production.');
  }
  if (config.nodeEnv === 'production') {
    const requiredPublicLaunch = ['publicBaseUrl', 'legalEntityName', 'legalEntityAddress', 'grievanceOfficerName', 'grievanceEmail', 'privacyEmail', 'copyrightContactEmail', 'safetyContactEmail'];
    const missing = requiredPublicLaunch.filter((key) => !String(config[key] ?? '').trim());
    if (missing.length) throw new Error(`Public launch identity and grievance contacts are required before production: ${missing.join(', ')}.`);
    if (!/^https:\/\//i.test(config.publicBaseUrl)) throw new Error('PUBLIC_BASE_URL must be an HTTPS origin.');
    if (config.legalReviewApproved !== true) throw new Error('LEGAL_REVIEW_APPROVED=true is required only after India counsel has approved the public policies and launch scope.');
    if (![config.grievanceEmail, config.privacyEmail, config.copyrightContactEmail, config.safetyContactEmail].every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error('GRIEVANCE_EMAIL, PRIVACY_EMAIL, COPYRIGHT_CONTACT_EMAIL and SAFETY_CONTACT_EMAIL must be valid email addresses.');
    if (!databaseUrl) throw new Error('Public production is blocked: SQLite is a local development adapter. Configure a PostgreSQL DATABASE_URL before accepting public traffic.');
    if (!['verify-full','require'].includes(config.postgresSslMode)) throw new Error('Production PostgreSQL requires PGSSL_MODE=verify-full (recommended) or an explicitly approved PGSSL_MODE=require.');
    if (config.postgresSslMode === 'require' && env.PRODUCTION_DATABASE_TLS_EXCEPTION !== 'approved') throw new Error('PGSSL_MODE=require needs PRODUCTION_DATABASE_TLS_EXCEPTION=approved. Prefer verify-full certificate validation.');
  }
  return config;
}
