import { BadRequestException, InternalServerErrorException } from '@nestjs/common';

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
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new InternalServerErrorException(`Missing required environment setting: ${name}`);
  return value;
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

  return {
    nodeEnv,
    port,
    databaseUrl,
    redisUrl,
    cookieSecure,
    sessionDays,
    corsOrigins: uniqueCorsOrigins,
    trustProxy: parseBoolean('TRUST_PROXY', false),
    requirePolicyAcceptance: parseBoolean('REQUIRE_POLICY_ACCEPTANCE', nodeEnv === 'production')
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
