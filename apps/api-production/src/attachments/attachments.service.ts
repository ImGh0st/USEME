import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  PayloadTooLargeException, ServiceUnavailableException
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const IMAGE_LIMIT = 8 * 1024 * 1024;
const VIDEO_LIMIT = 20 * 1024 * 1024;
const MAX_FILES = 6;
const MAX_IMAGES = 5;
const MAX_VIDEOS = 1;
const MAX_UPLOADS_PER_HOUR = 20;
const MAX_VIDEO_SECONDS = 45;

type MediaKind = 'IMAGE' | 'VIDEO';
type MediaInfo = { mediaType: string; extension: string; kind: MediaKind; limit: number; durationSeconds?: number };
type ByteRange = { start: number; end: number } | { invalid: true } | null;

type AttachmentWithBooking = {
  id: string;
  bookingId: string;
  uploaderUserId: string;
  originalFilename: string;
  storageKey: string;
  mediaType: string;
  mediaKind: string;
  fileSizeBytes: bigint;
  durationSeconds: number | null;
  sha256Hex: string;
  caption: string;
  shareWithProviders: boolean;
  scanStatus: string;
  createdAt: Date;
  booking: { customerUserId: string; workerUserId: string | null };
};

function mp4DurationSeconds(buffer: Buffer): number | null {
  function scanBoxes(start: number, end: number, depth = 0): number | null {
    if (depth > 8) return null;
    let offset = start;
    while (offset + 8 <= end) {
      let size = buffer.readUInt32BE(offset);
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return null;
        const large = buffer.readBigUInt64BE(offset + 8);
        if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
        size = Number(large);
        header = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < header || offset + size > end) return null;
      const payloadStart = offset + header;
      const boxEnd = offset + size;
      if (type === 'mvhd') {
        const version = buffer[payloadStart];
        let timescale: number;
        let duration: number;
        if (version === 0) {
          if (payloadStart + 20 > boxEnd) return null;
          timescale = buffer.readUInt32BE(payloadStart + 12);
          duration = buffer.readUInt32BE(payloadStart + 16);
        } else if (version === 1) {
          if (payloadStart + 32 > boxEnd) return null;
          timescale = buffer.readUInt32BE(payloadStart + 20);
          const largeDuration = buffer.readBigUInt64BE(payloadStart + 24);
          if (largeDuration > BigInt(Number.MAX_SAFE_INTEGER)) return null;
          duration = Number(largeDuration);
        } else {
          return null;
        }
        if (!timescale || !duration) return null;
        return duration / timescale;
      }
      if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'udta'].includes(type)) {
        const nested = scanBoxes(payloadStart, boxEnd, depth + 1);
        if (nested !== null) return nested;
      }
      offset = boxEnd;
    }
    return null;
  }
  return scanBoxes(0, buffer.length);
}

function identifyMedia(buffer: Buffer): MediaInfo | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mediaType: 'image/jpeg', extension: 'jpg', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mediaType: 'image/png', extension: 'png', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mediaType: 'image/webp', extension: 'webp', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 16 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'qt  ', 'MSNV', 'dash'].includes(brand)) {
      const durationSeconds = mp4DurationSeconds(buffer);
      if (durationSeconds === null || !Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > MAX_VIDEO_SECONDS) return null;
      return {
        mediaType: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4',
        extension: brand === 'qt  ' ? 'mov' : 'mp4',
        kind: 'VIDEO',
        limit: VIDEO_LIMIT,
        durationSeconds: Math.ceil(durationSeconds)
      };
    }
  }
  return null;
}

function safeDisplayName(input: string | undefined, extension: string): string {
  const leaf = String(input ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = leaf.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[^A-Za-z0-9._ -]/g, '').trim().slice(0, 90);
  const stem = cleaned.replace(/\.[^.]*$/, '').replace(/[. ]+$/g, '').slice(0, 80);
  return (stem || 'attachment') + '.' + extension;
}

function parseSingleByteRange(header: string | undefined, size: number): ByteRange {
  if (!header) return null;
  const match = header.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return { invalid: true };
  let start: number;
  let end: number;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Number(match[2]);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) return { invalid: true };
  return { start, end: Math.min(end, size - 1) };
}

@Injectable()
export class AttachmentsService {
  constructor(private readonly prisma: PrismaService) {}

  private storageDirectory(): string {
    const configured = process.env.PRIVATE_ATTACHMENT_DIR?.trim()
      || (process.env.NODE_ENV === 'production' ? '' : join(tmpdir(), 'useme-private-attachments'));
    if (!configured || !isAbsolute(configured)) {
      throw new ServiceUnavailableException('Private attachment storage is not configured with an absolute persistent path.');
    }
    return resolve(configured);
  }

  private storagePath(storageKey: string): string {
    if (!/^[0-9a-f-]{36}\.(?:jpg|png|webp|mp4|mov)\.bin$/.test(storageKey)) {
      throw new ServiceUnavailableException('Attachment storage key is invalid.');
    }
    const root = this.storageDirectory();
    const fullPath = resolve(root, storageKey);
    const prefix = root.endsWith(sep) ? root : root + sep;
    if (!fullPath.startsWith(prefix) || dirname(fullPath) !== root) {
      throw new ServiceUnavailableException('Attachment storage path escaped its private root.');
    }
    return fullPath;
  }

  private isVisible(row: AttachmentWithBooking, viewerId: string): boolean {
    if (row.uploaderUserId === viewerId) return true;
    if (row.scanStatus !== 'SCANNED_CLEAN') return false;
    if (row.booking.customerUserId === viewerId) return true;
    return row.booking.workerUserId === viewerId && row.shareWithProviders;
  }

  private format(row: AttachmentWithBooking) {
    return {
      id: row.id,
      bookingId: row.bookingId,
      filename: row.originalFilename,
      mediaType: row.mediaType,
      mediaKind: row.mediaKind,
      fileSizeBytes: row.fileSizeBytes.toString(),
      durationSeconds: row.durationSeconds,
      sha256Hex: row.sha256Hex,
      caption: row.caption,
      shareWithProviders: row.shareWithProviders,
      scanStatus: row.scanStatus,
      createdAt: row.createdAt,
      downloadUrl: '/api/bookings/' + row.bookingId + '/attachments/' + row.id,
      previewUrl: '/api/bookings/' + row.bookingId + '/attachments/' + row.id + '?view=1'
    };
  }

  private async getBookingAccess(bookingId: string, userId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, customerUserId: true, workerUserId: true, categoryId: true, status: true }
    });
    if (!booking || (booking.customerUserId !== userId && booking.workerUserId !== userId)) {
      throw new NotFoundException('Booking not found.');
    }
    return booking;
  }

  async listForViewer(bookingId: string, viewerId: string) {
    await this.getBookingAccess(bookingId, viewerId);
    const rows = await this.prisma.bookingAttachment.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
      include: { booking: { select: { customerUserId: true, workerUserId: true } } }
    });
    return rows.filter((row) => this.isVisible(row, viewerId)).map((row) => this.format(row));
  }

  async upload(input: {
    bookingId: string;
    uploaderId: string;
    bytes: Buffer;
    originalFilename?: string;
    caption?: string;
    shareWithProviders?: boolean;
  }) {
    if (!Buffer.isBuffer(input.bytes) || input.bytes.length === 0) throw new BadRequestException('Choose a non-empty image or video file.');
    const media = identifyMedia(input.bytes);
    if (!media) throw new BadRequestException('Unsupported or unrecognized file. Upload JPEG, PNG, WebP, MP4 or QuickTime video.');
    if (input.bytes.length > media.limit) {
      throw new PayloadTooLargeException(media.kind === 'VIDEO' ? 'Video must be 20 MB or smaller.' : 'Each photo must be 8 MB or smaller.');
    }

    const id = randomUUID();
    const filename = safeDisplayName(input.originalFilename, media.extension);
    const storageKey = id + '.' + media.extension + '.bin';
    const fullPath = this.storagePath(storageKey);
    const root = this.storageDirectory();
    await mkdir(root, { recursive: true, mode: 0o700 });
    await chmod(root, 0o700);
    await writeFile(fullPath, input.bytes, { flag: 'wx', mode: 0o600 });

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe('SELECT id::text AS id FROM users WHERE id = $1::uuid FOR UPDATE', input.uploaderId);
        const booking = await tx.booking.findUnique({
          where: { id: input.bookingId },
          select: { id: true, customerUserId: true, workerUserId: true, status: true }
        });
        if (!booking || (booking.customerUserId !== input.uploaderId && booking.workerUserId !== input.uploaderId)) {
          throw new NotFoundException('Booking not found.');
        }
        if (booking.status === 'CANCELLED') throw new ConflictException('Attachments cannot be added to a cancelled booking.');
        const recentCount = await tx.bookingAttachment.count({
          where: { uploaderUserId: input.uploaderId, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } }
        });
        if (recentCount >= MAX_UPLOADS_PER_HOUR) throw new ConflictException('Upload limit reached. Try again later.');
        const counts = await tx.bookingAttachment.groupBy({
          by: ['mediaKind'],
          where: { bookingId: input.bookingId },
          _count: { _all: true }
        });
        const total = counts.reduce((sum, item) => sum + item._count._all, 0);
        const images = counts.find((item) => item.mediaKind === 'IMAGE')?._count._all ?? 0;
        const videos = counts.find((item) => item.mediaKind === 'VIDEO')?._count._all ?? 0;
        if (total >= MAX_FILES) throw new ConflictException('A booking can have at most six attachments.');
        if (media.kind === 'IMAGE' && images >= MAX_IMAGES) throw new ConflictException('A booking can have at most five photos.');
        if (media.kind === 'VIDEO' && videos >= MAX_VIDEOS) throw new ConflictException('A booking can have at most one short video.');

        return tx.bookingAttachment.create({
          data: {
            id,
            bookingId: input.bookingId,
            uploaderUserId: input.uploaderId,
            originalFilename: filename,
            storageKey,
            mediaType: media.mediaType,
            mediaKind: media.kind,
            fileSizeBytes: BigInt(input.bytes.length),
            durationSeconds: media.durationSeconds ?? null,
            sha256Hex: createHash('sha256').update(input.bytes).digest('hex'),
            caption: String(input.caption ?? '').trim().slice(0, 240),
            shareWithProviders: booking.customerUserId === input.uploaderId && input.shareWithProviders === true,
            scanStatus: 'BASIC_VALIDATED_UNSCANNED'
          },
          include: { booking: { select: { customerUserId: true, workerUserId: true } } }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return this.format(row);
    } catch (error: unknown) {
      await rm(fullPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async readForViewer(bookingId: string, attachmentId: string, viewerId: string) {
    const row = await this.prisma.bookingAttachment.findFirst({
      where: { id: attachmentId, bookingId },
      include: { booking: { select: { customerUserId: true, workerUserId: true } } }
    });
    if (!row || !this.isVisible(row, viewerId)) throw new NotFoundException('Attachment not found.');
    const bytes = await readFile(this.storagePath(row.storageKey)).catch(() => {
      throw new NotFoundException('Attachment is unavailable.');
    });
    return { bytes, filename: row.originalFilename, mediaType: row.mediaType };
  }

  range(header: string | undefined, size: number): ByteRange {
    return parseSingleByteRange(header, size);
  }
}
