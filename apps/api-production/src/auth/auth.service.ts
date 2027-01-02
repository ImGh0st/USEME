import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from '@nestjs/common';
import { randomBytes, randomUUID, createHash, timingSafeEqual, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterDto, LoginDto } from './auth.dto.js';

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE_NAME = 'useme_session';
const NATIVE_ACCESS_TOKEN_TTL_MS = 15 * 60_000;
const NATIVE_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
const NOTICE_VERSION = '2027-01';
function policyAcceptanceRequired(): boolean {
  const configured = process.env.REQUIRE_POLICY_ACCEPTANCE;
  return configured === 'true' || (configured === undefined && process.env.NODE_ENV === 'production');
}

const DUMMY_HASH = 'scrypt$00000000000000000000000000000000$' + '00'.repeat(64);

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

  private async createSession(tx: Prisma.TransactionClient, userId: string, meta: AuthMeta) {
    const now = Date.now();
    const nativeClient = meta.client === 'mobile';
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now + (nativeClient
      ? NATIVE_ACCESS_TOKEN_TTL_MS
      : Number(process.env.SESSION_DAYS ?? 30) * 86_400_000));

    const session = await tx.userSession.create({
      data: {
        userId,
        tokenHash: tokenHash(token),
        expiresAt,
        deviceLabel: String(meta.userAgent ?? '').slice(0, 160) || null,
        ipHash: meta.ip ? addressHash(meta.ip) : undefined
      },
      select: { id: true }
    });

    if (!nativeClient) return { token, expiresAt };

    const refreshToken = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(now + NATIVE_REFRESH_TOKEN_TTL_MS);
    await tx.nativeRefreshToken.create({
      data: {
        userId,
        sessionId: session.id,
        familyId: randomUUID(),
        tokenHash: tokenHash(refreshToken),
        expiresAt: refreshExpiresAt
      }
    });
    return { token, expiresAt, refreshToken, refreshExpiresAt };
  }

  private publicUser(user: {
    id: string; email: string; displayName: string; status: string; activeRole: string;
    preferredLanguage: string; countryCode: string; roles: { role: string }[];
    workerProfile?: {
      headline: string; bio: string; experienceYears: number;
      qualificationLevel: string; verificationStatus: string; availability: string;
      skills?: { categoryId: string }[];
    } | null;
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
        categoryIds: [...new Set((user.workerProfile.skills ?? []).map((skill) => skill.categoryId))]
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
    try {
      const result = await this.prisma.$transaction(async (tx) => {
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

        const session = await this.createSession(tx, created.id, meta);
        const user = await tx.user.findUniqueOrThrow({
          where: { id: created.id },
          include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
        });
        return { user, session };
      }, { isolationLevel: 'Serializable' });

      return {
        user: this.publicUser(result.user),
        ...result.session
      };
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
    const session = await this.prisma.$transaction((tx) => this.createSession(tx, user.id, meta));
    return { user: this.publicUser(user), ...session };
  }

  async refreshNative(rawRefreshToken: string) {
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length < 40 || rawRefreshToken.length > 128) {
      throw new UnauthorizedException('Refresh token is invalid or expired. Sign in again.');
    }

    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      const current = await tx.nativeRefreshToken.findUnique({
        where: { tokenHash: tokenHash(rawRefreshToken) },
        include: {
          session: true,
          user: { include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } } }
        }
      });

      if (!current) return { status: 'INVALID' as const };

      const revokeFamily = async () => {
        await tx.nativeRefreshToken.updateMany({
          where: { familyId: current.familyId, status: 'ACTIVE', revokedAt: null },
          data: { status: 'REVOKED', revokedAt: now }
        });
        await tx.userSession.updateMany({
          where: { id: current.sessionId, userId: current.userId, revokedAt: null },
          data: { revokedAt: now }
        });
      };

      const recordReplay = async (reason: string) => {
        await tx.authSecurityEvent.create({
          data: {
            userId: current.userId,
            sessionId: current.sessionId,
            familyId: current.familyId,
            eventType: 'NATIVE_REFRESH_REUSE_DETECTED',
            metadata: { reason }
          }
        });
      };

      if (current.status === 'ROTATED') {
        await revokeFamily();
        await recordReplay('ROTATED_TOKEN_REUSED');
        return { status: 'REPLAY' as const };
      }

      if (
        current.status !== 'ACTIVE' ||
        current.revokedAt ||
        current.expiresAt.getTime() <= now.getTime() ||
        current.session.revokedAt ||
        current.user.status !== 'ACTIVE'
      ) {
        await revokeFamily();
        return { status: 'INVALID' as const };
      }

      const nextAccessToken = randomBytes(32).toString('base64url');
      const nextRefreshToken = randomBytes(48).toString('base64url');
      const nextAccessExpiresAt = new Date(Math.min(
        now.getTime() + NATIVE_ACCESS_TOKEN_TTL_MS,
        current.expiresAt.getTime()
      ));

      const rotated = await tx.nativeRefreshToken.updateMany({
        where: {
          id: current.id,
          status: 'ACTIVE',
          revokedAt: null,
          expiresAt: { gt: now }
        },
        data: { status: 'ROTATED', usedAt: now }
      });

      if (rotated.count !== 1) {
        await revokeFamily();
        await recordReplay('CONCURRENT_REFRESH_REUSE');
        return { status: 'REPLAY' as const };
      }

      const sessionUpdated = await tx.userSession.updateMany({
        where: { id: current.sessionId, userId: current.userId, revokedAt: null },
        data: {
          tokenHash: tokenHash(nextAccessToken),
          expiresAt: nextAccessExpiresAt,
          lastSeenAt: now
        }
      });
      if (sessionUpdated.count !== 1) {
        await revokeFamily();
        return { status: 'INVALID' as const };
      }

      await tx.nativeRefreshToken.create({
        data: {
          userId: current.userId,
          sessionId: current.sessionId,
          familyId: current.familyId,
          tokenHash: tokenHash(nextRefreshToken),
          expiresAt: current.expiresAt
        }
      });

      return {
        status: 'OK' as const,
        user: current.user,
        token: nextAccessToken,
        expiresAt: nextAccessExpiresAt,
        refreshToken: nextRefreshToken,
        refreshExpiresAt: current.expiresAt
      };
    });

    if (outcome.status !== 'OK') {
      throw new UnauthorizedException('Refresh token is invalid, expired, or has already been used. Sign in again.');
    }
    return {
      user: this.publicUser(outcome.user),
      token: outcome.token,
      expiresAt: outcome.expiresAt,
      refreshToken: outcome.refreshToken,
      refreshExpiresAt: outcome.refreshExpiresAt
    };
  }

  async logout(sessionId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.userSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: now }
      }),
      this.prisma.nativeRefreshToken.updateMany({
        where: { sessionId, status: 'ACTIVE', revokedAt: null },
        data: { status: 'REVOKED', revokedAt: now }
      })
    ]);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true, workerProfile: { include: { skills: { select: { categoryId: true } } } }, businessMemberships: { include: { business: true } } }
    });
    if (!user) throw new UnauthorizedException();
    return this.publicUser(user);
  }

  async addRole(userId: string, role: string, businessName?: string) {
    if (!['worker', 'business'].includes(role)) {
      throw new ForbiddenException('Choose a supported additional account capability.');
    }
    if (role === 'business' && String(businessName ?? '').trim().length < 2) {
      throw new ConflictException('A business name is required to add business capability.');
    }

    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, phoneE164: true, status: true }
      });
      if (!user || user.status !== 'ACTIVE') throw new NotFoundException('Active account not found.');

      const existing = await tx.userRole.findUnique({
        where: { userId_role: { userId, role } }
      });
      if (!existing) {
        await tx.userRole.create({ data: { userId, role } });
        if (role === 'worker') {
          await tx.workerProfile.upsert({
            where: { userId },
            create: { userId, headline: 'Independent service professional' },
            update: {}
          });
        } else {
          const business = await tx.business.create({
            data: {
              name: String(businessName).trim(),
              email: user.email,
              phoneE164: user.phoneE164,
              creator: { connect: { id: userId } },
              memberships: {
                create: {
                  role: 'OWNER',
                  user: { connect: { id: userId } }
                }
              }
            }
          });
          if (!business.id) throw new ConflictException('Business capability could not be created.');
        }
      }

      await tx.user.update({ where: { id: userId }, data: { activeRole: role } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return this.me(userId);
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
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.userSession.updateMany({
        where: { userId, id: { not: currentSessionId }, revokedAt: null },
        data: { revokedAt: now }
      }),
      this.prisma.nativeRefreshToken.updateMany({
        where: { userId, sessionId: { not: currentSessionId }, status: 'ACTIVE', revokedAt: null },
        data: { status: 'REVOKED', revokedAt: now }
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
    const now = new Date();
    const revoked = await this.prisma.$transaction(async (tx) => {
      const session = await tx.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: now }
      });
      await tx.nativeRefreshToken.updateMany({
        where: { sessionId, userId, status: 'ACTIVE', revokedAt: null },
        data: { status: 'REVOKED', revokedAt: now }
      });
      return session;
    });
    if (revoked.count !== 1) throw new NotFoundException('Active session not found.');
    return { success: true };
  }
}
