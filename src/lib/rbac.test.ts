import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessMenu,
  canAccessWilayah,
  filterByWilayahScope,
  getRolePermissions,
  parseAllowedWilayah,
} from './rbac';

test('getRolePermissions enforces RBAC matrix per enterprise role', () => {
  const ktu = getRolePermissions('KTU');
  assert.equal(ktu.canManageHouses, true);
  assert.equal(ktu.canEditBuilderMap, false);
  assert.equal(ktu.canSaveLayout, false);
  assert.equal(ktu.canManageApiSettings, false);
  assert.equal(ktu.canManageUsers, false);

  const pa = getRolePermissions('PA');
  assert.equal(pa.canEditBuilderMap, true);
  assert.equal(pa.canUpdateMonitoringStatus, true);
  assert.equal(pa.canManageApiSettings, false);
  assert.equal(pa.canManageUsers, false);

  const hrops = getRolePermissions('HROps');
  assert.equal(hrops.canEditBuilderMap, true);
  assert.equal(hrops.canManageSystemSettings, true);
  assert.equal(hrops.canManageApiSettings, false);
  assert.equal(hrops.canManageUsers, false);

  const admin = getRolePermissions('Admin');
  assert.equal(admin.canManageApiSettings, true);
  assert.equal(admin.canManageUsers, true);
  assert.equal(admin.canSaveLayout, true);
});

test('canAccessMenu restricts Pengaturan Sistem for KTU and PA', () => {
  assert.equal(canAccessMenu('KTU', 'pengaturan'), false);
  assert.equal(canAccessMenu('PA', 'pengaturan'), false);
  assert.equal(canAccessMenu('HROps', 'pengaturan'), true);
  assert.equal(canAccessMenu('Admin', 'pengaturan'), true);
  assert.equal(canAccessMenu('KTU', 'builder-map'), true);
  assert.equal(canAccessMenu('KTU', 'manajemen-rumah'), true);
});

test('wilayah scoping parses comma-separated codes and filters rows', () => {
  assert.equal(parseAllowedWilayah('ALL'), 'ALL');
  assert.deepEqual(parseAllowedWilayah('k10, k13'), ['K10', 'K13']);

  const ktuUser = { Role: 'KTU' as const, Wilayah: 'K10,K13' };
  assert.equal(canAccessWilayah(ktuUser, 'k10'), true);
  assert.equal(canAccessWilayah(ktuUser, 'K15'), false);

  const adminUser = { Role: 'Admin' as const, Wilayah: 'K10' };
  assert.equal(canAccessWilayah(adminUser, 'K15'), true);

  const rows = [
    { id: '1', Wilayah: 'K10' },
    { id: '2', Wilayah: 'K15' },
    { id: '3', Kode_Wilayah: 'K13' },
  ];
  const scoped = filterByWilayahScope(ktuUser, rows);
  assert.deepEqual(
    scoped.map((r) => r.id),
    ['1', '3'],
  );
});
