import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExcelRows,
  buildPhotoZipPath,
  buildReportSummary,
  filterAttachmentsForRequests,
  filterRequestsByCriteria,
  formatTimeMarkLines,
  generateRequestId,
} from './reports';
import type {
  LampiranRecord,
  PengajuanDetailRecord,
  PengajuanRecord,
  QRAccessLog,
} from '../types/housing';

const sampleRequests: PengajuanRecord[] = [
  {
    Pengajuan_ID: 'REQ-D1-20261210-0001',
    Master_Unit_ID: 'UNIT-1',
    Wilayah: 'K10',
    Nomor_Rumah: 'D1',
    Nama_Pengaju: 'Budi',
    Jabatan: 'Teknisi',
    Tanggal_Pengajuan: '2026-12-10',
    Jenis_Pengajuan: 'Perbaikan Barang Rusak',
    Status: 'Baru',
    Pemeriksa: '',
    Waktu_Pemeriksaan: '',
    Catatan_Pemeriksaan: '',
    Server_Received_At: '2026-12-10T08:00:00.000Z',
    Created_At: '2026-12-10T08:00:00.000Z',
    Updated_At: '2026-12-10T08:00:00.000Z',
  },
  {
    Pengajuan_ID: 'REQ-D2-20261215-0001',
    Master_Unit_ID: 'UNIT-2',
    Wilayah: 'K13',
    Nomor_Rumah: 'D2',
    Nama_Pengaju: 'Siti',
    Jabatan: 'Staff',
    Tanggal_Pengajuan: '2026-12-15',
    Jenis_Pengajuan: 'Penggantian Inventaris',
    Status: 'Disetujui',
    Pemeriksa: 'PA01',
    Waktu_Pemeriksaan: '2026-12-15T10:00:00.000Z',
    Catatan_Pemeriksaan: 'Segera diproses',
    Server_Received_At: '2026-12-15T09:00:00.000Z',
    Created_At: '2026-12-15T09:00:00.000Z',
    Updated_At: '2026-12-15T10:00:00.000Z',
  },
];

const sampleDetails: PengajuanDetailRecord[] = [
  {
    Detail_ID: 'DET-1',
    Pengajuan_ID: 'REQ-D1-20261210-0001',
    Inventory_ID: 'INV-1',
    Nama_Barang: 'AC Split 1PK',
    Lokasi_Kamar: 'Kamar 1',
    Jumlah_Barang: 1,
    Tanggal_Masuk_Barang: '2025-01-10',
    Kondisi_Barang: 'Rusak',
    Keterangan_Kerusakan: 'Kompresor mati',
    Alasan_Pengajuan: 'Tidak dingin',
  },
];

const sampleLampiran: LampiranRecord[] = [
  {
    Lampiran_ID: 'LMP-1',
    Pengajuan_ID: 'REQ-D1-20261210-0001',
    Master_Unit_ID: 'UNIT-1',
    Wilayah: 'K10',
    Nomor_Rumah: 'D1',
    Tipe_Dokumentasi: 'Inventaris_Rusak',
    Drive_File_ID: 'drv-1',
    Nama_File: 'D1_Inventaris_AC_Split_1PK.jpg',
    Time_Mark_Text: 'Rumah D1',
    Client_Capture_Time: '2026-12-10T07:59:50.000Z',
    Server_Received_At: '2026-12-10T08:00:00.000Z',
  },
];

const sampleSelfies: QRAccessLog[] = [
  {
    Access_ID: 'ACC-1',
    QR_ID: 'QR-1',
    Master_Unit_ID: 'UNIT-1',
    Wilayah: 'K10',
    Nomor_Rumah: 'D1',
    Nama: 'Budi',
    Jabatan: 'Teknisi',
    Selfie_File_ID: 'drv-selfie-1',
    Client_Capture_Time: '2026-12-10T07:55:00.000Z',
    Server_Received_At: '2026-12-10T07:55:05.000Z',
    Access_Status: 'Berhasil',
  },
];

test('filterRequestsByCriteria filters by date range, wilayah, house, and search text', () => {
  const byWilayah = filterRequestsByCriteria(sampleRequests, sampleDetails, {
    wilayah: 'K10',
  });
  assert.equal(byWilayah.length, 1);
  assert.equal(byWilayah[0].Nomor_Rumah, 'D1');

  const byDate = filterRequestsByCriteria(sampleRequests, sampleDetails, {
    startDate: '2026-12-12',
    endDate: '2026-12-16',
  });
  assert.equal(byDate.length, 1);
  assert.equal(byDate[0].Pengajuan_ID, 'REQ-D2-20261215-0001');

  const bySearch = filterRequestsByCriteria(sampleRequests, sampleDetails, {
    search: 'kompresor',
  });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].Pengajuan_ID, 'REQ-D1-20261210-0001');
});

test('buildReportSummary and buildExcelRows produce accurate aggregates and workbook rows', () => {
  const { lampiranFiltered, selfiesFiltered } = filterAttachmentsForRequests(
    [sampleRequests[0]],
    sampleLampiran,
    sampleSelfies,
    {},
  );
  const summary = buildReportSummary([sampleRequests[0]], lampiranFiltered, selfiesFiltered);
  assert.equal(summary.totalPengajuan, 1);
  assert.equal(summary.totalRumahMengajukan, 1);
  assert.equal(summary.totalFoto, 2);

  const excelRows = buildExcelRows([sampleRequests[0]], sampleDetails, lampiranFiltered);
  assert.equal(excelRows.length, 1);
  assert.equal(excelRows[0].Nama_Barang, 'AC Split 1PK');
  assert.equal(excelRows[0].Identitas_Lampiran_Foto, 'D1_Inventaris_AC_Split_1PK.jpg');
});

test('buildPhotoZipPath, generateRequestId, and formatTimeMarkLines match official conventions', () => {
  const invPath = buildPhotoZipPath({
    wilayah: 'K10',
    nomorRumah: 'D1',
    tipe: 'Inventaris',
    namaBarang: 'AC Split 1PK',
    timestampIso: '2026-12-10T08:15:30.000Z',
  });
  assert.equal(
    invPath,
    'Management_Mess_Housing/Lampiran_Foto/K10/D1/D1_Inventaris_AC_Split_1PK_20261210_081530.jpg',
  );

  const selfiePath = buildPhotoZipPath({
    wilayah: 'K10',
    nomorRumah: 'D1',
    tipe: 'Selfie',
    timestampIso: '2026-12-10T08:15:30.000Z',
  });
  assert.equal(
    selfiePath,
    'Management_Mess_Housing/Lampiran_Foto/K10/D1/D1_Selfie_20261210_081530.jpg',
  );

  const nextId = generateRequestId('D1', '2026-12-10', [
    'REQ-D1-20261210-0001',
    'REQ-D1-20261210-0004',
  ]);
  assert.equal(nextId, 'REQ-D1-20261210-0005');

  const lines = formatTimeMarkLines({
    nomorRumah: 'D1',
    namaBarang: 'Kasur Busa',
    jenisDokumentasi: 'Pengajuan Inventaris',
    serverTimeIso: '2026-12-10T08:15:30.000Z',
  });
  assert.equal(lines[0], 'MANAGEMENT MESS HOUSING');
  assert.match(lines[1], /Rumah: D1/);
  assert.match(lines[2], /Barang: Kasur Busa/);
  assert.match(lines[3], /Server Time:/);
});
