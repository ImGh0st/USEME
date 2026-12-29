import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { recordAudit } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();
const IMAGE_LIMIT = 8 * 1024 * 1024;
const VIDEO_LIMIT = 20 * 1024 * 1024;
const MAX_FILES = 6;
const MAX_IMAGES = 5;
const MAX_VIDEOS = 1;
const MAX_UPLOADS_PER_HOUR = 20;
const MAX_VIDEO_SECONDS = 45;

function mp4DurationSeconds(buffer) {
  function scanBoxes(start, end, depth = 0) {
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
        size = Number(large); header = 16;
      } else if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return null;
      const payloadStart = offset + header;
      const boxEnd = offset + size;
      if (type === 'mvhd') {
        if (payloadStart + 20 > boxEnd) return null;
        const version = buffer[payloadStart];
        let timescale; let duration;
        if (version === 0) {
          timescale = buffer.readUInt32BE(payloadStart + 12);
          duration = buffer.readUInt32BE(payloadStart + 16);
        } else if (version === 1) {
          if (payloadStart + 32 > boxEnd) return null;
          timescale = buffer.readUInt32BE(payloadStart + 20);
          const largeDuration = buffer.readBigUInt64BE(payloadStart + 24);
          if (largeDuration > BigInt(Number.MAX_SAFE_INTEGER)) return null;
          duration = Number(largeDuration);
        } else return null;
        if (!timescale || !duration) return null;
        return duration / timescale;
      }
      if (['moov','trak','mdia','minf','stbl','edts','udta'].includes(type)) {
        const result = scanBoxes(payloadStart, boxEnd, depth + 1);
        if (result != null) return result;
      }
      offset = boxEnd;
    }
    return null;
  }
  return scanBoxes(0, buffer.length);
}

function identifyMedia(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mediaType: 'image/jpeg', extension: 'jpg', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) {
    return { mediaType: 'image/png', extension: 'png', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mediaType: 'image/webp', extension: 'webp', kind: 'IMAGE', limit: IMAGE_LIMIT };
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (['isom','iso2','mp41','mp42','avc1','M4V ','qt  ','MSNV','dash'].includes(brand)) {
      const durationSeconds = mp4DurationSeconds(buffer);
      if (!Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > MAX_VIDEO_SECONDS) return null;
      return { mediaType: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4', extension: brand === 'qt  ' ? 'mov' : 'mp4', kind: 'VIDEO', limit: VIDEO_LIMIT, durationSeconds: Math.ceil(durationSeconds) };
    }
  }
  return null;
}

function safeDisplayName(input, extension) {
  const basename = path.basename(String(input || `attachment.${extension}`)).replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '_').trim();
  const cleaned = basename.replace(/[^\p{L}\p{N}._ -]/gu, '').slice(0, 90);
  return cleaned && cleaned.includes('.') ? cleaned : `attachment.${extension}`;
}

export function createAttachmentService(db, storageDir, config = {}) {
  function assertUploadAllowed(bookingId, uploaderId) {
    const booking = db.prepare(`SELECT id, customer_user_id AS customerId, worker_user_id AS workerId, category_id AS categoryId, status FROM bookings WHERE id = ?`).get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (booking.customerId !== uploaderId && booking.workerId !== uploaderId) throw new AuthError('Only the customer or assigned worker can attach evidence to this booking.', 403);
    if (booking.status === 'CANCELLED') throw new AuthError('Attachments cannot be added to a cancelled booking.', 409);
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = db.prepare('SELECT COUNT(*) AS total FROM booking_attachments WHERE uploader_user_id = ? AND created_at >= ?').get(uploaderId, since);
    if (Number(recent.total || 0) >= MAX_UPLOADS_PER_HOUR) throw new AuthError('Upload limit reached. Try again later.', 429);
    return booking;
  }

  async function upload({ bookingId, uploaderId, bytes, originalFilename, caption = '', shareWithProviders = false }) {
    const booking = assertUploadAllowed(bookingId, uploaderId);
    const isCustomer = booking.customerId === uploaderId;
    const isAssignedWorker = booking.workerId === uploaderId;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new AuthError('Choose a non-empty image or video file.');
    const media = identifyMedia(bytes);
    if (!media) throw new AuthError('Unsupported or unrecognized file. Upload JPEG, PNG, WebP, MP4 or QuickTime video.');
    if (bytes.length > media.limit) throw new AuthError(media.kind === 'VIDEO' ? 'Video must be 20 MB or smaller.' : 'Each photo must be 8 MB or smaller.', 413);
    const share = isCustomer && shareWithProviders === true;
    const counts = db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN media_kind = 'IMAGE' THEN 1 ELSE 0 END) AS images,
      SUM(CASE WHEN media_kind = 'VIDEO' THEN 1 ELSE 0 END) AS videos
      FROM booking_attachments WHERE booking_id = ?`).get(bookingId);
    if (Number(counts.total || 0) >= MAX_FILES) throw new AuthError('A booking can have at most six attachments.', 409);
    if (media.kind === 'IMAGE' && Number(counts.images || 0) >= MAX_IMAGES) throw new AuthError('A booking can have at most five photos.', 409);
    if (media.kind === 'VIDEO' && Number(counts.videos || 0) >= MAX_VIDEOS) throw new AuthError('A booking can have at most one short video.', 409);
    const id = randomUUID();
    const storageKey = `${id}.${media.extension}.bin`;
    const createdAt = now();
    const digest = createHash('sha256').update(bytes).digest('hex');
    const filename = safeDisplayName(originalFilename, media.extension);
    const cleanCaption = String(caption).trim().slice(0, 240);
    await mkdir(storageDir, { recursive: true, mode: 0o700 });
    const fullPath = path.join(storageDir, storageKey);
    await writeFile(fullPath, bytes, { flag: 'wx', mode: 0o600 });
    try {
      db.prepare(`INSERT INTO booking_attachments
        (id, booking_id, uploader_user_id, original_filename, storage_key, media_type, media_kind,
         file_size_bytes, duration_seconds, sha256_hex, caption, share_with_providers, scan_status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BASIC_VALIDATED_UNSCANNED', ?)`)
        .run(id, bookingId, uploaderId, filename, storageKey, media.mediaType, media.kind, bytes.length, media.durationSeconds ?? null, digest, cleanCaption, share ? 1 : 0, createdAt);
      recordAudit(db, { actorUserId: uploaderId, action: 'BOOKING_ATTACHMENT_UPLOADED', resourceType: 'booking_attachment', resourceId: id, metadata: { bookingId, mediaKind: media.kind, size: bytes.length, shareWithProviders: share } });
    } catch (error) {
      await unlink(fullPath).catch(() => {});
      if (String(error.message).startsWith('BOOKING_ATTACHMENT_MAX_')) throw new AuthError('This booking has reached its attachment limit.', 409);
      throw error;
    }
    return listForViewer(bookingId, uploaderId).find((item) => item.id === id);
  }

  function mayView(row, viewerId) {
    if (row.uploaderUserId === viewerId || row.customerId === viewerId) return true;
    const providerMediaAllowed = row.scanStatus === 'SCANNED_CLEAN' || config.nodeEnv !== 'production';
    if (row.workerId === viewerId) return providerMediaAllowed;
    if (providerMediaAllowed && row.shareWithProviders && row.uploaderUserId === row.customerId) {
      return !!db.prepare('SELECT 1 FROM worker_services WHERE worker_user_id = ? AND category_id = ?').get(viewerId, row.categoryId);
    }
    return false;
  }

  function listForViewer(bookingId, viewerId) {
    const rows = db.prepare(`SELECT a.id, a.booking_id AS bookingId, a.uploader_user_id AS uploaderUserId,
      a.original_filename AS filename, a.media_type AS mediaType, a.media_kind AS mediaKind,
      a.file_size_bytes AS fileSizeBytes, a.duration_seconds AS durationSeconds, a.caption, a.share_with_providers AS shareWithProviders,
      a.scan_status AS scanStatus, a.created_at AS createdAt,
      b.customer_user_id AS customerId, b.worker_user_id AS workerId, b.category_id AS categoryId
      FROM booking_attachments a JOIN bookings b ON b.id = a.booking_id
      WHERE a.booking_id = ? ORDER BY a.created_at`).all(bookingId);
    return rows.filter((row) => mayView(row, viewerId)).map((row) => ({
      id: row.id, bookingId: row.bookingId, filename: row.filename, mediaType: row.mediaType,
      mediaKind: row.mediaKind, fileSizeBytes: row.fileSizeBytes, durationSeconds: row.durationSeconds, caption: row.caption,
      shareWithProviders: Boolean(row.shareWithProviders), scanStatus: row.scanStatus,
      createdAt: row.createdAt, downloadUrl: `/api/bookings/${row.bookingId}/attachments/${row.id}`,
      previewUrl: `/api/bookings/${row.bookingId}/attachments/${row.id}?view=1`,
    }));
  }

  async function readForViewer(bookingId, attachmentId, viewerId) {
    const row = db.prepare(`SELECT a.id, a.booking_id AS bookingId, a.uploader_user_id AS uploaderUserId,
      a.storage_key AS storageKey, a.original_filename AS filename, a.media_type AS mediaType,
      a.media_kind AS mediaKind, a.file_size_bytes AS fileSizeBytes, a.duration_seconds AS durationSeconds,
      a.scan_status AS scanStatus, a.share_with_providers AS shareWithProviders,
      b.customer_user_id AS customerId, b.worker_user_id AS workerId, b.category_id AS categoryId
      FROM booking_attachments a JOIN bookings b ON b.id = a.booking_id
      WHERE a.id = ? AND a.booking_id = ?`).get(attachmentId, bookingId);
    if (!row || !mayView(row, viewerId)) throw new AuthError('Attachment not found.', 404);
    const fullPath = path.join(storageDir, row.storageKey);
    const bytes = await readFile(fullPath).catch(() => { throw new AuthError('Attachment is unavailable.', 404); });
    return { bytes, filename: row.filename, mediaType: row.mediaType, mediaKind: row.mediaKind, durationSeconds: row.durationSeconds };
  }

  return { assertUploadAllowed, upload, listForViewer, readForViewer };
}
