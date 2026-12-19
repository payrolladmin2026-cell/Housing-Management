import crypto from 'node:crypto';
import type { UserRole } from '../types/housing';

const FALLBACK_SESSION_SECRET = crypto
  .createHash('sha256')
  .update('management-mess-housing::gen-lang-client-0491831803::1:35498355932:web:f3aab6b512c117961ed819')
  .digest('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET || FALLBACK_SESSION_SECRET;
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || generateSalt();
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function generateQrToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashQrToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashQrToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function verifyQrToken(rawToken: string, storedHash: string): boolean {
  if (!rawToken || !storedHash) return false;
  try {
    const actual = Buffer.from(hashQrToken(rawToken), 'hex');
    const expected = Buffer.from(storedHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export interface StaffTokenPayload {
  kind: 'staff';
  userId: string;
  namaLengkap: string;
  role: UserRole;
  wilayah: string;
  exp: number;
}

export interface QrTokenPayload {
  kind: 'qr';
  accessId: string;
  qrId: string;
  masterUnitId: string;
  wilayah: string;
  nomorRumah: string;
  nama: string;
  jabatan: string;
  exp: number;
}

function signPayload(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken<T extends { exp: number }>(token: string): T | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function issueStaffSessionToken(
  user: { userId: string; namaLengkap: string; role: UserRole; wilayah: string },
  ttlMs = 8 * 60 * 60 * 1000,
): { token: string; expiresAt: string } {
  const exp = Date.now() + ttlMs;
  const payload: StaffTokenPayload = {
    kind: 'staff',
    userId: user.userId,
    namaLengkap: user.namaLengkap,
    role: user.role,
    wilayah: user.wilayah,
    exp,
  };
  return {
    token: signPayload(payload),
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyStaffSessionToken(token: string): StaffTokenPayload | null {
  const payload = verifySignedToken<StaffTokenPayload>(token);
  if (!payload || payload.kind !== 'staff') return null;
  return payload;
}

export function issueQrSessionToken(
  ctx: Omit<QrTokenPayload, 'kind' | 'exp'>,
  ttlMs = 2 * 60 * 60 * 1000,
): { token: string; expiresAt: string } {
  const exp = Date.now() + ttlMs;
  const payload: QrTokenPayload = {
    kind: 'qr',
    ...ctx,
    exp,
  };
  return {
    token: signPayload(payload),
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyQrSessionToken(token: string): QrTokenPayload | null {
  const payload = verifySignedToken<QrTokenPayload>(token);
  if (!payload || payload.kind !== 'qr') return null;
  return payload;
}

export function validateImageDataUrl(
  dataUrl: string,
  maxBytes = 5 * 1024 * 1024,
): { valid: true; buffer: Buffer; mimeType: 'image/jpeg' | 'image/png' } | { valid: false; error: string } {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { valid: false, error: 'Foto kamera wajib disertakan.' };
  }
  const match = dataUrl.match(/^data:(image\/jpeg|image\/jpg|image\/png);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { valid: false, error: 'Format gambar tidak valid. Gunakan kamera langsung (JPEG/PNG).' };
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 128 || buffer.length > maxBytes) {
    return { valid: false, error: 'Ukuran gambar harus antara 128 byte hingga 5 MB.' };
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  if (!isJpeg && !isPng) {
    return { valid: false, error: 'Header biner gambar tidak valid.' };
  }
  return {
    valid: true,
    buffer,
    mimeType: isPng ? 'image/png' : 'image/jpeg',
  };
}
