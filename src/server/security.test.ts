import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateQrToken,
  hashPassword,
  issueQrSessionToken,
  issueStaffSessionToken,
  validateImageDataUrl,
  verifyPassword,
  verifyQrSessionToken,
  verifyQrToken,
  verifyStaffSessionToken,
} from './security';

test('scrypt password hashing verifies correct passwords and rejects wrong ones', () => {
  const { hash, salt } = hashPassword('KaryawanMess#2026');
  assert.equal(verifyPassword('KaryawanMess#2026', salt, hash), true);
  assert.equal(verifyPassword('WrongPassword', salt, hash), false);
  assert.equal(verifyPassword('', salt, hash), false);
});

test('QR token generation and SHA-256 verification validate tokens securely', () => {
  const { rawToken, tokenHash } = generateQrToken();
  assert.ok(rawToken.length >= 24);
  assert.equal(verifyQrToken(rawToken, tokenHash), true);
  assert.equal(verifyQrToken(`${rawToken}tamper`, tokenHash), false);
});

test('Staff and QR HMAC session tokens reject tampering and expiration', () => {
  const staff = issueStaffSessionToken({
    userId: 'admin01',
    namaLengkap: 'Admin Mess',
    role: 'Admin',
    wilayah: 'ALL',
  });
  const verifiedStaff = verifyStaffSessionToken(staff.token);
  assert.ok(verifiedStaff);
  assert.equal(verifiedStaff.userId, 'admin01');
  assert.equal(verifyStaffSessionToken(`${staff.token}x`), null);

  const expiredStaff = issueStaffSessionToken(
    {
      userId: 'admin01',
      namaLengkap: 'Admin Mess',
      role: 'Admin',
      wilayah: 'ALL',
    },
    -1000,
  );
  assert.equal(verifyStaffSessionToken(expiredStaff.token), null);

  const qrSess = issueQrSessionToken({
    accessId: 'ACC-1',
    qrId: 'QR-D1',
    masterUnitId: 'UNIT-D1',
    wilayah: 'K10',
    nomorRumah: 'D1',
    nama: 'Budi',
    jabatan: 'Teknisi',
  });
  const verifiedQr = verifyQrSessionToken(qrSess.token);
  assert.ok(verifiedQr);
  assert.equal(verifiedQr.nomorRumah, 'D1');
  assert.equal(verifyStaffSessionToken(qrSess.token), null);
});

test('validateImageDataUrl accepts valid JPEG/PNG payloads and rejects invalid ones', () => {
  const fakeJpegBytes = Buffer.alloc(256, 0xaa);
  fakeJpegBytes[0] = 0xff;
  fakeJpegBytes[1] = 0xd8;
  fakeJpegBytes[2] = 0xff;
  const validJpeg = `data:image/jpeg;base64,${fakeJpegBytes.toString('base64')}`;
  const res = validateImageDataUrl(validJpeg);
  assert.equal(res.valid, true);

  const badHeader = Buffer.alloc(256, 0x11);
  const invalidJpeg = `data:image/jpeg;base64,${badHeader.toString('base64')}`;
  assert.equal(validateImageDataUrl(invalidJpeg).valid, false);
  assert.equal(validateImageDataUrl('data:text/plain;base64,AAAA').valid, false);
});
