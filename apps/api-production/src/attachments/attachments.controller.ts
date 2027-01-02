import {
  BadRequestException, Controller, Get, Headers, Param, ParseUUIDPipe,
  PayloadTooLargeException, Post, Query, Req, Res, UseGuards
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser, AuthenticatedUser } from '../common/http/current-user.decorator.js';
import { SessionGuard } from '../common/http/session.guard.js';
import { AttachmentsService } from './attachments.service.js';
import { AttachmentUploadQueryDto } from './attachments.dto.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

async function readUpload(request: Request): Promise<Buffer> {
  const contentType = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/octet-stream') {
    throw new BadRequestException('Upload raw file bytes using Content-Type: application/octet-stream.');
  }
  const declared = Number(request.headers['content-length'] ?? 0);
  if (declared > MAX_UPLOAD_BYTES) throw new PayloadTooLargeException('Video must be 20 MB or smaller.');
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > MAX_UPLOAD_BYTES) throw new PayloadTooLargeException('Video must be 20 MB or smaller.');
    chunks.push(bytes);
  }
  if (!length) throw new BadRequestException('Choose a non-empty image or video file.');
  return Buffer.concat(chunks, length);
}

@Controller('bookings/:bookingId/attachments')
@UseGuards(SessionGuard)
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Param('bookingId', new ParseUUIDPipe()) bookingId: string) {
    return { attachments: await this.attachments.listForViewer(bookingId, user.userId) };
  }

  @Post()
  async upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Query() query: AttachmentUploadQueryDto,
    @Req() request: Request
  ) {
    const bytes = await readUpload(request);
    return { attachment: await this.attachments.upload({
      bookingId, uploaderId: user.userId, bytes,
      originalFilename: query.filename, caption: query.caption,
      shareWithProviders: query.shareWithProviders === 'true'
    }) };
  }

  @Get(':attachmentId')
  async read(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', new ParseUUIDPipe()) bookingId: string,
    @Param('attachmentId', new ParseUUIDPipe()) attachmentId: string,
    @Headers('range') range: string | undefined,
    @Query('view') view: string | undefined,
    @Res() response: Response
  ) {
    const file = await this.attachments.readForViewer(bookingId, attachmentId, user.userId);
    const parsed = this.attachments.range(range, file.bytes.length);
    if (parsed && 'invalid' in parsed) {
      response.setHeader('Content-Range', 'bytes */' + file.bytes.length);
      return response.status(416).end();
    }
    const start = parsed?.start ?? 0;
    const end = parsed?.end ?? file.bytes.length - 1;
    const body = file.bytes.subarray(start, end + 1);
    const filename = file.filename.replace(/[\r\n"]/g, '_');
    response.setHeader('Content-Type', file.mediaType);
    response.setHeader('Content-Length', body.length);
    response.setHeader('Content-Disposition', (view === '1' ? 'inline' : 'attachment') + '; filename="' + filename + '"');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Accept-Ranges', 'bytes');
    if (parsed) response.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + file.bytes.length);
    return response.status(parsed ? 206 : 200).send(body);
  }
}
