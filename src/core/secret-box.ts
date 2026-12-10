import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Format: "AUA1" | IV (12) | Tag (16) | AES-256-GCM-Text. Ersatz, wenn der System-Schlüsselbund fehlt. */
export const SECRET_MAGIC = Buffer.from('AUA1');

export const isSealed = (buf: Buffer) => buf.length >= 32 && buf.subarray(0, 4).equals(SECRET_MAGIC);

export function seal(text: string, key: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([SECRET_MAGIC, iv, c.getAuthTag(), body]);
}

export function open(buf: Buffer, key: Buffer): string {
  if (!isSealed(buf)) throw new Error('Unbekanntes Format');
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  return Buffer.concat([d.update(buf.subarray(32)), d.final()]).toString('utf8');
}
