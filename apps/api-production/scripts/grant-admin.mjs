import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

export async function grantAdminByEmail(pool, emailInput) {
  if (typeof emailInput !== 'string') throw new TypeError('An administrator email address is required.');
  const email = emailInput.trim().toLowerCase();
  if (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
    throw new TypeError('A valid administrator email address is required.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      'SELECT id, status FROM users WHERE lower(email) = $1 FOR UPDATE',
      [email]
    );
    const user = result.rows[0];
    if (!user) throw new Error('No USEME account exists for the specified email.');
    if (user.status !== 'ACTIVE') throw new Error('Only an active account can be granted administrator capability.');

    const inserted = await client.query(
      'INSERT INTO user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id, role) DO NOTHING RETURNING user_id',
      [user.id, 'admin']
    );
    const granted = inserted.rowCount === 1;
    if (granted) {
      await client.query(
        `INSERT INTO universal_audit_events
          (aggregate_type, aggregate_id, actor_id, event_type, event_json)
         VALUES ($1, $2, NULL, $3, $4::jsonb)`,
        ['ADMIN_SECURITY', user.id, 'ADMIN_ROLE_GRANTED', JSON.stringify({ email, mechanism: 'operator_cli' })]
      );
    }
    await client.query('COMMIT');
    return { userId: user.id, email, granted };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const email = process.env.USEME_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const confirmation = process.env.CONFIRM_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  if (!email || confirmation !== email) {
    throw new Error('Set USEME_ADMIN_EMAIL and CONFIRM_ADMIN_EMAIL to the same existing account email to confirm this privileged action.');
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const result = await grantAdminByEmail(pool, email);
    process.stdout.write(result.granted
      ? `Administrator capability granted and audited for ${result.email}.\\n`
      : `Administrator capability was already present for ${result.email}; no duplicate audit event was written.\\n`);
  } finally {
    await pool.end();
  }
}

const direct = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (direct) main().catch((error) => {
  process.stderr.write(`Administrator provisioning failed: ${error.message}\\n`);
  process.exitCode = 1;
});
