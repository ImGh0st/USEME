import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  cookieSecure: boolean;
  sessionDays: number;
  corsOrigins: string[];
  trustProxy: boolean;
  requirePolicyAcceptance: boolean;
  aiProviderApiKey: string;
  aiModel: string;
  aiEndpoint: string;
  aiAllowedEndpointHosts: string[];
  aiTimeoutMs: number;
  sensitiveDataKey: string;
  privateAttachmentDir: string;
  callBridgeProvider: string;
  callBridgeAdapterUrl: string;
  callBridgeSecret: string;
  callSessionMinutes: number;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new InternalServerErrorException(`Missing required environment setting: ${name}`);
  return value;
}


function normalizeAiAllowedHosts(value: string | undefined): string[] {
  const entries = String(value ?? 'api.openai.com').split(',');
  const hosts = [...new Set(entries.map((item) => item.trim().toLowerCase()).filter(Boolean))];
  const validHost = (host: string): boolean => {
    const labels = host.split('.');
    return host.length <= 253
      && host !== 'localhost'
      && !host.endsWith('.localhost')
      && !host.endsWith('.local')
      && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
      && labels.every((label) => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
  };
  if (hosts.length === 0 || hosts.some((host) => !validHost(host))) {
    throw new InternalServerErrorException('AI_ALLOWED_ENDPOINT_HOSTS must contain exact public hostnames; wildcards and local/IP hosts are not allowed.');
  }
  return hosts;
}

function validateAiEndpoint(value: string, allowedHosts: string[]): string {
  let endpoint: URL;
  try {
    endpoint = new URL(value);
  } catch {
    throw new InternalServerErrorException('AI_ENDPOINT must be a valid HTTPS URL.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new InternalServerErrorException('AI_ENDPOINT must use HTTPS and must not contain credentials, query parameters or a fragment.');
  }
  if (!allowedHosts.includes(endpoint.hostname.toLowerCase())) {
    throw new InternalServerErrorException('AI_ENDPOINT host is not in AI_ALLOWED_ENDPOINT_HOSTS. Add the exact provider hostname explicitly.');
  }
  return endpoint.toString();
}

function parseBoolean(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new InternalServerErrorException(`${name} must be true or false.`);
}

export function loadAppConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const port = Number(process.env.PORT ?? 4200);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new InternalServerErrorException('PORT must be a valid TCP port.');
  }

  const databaseUrl = required('DATABASE_URL');
  let parsedDatabase: URL;
  try {
    parsedDatabase = new URL(databaseUrl);
  } catch {
    throw new InternalServerErrorException('DATABASE_URL must be a PostgreSQL connection URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsedDatabase.protocol)) {
    throw new InternalServerErrorException('The production API requires PostgreSQL; SQLite is not supported.');
  }

  const redisUrl = required('REDIS_URL');
  let parsedRedis: URL;
  try {
    parsedRedis = new URL(redisUrl);
  } catch {
    throw new InternalServerErrorException('REDIS_URL must be a valid Redis connection URL.');
  }
  if (!['redis:', 'rediss:'].includes(parsedRedis.protocol)) {
    throw new InternalServerErrorException('REDIS_URL must use redis:// or rediss://.');
  }

  const cookieSecure = parseBoolean('COOKIE_SECURE', nodeEnv === 'production');
  if (nodeEnv === 'production' && !cookieSecure) {
    throw new InternalServerErrorException('COOKIE_SECURE=true is required in production.');
  }
  const originsRaw = process.env.CORS_ORIGINS?.trim() ?? '';
  const configuredOrigins = originsRaw ? originsRaw.split(',').map((value) => value.trim()).filter(Boolean) : [];
  if (nodeEnv === 'production' && configuredOrigins.length === 0) {
    throw new InternalServerErrorException('CORS_ORIGINS must list the deployed HTTPS web origins in production.');
  }
  const corsOrigins = configuredOrigins.map((origin) => {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new InternalServerErrorException('Every CORS_ORIGINS entry must be a valid web origin.');
    }
    if (
      !['https:', 'http:'].includes(parsed.protocol) ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      throw new InternalServerErrorException('CORS_ORIGINS entries must be origins only, without credentials, paths, queries or fragments.');
    }
    if (nodeEnv === 'production' && parsed.protocol !== 'https:') {
      throw new InternalServerErrorException('Every production CORS origin must use HTTPS.');
    }
    return parsed.origin;
  });
  const uniqueCorsOrigins = [...new Set(corsOrigins)];

  const sessionDays = Number(process.env.SESSION_DAYS ?? 30);
  if (!Number.isInteger(sessionDays) || sessionDays < 1 || sessionDays > 90) {
    throw new InternalServerErrorException('SESSION_DAYS must be an integer from 1 through 90.');
  }

  const aiProviderApiKey = process.env.AI_PROVIDER_API_KEY?.trim() ?? '';
  const aiModel = process.env.AI_MODEL?.trim() ?? '';
  if (aiProviderApiKey && !aiModel) {
    throw new InternalServerErrorException('AI_MODEL must be explicitly configured with a provider-supported model when AI_PROVIDER_API_KEY is set.');
  }
  const aiAllowedEndpointHosts = normalizeAiAllowedHosts(process.env.AI_ALLOWED_ENDPOINT_HOSTS);
  const aiEndpoint = validateAiEndpoint(
    process.env.AI_ENDPOINT?.trim() || 'https://api.openai.com/v1/responses',
    aiAllowedEndpointHosts
  );
  const aiTimeoutMs = Number(process.env.AI_REQUEST_TIMEOUT_MS ?? 20000);
  if (!Number.isInteger(aiTimeoutMs) || aiTimeoutMs < 1000 || aiTimeoutMs > 60000) {
    throw new InternalServerErrorException('AI_REQUEST_TIMEOUT_MS must be an integer from 1000 through 60000.');
  }

  const callBridgeProvider = (process.env.CALL_BRIDGE_PROVIDER?.trim() ?? '').toLowerCase();
  const callBridgeAdapterUrlRaw = process.env.CALL_BRIDGE_ADAPTER_URL?.trim() ?? '';
  const callBridgeSecret = process.env.CALL_BRIDGE_SECRET?.trim() ?? '';
  const callSessionMinutes = Number(process.env.CALL_SESSION_MINUTES ?? 20);
  if (!Number.isInteger(callSessionMinutes) || callSessionMinutes < 5 || callSessionMinutes > 30) {
    throw new InternalServerErrorException('CALL_SESSION_MINUTES must be an integer from 5 through 30.');
  }
  if (Boolean(callBridgeAdapterUrlRaw) !== Boolean(callBridgeSecret)) {
    throw new InternalServerErrorException('CALL_BRIDGE_ADAPTER_URL and CALL_BRIDGE_SECRET must be configured together.');
  }
  if (callBridgeAdapterUrlRaw) {
    if (!/^[a-z0-9_-]{2,40}$/.test(callBridgeProvider)) {
      throw new InternalServerErrorException('CALL_BRIDGE_PROVIDER must be a simple provider identifier when a call bridge is configured.');
    }
    let callBridgeUrl: URL;
    try { callBridgeUrl = new URL(callBridgeAdapterUrlRaw); }
    catch { throw new InternalServerErrorException('CALL_BRIDGE_ADAPTER_URL must be a valid public HTTPS URL.'); }
    const host = callBridgeUrl.hostname.toLowerCase();
    if (callBridgeUrl.protocol !== 'https:' || callBridgeUrl.username || callBridgeUrl.password || callBridgeUrl.search || callBridgeUrl.hash
      || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
      || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      throw new InternalServerErrorException('CALL_BRIDGE_ADAPTER_URL must be HTTPS on a public hostname without credentials, query parameters or a fragment.');
    }
    if (Buffer.byteLength(callBridgeSecret, 'utf8') < 32) {
      throw new InternalServerErrorException('CALL_BRIDGE_SECRET must be at least 32 bytes.');
    }
  }
  const sensitiveDataKey = process.env.SENSITIVE_DATA_KEY?.trim() ?? '';
  const configuredAttachmentDir = process.env.PRIVATE_ATTACHMENT_DIR?.trim() ?? '';
  const privateAttachmentDir = configuredAttachmentDir || (nodeEnv === 'production' ? '' : join(tmpdir(), 'useme-private-attachments'));
  if (!privateAttachmentDir || !isAbsolute(privateAttachmentDir)) {
    throw new InternalServerErrorException('PRIVATE_ATTACHMENT_DIR must be an absolute persistent storage path in production.');
  }
  if (nodeEnv === 'production') {
    if (Buffer.byteLength(sensitiveDataKey, 'utf8') < 32) {
      throw new InternalServerErrorException('SENSITIVE_DATA_KEY must be at least 32 bytes in production.');
    }
    if (/(?:change[_\\s-]?me|replace[_\\s-]?me|placeholder|development[_\\s-]?only|your[_\\s-]?secret)/i.test(sensitiveDataKey)) {
      throw new InternalServerErrorException('SENSITIVE_DATA_KEY must be a randomly generated secret, not an example or placeholder.');
    }
  }

  return {
    nodeEnv,
    port,
    databaseUrl,
    redisUrl,
    cookieSecure,
    sessionDays,
    corsOrigins: uniqueCorsOrigins,
    trustProxy: parseBoolean('TRUST_PROXY', false),
    requirePolicyAcceptance: parseBoolean('REQUIRE_POLICY_ACCEPTANCE', nodeEnv === 'production'),
    aiProviderApiKey,
    aiModel,
    aiEndpoint,
    aiAllowedEndpointHosts,
    aiTimeoutMs,
    sensitiveDataKey,
    privateAttachmentDir: resolve(privateAttachmentDir),
    callBridgeProvider: callBridgeAdapterUrlRaw ? callBridgeProvider : 'UNCONFIGURED',
    callBridgeAdapterUrl: callBridgeAdapterUrlRaw.replace(/\/$/, ''),
    callBridgeSecret,
    callSessionMinutes
  };
}

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException('Enter a valid email address.');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('Enter a valid email address.');
  }
  return email;
}
