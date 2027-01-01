import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from '@nestjs/common';
import { randomBytes, randomUUID, createHash, timingSafeEqual, scrypt as scryptCallback } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { promisify } from 'node:util';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterDto, LoginDto } from './auth.dto.js';

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE_NAME = 'useme_session';
const NOTICE_VERSION = '2027-01';
function policyAcceptanceRequired(): boolean {
  const configured = process.env.REQUIRE_POLICY_ACCEPTANCE;
  return configured === 'true' || (configured === undefined && process.env.NODE_ENV === 'production');
}

const NATIVE_ACCESS_TTL_MS = 15 * 60_000;
const NATIVE_REFRESH_TTL_MS = 30 * 86_400_000;

export interface NativeTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  accessExpiresAt: string;
  refreshExpiresAt: string;
}

type IssuedSession =
  | { kind: 'browser'; token: string; expiresAt: Date }
  | { kind: 'native'; tokens: NativeTokens };

const DUMMY_HASH = 'scrypt$00000000000000000000000000000000

function tokenHash(token: string) {
  return Uint8Array.from(createHash('sha256').update(token).digest());
}

function addressHash(address: string) {
  return Uint8Array.from(createHash('sha256').update(address).digest());
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, salt, expectedHex] = String(encoded).split('$');
  if (algorithm !== 'scrypt' || !/^[0-9a-f]{32}$/i.test(salt ?? '') || !/^[0-9a-f]{128}$/i.test(expectedHex ?? '')) {
    await scrypt(password, '00000000000000000000000000000000', 64);
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = await scrypt(password, salt, 64) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export interface AuthMeta {
  userAgent?: string;
  ip?: string;
  client: 'web' | 'mobile';
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private async issueSession(userId: string, meta: AuthMeta): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
    await this.prisma.userSession.create({
      data: {
        userId,
        tokenHash: tokenHash(token),
        expiresAt,
        deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
        ipHash: meta.ip ? addressHash(meta.ip) : undefined
      }
    });
    return token;
  }

  private async issueNativeSessionInTransaction(tx: Prisma.TransactionClient, userId: string, meta: AuthMeta): Promise<NativeTokens> {
    const createdAt = new Date();
    const accessExpiresAt = new Date(createdAt.getTime() + NATIVE_ACCESS_TTL_MS);
    const refreshExpiresAt = new Date(createdAt.getTime() + NATIVE_REFRESH_TTL_MS);
    const accessToken = randomBytes(32).toString('base64url');
    const refreshToken = randomBytes(48).toString('base64url');
    const sessionId = randomUUID();
    const familyId = randomUUID();
    await tx.userSession.create({
      data: {
        id: sessionId, userId, tokenHash: tokenHash(accessToken), expiresAt: accessExpiresAt,
        createdAt, lastSeenAt: createdAt,
        deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
        ipHash: meta.ip ? addressHash(meta.ip) : undefined
      }
    });
    await tx.nativeRefreshToken.create({
      data: { userId, sessionId, familyId, tokenHash: tokenHash(refreshToken), expiresAt: refreshExpiresAt, status: 'ACTIVE', createdAt }
    });
    return { accessToken, refreshToken, tokenType: 'Bearer', accessExpiresAt: accessExpiresAt.toISOString(), refreshExpiresAt: refreshExpiresAt.toISOString() };
  }
  private publicUser(user: {
    id: string; email: string; displayName: string; status: string; activeRole: string;
    preferredLanguage: string; countryCode: string; roles: { role: string }[];
    workerProfile?: { headline: string; bio: string; experienceYears: number; qualificationLevel: string; verificationStatus: string; availability: string; skills?: { categoryId: string }[] } | null;
    businessMemberships?: { role: string; business: { id: string; name: string; status: string } }[];
  }) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      status: user.status,
      activeRole: user.activeRole,
      preferredLanguage: user.preferredLanguage,
      countryCode: user.countryCode,
      roles: user.roles.map((item) => item.role),
      workerProfile: user.workerProfile ? {
        headline: user.workerProfile.headline,
        bio: user.workerProfile.bio,
        experienceYears: user.workerProfile.experienceYears,
        qualificationLevel: user.workerProfile.qualificationLevel,
        verificationStatus: user.workerProfile.verificationStatus,
        availability: user.workerProfile.availability,
        categoryIds: (user.workerProfile.skills ?? []).map((skill) => skill.categoryId)
      } : null,
      businesses: (user.businessMemberships ?? []).map((item) => ({
        id: item.business.id, name: item.business.name, status: item.business.status, membershipRole: item.role
      }))
    };
  }

  async register(input: RegisterDto, meta: AuthMeta) {
    return this.createAccount(input, meta, false);
  }

  async registerNative(input: RegisterDto, meta: AuthMeta) {
    return this.createAccount(input, meta, true);
  }

  private async createAccount(input: RegisterDto, meta: AuthMeta, native: boolean) {
    const email = input.email.trim().toLowerCase();
    const role = input.role ?? 'customer';
    if (!['customer', 'worker', 'business'].includes(role)) throw new ForbiddenException('Unsupported account capability.');
    if (policyAcceptanceRequired() && (input.termsAccepted !== true || input.privacyAccepted !== true || input.communityGuidelinesAccepted !== true)) {
      throw new ForbiddenException('Accept the Terms of Use, Privacy Notice and Community Guidelines before creating an account.');
    }
    if (role === 'business' && String(input.businessName ?? '').trim().length < 2) {
      throw new ConflictException('A business account requires a business name.');
    }
    const passwordHash = await hashPassword(input.password);
    const roles = role === 'worker' ? ['customer', 'worker'] : role === 'business' ? ['customer', 'business'] : ['customer'];
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email, phoneE164: input.phoneE164, displayName: input.displayName.trim(), passwordHash, activeRole: role,
            roles: { create: roles.map((item) => ({ role: item })) },
            ...(role === 'worker' ? { workerProfile: { create: { headline: 'Independent service professional' } } } : {})
          }
        });
        if (role === 'business') {
          await tx.business.create({
            data: {
              name: input.businessName!.trim(), email, phoneE164: input.phoneE164,
              creator: { connect: { id: created.id } },
              memberships: { create: { role: 'OWNER', user: { connect: { id: created.id } } } }
            }
          });
        }
        if (policyAcceptanceRequired()) {
          await tx.privacyConsentEvent.createMany({
            data: [
              { userId: created.id, purposeCode: 'TERMS_OF_USE', granted: true, noticeVersion: NOTICE_VERSION },
              { userId: created.id, purposeCode: 'PRIVACY_NOTICE_ACKNOWLEDGED', granted: true, noticeVersion: NOTICE_VERSION },
              { userId: created.id, purposeCode: 'COMMUNITY_GUIDELINES', granted: true, noticeVersion: NOTICE_VERSION }
            ]
          });
        }
        let issued: IssuedSession;
        if (native) {
          issued = { kind: 'native', tokens: await this.issueNativeSessionInTransaction(tx, created.id, meta) };
        } else {
          const token = randomBytes(32).toString('base64url');
          const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
          await tx.userSession.create({
            data: {
              userId: created.id, tokenHash: tokenHash(token), expiresAt,
              deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
              ipHash: meta.ip ? addressHash(meta.ip) : undefined
            }
          });
          issued = { kind: 'browser', token, expiresAt };
        }
        const user = await tx.user.findUniqueOrThrow({
          where: { id: created.id },
          include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
        });
        return { user, issued };
      }, { isolationLevel: 'Serializable' });
      if (result.issued.kind === 'native') return { user: this.publicUser(result.user), tokens: result.issued.tokens };
      return { user: this.publicUser(result.user), token: result.issued.token, expiresAt: result.issued.expiresAt };
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('An account with this email or phone number already exists.');
      }
      throw error;
    }
  }

  async login(input: LoginDto, meta: AuthMeta) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    const encoded = user?.passwordHash ?? DUMMY_HASH;
    const verified = await verifyPassword(input.password, encoded);
    if (!user || !verified || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    const token = await this.issueSession(user.id, meta);
    const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
    return { user: this.publicUser(user), token, expiresAt };
  }

  async loginNative(input: LoginDto, meta: AuthMeta) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    const encoded = user?.passwordHash ?? DUMMY_HASH;
    const verified = await verifyPassword(input.password, encoded);
    if (!user || !verified || user.status !== 'ACTIVE') throw new UnauthorizedException('Email or password is incorrect.');
    const tokens = await this.prisma.$transaction(
      (tx) => this.issueNativeSessionInTransaction(tx, user.id, meta),
      { isolationLevel: 'Serializable' }
    );
    return { user: this.publicUser(user), tokens };
  }

  async refreshNative(rawRefreshToken: string): Promise<NativeTokens | null> {
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length < 32 || rawRefreshToken.length > 128) return null;
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{ id: string; userId: string; sessionId: string; familyId: string; expiresAt: Date; status: string; userStatus: string }>>(
        'SELECT rt.id::text AS "id", rt.user_id::text AS "userId", rt.session_id::text AS "sessionId", rt.family_id::text AS "familyId", rt.expires_at AS "expiresAt", rt.status AS "status", u.status AS "userStatus" FROM native_refresh_tokens rt JOIN users u ON u.id=rt.user_id WHERE rt.token_hash=$1 FOR UPDATE OF rt,u',
        tokenHash(rawRefreshToken)
      );
      const row = rows[0];
      if (!row) return { kind: 'invalid' as const };
      const revokeFamily = async () => {
        await tx.nativeRefreshToken.updateMany({ where: { familyId: row.familyId, status: 'ACTIVE' }, data: { status: 'REVOKED' } });
        await tx.userSession.updateMany({ where: { id: row.sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
      };
      if (row.status === 'ROTATED') {
        await revokeFamily();
        await tx.adminAuditLog.create({ data: {
          actorUserId: row.userId, action: 'NATIVE_REFRESH_REUSE_DETECTED', resourceType: 'session',
          resourceId: row.sessionId, metadata: { familyId: row.familyId }
        } });
        return { kind: 'replay' as const };
      }
      if (row.status !== 'ACTIVE' || row.userStatus !== 'ACTIVE' || row.expiresAt.getTime() <= Date.now()) {
        await revokeFamily();
        return { kind: 'invalid' as const };
      }
      const accessToken = randomBytes(32).toString('base64url');
      const refreshToken = randomBytes(48).toString('base64url');
      const now = new Date();
      const accessExpiresAt = new Date(Math.min(now.getTime() + NATIVE_ACCESS_TTL_MS, row.expiresAt.getTime()));
      const rotated = await tx.nativeRefreshToken.updateMany({ where: { id: row.id, status: 'ACTIVE' }, data: { status: 'ROTATED', usedAt: now } });
      if (rotated.count !== 1) { await revokeFamily(); return { kind: 'invalid' as const }; }
      const sessionUpdated = await tx.userSession.updateMany({
        where: { id: row.sessionId, userId: row.userId, revokedAt: null },
        data: { tokenHash: tokenHash(accessToken), expiresAt: accessExpiresAt, lastSeenAt: now }
      });
      if (sessionUpdated.count !== 1) { await revokeFamily(); return { kind: 'invalid' as const }; }
      await tx.nativeRefreshToken.create({
        data: { userId: row.userId, sessionId: row.sessionId, familyId: row.familyId, tokenHash: tokenHash(refreshToken), expiresAt: row.expiresAt }
      });
      return { kind: 'tokens' as const, tokens: { accessToken, refreshToken, tokenType: 'Bearer' as const, accessExpiresAt: accessExpiresAt.toISOString(), refreshExpiresAt: row.expiresAt.toISOString() } };
    }, { isolationLevel: 'Serializable' });
    if (result.kind === 'replay') throw new UnauthorizedException('Native refresh-token reuse detected. Sign in again.');
    return result.kind === 'tokens' ? result.tokens : null;
  }

  async logout(sessionId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.nativeRefreshToken.updateMany({ where: { sessionId, status: 'ACTIVE' }, data: { status: 'REVOKED' } });
      await tx.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now } });
    });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  async switchRole(userId: string, role: string) {
    const allowed = await this.prisma.userRole.findUnique({ where: { userId_role: { userId, role } } });
    if (!allowed) throw new ForbiddenException('This account does not have that capability.');
    await this.prisma.user.update({ where: { id: userId }, data: { activeRole: role } });
    return this.me(userId);
  }
  async addRole(userId: string, role: string, businessName?: string) {
    if (!['worker', 'business'].includes(role)) throw new ForbiddenException('Only worker or business capabilities can be added.');
    try {
      await this.prisma.$transaction(async (tx) => {
        const account = await tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true, phoneE164: true } });
        if (!account) throw new NotFoundException('Account not found.');
        const existing = await tx.userRole.findUnique({ where: { userId_role: { userId, role } } });
        if (!existing) {
          await tx.userRole.create({ data: { userId, role } });
          if (role === 'worker') {
            await tx.workerProfile.create({ data: { userId, headline: 'Independent service professional' } });
          } else {
            const name = String(businessName ?? '').trim().slice(0, 140);
            if (name.length < 2) throw new ConflictException('A business name is required.');
            await tx.business.create({ data: {
              name, email: account.email, phoneE164: account.phoneE164, creator: { connect: { id: userId } },
              memberships: { create: { role: 'OWNER', user: { connect: { id: userId } } } }
            } });
          }
        }
        await tx.user.update({ where: { id: userId }, data: { activeRole: role } });
      }, { isolationLevel: 'Serializable' });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') throw new ConflictException('This account already has that capability.');
      throw error;
    }
    return this.me(userId);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, currentSessionId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect.');
    }
    if (currentPassword === newPassword) throw new ConflictException('Choose a new password different from the current password.');
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.userSession.updateMany({ where: { userId, id: { not: currentSessionId }, revokedAt: null }, data: { revokedAt: now } });
      await tx.nativeRefreshToken.updateMany({ where: { userId, sessionId: { not: currentSessionId }, status: 'ACTIVE' }, data: { status: 'REVOKED' } });
    });
    return { success: true, otherSessionsRevoked: true };
  }

  async listSessions(userId: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null },
      select: {
        id: true, deviceLabel: true, createdAt: true, lastSeenAt: true, expiresAt: true
      },
      orderBy: { createdAt: 'desc' }
    });
    return sessions;
  }

  async revokeSession(userId: string, sessionId: string, currentSessionId: string) {
    if (sessionId === currentSessionId) throw new ConflictException('Use sign out to revoke the current session.');
    const now = new Date();
    const revoked = await this.prisma.$transaction(async (tx) => {
      const sessionResult = await tx.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.nativeRefreshToken.updateMany({ where: { sessionId, userId, status: 'ACTIVE' }, data: { status: 'REVOKED' } });
      return sessionResult;
    });
    if (revoked.count !== 1) throw new NotFoundException('Active session not found.');
    return { success: true };
  }
}
 + '00'.repeat(64);

function tokenHash(token: string) {
  return Uint8Array.from(createHash('sha256').update(token).digest());
}

function addressHash(address: string) {
  return Uint8Array.from(createHash('sha256').update(address).digest());
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, salt, expectedHex] = String(encoded).split('$');
  if (algorithm !== 'scrypt' || !/^[0-9a-f]{32}$/i.test(salt ?? '') || !/^[0-9a-f]{128}$/i.test(expectedHex ?? '')) {
    await scrypt(password, '00000000000000000000000000000000', 64);
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = await scrypt(password, salt, 64) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export interface AuthMeta {
  userAgent?: string;
  ip?: string;
  client: 'web' | 'mobile';
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private async issueSession(userId: string, meta: AuthMeta): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
    await this.prisma.userSession.create({
      data: {
        userId,
        tokenHash: tokenHash(token),
        expiresAt,
        deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
        ipHash: meta.ip ? addressHash(meta.ip) : undefined
      }
    });
    return token;
  }

  private publicUser(user: {
    id: string; email: string; displayName: string; status: string; activeRole: string;
    preferredLanguage: string; countryCode: string; roles: { role: string }[];
    workerProfile?: { headline: string; qualificationLevel: string; verificationStatus: string; availability: string } | null;
    businessMemberships?: { role: string; business: { id: string; name: string; status: string } }[];
  }) {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      status: user.status,
      activeRole: user.activeRole,
      preferredLanguage: user.preferredLanguage,
      countryCode: user.countryCode,
      roles: user.roles.map((item) => item.role),
      workerProfile: user.workerProfile ? {
        headline: user.workerProfile.headline,
        qualificationLevel: user.workerProfile.qualificationLevel,
        verificationStatus: user.workerProfile.verificationStatus,
        availability: user.workerProfile.availability
      } : null,
      businesses: (user.businessMemberships ?? []).map((item) => ({
        id: item.business.id, name: item.business.name, status: item.business.status, membershipRole: item.role
      }))
    };
  }

  async register(input: RegisterDto, meta: AuthMeta) {
    const email = input.email.trim().toLowerCase();
    const role = input.role ?? 'customer';
    if (!['customer', 'worker', 'business'].includes(role)) throw new ForbiddenException('Unsupported account capability.');
    if (policyAcceptanceRequired() &&
        (input.termsAccepted !== true || input.privacyAccepted !== true || input.communityGuidelinesAccepted !== true)) {
      throw new ForbiddenException('Accept the Terms of Use, Privacy Notice and Community Guidelines before creating an account.');
    }
    if (role === 'business' && String(input.businessName ?? '').trim().length < 2) {
      throw new ConflictException('A business account requires a business name.');
    }

    const passwordHash = await hashPassword(input.password);
    const roles = role === 'worker' ? ['customer', 'worker'] : role === 'business' ? ['customer', 'business'] : ['customer'];
    const rawToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            phoneE164: input.phoneE164,
            displayName: input.displayName.trim(),
            passwordHash,
            activeRole: role,
            roles: { create: roles.map((item) => ({ role: item })) },
            ...(role === 'worker' ? { workerProfile: { create: { headline: 'Independent service professional' } } } : {})
          },
          include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
        });

        if (role === 'business') {
          const business = await tx.business.create({
            data: {
              name: input.businessName!.trim(),
              email,
              phoneE164: input.phoneE164,
              creator: { connect: { id: created.id } },
              memberships: {
                create: {
                  role: 'OWNER',
                  user: { connect: { id: created.id } }
                }
              }
            }
          });
        }

        if (policyAcceptanceRequired()) {
          await tx.privacyConsentEvent.createMany({
            data: [
              { userId: created.id, purposeCode: 'TERMS_OF_USE', granted: true, noticeVersion: NOTICE_VERSION },
              { userId: created.id, purposeCode: 'PRIVACY_NOTICE_ACKNOWLEDGED', granted: true, noticeVersion: NOTICE_VERSION },
              { userId: created.id, purposeCode: 'COMMUNITY_GUIDELINES', granted: true, noticeVersion: NOTICE_VERSION }
            ]
          });
        }

        await tx.userSession.create({
          data: {
            userId: created.id,
            tokenHash: tokenHash(rawToken),
            expiresAt,
            deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
            ipHash: meta.ip ? addressHash(meta.ip) : undefined
          }
        });
        return tx.user.findUniqueOrThrow({
          where: { id: created.id },
          include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
        });
      }, { isolationLevel: 'Serializable' });

      return { user: this.publicUser(user), token: rawToken, expiresAt };
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('An account with this email or phone number already exists.');
      }
      throw error;
    }
  }

  async login(input: LoginDto, meta: AuthMeta) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    const encoded = user?.passwordHash ?? DUMMY_HASH;
    const verified = await verifyPassword(input.password, encoded);
    if (!user || !verified || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    const token = await this.issueSession(user.id, meta);
    const expiresAt = new Date(Date.now() + Number(process.env.SESSION_DAYS ?? 30) * 86_400_000);
    return { user: this.publicUser(user), token, expiresAt };
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  async switchRole(userId: string, role: string) {
    const allowed = await this.prisma.userRole.findUnique({ where: { userId_role: { userId, role } } });
    if (!allowed) throw new ForbiddenException('This account does not have that capability.');
    await this.prisma.user.update({ where: { id: userId }, data: { activeRole: role } });
    return this.me(userId);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, currentSessionId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect.');
    }
    if (currentPassword === newPassword) throw new ConflictException('Choose a new password different from the current password.');
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.userSession.updateMany({
        where: { userId, id: { not: currentSessionId }, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);
    return { success: true, otherSessionsRevoked: true };
  }

  async listSessions(userId: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null },
      select: {
        id: true, deviceLabel: true, createdAt: true, lastSeenAt: true, expiresAt: true
      },
      orderBy: { createdAt: 'desc' }
    });
    return sessions;
  }

  async revokeSession(userId: string, sessionId: string, currentSessionId: string) {
    if (sessionId === currentSessionId) throw new ConflictException('Use sign out to revoke the current session.');
    const revoked = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (revoked.count !== 1) throw new NotFoundException('Active session not found.');
    return { success: true };
  }
}
