import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQrAccessUrl,
  getCategoryColorInfo,
  parseQrUrlParams,
  validateQrHouseMatch,
} from './qr';

test('buildQrAccessUrl and parseQrUrlParams round-trip QR credentials safely', () => {
  const url = buildQrAccessUrl('https://housing.example.com/', 'QR-D1-01', 'tok_abc123');
  assert.equal(url, 'https://housing.example.com/?qr=QR-D1-01&t=tok_abc123');

  const parsed = parseQrUrlParams(url);
  assert.deepEqual(parsed, { qrId: 'QR-D1-01', token: 'tok_abc123' });

  assert.deepEqual(parseQrUrlParams('?qr=QR-2&t=xyz'), { qrId: 'QR-2', token: 'xyz' });
  assert.equal(parseQrUrlParams('https://housing.example.com/?qr=ONLY'), null);
});

test('validateQrHouseMatch blocks cross-house tampering (D1 token -> D2 submission)', () => {
  assert.equal(
    validateQrHouseMatch({
      expectedUnitId: 'UNIT-D1',
      expectedNomorRumah: 'D1',
      submittedUnitId: 'UNIT-D1',
      submittedNomorRumah: 'd1',
    }),
    true,
  );

  assert.equal(
    validateQrHouseMatch({
      expectedUnitId: 'UNIT-D1',
      expectedNomorRumah: 'D1',
      submittedUnitId: 'UNIT-D2',
      submittedNomorRumah: 'D2',
    }),
    false,
  );

  assert.equal(
    validateQrHouseMatch({
      expectedUnitId: 'UNIT-D1',
      expectedNomorRumah: 'D1',
      submittedUnitId: 'UNIT-D1',
      submittedNomorRumah: 'D2',
    }),
    false,
  );
});

test('getCategoryColorInfo returns distinct palette tokens per category', () => {
  assert.equal(getCategoryColorInfo('Mess Couple').hex, '#2563EB');
  assert.equal(getCategoryColorInfo('Mess Single').hex, '#059669');
  assert.equal(getCategoryColorInfo('Mess MM').hex, '#4F46E5');
  assert.equal(getCategoryColorInfo('GH').hex, '#D97706');
});
