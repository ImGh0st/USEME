import { createHash, randomBytes } from 'node:crypto';
import { Pool } from 'pg';

export class PostgresRuntimeError extends Error {
  constructor(message, status = 400, code = 'POSTGRES_RUNTIME_ERROR') {
    super(message);
    this.name = 'PostgresRuntimeError';
    this.status = status;
    this.code = code;
  }
}

export function hashSecret(value) {
  return createHash('sha256').update(String(value)).digest();
}

export function randomSecret(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export async function withTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* Preserve the original transaction error. */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function writeAudit(client, actorUserId, action, resourceType, resourceId, metadata = {}) {
  await client.query(
    'INSERT INTO admin_audit_logs (actor_user_id, action, resource_type, resource_id, metadata) VALUES ($1,$2,$3,$4,$5::jsonb)',
    [actorUserId ?? null, action, resourceType, resourceId == null ? null : String(resourceId), JSON.stringify(metadata)]
  );
}

export function createPostgresPool(config, overrides = {}) {
  const sslMode = String(config.postgresSslMode ?? 'disable').toLowerCase();
  let ssl = false;
  if (sslMode === 'verify-full') {
    ssl = { rejectUnauthorized: true };
    if (config.postgresSslCa) ssl.ca = config.postgresSslCa;
  } else if (sslMode === 'require') {
    ssl = { rejectUnauthorized: false };
  } else if (sslMode !== 'disable') {
    throw new Error('PGSSL_MODE must be disable, require or verify-full.');
  }
  const pool = overrides.pool ?? new Pool({
    connectionString: config.databaseUrl,
    application_name: 'useme-api',
    max: Number(config.postgresPoolMax ?? 20),
    min: 0,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 7_000,
    statement_timeout: Number(config.postgresStatementTimeoutMs ?? 15_000),
    query_timeout: Number(config.postgresQueryTimeoutMs ?? 20_000),
    ssl,
    allowExitOnIdle: false
  });
  pool.on('error', (error) => {
    // Avoid logging connection strings or query values.
    process.stderr.write('[useme-postgres] idle pool client error: ' + (error.code ?? 'UNKNOWN') + ' ' + error.message + '\n');
  });
  return pool;
}

export function mapPostgresError(error) {
  if (error instanceof PostgresRuntimeError) return error;
  if (error?.code === '23505') return new PostgresRuntimeError('A record with these details already exists.', 409, error.code);
  if (error?.code === '23503' || error?.code === '23514' || error?.code === '22P02') {
    return new PostgresRuntimeError('One or more supplied values are invalid.', 400, error.code);
  }
  if (error?.code === '40001' || error?.code === '40P01') {
    return new PostgresRuntimeError('The request conflicted with another update. Please retry.', 409, error.code);
  }
  return error;
}
