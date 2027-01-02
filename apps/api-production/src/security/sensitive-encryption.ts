import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';

function getKey(): Buffer {
  const configured = process.env.SENSITIVE_DATA_KEY?.trim() ?? '';
  if (
    Buffer.byteLength(configured, 'utf8') < 32 ||
    /(?:change[_\\s-]?me|replace[_\\s-]?me|placeholder|development[_\\s-]?only|your[_\\s-]?secret)/i.test(configured)
  ) {
    throw new ServiceUnavailableException('A real randomly generated SENSITIVE_DATA_KEY of at least 32 bytes is required. No plaintext copy was stored.');
  }
  return createHash('sha256').update(configured, 'utf8').digest();
}

export function sealSensitiveText(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value ?? ''), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function openSensitiveText(value: string): string {
  if (!value) return '';
  const parts = String(value).split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Sensitive record has an unsupported encrypted format.');
  }
  const [, , ivText, tagText, encryptedText] = parts;
  if (!ivText || !tagText || encryptedText === undefined) {
    throw new Error('Sensitive record has an incomplete encrypted format.');
  }
  const decipher = createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, 'base64url')),
    decipher.final()
  ]).toString('utf8');
}
