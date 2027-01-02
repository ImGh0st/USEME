import {
  BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, ServiceUnavailableException, UnauthorizedException
} from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { openSensitiveText, sealSensitiveText } from '../security/sensitive-encryption.js';
import { ConfirmPhoneVerificationDto, StartPhoneVerificationDto } from './private-connect.dto.js';

const ACTIVE_BOOKING_STATES = new Set([
  'CONFIRMED','EN_ROUTE','ARRIVED','INSPECTION','AWAITING_APPROVAL','IN_PROGRESS'
]);
const LIVE_CALL_STATES = ['REQUESTED','INITIATED','RINGING','CONNECTED'];
const TRANSITIONS: Record<string, string[]> = {
  REQUESTED: ['INITIATED','FAILED','CANCELLED','EXPIRED'],
  INITIATED: ['RINGING','CONNECTED','FAILED','CANCELLED','EXPIRED'],
  RINGING: ['CONNECTED','FAILED','CANCELLED','EXPIRED'],
  CONNECTED: ['COMPLETED','FAILED','CANCELLED','EXPIRED']
};
const EVENT_STATES = new Set(['RINGING','CONNECTED','COMPLETED','FAILED','CANCELLED','EXPIRED']);

type BridgeConfig = {
  provider: string;
  endpoint: string;
  secret: string;
  sessionMinutes: number;
};

type BridgeResponse = { accepted?: boolean; verified?: boolean; providerReference?: string };

function normalizePhone(value: unknown): string {
  const input = String(value ?? '').trim().replace(/[\s().-]/g, '');
  if (/^[6-9]\d{9}$/.test(input)) return '+91' + input;
  if (/^\+[1-9]\d{7,14}$/.test(input)) return input;
  throw new BadRequestException('Enter a valid international phone number in E.164 format.');
}

function safeReference(value: unknown): string {
  const result = String(value ?? '').trim();
  if (!result || result.length > 200 || /[\r\n]/.test(result)) {
    throw new ServiceUnavailableException('Telephony provider returned an invalid reference.');
  }
  return result;
}

function maskPhone(value: string): string {
  return '••••' + value.slice(-4);
}

function hmac(secret: string, body: Buffer | string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function signatureMatches(secret: string, body: Buffer, supplied: string | undefined): boolean {
  const value = String(supplied ?? '').replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(value)) return false;
  const expected = Buffer.from(hmac(secret, body), 'hex');
  const actual = Buffer.from(value, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function bridgeConfig(): BridgeConfig | null {
  const endpoint = process.env.CALL_BRIDGE_ADAPTER_URL?.trim() ?? '';
  const secret = process.env.CALL_BRIDGE_SECRET?.trim() ?? '';
  if (!endpoint || !secret) return null;
  return {
    provider: (process.env.CALL_BRIDGE_PROVIDER?.trim() || 'UNCONFIGURED').toLowerCase(),
    endpoint: endpoint.replace(/\/$/, ''),
    secret,
    sessionMinutes: Number(process.env.CALL_SESSION_MINUTES ?? 20)
  };
}

export function createCallBridge(config: BridgeConfig, fetchImpl: typeof fetch = globalThis.fetch) {
  async function post(path: string, payload: Record<string, unknown>): Promise<BridgeResponse> {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const timestamp = String(Date.now());
    const signature = hmac(config.secret, Buffer.concat([Buffer.from(timestamp + '.'), body]));
    let response: Response;
    try {
      response = await fetchImpl(config.endpoint + path, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          'content-type': 'application/json',
          'x-useme-timestamp': timestamp,
          'x-useme-signature': 'sha256=' + signature
        },
        body
      });
    } catch {
      throw new ServiceUnavailableException('The configured telephony provider is currently unavailable.');
    }
    if (!response.ok) throw new ServiceUnavailableException('The configured telephony provider did not accept the request.');
    let result: BridgeResponse;
    try { result = await response.json() as BridgeResponse; }
    catch { throw new ServiceUnavailableException('The configured telephony provider returned an invalid response.'); }
    return result;
  }

  return {
    provider: config.provider,
    async startPhoneVerification(phoneE164: string, challengeId: string) {
      const result = await post('/v1/phone-verifications/start', { phoneE164, challengeId });
      if (result.accepted !== true) throw new ServiceUnavailableException('The configured provider did not accept phone verification.');
      return safeReference(result.providerReference);
    },
    async verifyPhone(providerReference: string, code: string) {
      const result = await post('/v1/phone-verifications/verify', { providerReference, code });
      return result.verified === true;
    },
    async startMaskedCall(input: {
      sessionId: string; bookingId: string; fromE164: string; toE164: string; expiresAt: string
    }) {
      const result = await post('/v1/calls/start', input);
      if (result.accepted !== true) throw new ServiceUnavailableException('The configured provider did not accept the masked call request.');
      return safeReference(result.providerReference);
    },
    verifyWebhook(body: Buffer, signature: string | undefined) {
      return signatureMatches(config.secret, body, signature);
    }
  };
}

@Injectable()
export class PrivateConnectService {
  constructor(private readonly prisma: PrismaService) {}

  private keyFingerprint(value: string): string {
    const key = process.env.SENSITIVE_DATA_KEY?.trim() ?? '';
    if (Buffer.byteLength(key, 'utf8') < 24) {
      throw new ServiceUnavailableException('Secure phone-number handling is not configured.');
    }
    return createHmac('sha256', key).update(value, 'utf8').digest('hex');
  }

  private bridge() {
    const config = bridgeConfig();
    if (!config) throw new ServiceUnavailableException('Private Connect is not configured with an approved telephony provider.');
    if (Buffer.byteLength(config.secret, 'utf8') < 32) {
      throw new ServiceUnavailableException('Private Connect provider credentials are not configured securely.');
    }
    return { config, client: createCallBridge(config) };
  }

  async phoneStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phoneVerifiedAt: true, phoneFingerprint: true }
    });
    if (!user) throw new NotFoundException('Account not found.');
    return { verified: Boolean(user.phoneVerifiedAt && user.phoneFingerprint), verifiedAt: user.phoneVerifiedAt };
  }

  async startPhoneVerification(userId: string, input: StartPhoneVerificationDto) {
    const phoneE164 = normalizePhone(input.phone);
    const fingerprint = this.keyFingerprint(phoneE164);
    const { config, client } = this.bridge();
    const now = new Date();
    const [user, currentOwner, recentUser, recentPhone] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, phoneE164: true, phoneFingerprint: true, phoneVerifiedAt: true } }),
      this.prisma.user.findFirst({
        where: { phoneFingerprint: fingerprint, id: { not: userId } }, select: { id: true }
      }),
      this.prisma.phoneVerificationChallenge.count({ where: { userId, createdAt: { gte: new Date(now.getTime() - 60 * 60_000) } } }),
      this.prisma.phoneVerificationChallenge.count({ where: { phoneFingerprint: fingerprint, createdAt: { gte: new Date(now.getTime() - 60 * 60_000) } } })
    ]);
    if (!user) throw new NotFoundException('Account not found.');
    if (currentOwner) throw new ConflictException('This phone number is already verified on another USEME account.');
    if (user.phoneFingerprint === fingerprint && user.phoneVerifiedAt) {
      return { verified: true, phoneHint: maskPhone(phoneE164), message: 'This phone number is already verified.' };
    }
    if (user.phoneE164 && user.phoneE164 !== phoneE164) {
      const owner = await this.prisma.user.findFirst({ where: { phoneE164, id: { not: userId } }, select: { id: true } });
      if (owner) throw new ConflictException('This phone number is already registered on another account.');
    }
    if (recentUser >= 3 || recentPhone >= 3) {
      throw new ConflictException('Phone verification limit reached. Try again later.');
    }

    await this.prisma.phoneVerificationChallenge.updateMany({
      where: { userId, status: 'PENDING' }, data: { status: 'EXPIRED' }
    });
    const challenge = await this.prisma.phoneVerificationChallenge.create({
      data: {
        userId, phoneE164: null,
        phoneEncrypted: Buffer.from(sealSensitiveText(phoneE164), 'utf8'),
        phoneFingerprint: fingerprint,
        provider: config.provider, providerReference: 'PENDING',
        status: 'PENDING', attempts: 0,
        expiresAt: new Date(now.getTime() + 5 * 60_000)
      }
    });

    try {
      const providerReference = await client.startPhoneVerification(phoneE164, challenge.id);
      await this.prisma.phoneVerificationChallenge.update({
        where: { id: challenge.id }, data: { providerReference }
      });
    } catch (error) {
      await this.prisma.phoneVerificationChallenge.updateMany({
        where: { id: challenge.id, status: 'PENDING' }, data: { status: 'FAILED' }
      });
      throw error;
    }
    await this.prisma.universalAuditEvent.create({
      data: {
        aggregateType: 'PHONE_VERIFICATION',
        aggregateId: challenge.id,
        actorId: userId,
        eventType: 'PHONE_VERIFICATION_STARTED',
        eventJson: { provider: config.provider } as Prisma.InputJsonValue
      }
    });
    return {
      challengeId: challenge.id,
      status: 'PENDING',
      expiresAt: challenge.expiresAt,
      phoneHint: maskPhone(phoneE164)
    };
  }

  async confirmPhoneVerification(userId: string, challengeId: string, input: ConfirmPhoneVerificationDto) {
    const challenge = await this.prisma.phoneVerificationChallenge.findFirst({
      where: { id: challengeId, userId, status: 'PENDING' }
    });
    if (!challenge) throw new NotFoundException('Pending phone verification was not found.');
    if (challenge.expiresAt.getTime() <= Date.now()) {
      await this.prisma.phoneVerificationChallenge.updateMany({ where: { id: challengeId, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      throw new ConflictException('Phone verification has expired. Start again.');
    }
    if (!challenge.phoneEncrypted || !challenge.phoneFingerprint) {
      throw new ServiceUnavailableException('Phone verification record is missing its encrypted phone reference.');
    }
    const rawPhone = openSensitiveText(Buffer.from(challenge.phoneEncrypted).toString('utf8'));
    const { client } = this.bridge();
    const bumped = await this.prisma.phoneVerificationChallenge.updateMany({
      where: { id: challengeId, userId, status: 'PENDING', attempts: { lt: 5 }, expiresAt: { gt: new Date() } },
      data: { attempts: { increment: 1 } }
    });
    if (bumped.count !== 1) throw new ConflictException('Maximum verification attempts reached. Start again.');

    const verified = await client.verifyPhone(challenge.providerReference, input.code);
    if (!verified) {
      const updated = await this.prisma.phoneVerificationChallenge.findUnique({ where: { id: challengeId }, select: { attempts: true } });
      if ((updated?.attempts ?? 0) >= 5) {
        await this.prisma.phoneVerificationChallenge.updateMany({ where: { id: challengeId, status: 'PENDING' }, data: { status: 'FAILED' } });
      }
      throw new UnauthorizedException('The phone verification code is incorrect.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const stillPending = await tx.phoneVerificationChallenge.updateMany({
          where: { id: challengeId, userId, status: 'PENDING', expiresAt: { gt: new Date() } },
          data: { status: 'VERIFIED' }
        });
        if (stillPending.count !== 1) throw new ConflictException('Phone verification changed before confirmation.');
        await tx.user.update({
          where: { id: userId },
          data: {
            phoneE164: null,
            phoneEncrypted: Buffer.from(sealSensitiveText(rawPhone), 'utf8'),
            phoneFingerprint: challenge.phoneFingerprint,
            phoneVerifiedAt: new Date()
          }
        });
        await tx.phoneVerificationChallenge.updateMany({
          where: { userId, id: { not: challengeId }, status: 'PENDING' }, data: { status: 'EXPIRED' }
        });
        await tx.universalAuditEvent.create({
          data: {
            aggregateType: 'USER',
            aggregateId: userId,
            actorId: userId,
            eventType: 'PHONE_VERIFIED',
            eventJson: { challengeId } as Prisma.InputJsonValue
          }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('This phone number is already verified on another USEME account.');
      }
      throw error;
    }
    return { verified: true, verifiedAt: new Date(), phoneHint: maskPhone(rawPhone) };
  }

  async startMaskedCall(userId: string, bookingId: string) {
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking || (booking.customerUserId !== userId && booking.workerUserId !== userId)) {
      throw new NotFoundException('Booking not found.');
    }
    if (!booking.workerUserId || !ACTIVE_BOOKING_STATES.has(booking.status)) {
      throw new ConflictException('Private Connect is available only for an assigned active booking.');
    }
    const { config, client } = this.bridge();
    const recipientUserId = booking.customerUserId === userId ? booking.workerUserId : booking.customerUserId;
    const actors = await this.prisma.user.findMany({
      where: { id: { in: [userId, recipientUserId] }, status: 'ACTIVE', phoneVerifiedAt: { not: null }, phoneEncrypted: { not: null } },
      select: { id: true, phoneEncrypted: true, phoneVerifiedAt: true }
    });
    if (actors.length !== 2) {
      throw new ConflictException('Both booking participants must have active accounts and verified phone numbers.');
    }
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    const from = actorById.get(userId)!;
    const to = actorById.get(recipientUserId)!;
    const fromPhone = openSensitiveText(Buffer.from(from.phoneEncrypted!).toString('utf8'));
    const toPhone = openSensitiveText(Buffer.from(to.phoneEncrypted!).toString('utf8'));
    const now = new Date();
    const recentCalls = await this.prisma.bookingCallSession.count({
      where: { initiatorUserId: userId, createdAt: { gte: new Date(now.getTime() - 60 * 60_000) } }
    });
    if (recentCalls >= 8) throw new ConflictException('Private call limit reached. Try again later.');

    const sessionId = randomUUID();
    const expiresAt = new Date(now.getTime() + config.sessionMinutes * 60_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT id FROM bookings WHERE id = $1::uuid FOR UPDATE', bookingId);
      await tx.bookingCallSession.updateMany({
        where: { bookingId, status: { in: LIVE_CALL_STATES }, expiresAt: { lte: now } },
        data: { status: 'EXPIRED', endedAt: now }
      });
      const existing = await tx.bookingCallSession.findFirst({
        where: { bookingId, status: { in: LIVE_CALL_STATES }, expiresAt: { gt: now } }
      });
      if (existing) throw new ConflictException('A private call is already active for this booking.');
      await tx.bookingCallSession.create({
        data: {
          id: sessionId, bookingId, initiatorUserId: userId, recipientUserId,
          provider: config.provider, status: 'REQUESTED', expiresAt
        }
      });
      await tx.bookingCallEvent.create({
        data: { callSessionId: sessionId, actorUserId: userId, eventType: 'CALL_REQUESTED', metadata: { provider: config.provider } }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    try {
      const providerReference = await client.startMaskedCall({
        sessionId, bookingId, fromE164: fromPhone, toE164: toPhone, expiresAt: expiresAt.toISOString()
      });
      await this.prisma.$transaction(async (tx) => {
        await tx.bookingCallSession.update({
          where: { id: sessionId },
          data: { providerReference, status: 'INITIATED' }
        });
        await tx.bookingCallEvent.create({
          data: { callSessionId: sessionId, actorUserId: userId, eventType: 'CALL_INITIATED', metadata: { provider: config.provider } }
        });
      });
      return { sessionId, status: 'INITIATED', expiresAt };
    } catch (error) {
      await this.prisma.bookingCallSession.updateMany({
        where: { id: sessionId, status: 'REQUESTED' }, data: { status: 'FAILED', endedAt: new Date() }
      });
      throw error;
    }
  }

  async handleProviderWebhook(rawBody: Buffer, signature: string | undefined) {
    const { config, client } = this.bridge();
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 64 * 1024) {
      throw new BadRequestException('Provider callback body is invalid.');
    }
    if (!client.verifyWebhook(rawBody, signature)) {
      throw new ForbiddenException('Provider callback signature is invalid.');
    }
    let event: Record<string, unknown>;
    try { event = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>; }
    catch { throw new BadRequestException('Provider callback must contain valid JSON.'); }
    const eventId = String(event.eventId ?? '').trim();
    const providerReference = String(event.providerReference ?? '').trim();
    const status = String(event.status ?? '').trim().toUpperCase();
    const occurredAt = new Date(String(event.occurredAt ?? ''));
    if (!/^[A-Za-z0-9._:-]{8,120}$/.test(eventId) || !providerReference || providerReference.length > 200
      || !EVENT_STATES.has(status) || !Number.isFinite(occurredAt.getTime())
      || Math.abs(Date.now() - occurredAt.getTime()) > 5 * 60_000) {
      throw new BadRequestException('Provider callback fields or timestamp are invalid.');
    }
    if (await this.prisma.bookingCallEvent.findUnique({ where: { providerEventId: eventId } })) {
      return { accepted: true, duplicate: true };
    }
    const session = await this.prisma.bookingCallSession.findFirst({
      where: { provider: config.provider, providerReference }
    });
    if (!session) throw new NotFoundException('Call session not found.');
    if (!TRANSITIONS[session.status]?.includes(status)) {
      if (session.status === status) return { accepted: true, duplicate: true };
      throw new ConflictException('Provider callback is not a valid call-state transition.');
    }
    const terminal = ['COMPLETED','FAILED','CANCELLED','EXPIRED'].includes(status);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.bookingCallSession.update({
          where: { id: session.id },
          data: { status, ...(status === 'CONNECTED' ? { connectedAt: new Date() } : {}), ...(terminal ? { endedAt: new Date() } : {}) }
        });
        await tx.bookingCallEvent.create({
          data: {
            callSessionId: session.id, eventType: 'PROVIDER_' + status,
            providerEventId: eventId, metadata: { status, occurredAt: occurredAt.toISOString() }
          }
        });
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        return { accepted: true, duplicate: true };
      }
      throw error;
    }
    return { accepted: true, duplicate: false };
  }
}
