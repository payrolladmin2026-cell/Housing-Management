import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLayoutConflict,
  generateDefaultRoomsForUnit,
  getBuildingDimensions,
  getEnvironmentDimensions,
  rotateY90Degrees,
  snapToGrid,
} from './builder';

test('snapToGrid snaps coordinates accurately when enabled', () => {
  assert.equal(snapToGrid(3.4, 2, true), 4);
  assert.equal(snapToGrid(-2.9, 2, true), -2);
  assert.equal(snapToGrid(3.456, 2, false), 3.46);
});

test('getBuildingDimensions scales width with room count and preserves official category colors', () => {
  const couple2 = getBuildingDimensions('Mess Couple', 2);
  const couple4 = getBuildingDimensions('Mess Couple', 4);
  assert.equal(couple2.accentHex, '#2563EB');
  assert.ok(couple4.width > couple2.width);

  assert.equal(getBuildingDimensions('Mess Single', 2).accentHex, '#059669');
  assert.equal(getBuildingDimensions('Mess MM', 3).accentHex, '#4F46E5');
  assert.equal(getBuildingDimensions('GH', 5).accentHex, '#D97706');

  assert.equal(getEnvironmentDimensions('Pohon').height, 4.6);
});

test('detectLayoutConflict flags mismatched layout versions', () => {
  assert.equal(detectLayoutConflict(5, 5), false);
  assert.equal(detectLayoutConflict(6, 5), true);
});

test('generateDefaultRoomsForUnit and rotateY90Degrees produce deterministic outputs', () => {
  const rooms = generateDefaultRoomsForUnit({
    Master_Unit_ID: 'UNIT-D1',
    Wilayah: 'K10',
    Nomor_Rumah: 'D1',
    Jumlah_Kamar: 4,
    Kategori_Mess: 'Mess Couple',
  });
  assert.equal(rooms.length, 4);
  assert.equal(rooms[0].Room_ID, 'RM-K10-D1-1');
  assert.equal(rooms[0].Kapasitas, 2);
  assert.equal(rooms[3].Posisi_Denah, '1,1');

  const r90 = rotateY90Degrees(0);
  const r360 = rotateY90Degrees(rotateY90Degrees(rotateY90Degrees(r90)));
  assert.ok(Math.abs(r90 - Math.PI / 2) < 0.001);
  assert.ok(Math.abs(r360) < 0.001 || Math.abs(r360 - Math.PI * 2) < 0.001);
});
