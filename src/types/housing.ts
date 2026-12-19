export type UserRole = 'KTU' | 'PA' | 'HROps' | 'Admin';

export type KategoriMess = 'Mess Couple' | 'Mess Single' | 'Mess MM' | 'GH';

export type StatusUnit = 'Tersedia' | 'Terisi' | 'Perbaikan' | 'Nonaktif';

export type KondisiBarang = 'Baik' | 'Perlu Perbaikan' | 'Rusak' | 'Tidak Tersedia';

export type StatusPengajuan =
  | 'Baru'
  | 'Dalam Pemeriksaan'
  | 'Disetujui'
  | 'Ditolak'
  | 'Dalam Tindak Lanjut'
  | 'Selesai';

export type JenisPengajuan =
  | 'Penggantian Inventaris'
  | 'Perbaikan Barang Rusak'
  | 'Penambahan Inventaris';

export type BuilderObjectType =
  | 'Unit'
  | 'Jalan Kompleks'
  | 'Pos Keamanan'
  | 'Taman'
  | 'Pohon'
  | 'Kantor Wilayah';

export interface StaffUser {
  User_ID: string;
  Nama_Lengkap: string;
  Role: UserRole;
  Wilayah: string; // 'ALL' or comma-separated wilayah codes e.g. 'K10,K13'
  Status_Aktif: 'Aktif' | 'Nonaktif';
  Created_At: string;
  Updated_At: string;
}

export interface StaffSession {
  token: string;
  user: StaffUser;
  expiresAt: string;
}

export interface WilayahRecord {
  Wilayah_ID: string;
  Kode_Wilayah: string;
  Nama_Wilayah: string;
  Keterangan: string;
  Status_Aktif: 'Aktif' | 'Nonaktif';
  Created_At: string;
  Updated_At: string;
}

export interface MasterUnit {
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Nama_Unit: string;
  Kategori_Mess: KategoriMess;
  Jumlah_Kamar: number;
  Kapasitas_Maksimum: number;
  Status_Unit: StatusUnit;
  QR_ID: string;
  QR_Status: 'Aktif' | 'Nonaktif' | 'Belum Dibuat';
  Created_At: string;
  Updated_At: string;
}

export interface RoomMaster {
  Room_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Nama_Kamar: string;
  Kapasitas: number;
  Posisi_Denah: string; // JSON string or grid slot e.g. "0,0"
  Status_Kamar: 'Tersedia' | 'Terisi' | 'Perbaikan';
}

export interface PenghuniRecord {
  Penghuni_ID: string;
  Nama: string;
  Nomor_Identitas: string;
  Jabatan: string;
  Wilayah: string;
  Master_Unit_ID: string;
  Nomor_Rumah: string;
  Nomor_Kamar: string;
  Tanggal_Masuk: string;
  Tanggal_Keluar: string;
  Status_Penghuni: 'Aktif' | 'Keluar' | 'Cuti';
}

export interface InventarisItem {
  Inventory_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Kode_Barang: string;
  Nama_Barang: string;
  Kategori_Barang: string;
  Jumlah: number;
  Lokasi_Kamar: string;
  Tanggal_Masuk_Barang: string;
  Kondisi_Barang: KondisiBarang;
  Status_Barang: 'Aktif' | 'Perlu Penggantian' | 'Dalam Perbaikan' | 'Dihapuskan';
  Keterangan: string;
  Foto_Dokumentasi: string; // Drive File ID or empty
  Created_At: string;
  Updated_At: string;
}

export interface QRCodeRecord {
  QR_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  QR_Token_Hash: string;
  QR_URL: string;
  Status: 'Aktif' | 'Nonaktif';
  Created_At: string;
  Updated_At: string;
}

export interface QRAccessLog {
  Access_ID: string;
  QR_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Nama: string;
  Jabatan: string;
  Selfie_File_ID: string;
  Client_Capture_Time: string;
  Server_Received_At: string;
  Access_Status: 'Berhasil' | 'Ditolak';
}

export interface MapLayoutObject {
  Object_ID: string;
  Wilayah: string;
  Object_Type: BuilderObjectType;
  Master_Unit_ID: string;
  Object_Name: string;
  Position_X: number;
  Position_Y: number;
  Position_Z: number;
  Rotation_X: number;
  Rotation_Y: number;
  Rotation_Z: number;
  Scale_X: number;
  Scale_Y: number;
  Scale_Z: number;
  Updated_By: string;
  Updated_At: string;
  Layout_Version: number;
}

export interface PengajuanRecord {
  Pengajuan_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Nama_Pengaju: string;
  Jabatan: string;
  Tanggal_Pengajuan: string;
  Jenis_Pengajuan: JenisPengajuan;
  Status: StatusPengajuan;
  Pemeriksa: string;
  Waktu_Pemeriksaan: string;
  Catatan_Pemeriksaan: string;
  Server_Received_At: string;
  Created_At: string;
  Updated_At: string;
}

export interface PengajuanDetailRecord {
  Detail_ID: string;
  Pengajuan_ID: string;
  Inventory_ID: string;
  Nama_Barang: string;
  Lokasi_Kamar: string;
  Jumlah_Barang: number;
  Tanggal_Masuk_Barang: string;
  Kondisi_Barang: KondisiBarang;
  Keterangan_Kerusakan: string;
  Alasan_Pengajuan: string;
}

export interface LampiranRecord {
  Lampiran_ID: string;
  Pengajuan_ID: string;
  Master_Unit_ID: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Tipe_Dokumentasi: 'Selfie_Akses' | 'Inventaris_Rusak';
  Drive_File_ID: string;
  Nama_File: string;
  Time_Mark_Text: string;
  Client_Capture_Time: string;
  Server_Received_At: string;
}

export interface MonitoringHistoryRecord {
  History_ID: string;
  Pengajuan_ID: string;
  Status_Sebelumnya: string;
  Status_Baru: StatusPengajuan;
  Pemeriksa: string;
  Role_Pemeriksa: UserRole | 'SYSTEM';
  Waktu_Pemeriksaan: string;
  Catatan: string;
}

export interface AppConfigRecord {
  Config_Key: string;
  Config_Value: string;
  Updated_By: string;
  Updated_At: string;
}

export interface ActivityLogRecord {
  Log_ID: string;
  Actor_ID: string;
  Actor_Role: string;
  Action: string;
  Target_Entity: string;
  Detail: string;
  Timestamp: string;
}

export interface HouseImportPayload {
  units: Array<Record<string, unknown>>;
  penghuni: Array<Record<string, unknown>>;
  inventaris: Array<Record<string, unknown>>;
}

export interface HouseImportIssue {
  sheet: string;
  row: number;
  message: string;
}

export interface HouseImportResult {
  success: boolean;
  dryRun: boolean;
  summary: {
    units: { added: number; updated: number };
    penghuni: { added: number; updated: number };
    inventaris: { added: number; updated: number };
  };
  errors: HouseImportIssue[];
}

export interface HousingDatabaseState {
  spreadsheetId: string;
  rootFolderId: string;
  wilayah: WilayahRecord[];
  units: MasterUnit[];
  rooms: RoomMaster[];
  penghuni: PenghuniRecord[];
  inventaris: InventarisItem[];
  qrCodes: QRCodeRecord[];
  qrAccessLogs: QRAccessLog[];
  mapLayouts: MapLayoutObject[];
  pengajuan: PengajuanRecord[];
  pengajuanDetails: PengajuanDetailRecord[];
  lampiran: LampiranRecord[];
  monitoringHistory: MonitoringHistoryRecord[];
  appConfig: AppConfigRecord[];
  activityLogs: ActivityLogRecord[];
  users: StaffUser[];
}

export interface PublicHouseContext {
  unit: MasterUnit;
  rooms: RoomMaster[];
  inventaris: InventarisItem[];
  hasInteriorLayout: boolean;
  qrId: string;
}

export type AppMenuKey =
  | 'dashboard'
  | 'manajemen-rumah'
  | 'builder-map'
  | 'monitoring'
  | 'laporan'
  | 'pengaturan';
