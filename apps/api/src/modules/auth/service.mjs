import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { withTransaction, recordAudit } from '../../db/database.mjs';

const now = () => new Date().toISOString();
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const hashPassword = (password) => {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
};
const verifyPassword = (password, encoded) => {
  const [algorithm, salt, expectedHex] = String(encoded).split('$');
  if (algorithm !== 'scrypt' || !salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export class AuthError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function createAuthService(db, config) {
  const sessionMs = config.sessionDays * 24 * 60 * 60 * 1000;

  function issueSession(userId, meta = {}) {
    const rawToken = randomBytes(32).toString('base64url');
    const timestamp = now();
    db.prepare(`INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at, user_agent, ip_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      randomUUID(), userId, hashToken(rawToken), new Date(Date.now() + sessionMs).toISOString(), timestamp, timestamp,
      String(meta.userAgent ?? '').slice(0, 300) || null,
      meta.ip ? createHash('sha256').update(meta.ip).digest('hex') : null,
    );
    return rawToken;
  }

  const accessTokenMs = 15 * 60 * 1000;
  const nativeRefreshMs = 30 * 24 * 60 * 60 * 1000;

  function createNativeSession(userId, meta = {}, familyId = randomUUID(), sessionId = randomUUID(), refreshExpiresAt = new Date(Date.now() + nativeRefreshMs).toISOString()) {
    const accessToken = randomBytes(32).toString('base64url');
    const refreshToken = randomBytes(48).toString('base64url');
    const timestamp = now();
    const accessExpiresAt = new Date(Math.min(Date.now() + accessTokenMs, Date.parse(refreshExpiresAt))).toISOString();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at,last_seen_at,user_agent,ip_hash)
        VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at,
          last_seen_at=excluded.last_seen_at, user_agent=excluded.user_agent, ip_hash=excluded.ip_hash`)
        .run(sessionId,userId,hashToken(accessToken),accessExpiresAt,timestamp,timestamp,
          String(meta.userAgent ?? '').slice(0,300) || null,
          meta.ip ? createHash('sha256').update(meta.ip).digest('hex') : null);
      db.prepare(`INSERT INTO native_refresh_tokens
        (id,user_id,session_id,family_id,token_hash,expires_at,status,created_at)
        VALUES(?,?,?,?,?,?,'ACTIVE',?)`)
        .run(randomUUID(),userId,sessionId,familyId,hashToken(refreshToken),refreshExpiresAt,timestamp);
    });
    return {
      accessToken, refreshToken, tokenType: 'Bearer',
      accessExpiresAt, refreshExpiresAt
    };
  }

  function registerNative(input, meta = {}) {
    const created = createAccount(input);
    const legacy = authenticate(created.token);
    if (legacy?.sessionId) logout(legacy.sessionId);
    return { user: created.user, tokens: createNativeSession(created.user.id, meta) };
  }

  function loginNative(input, meta = {}) {
    const loggedIn = login(input, meta);
    const legacy = authenticate(loggedIn.token);
    if (legacy?.sessionId) logout(legacy.sessionId);
    return { user: loggedIn.user, tokens: createNativeSession(loggedIn.user.id, meta) };
  }

  function refreshNative(rawRefreshToken, meta = {}) {
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length < 32 || rawRefreshToken.length > 128) return null;
    const tokenHash = hashToken(rawRefreshToken);
    const initial = db.prepare(`SELECT n.id,n.user_id AS userId,n.session_id AS sessionId,n.family_id AS familyId,
      n.expires_at AS expiresAt,n.status,u.status AS userStatus FROM native_refresh_tokens n JOIN users u ON u.id=n.user_id WHERE n.token_hash=?`).get(tokenHash);
    if (!initial) return null;

    return withTransaction(db, () => {
      const row = db.prepare(`SELECT n.id,n.user_id AS userId,n.session_id AS sessionId,n.family_id AS familyId,
        n.expires_at AS expiresAt,n.status,u.status AS userStatus FROM native_refresh_tokens n JOIN users u ON u.id=n.user_id WHERE n.id=?`).get(initial.id);
      if (!row) return null;
      if (row.userStatus !== 'ACTIVE') {
        db.prepare("UPDATE native_refresh_tokens SET status='REVOKED' WHERE family_id=? AND status='ACTIVE'").run(row.familyId);
        db.prepare('DELETE FROM sessions WHERE id=?').run(row.sessionId);
        return null;
      }
      if (row.status === 'ROTATED') {
        // Refresh-token reuse indicates a copied/stolen token. Revoke the entire device family.
        db.prepare("UPDATE native_refresh_tokens SET status='REVOKED' WHERE family_id=? AND status='ACTIVE'").run(row.familyId);
        db.prepare('DELETE FROM sessions WHERE id=?').run(row.sessionId);
        recordAudit(db,{actorUserId:row.userId,action:'NATIVE_REFRESH_REUSE_DETECTED',resourceType:'session',resourceId:row.sessionId});
        return { replayDetected: true };
      }
      if (row.status !== 'ACTIVE' || Date.parse(row.expiresAt) <= Date.now()) {
        db.prepare("UPDATE native_refresh_tokens SET status='REVOKED' WHERE id=? AND status='ACTIVE'").run(row.id);
        return null;
      }

      const accessToken = randomBytes(32).toString('base64url');
      const refreshToken = randomBytes(48).toString('base64url');
      const timestamp = now();
      const accessExpiresAt = new Date(Math.min(Date.now() + accessTokenMs, Date.parse(row.expiresAt))).toISOString();
      const changed = db.prepare("UPDATE native_refresh_tokens SET status='ROTATED',used_at=? WHERE id=? AND status='ACTIVE'").run(timestamp,row.id);
      if (Number(changed.changes) !== 1) return null;
      db.prepare(`INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at,last_seen_at,user_agent,ip_hash)
        VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,
          last_seen_at=excluded.last_seen_at,user_agent=excluded.user_agent,ip_hash=excluded.ip_hash`)
        .run(row.sessionId,row.userId,hashToken(accessToken),accessExpiresAt,timestamp,timestamp,
          String(meta.userAgent ?? '').slice(0,300) || null,
          meta.ip ? createHash('sha256').update(meta.ip).digest('hex') : null);
      db.prepare(`INSERT INTO native_refresh_tokens
        (id,user_id,session_id,family_id,token_hash,expires_at,status,created_at)
        VALUES(?,?,?,?,?,?,'ACTIVE',?)`)
        .run(randomUUID(),row.userId,row.sessionId,row.familyId,hashToken(refreshToken),row.expiresAt,timestamp);
      return {
        accessToken,refreshToken,tokenType:'Bearer',
        accessExpiresAt,refreshExpiresAt:row.expiresAt
      };
    });
  }

  function createAccount(input) {
    const email = String(input.email ?? '').trim().toLowerCase();
    const displayName = String(input.displayName ?? '').trim();
    const password = String(input.password ?? '');
    const requestedRole = String(input.role ?? 'customer');
    const phone = input.phone ? String(input.phone).trim() : null;
    if (displayName.length < 2 || displayName.length > 80) throw new AuthError('Enter a name between 2 and 80 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AuthError('Enter a valid email address.');
    if (password.length < 10 || password.length > 128) throw new AuthError('Password must contain 10–128 characters.');
    if (!['customer', 'worker', 'business'].includes(requestedRole)) throw new AuthError('Choose a supported account type.');
    if (phone && !/^\+?[0-9 ()-]{7,20}$/.test(phone)) throw new AuthError('Enter a valid phone number.');
    if (config.requirePolicyAcceptance && (input.termsAccepted !== true || input.privacyAccepted !== true || input.communityGuidelinesAccepted !== true)) {
      throw new AuthError('Accept the Terms of Use, Privacy Notice and Community Guidelines before creating an account.');
    }
    if (db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email)) throw new AuthError('An account with this email already exists.', 409);
    if (phone && db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)) throw new AuthError('An account with this phone number already exists.', 409);

    const id = randomUUID();
    const timestamp = now();
    const roles = requestedRole === 'worker' ? ['customer', 'worker']
      : requestedRole === 'business' ? ['customer', 'business'] : ['customer'];
    withTransaction(db, () => {
      db.prepare(`INSERT INTO users (id, email, phone, display_name, password_hash, active_role, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, email, phone, displayName, hashPassword(password), requestedRole === 'customer' ? 'customer' : requestedRole, timestamp, timestamp);
      const insertRole = db.prepare('INSERT INTO user_roles (user_id, role, created_at) VALUES (?, ?, ?)');
      roles.forEach((role) => insertRole.run(id, role, timestamp));
      if (config.requirePolicyAcceptance) {
        const accept = db.prepare('INSERT INTO privacy_consent_events(id,user_id,purpose_code,granted,notice_version,created_at) VALUES(?,?,?,?,?,?)');
        accept.run(randomUUID(), id, 'TERMS_OF_USE', 1, '2026-12-23', timestamp);
        accept.run(randomUUID(), id, 'PRIVACY_NOTICE_ACKNOWLEDGED', 1, '2026-12-23', timestamp);
        accept.run(randomUUID(), id, 'COMMUNITY_GUIDELINES', 1, '2026-12-23', timestamp);
      }
      if (requestedRole === 'worker') {
        db.prepare(`INSERT INTO worker_profiles (user_id, headline, created_at, updated_at) VALUES (?, ?, ?, ?)`)
          .run(id, 'Independent service professional', timestamp, timestamp);
      }
      if (requestedRole === 'business') {
        const businessId = randomUUID();
        const businessName = String(input.businessName ?? `${displayName}'s business`).trim().slice(0, 120);
        if (businessName.length < 2) throw new AuthError('Enter a business name.');
        db.prepare(`INSERT INTO businesses (id, name, email, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(businessId, businessName, email, phone, timestamp, timestamp);
        db.prepare(`INSERT INTO business_memberships (business_id, user_id, membership_role, created_at) VALUES (?, ?, 'OWNER', ?)`)
          .run(businessId, id, timestamp);
      }
      recordAudit(db, { actorUserId: id, action: 'ACCOUNT_CREATED', resourceType: 'user', resourceId: id, metadata: { roles } });
    });
    const user = getPublicUser(id);
    return { user, token: issueSession(id) };
  }

  function getPublicUser(userId) {
    const user = db.prepare(`SELECT id, email, display_name AS displayName, status, active_role AS activeRole,
      preferred_language AS preferredLanguage, created_at AS createdAt FROM users WHERE id = ?`).get(userId);
    if (!user) return null;
    user.roles = db.prepare('SELECT role FROM user_roles WHERE user_id = ? ORDER BY role').all(userId).map((r) => r.role);
    user.workerProfile = db.prepare(`SELECT headline, bio, experience_years AS experienceYears, qualification_level AS qualificationLevel,
      verification_status AS verificationStatus, availability FROM worker_profiles WHERE user_id = ?`).get(userId) ?? null;
    if (user.workerProfile) user.workerProfile.categoryIds = db.prepare('SELECT category_id AS categoryId FROM worker_services WHERE worker_user_id = ?').all(userId).map((item) => item.categoryId);
    user.businesses = db.prepare(`SELECT b.id, b.name, b.status, bm.membership_role AS membershipRole
      FROM businesses b JOIN business_memberships bm ON bm.business_id = b.id WHERE bm.user_id = ?`).all(userId);
    return user;
  }

  function login(input, meta = {}) {
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    if (!email || email.length > 254 || password.length > 128) throw new AuthError('Email or password is incorrect.', 401);
    const user = db.prepare('SELECT id, password_hash, status FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (!user || !verifyPassword(password, user.password_hash) || user.status !== 'ACTIVE') {
      throw new AuthError('Email or password is incorrect.', 401);
    }
    return { user: getPublicUser(user.id), token: issueSession(user.id, meta) };
  }

  function authenticate(token) {
    if (!token) return null;
    const session = db.prepare(`SELECT s.id AS sessionId, s.user_id AS userId, s.expires_at AS expiresAt,
      u.status, u.active_role AS activeRole FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`)
      .get(hashToken(token));
    if (!session || session.status !== 'ACTIVE' || Date.parse(session.expiresAt) <= Date.now()) {
      if (session) db.prepare('DELETE FROM sessions WHERE id = ?').run(session.sessionId);
      return null;
    }
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now(), session.sessionId);
    return { userId: session.userId, activeRole: session.activeRole, sessionId: session.sessionId };
  }

  function switchRole(userId, role) {
    const allowed = db.prepare('SELECT role FROM user_roles WHERE user_id = ? AND role = ?').get(userId, role);
    if (!allowed) throw new AuthError('This account does not have that capability.', 403);
    db.prepare('UPDATE users SET active_role = ?, updated_at = ? WHERE id = ?').run(role, now(), userId);
    recordAudit(db, { actorUserId: userId, action: 'ACTIVE_ROLE_CHANGED', resourceType: 'user', resourceId: userId, metadata: { role } });
    return getPublicUser(userId);
  }

  function addRole(userId, role, input = {}) {
    if (!['worker', 'business'].includes(role)) throw new AuthError('Choose a supported additional capability.');
    const already = db.prepare('SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?').get(userId, role);
    if (already) return getPublicUser(userId);
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare('INSERT INTO user_roles (user_id, role, created_at) VALUES (?, ?, ?)').run(userId, role, timestamp);
      if (role === 'worker') {
        db.prepare(`INSERT INTO worker_profiles (user_id, headline, created_at, updated_at) VALUES (?, 'Independent service professional', ?, ?)`)
          .run(userId, timestamp, timestamp);
      } else {
        const businessName = String(input.businessName ?? '').trim().slice(0, 120);
        if (businessName.length < 2) throw new AuthError('Enter a business name.');
        const user = db.prepare('SELECT email, phone FROM users WHERE id = ?').get(userId);
        const businessId = randomUUID();
        db.prepare(`INSERT INTO businesses (id, name, email, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(businessId, businessName, user.email, user.phone, timestamp, timestamp);
        db.prepare(`INSERT INTO business_memberships (business_id, user_id, membership_role, created_at) VALUES (?, ?, 'OWNER', ?)`)
          .run(businessId, userId, timestamp);
      }
      db.prepare('UPDATE users SET active_role = ?, updated_at = ? WHERE id = ?').run(role, timestamp, userId);
      recordAudit(db, { actorUserId: userId, action: 'ACCOUNT_CAPABILITY_ADDED', resourceType: 'user', resourceId: userId, metadata: { role } });
    });
    return getPublicUser(userId);
  }

  function logout(sessionId) {
    if (sessionId) {
      db.prepare("UPDATE native_refresh_tokens SET status='REVOKED' WHERE session_id=? AND status='ACTIVE'").run(sessionId);
      db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    }
  }

  function bootstrapAdmin() {
    if (!config.bootstrapAdminEmail || !config.bootstrapAdminPassword) return false;
    const email = config.bootstrapAdminEmail;
    const password = config.bootstrapAdminPassword;
    if (password.length < 14) throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be at least 14 characters.');
    const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (existing) {
      const alreadyAdmin = db.prepare("SELECT 1 FROM user_roles WHERE user_id = ? AND role = 'admin'").get(existing.id);
      if (!alreadyAdmin) throw new Error('Refusing to promote an existing non-admin account through bootstrap. Use a controlled admin-grant procedure.');
      return false;
    }
    const id = randomUUID();
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO users (id, email, display_name, password_hash, active_role, created_at, updated_at)
        VALUES (?, ?, 'USEME Administrator', ?, 'admin', ?, ?)`).run(id, email, hashPassword(password), timestamp, timestamp);
      const roleInsert = db.prepare('INSERT INTO user_roles (user_id, role, created_at) VALUES (?, ?, ?)');
      roleInsert.run(id, 'admin', timestamp);
      roleInsert.run(id, 'customer', timestamp);
      recordAudit(db, { actorUserId: id, action: 'BOOTSTRAP_ADMIN_CREATED', resourceType: 'user', resourceId: id });
    });
    return true;
  }

  return { createAccount, login, registerNative, loginNative, refreshNative, authenticate, getPublicUser, switchRole, addRole, logout, issueSession, bootstrapAdmin };
}
