import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from '@nestjs/common';
import { randomBytes, createHash, timingSafeEqual, scrypt as scryptCallback } from 'node:crypto';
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
          include: { roles: true, workerProfile: true, businessMemberships: { include: { business: true } } }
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
          include: { roles: true, workerProfile: true, businessMemberships: { include: { business: true } } }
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
      include: { roles: true, workerProfile: true, businessMemberships: { include: { business: true } } }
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
      include: { roles: true, workerProfile: true, businessMemberships: { include: { business: true } } }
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
