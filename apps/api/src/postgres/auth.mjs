import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { withTransaction, writeAudit, hashSecret, randomSecret, PostgresRuntimeError } from './database.mjs';

const scrypt = promisify(scryptCallback);
const now = () => new Date();
const ACCESS_MS = 15 * 60 * 1000;
const REFRESH_MS = 30 * 24 * 60 * 60 * 1000;

async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = Buffer.from(await scrypt(password, salt, 64)).toString('hex');
  return 'scrypt$' + salt + '$' + derived;
}
async function passwordValid(password, encoded) {
  const [kind, salt, hex] = String(encoded ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/i.test(hex ?? '')) return false;
  const expected = Buffer.from(hex, 'hex');
  const actual = Buffer.from(await scrypt(password, salt, 64));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function validate(input, config) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new PostgresRuntimeError('A JSON object is required.');
  const email = String(input.email ?? '').trim().toLowerCase();
  const displayName = String(input.displayName ?? '').trim();
  const password = String(input.password ?? '');
  const role = String(input.role ?? 'customer').toLowerCase();
  const phone = input.phone == null || input.phone === '' ? null : String(input.phone).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new PostgresRuntimeError('Enter a valid email address.');
  if (displayName.length < 2 || displayName.length > 80) throw new PostgresRuntimeError('Enter a name between 2 and 80 characters.');
  if (password.length < 10 || password.length > 128) throw new PostgresRuntimeError('Password must contain 10–128 characters.');
  if (!['customer','worker','business'].includes(role)) throw new PostgresRuntimeError('Choose a supported account type.');
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) throw new PostgresRuntimeError('Enter a phone number in E.164 format.');
  if (role === 'business' && String(input.businessName ?? (displayName + "'s business")).trim().length < 2) throw new PostgresRuntimeError('Enter a business name.');
  if (config.requirePolicyAcceptance && (input.termsAccepted !== true || input.privacyAccepted !== true || input.communityGuidelinesAccepted !== true)) {
    throw new PostgresRuntimeError('Accept the Terms of Use, Privacy Notice and Community Guidelines before creating an account.');
  }
  return { email, displayName, password, role, phone };
}

export function createPostgresAuthService(pool, config) {
  async function getPublicUser(userId, client = pool) {
    const found = await client.query('SELECT id::text AS id,email::text AS email,display_name AS "displayName",status,active_role AS "activeRole",preferred_language AS "preferredLanguage",country_code AS "countryCode",created_at AS "createdAt" FROM users WHERE id=$1', [userId]);
    const user = found.rows[0];
    if (!user) return null;
    const [roles, profile, businesses] = await Promise.all([
      client.query('SELECT role FROM user_roles WHERE user_id=$1 ORDER BY role', [userId]),
      client.query('SELECT headline,bio,experience_years AS "experienceYears",qualification_level AS "qualificationLevel",verification_status AS "verificationStatus",availability FROM worker_profiles WHERE user_id=$1', [userId]),
      client.query('SELECT b.id::text AS id,b.name,b.status,bm.membership_role AS "membershipRole" FROM businesses b JOIN business_memberships bm ON bm.business_id=b.id WHERE bm.user_id=$1 ORDER BY b.created_at', [userId])
    ]);
    user.roles = roles.rows.map((row) => row.role);
    user.workerProfile = profile.rows[0] ?? null;
    if (user.workerProfile) {
      const skills = await client.query('SELECT category_id::text AS "categoryId" FROM worker_skills WHERE worker_user_id=$1 ORDER BY category_id', [userId]);
      user.workerProfile.categoryIds = skills.rows.map((row) => row.categoryId);
    }
    user.businesses = businesses.rows;
    return user;
  }

  async function createNativeSession(client, userId, meta = {}) {
    const accessToken = randomSecret(32);
    const refreshToken = randomSecret(48);
    const sessionId = randomUUID();
    const familyId = randomUUID();
    const createdAt = now();
    const refreshExpiresAt = new Date(createdAt.getTime() + REFRESH_MS);
    const accessExpiresAt = new Date(createdAt.getTime() + ACCESS_MS);
    const userAgent = String(meta.userAgent ?? '').slice(0, 200) || null;
    const ipHash = meta.ip ? hashSecret(meta.ip) : null;
    await client.query('INSERT INTO user_sessions(id,user_id,token_hash,expires_at,device_label,ip_hash,created_at,last_seen_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
      [sessionId,userId,hashSecret(accessToken),accessExpiresAt,userAgent,ipHash,createdAt]);
    await client.query("INSERT INTO native_refresh_tokens(id,user_id,session_id,family_id,token_hash,expires_at,status,created_at) VALUES($1,$2,$3,$4,$5,$6,'ACTIVE',$7)",
      [randomUUID(),userId,sessionId,familyId,hashSecret(refreshToken),refreshExpiresAt,createdAt]);
    return { accessToken,refreshToken,tokenType:'Bearer',accessExpiresAt:accessExpiresAt.toISOString(),refreshExpiresAt:refreshExpiresAt.toISOString() };
  }

  async function createBrowserSession(client, userId, meta = {}) {
    const token = randomSecret(32);
    const createdAt = now();
    const days = Math.min(Math.max(Number(config.sessionDays ?? 30),1),90);
    const expiresAt = new Date(createdAt.getTime() + days * 86400000);
    await client.query('INSERT INTO user_sessions(id,user_id,token_hash,expires_at,device_label,ip_hash,created_at,last_seen_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
      [randomUUID(),userId,hashSecret(token),expiresAt,String(meta.userAgent ?? '').slice(0,200) || null,meta.ip ? hashSecret(meta.ip) : null,createdAt]);
    return token;
  }

  async function createAccount(client, input) {
    const data = validate(input, config);
    const digest = await passwordHash(data.password);
    const cc = /^[A-Za-z]{2}$/.test(String(input.countryCode ?? 'IN')) ? String(input.countryCode ?? 'IN').toUpperCase() : 'IN';
    const language = String(input.language ?? input.preferredLanguage ?? 'en').slice(0,12);
    const result = await client.query('INSERT INTO users(email,phone_e164,display_name,password_hash,active_role,preferred_language,country_code) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text AS id',
      [data.email,data.phone,data.displayName,digest,data.role,language,cc]);
    const userId = result.rows[0].id;
    const roles = data.role === 'customer' ? ['customer'] : ['customer',data.role];
    for (const role of roles) await client.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [userId,role]);
    if (data.role === 'worker') {
      await client.query("INSERT INTO worker_profiles(user_id,headline) VALUES($1,'Independent service professional')", [userId]);
    }
    if (data.role === 'business') {
      const name = String(input.businessName ?? (data.displayName + "'s business")).trim().slice(0,140);
      const business = await client.query('INSERT INTO businesses(name,email,phone_e164,created_by) VALUES($1,$2,$3,$4) RETURNING id::text AS id', [name,data.email,data.phone,userId]);
      await client.query("INSERT INTO business_memberships(business_id,user_id,membership_role) VALUES($1,$2,'OWNER')", [business.rows[0].id,userId]);
    }
    await client.query('INSERT INTO regional_preferences(user_id,country_code) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING', [userId,cc]);
    if (config.requirePolicyAcceptance) {
      for (const purpose of ['TERMS_OF_USE','PRIVACY_NOTICE_ACKNOWLEDGED','COMMUNITY_GUIDELINES']) {
        await client.query('INSERT INTO privacy_consent_events(user_id,purpose_code,granted,notice_version) VALUES($1,$2,true,$3)', [userId,purpose,'2027-01']);
      }
    }
    await writeAudit(client,userId,'ACCOUNT_CREATED','user',userId,{roles});
    return userId;
  }

  async function registerNative(input, meta = {}) {
    return withTransaction(pool, async (client) => {
      const userId = await createAccount(client,input);
      const tokens = await createNativeSession(client,userId,meta);
      return { user:await getPublicUser(userId,client),tokens };
    });
  }
  async function registerBrowser(input, meta = {}) {
    return withTransaction(pool, async (client) => {
      const userId = await createAccount(client,input);
      const token = await createBrowserSession(client,userId,meta);
      return { user:await getPublicUser(userId,client),token };
    });
  }
  async function loginNative(input, meta = {}) {
    const email = String(input?.email ?? '').trim().toLowerCase();
    const password = String(input?.password ?? '');
    if (!email || email.length > 254 || password.length > 128) throw new PostgresRuntimeError('Email or password is incorrect.',401);
    const found = await pool.query('SELECT id::text AS id,password_hash,status FROM users WHERE email=$1', [email]);
    const user = found.rows[0];
    if (!user || user.status !== 'ACTIVE' || !(await passwordValid(password,user.password_hash))) throw new PostgresRuntimeError('Email or password is incorrect.',401);
    return withTransaction(pool, async (client) => {
      const tokens = await createNativeSession(client,user.id,meta);
      return { user:await getPublicUser(user.id,client),tokens };
    });
  }
  async function loginBrowser(input, meta = {}) {
    const email = String(input?.email ?? '').trim().toLowerCase();
    const password = String(input?.password ?? '');
    if (!email || email.length > 254 || password.length > 128) throw new PostgresRuntimeError('Email or password is incorrect.',401);
    const found = await pool.query('SELECT id::text AS id,password_hash,status FROM users WHERE email=$1', [email]);
    const user = found.rows[0];
    if (!user || user.status !== 'ACTIVE' || !(await passwordValid(password,user.password_hash))) throw new PostgresRuntimeError('Email or password is incorrect.',401);
    return withTransaction(pool, async (client) => {
      const token = await createBrowserSession(client,user.id,meta);
      return { user:await getPublicUser(user.id,client),token };
    });
  }
  async function authenticate(token) {
    if (!token || typeof token !== 'string' || token.length > 256) return null;
    const found = await pool.query('SELECT s.id::text AS "sessionId",s.user_id::text AS "userId",u.active_role AS "activeRole",u.status AS "userStatus" FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()', [hashSecret(token)]);
    const session = found.rows[0];
    if (!session || session.userStatus !== 'ACTIVE') return null;
    await pool.query('UPDATE user_sessions SET last_seen_at=now() WHERE id=$1', [session.sessionId]);
    return { userId:session.userId,activeRole:session.activeRole,sessionId:session.sessionId };
  }
  async function refreshNative(rawRefreshToken) {
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length < 32 || rawRefreshToken.length > 128) return null;
    return withTransaction(pool, async (client) => {
      const found = await client.query('SELECT rt.id::text AS id,rt.user_id::text AS "userId",rt.session_id::text AS "sessionId",rt.family_id::text AS "familyId",rt.expires_at AS "expiresAt",rt.status,u.status AS "userStatus" FROM native_refresh_tokens rt JOIN users u ON u.id=rt.user_id WHERE rt.token_hash=$1 FOR UPDATE OF rt,u', [hashSecret(rawRefreshToken)]);
      const row = found.rows[0];
      if (!row) return null;
      if (row.userStatus !== 'ACTIVE' || new Date(row.expiresAt).getTime() <= Date.now()) {
        await client.query("UPDATE native_refresh_tokens SET status='REVOKED' WHERE family_id=$1 AND status='ACTIVE'", [row.familyId]);
        await client.query('UPDATE user_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [row.sessionId]);
        return null;
      }
      if (row.status === 'ROTATED') {
        await client.query("UPDATE native_refresh_tokens SET status='REVOKED' WHERE family_id=$1 AND status='ACTIVE'", [row.familyId]);
        await client.query('UPDATE user_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [row.sessionId]);
        await writeAudit(client,row.userId,'NATIVE_REFRESH_REUSE_DETECTED','session',row.sessionId,{familyId:row.familyId});
        return { replayDetected:true };
      }
      if (row.status !== 'ACTIVE') return null;
      const accessToken = randomSecret(32);
      const refreshToken = randomSecret(48);
      const accessExpiresAt = new Date(Math.min(Date.now()+ACCESS_MS,new Date(row.expiresAt).getTime()));
      await client.query("UPDATE native_refresh_tokens SET status='ROTATED',used_at=now() WHERE id=$1 AND status='ACTIVE'", [row.id]);
      await client.query('UPDATE user_sessions SET token_hash=$1,expires_at=$2,last_seen_at=now() WHERE id=$3 AND revoked_at IS NULL', [hashSecret(accessToken),accessExpiresAt,row.sessionId]);
      await client.query("INSERT INTO native_refresh_tokens(id,user_id,session_id,family_id,token_hash,expires_at,status) VALUES($1,$2,$3,$4,$5,$6,'ACTIVE')",
        [randomUUID(),row.userId,row.sessionId,row.familyId,hashSecret(refreshToken),row.expiresAt]);
      return { accessToken,refreshToken,tokenType:'Bearer',accessExpiresAt:accessExpiresAt.toISOString(),refreshExpiresAt:new Date(row.expiresAt).toISOString() };
    });
  }
  async function logout(sessionId) {
    if (!sessionId) return;
    await withTransaction(pool, async (client) => {
      await client.query("UPDATE native_refresh_tokens SET status='REVOKED' WHERE session_id=$1 AND status='ACTIVE'", [sessionId]);
      await client.query('UPDATE user_sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [sessionId]);
    });
  }
  async function switchRole(userId, role) {
    const found = await pool.query('SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2', [userId,role]);
    if (!found.rowCount) throw new PostgresRuntimeError('This account does not have that capability.',403);
    await withTransaction(pool, async (client) => {
      await client.query('UPDATE users SET active_role=$1,updated_at=now() WHERE id=$2', [role,userId]);
      await writeAudit(client,userId,'ACTIVE_ROLE_CHANGED','user',userId,{role});
    });
    return getPublicUser(userId);
  }
  async function addRole(userId, role, input = {}) {
    if (!['worker','business'].includes(role)) throw new PostgresRuntimeError('Choose a supported additional capability.');
    return withTransaction(pool, async (client) => {
      const found = await client.query('SELECT id::text AS id,email::text AS email,phone_e164 FROM users WHERE id=$1 FOR UPDATE', [userId]);
      const user = found.rows[0];
      if (!user) throw new PostgresRuntimeError('Account not found.',404);
      const existing = await client.query('SELECT 1 FROM user_roles WHERE user_id=$1 AND role=$2', [userId,role]);
      if (!existing.rowCount) {
        await client.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [userId,role]);
        if (role === 'worker') {
          await client.query("INSERT INTO worker_profiles(user_id,headline) VALUES($1,'Independent service professional') ON CONFLICT(user_id) DO NOTHING", [userId]);
        } else {
          const name = String(input.businessName ?? '').trim().slice(0,140);
          if (name.length < 2) throw new PostgresRuntimeError('Enter a business name.');
          const business = await client.query('INSERT INTO businesses(name,email,phone_e164,created_by) VALUES($1,$2,$3,$4) RETURNING id::text AS id', [name,user.email,user.phone_e164,userId]);
          await client.query("INSERT INTO business_memberships(business_id,user_id,membership_role) VALUES($1,$2,'OWNER')", [business.rows[0].id,userId]);
        }
      }
      await client.query('UPDATE users SET active_role=$1,updated_at=now() WHERE id=$2', [role,userId]);
      await writeAudit(client,userId,'ACCOUNT_CAPABILITY_ADDED','user',userId,{role});
      return getPublicUser(userId,client);
    });
  }
  return Object.freeze({ getPublicUser,registerNative,registerBrowser,loginNative,loginBrowser,authenticate,refreshNative,logout,switchRole,addRole });
}
