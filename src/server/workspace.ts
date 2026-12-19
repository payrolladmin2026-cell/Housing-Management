import 'dotenv/config';
import type {
  ActivityLogRecord,
  AppConfigRecord,
  HousingDatabaseState,
  InventarisItem,
  LampiranRecord,
  MapLayoutObject,
  MasterUnit,
  MonitoringHistoryRecord,
  PengajuanDetailRecord,
  PengajuanRecord,
  PenghuniRecord,
  QRAccessLog,
  QRCodeRecord,
  RoomMaster,
  StaffUser,
  UserRole,
  WilayahRecord,
} from '../types/housing';

export const ROOT_DRIVE_FOLDER_NAME = 'Management Mess Housing - Dokumentasi';
export const SPREADSHEET_NAME = 'Management Mess Housing - Database';

export const SHEET_SCHEMAS: Record<string, string[]> = {
  Users: [
    'User_ID',
    'Nama_Lengkap',
    'Password_Hash',
    'Password_Salt',
    'Role',
    'Wilayah',
    'Status_Aktif',
    'Created_At',
    'Updated_At',
  ],
  Wilayah: [
    'Wilayah_ID',
    'Kode_Wilayah',
    'Nama_Wilayah',
    'Keterangan',
    'Status_Aktif',
    'Created_At',
    'Updated_At',
  ],
  Master_Unit: [
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Nama_Unit',
    'Kategori_Mess',
    'Jumlah_Kamar',
    'Kapasitas_Maksimum',
    'Status_Unit',
    'QR_ID',
    'QR_Status',
    'Created_At',
    'Updated_At',
  ],
  Room_Master: [
    'Room_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Nama_Kamar',
    'Kapasitas',
    'Posisi_Denah',
    'Status_Kamar',
  ],
  Penghuni: [
    'Penghuni_ID',
    'Nama',
    'Nomor_Identitas',
    'Jabatan',
    'Wilayah',
    'Master_Unit_ID',
    'Nomor_Rumah',
    'Nomor_Kamar',
    'Tanggal_Masuk',
    'Tanggal_Keluar',
    'Status_Penghuni',
  ],
  Inventaris: [
    'Inventory_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Kode_Barang',
    'Nama_Barang',
    'Kategori_Barang',
    'Jumlah',
    'Lokasi_Kamar',
    'Tanggal_Masuk_Barang',
    'Kondisi_Barang',
    'Status_Barang',
    'Keterangan',
    'Foto_Dokumentasi',
    'Created_At',
    'Updated_At',
  ],
  QR_Code: [
    'QR_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'QR_Token_Hash',
    'QR_URL',
    'Status',
    'Created_At',
    'Updated_At',
  ],
  QR_Access_Log: [
    'Access_ID',
    'QR_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Nama',
    'Jabatan',
    'Selfie_File_ID',
    'Client_Capture_Time',
    'Server_Received_At',
    'Access_Status',
  ],
  Map_Layout: [
    'Object_ID',
    'Wilayah',
    'Object_Type',
    'Master_Unit_ID',
    'Object_Name',
    'Position_X',
    'Position_Y',
    'Position_Z',
    'Rotation_X',
    'Rotation_Y',
    'Rotation_Z',
    'Scale_X',
    'Scale_Y',
    'Scale_Z',
    'Updated_By',
    'Updated_At',
    'Layout_Version',
  ],
  Pengajuan: [
    'Pengajuan_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Nama_Pengaju',
    'Jabatan',
    'Tanggal_Pengajuan',
    'Jenis_Pengajuan',
    'Status',
    'Pemeriksa',
    'Waktu_Pemeriksaan',
    'Catatan_Pemeriksaan',
    'Server_Received_At',
    'Created_At',
    'Updated_At',
  ],
  Pengajuan_Detail: [
    'Detail_ID',
    'Pengajuan_ID',
    'Inventory_ID',
    'Nama_Barang',
    'Lokasi_Kamar',
    'Jumlah_Barang',
    'Tanggal_Masuk_Barang',
    'Kondisi_Barang',
    'Keterangan_Kerusakan',
    'Alasan_Pengajuan',
  ],
  Lampiran: [
    'Lampiran_ID',
    'Pengajuan_ID',
    'Master_Unit_ID',
    'Wilayah',
    'Nomor_Rumah',
    'Tipe_Dokumentasi',
    'Drive_File_ID',
    'Nama_File',
    'Time_Mark_Text',
    'Client_Capture_Time',
    'Server_Received_At',
  ],
  Monitoring_History: [
    'History_ID',
    'Pengajuan_ID',
    'Status_Sebelumnya',
    'Status_Baru',
    'Pemeriksa',
    'Role_Pemeriksa',
    'Waktu_Pemeriksaan',
    'Catatan',
  ],
  App_Config: ['Config_Key', 'Config_Value', 'Updated_By', 'Updated_At'],
  Activity_Log: [
    'Log_ID',
    'Actor_ID',
    'Actor_Role',
    'Action',
    'Target_Entity',
    'Detail',
    'Timestamp',
  ],
};

// Simple in-process mutex queue to prevent concurrent Google Sheets write races
const writeQueues = new Map<string, Promise<unknown>>();

export function withWriteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  writeQueues.set(
    key,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

export interface InternalUserRow extends StaffUser {
  Password_Hash: string;
  Password_Salt: string;
}

export interface WorkspaceFolders {
  rootFolderId: string;
  qrFolderId: string;
  selfieFolderId: string;
  pengajuanFolderId: string;
  laporanFolderId: string;
  docsFolderId: string;
}

export const DEFAULT_GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbxU1vZD2CmaZJ3xOS_hF5wrV_V4JD7Xrh_y4Lj5JYQWYjiv5EsDaQiREgswbg6zgXEbuA/exec';
export const DEFAULT_SPREADSHEET_ID = '1FqtpxGv6_KxaMwe-DLgoj_BgefHf-SdAtJUAr_ut2fg';
export const DEFAULT_ROOT_FOLDER_ID = '1eFZVakO3c_qlx23BepBOq04A99G_4HAX';
export const GAS_BRIDGE_TOKEN = 'GAS_BRIDGE';

function getGasBridgeUrl(): string {
  return (process.env.GAS_WEB_APP_URL || DEFAULT_GAS_WEB_APP_URL).trim();
}

function getGasBridgeSecret(): string {
  const secret = process.env.GAS_BRIDGE_SECRET?.trim();
  if (!secret) {
    throw new Error('GAS_BRIDGE_SECRET belum dikonfigurasi pada server.');
  }
  return secret;
}

async function callGasBridge<T>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(getGasBridgeUrl(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: controller.signal,
      body: JSON.stringify({
        bridgeKey: getGasBridgeSecret(),
        spreadsheetId: DEFAULT_SPREADSHEET_ID,
        rootFolderId: DEFAULT_ROOT_FOLDER_ID,
        action,
        ...payload,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Apps Script Bridge error (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as T & { error?: string };
    if (data && typeof data === 'object' && data.error) {
      throw new Error(data.error);
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('Google Apps Script Bridge tidak merespons dalam 30 detik. Coba sinkronkan kembali.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function verifyWorkspaceScopes(_accessToken: string): Promise<void> {
  return;
}

export async function findOrCreateDriveFolder(
  _accessToken: string,
  name: string,
  parentId?: string,
): Promise<string> {
  const res = await callGasBridge<{ id: string }>('findOrCreateDriveFolder', {
    name,
    parentId: parentId || DEFAULT_ROOT_FOLDER_ID,
  });
  return res.id;
}

export async function ensureDriveFolderStructure(
  _accessToken: string,
): Promise<WorkspaceFolders> {
  return callGasBridge<WorkspaceFolders>('ensureDriveFolderStructure', {
    rootFolderId: DEFAULT_ROOT_FOLDER_ID,
  });
}

export async function ensureDatabaseSpreadsheet(
  _accessToken: string,
  _rootFolderId: string,
  preferredSpreadsheetId?: string,
): Promise<string> {
  const res = await callGasBridge<{ spreadsheetId: string }>('ensureDatabaseSpreadsheet', {
    spreadsheetId: preferredSpreadsheetId?.trim() || DEFAULT_SPREADSHEET_ID,
  });
  return res.spreadsheetId;
}

export async function readSheetObjects<T extends object>(
  _accessToken: string,
  spreadsheetId: string,
  sheetName: string,
): Promise<T[]> {
  const res = await callGasBridge<{ rows: T[] }>('readSheetObjects', {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName,
  });
  return res.rows || [];
}

export async function batchReadAllSheets(
  _accessToken: string,
  spreadsheetId: string,
  sheetNames: string[] = Object.keys(SHEET_SCHEMAS),
): Promise<Record<string, Record<string, string>[]>> {
  const allowedNames = [...new Set(sheetNames)].filter((name) => Object.prototype.hasOwnProperty.call(SHEET_SCHEMAS, name));
  if (allowedNames.length === 0) return {};
  const res = await callGasBridge<{ sheets: Record<string, Record<string, string>[]> }>(
    'batchReadAllSheets',
    {
      spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
      sheetNames: allowedNames,
    },
  );
  return res.sheets || {};
}

export async function appendSheetRow(
  _accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  rowObj: Record<string, unknown>,
): Promise<void> {
  const headers = SHEET_SCHEMAS[sheetName];
  if (!headers) throw new Error(`Unknown sheet ${sheetName}`);
  await callGasBridge('appendSheetRow', {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName,
    headers,
    rowObj,
  });
}

export async function replaceSheetRows(
  _accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  const headers = SHEET_SCHEMAS[sheetName];
  if (!headers) throw new Error(`Unknown sheet ${sheetName}`);
  await callGasBridge('replaceSheetRows', {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName,
    headers,
    rows,
  });
}

export async function uploadPrivateFileToDrive(params: {
  accessToken: string;
  folderId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ id: string; name: string }> {
  return callGasBridge<{ id: string; name: string }>('uploadFile', {
    folderId: params.folderId || DEFAULT_ROOT_FOLDER_ID,
    fileName: params.fileName,
    mimeType: params.mimeType,
    base64: params.buffer.toString('base64'),
  });
}

export async function downloadPrivateFileFromDrive(
  _accessToken: string,
  fileId: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const res = await callGasBridge<{ base64: string; contentType: string }>('downloadFile', {
    fileId,
  });
  return {
    buffer: Buffer.from(res.base64, 'base64'),
    contentType: res.contentType || 'image/jpeg',
  };
}

export function mapDatabaseState(
  spreadsheetId: string,
  rootFolderId: string,
  raw: Record<string, Record<string, string>[]>,
): { state: HousingDatabaseState; internalUsers: InternalUserRow[] } {
  const toNum = (v: string, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  const internalUsers: InternalUserRow[] = (raw.Users || []).filter((r) => String(r.User_ID || '').trim() !== '').map((r) => ({
    User_ID: r.User_ID || '',
    Nama_Lengkap: r.Nama_Lengkap || '',
    Password_Hash: r.Password_Hash || '',
    Password_Salt: r.Password_Salt || '',
    Role: (r.Role as UserRole) || 'KTU',
    Wilayah: r.Wilayah || '',
    Status_Aktif: r.Status_Aktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const users: StaffUser[] = internalUsers.map(({ Password_Hash: _h, Password_Salt: _s, ...u }) => u);

  const wilayah: WilayahRecord[] = (raw.Wilayah || []).map((r) => ({
    Wilayah_ID: r.Wilayah_ID || '',
    Kode_Wilayah: r.Kode_Wilayah || '',
    Nama_Wilayah: r.Nama_Wilayah || '',
    Keterangan: r.Keterangan || '',
    Status_Aktif: r.Status_Aktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const units: MasterUnit[] = (raw.Master_Unit || []).map((r) => ({
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Nama_Unit: r.Nama_Unit || '',
    Kategori_Mess: (r.Kategori_Mess as MasterUnit['Kategori_Mess']) || 'Mess Single',
    Jumlah_Kamar: toNum(r.Jumlah_Kamar, 1),
    Kapasitas_Maksimum: toNum(r.Kapasitas_Maksimum, 1),
    Status_Unit: (r.Status_Unit as MasterUnit['Status_Unit']) || 'Tersedia',
    QR_ID: r.QR_ID || '',
    QR_Status: (r.QR_Status as MasterUnit['QR_Status']) || 'Belum Dibuat',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const rooms: RoomMaster[] = (raw.Room_Master || []).map((r) => ({
    Room_ID: r.Room_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Nama_Kamar: r.Nama_Kamar || '',
    Kapasitas: toNum(r.Kapasitas, 1),
    Posisi_Denah: r.Posisi_Denah || '0,0',
    Status_Kamar: (r.Status_Kamar as RoomMaster['Status_Kamar']) || 'Tersedia',
  }));

  const penghuni: PenghuniRecord[] = (raw.Penghuni || []).map((r) => ({
    Penghuni_ID: r.Penghuni_ID || '',
    Nama: r.Nama || '',
    Nomor_Identitas: r.Nomor_Identitas || '',
    Jabatan: r.Jabatan || '',
    Wilayah: r.Wilayah || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Nomor_Kamar: r.Nomor_Kamar || '',
    Tanggal_Masuk: r.Tanggal_Masuk || '',
    Tanggal_Keluar: r.Tanggal_Keluar || '',
    Status_Penghuni: (r.Status_Penghuni as PenghuniRecord['Status_Penghuni']) || 'Aktif',
  }));

  const inventaris: InventarisItem[] = (raw.Inventaris || []).map((r) => ({
    Inventory_ID: r.Inventory_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Kode_Barang: r.Kode_Barang || '',
    Nama_Barang: r.Nama_Barang || '',
    Kategori_Barang: r.Kategori_Barang || '',
    Jumlah: toNum(r.Jumlah, 1),
    Lokasi_Kamar: r.Lokasi_Kamar || '',
    Tanggal_Masuk_Barang: r.Tanggal_Masuk_Barang || '',
    Kondisi_Barang: (r.Kondisi_Barang as InventarisItem['Kondisi_Barang']) || 'Baik',
    Status_Barang: (r.Status_Barang as InventarisItem['Status_Barang']) || 'Aktif',
    Keterangan: r.Keterangan || '',
    Foto_Dokumentasi: r.Foto_Dokumentasi || '',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const qrCodes: QRCodeRecord[] = (raw.QR_Code || []).map((r) => ({
    QR_ID: r.QR_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    QR_Token_Hash: r.QR_Token_Hash || '',
    QR_URL: r.QR_URL || '',
    Status: r.Status === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const qrAccessLogs: QRAccessLog[] = (raw.QR_Access_Log || []).map((r) => ({
    Access_ID: r.Access_ID || '',
    QR_ID: r.QR_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Nama: r.Nama || '',
    Jabatan: r.Jabatan || '',
    Selfie_File_ID: r.Selfie_File_ID || '',
    Client_Capture_Time: r.Client_Capture_Time || '',
    Server_Received_At: r.Server_Received_At || '',
    Access_Status: r.Access_Status === 'Ditolak' ? 'Ditolak' : 'Berhasil',
  }));

  const mapLayouts: MapLayoutObject[] = (raw.Map_Layout || []).map((r) => ({
    Object_ID: r.Object_ID || '',
    Wilayah: r.Wilayah || '',
    Object_Type: (r.Object_Type as MapLayoutObject['Object_Type']) || 'Unit',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Object_Name: r.Object_Name || '',
    Position_X: toNum(r.Position_X, 0),
    Position_Y: toNum(r.Position_Y, 0),
    Position_Z: toNum(r.Position_Z, 0),
    Rotation_X: toNum(r.Rotation_X, 0),
    Rotation_Y: toNum(r.Rotation_Y, 0),
    Rotation_Z: toNum(r.Rotation_Z, 0),
    Scale_X: toNum(r.Scale_X, 1),
    Scale_Y: toNum(r.Scale_Y, 1),
    Scale_Z: toNum(r.Scale_Z, 1),
    Updated_By: r.Updated_By || '',
    Updated_At: r.Updated_At || '',
    Layout_Version: toNum(r.Layout_Version, 1),
  }));

  const pengajuan: PengajuanRecord[] = (raw.Pengajuan || []).map((r) => ({
    Pengajuan_ID: r.Pengajuan_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Nama_Pengaju: r.Nama_Pengaju || '',
    Jabatan: r.Jabatan || '',
    Tanggal_Pengajuan: r.Tanggal_Pengajuan || '',
    Jenis_Pengajuan: (r.Jenis_Pengajuan as PengajuanRecord['Jenis_Pengajuan']) || 'Perbaikan Barang Rusak',
    Status: (r.Status as PengajuanRecord['Status']) || 'Baru',
    Pemeriksa: r.Pemeriksa || '',
    Waktu_Pemeriksaan: r.Waktu_Pemeriksaan || '',
    Catatan_Pemeriksaan: r.Catatan_Pemeriksaan || '',
    Server_Received_At: r.Server_Received_At || '',
    Created_At: r.Created_At || '',
    Updated_At: r.Updated_At || '',
  }));

  const pengajuanDetails: PengajuanDetailRecord[] = (raw.Pengajuan_Detail || []).map((r) => ({
    Detail_ID: r.Detail_ID || '',
    Pengajuan_ID: r.Pengajuan_ID || '',
    Inventory_ID: r.Inventory_ID || '',
    Nama_Barang: r.Nama_Barang || '',
    Lokasi_Kamar: r.Lokasi_Kamar || '',
    Jumlah_Barang: toNum(r.Jumlah_Barang, 1),
    Tanggal_Masuk_Barang: r.Tanggal_Masuk_Barang || '',
    Kondisi_Barang: (r.Kondisi_Barang as PengajuanDetailRecord['Kondisi_Barang']) || 'Rusak',
    Keterangan_Kerusakan: r.Keterangan_Kerusakan || '',
    Alasan_Pengajuan: r.Alasan_Pengajuan || '',
  }));

  const lampiran: LampiranRecord[] = (raw.Lampiran || []).map((r) => ({
    Lampiran_ID: r.Lampiran_ID || '',
    Pengajuan_ID: r.Pengajuan_ID || '',
    Master_Unit_ID: r.Master_Unit_ID || '',
    Wilayah: r.Wilayah || '',
    Nomor_Rumah: r.Nomor_Rumah || '',
    Tipe_Dokumentasi: (r.Tipe_Dokumentasi as LampiranRecord['Tipe_Dokumentasi']) || 'Inventaris_Rusak',
    Drive_File_ID: r.Drive_File_ID || '',
    Nama_File: r.Nama_File || '',
    Time_Mark_Text: r.Time_Mark_Text || '',
    Client_Capture_Time: r.Client_Capture_Time || '',
    Server_Received_At: r.Server_Received_At || '',
  }));

  const monitoringHistory: MonitoringHistoryRecord[] = (raw.Monitoring_History || []).map((r) => ({
    History_ID: r.History_ID || '',
    Pengajuan_ID: r.Pengajuan_ID || '',
    Status_Sebelumnya: r.Status_Sebelumnya || '',
    Status_Baru: (r.Status_Baru as MonitoringHistoryRecord['Status_Baru']) || 'Baru',
    Pemeriksa: r.Pemeriksa || '',
    Role_Pemeriksa: (r.Role_Pemeriksa as MonitoringHistoryRecord['Role_Pemeriksa']) || 'SYSTEM',
    Waktu_Pemeriksaan: r.Waktu_Pemeriksaan || '',
    Catatan: r.Catatan || '',
  }));

  const appConfig: AppConfigRecord[] = (raw.App_Config || []).map((r) => ({
    Config_Key: r.Config_Key || '',
    Config_Value: r.Config_Value || '',
    Updated_By: r.Updated_By || '',
    Updated_At: r.Updated_At || '',
  }));

  const activityLogs: ActivityLogRecord[] = (raw.Activity_Log || []).map((r) => ({
    Log_ID: r.Log_ID || '',
    Actor_ID: r.Actor_ID || '',
    Actor_Role: r.Actor_Role || '',
    Action: r.Action || '',
    Target_Entity: r.Target_Entity || '',
    Detail: r.Detail || '',
    Timestamp: r.Timestamp || '',
  }));

  return {
    state: {
      spreadsheetId,
      rootFolderId,
      wilayah,
      units,
      rooms,
      penghuni,
      inventaris,
      qrCodes,
      qrAccessLogs,
      mapLayouts,
      pengajuan,
      pengajuanDetails,
      lampiran,
      monitoringHistory,
      appConfig,
      activityLogs,
      users,
    },
    internalUsers,
  };
}
