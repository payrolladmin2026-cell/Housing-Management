// Complete standalone Google Apps Script backend (Kode.gs.txt) and enterprise documentation files
// packaged cleanly for export in Pengaturan Sistem -> Paket Deployment & Dokumentasi.

export const KODE_GS_CONTENT = `/**
 * ============================================================================
 * MANAGEMENT MESS HOUSING — GOOGLE APPS SCRIPT BACKEND (Kode.gs)
 * ============================================================================
 * Enterprise Housing Management System + 3D/2D Builder + QR House Access
 * Integrasi Google Sheets (15 Tabel) + Google Drive Privat + LockService
 */

var ROOT_FOLDER_NAME = 'Management Mess Housing - Dokumentasi';
var SPREADSHEET_NAME = 'Management Mess Housing - Database';
var SESSION_TTL_SECONDS = 8 * 3600;
var QR_SESSION_TTL_SECONDS = 2 * 3600;

var SCHEMAS = {
  Users: ['User_ID','Nama_Lengkap','Password_Hash','Password_Salt','Role','Wilayah','Status_Aktif','Created_At','Updated_At'],
  Wilayah: ['Wilayah_ID','Kode_Wilayah','Nama_Wilayah','Keterangan','Status_Aktif','Created_At','Updated_At'],
  Master_Unit: ['Master_Unit_ID','Wilayah','Nomor_Rumah','Nama_Unit','Kategori_Mess','Jumlah_Kamar','Kapasitas_Maksimum','Status_Unit','QR_ID','QR_Status','Created_At','Updated_At'],
  Room_Master: ['Room_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','Nama_Kamar','Kapasitas','Posisi_Denah','Status_Kamar'],
  Penghuni: ['Penghuni_ID','Nama','Nomor_Identitas','Jabatan','Wilayah','Master_Unit_ID','Nomor_Rumah','Nomor_Kamar','Tanggal_Masuk','Tanggal_Keluar','Status_Penghuni'],
  Inventaris: ['Inventory_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','Kode_Barang','Nama_Barang','Kategori_Barang','Jumlah','Lokasi_Kamar','Tanggal_Masuk_Barang','Kondisi_Barang','Status_Barang','Keterangan','Foto_Dokumentasi','Created_At','Updated_At'],
  QR_Code: ['QR_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','QR_Token_Hash','QR_URL','Status','Created_At','Updated_At'],
  QR_Access_Log: ['Access_ID','QR_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','Nama','Jabatan','Selfie_File_ID','Client_Capture_Time','Server_Received_At','Access_Status'],
  Map_Layout: ['Object_ID','Wilayah','Object_Type','Master_Unit_ID','Object_Name','Position_X','Position_Y','Position_Z','Rotation_X','Rotation_Y','Rotation_Z','Scale_X','Scale_Y','Scale_Z','Updated_By','Updated_At','Layout_Version'],
  Pengajuan: ['Pengajuan_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','Nama_Pengaju','Jabatan','Tanggal_Pengajuan','Jenis_Pengajuan','Status','Pemeriksa','Waktu_Pemeriksaan','Catatan_Pemeriksaan','Server_Received_At','Created_At','Updated_At'],
  Pengajuan_Detail: ['Detail_ID','Pengajuan_ID','Inventory_ID','Nama_Barang','Lokasi_Kamar','Jumlah_Barang','Tanggal_Masuk_Barang','Kondisi_Barang','Keterangan_Kerusakan','Alasan_Pengajuan'],
  Lampiran: ['Lampiran_ID','Pengajuan_ID','Master_Unit_ID','Wilayah','Nomor_Rumah','Tipe_Dokumentasi','Drive_File_ID','Nama_File','Time_Mark_Text','Client_Capture_Time','Server_Received_At'],
  Monitoring_History: ['History_ID','Pengajuan_ID','Status_Sebelumnya','Status_Baru','Pemeriksa','Role_Pemeriksa','Waktu_Pemeriksaan','Catatan'],
  App_Config: ['Config_Key','Config_Value','Updated_By','Updated_At'],
  Activity_Log: ['Log_ID','Actor_ID','Actor_Role','Action','Target_Entity','Detail','Timestamp']
};

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === 'api') {
    return jsonResponse({ ok: true, app: 'Management Mess Housing', serverTime: new Date().toISOString() });
  }
  var template = HtmlService.createTemplateFromFile('index');
  return template.evaluate()
    .setTitle('Management Mess Housing')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || '{}');
    var action = payload.action || '';
    switch (action) {
      case 'getServerTime':
        return jsonResponse({ iso: new Date().toISOString() });
      case 'login':
        return jsonResponse(loginUser(payload.userId, payload.password));
      case 'resolveQr':
        return jsonResponse(resolveQrUnit(payload.qrId, payload.token));
      case 'submitQrAccess':
        return jsonResponse(submitQrAccess(payload));
      case 'submitQrRequest':
        return jsonResponse(submitQrInventoryRequest(payload));
      case 'saveMapLayout':
        return jsonResponse(saveMapLayout(payload.sessionToken, payload.wilayah, payload.expectedVersion, payload.objects));
      case 'updateMonitoringStatus':
        return jsonResponse(updateMonitoringStatus(payload.sessionToken, payload.pengajuanId, payload.statusBaru, payload.catatan));
      default:
        return jsonResponse({ error: 'Action tidak dikenal: ' + action }, 400);
    }
  } catch (err) {
    return jsonResponse({ error: err.message || String(err) }, 500);
  }
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function setupDatabaseAndDrive() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var root = getOrCreateFolder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
    getOrCreateFolder_(root, 'QR_Code');
    getOrCreateFolder_(root, 'Selfie_Akses');
    getOrCreateFolder_(root, 'Pengajuan_Inventaris');
    getOrCreateFolder_(root, 'Laporan_Excel');
    getOrCreateFolder_(root, 'Dokumentasi_Sistem');

    var ss = getSpreadsheet_(root);
    Object.keys(SCHEMAS).forEach(function(tabName) {
      var sheet = ss.getSheetByName(tabName);
      if (!sheet) {
        sheet = ss.insertSheet(tabName);
      }
      if (sheet.getLastRow() === 0) {
        sheet.appendRow(SCHEMAS[tabName]);
        sheet.setFrozenRows(1);
      }
    });
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
    PropertiesService.getScriptProperties().setProperty('ROOT_FOLDER_ID', root.getId());
    return { spreadsheetId: ss.getId(), rootFolderId: root.getId() };
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function getSpreadsheet_(rootFolder) {
  var savedId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (savedId) {
    try { return SpreadsheetApp.openById(savedId); } catch (e) {}
  }
  var files = rootFolder.getFilesByName(SPREADSHEET_NAME);
  if (files.hasNext()) {
    return SpreadsheetApp.open(files.next());
  }
  var ss = SpreadsheetApp.create(SPREADSHEET_NAME);
  var file = DriveApp.getFileById(ss.getId());
  file.moveTo(rootFolder);
  return ss;
}

function getSs_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Database belum diinisialisasi. Jalankan setupDatabaseAndDrive() terlebih dahulu.');
  return SpreadsheetApp.openById(id);
}

function readTable_(sheetName) {
  var sheet = getSs_().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = values[i][j] === undefined ? '' : String(values[i][j]);
    }
    rows.push(obj);
  }
  return rows;
}

function appendRow_(sheetName, obj) {
  var headers = SCHEMAS[sheetName];
  var sheet = getSs_().getSheetByName(sheetName);
  var row = headers.map(function(h) { return obj[h] !== undefined ? obj[h] : ''; });
  sheet.appendRow(row);
}

function sha256Hex_(input) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  return bytes.map(function(b) {
    var hex = (b & 0xff).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

function hashPasswordGas_(password, salt) {
  // Iterated SHA-256 key stretching compatible with Google Apps Script runtime
  var acc = salt + ':' + password;
  for (var i = 0; i < 2000; i++) {
    acc = sha256Hex_(acc + ':' + salt);
  }
  return acc;
}

function constantTimeEquals_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function createInitialAdmin(userId, namaLengkap, password) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var users = readTable_('Users');
    if (users.length > 0) throw new Error('Admin sudah terdaftar.');
    var salt = Utilities.getUuid().replace(/-/g, '');
    var hash = hashPasswordGas_(password, salt);
    var now = new Date().toISOString();
    appendRow_('Users', {
      User_ID: userId,
      Nama_Lengkap: namaLengkap,
      Password_Hash: hash,
      Password_Salt: salt,
      Role: 'Admin',
      Wilayah: 'ALL',
      Status_Aktif: 'Aktif',
      Created_At: now,
      Updated_At: now
    });
    return { ok: true, userId: userId };
  } finally {
    lock.releaseLock();
  }
}

function loginUser(userId, password) {
  var users = readTable_('Users');
  var user = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].User_ID.toLowerCase() === String(userId || '').trim().toLowerCase()) {
      user = users[i];
      break;
    }
  }
  if (!user) throw new Error('User ID atau Password salah.');
  if (user.Status_Aktif !== 'Aktif') throw new Error('Akun pengguna nonaktif.');
  var computed = hashPasswordGas_(password, user.Password_Salt);
  if (!constantTimeEquals_(computed, user.Password_Hash)) {
    throw new Error('User ID atau Password salah.');
  }

  var token = Utilities.getUuid() + '-' + sha256Hex_(user.User_ID + ':' + Date.now()).slice(0, 16);
  var cache = CacheService.getScriptCache();
  cache.put('SESSION_' + token, JSON.stringify({
    userId: user.User_ID,
    namaLengkap: user.Nama_Lengkap,
    role: user.Role,
    wilayah: user.Wilayah
  }), SESSION_TTL_SECONDS);

  return {
    token: token,
    user: {
      User_ID: user.User_ID,
      Nama_Lengkap: user.Nama_Lengkap,
      Role: user.Role,
      Wilayah: user.Wilayah
    }
  };
}

function requireStaff_(sessionToken) {
  var raw = CacheService.getScriptCache().get('SESSION_' + sessionToken);
  if (!raw) throw new Error('Sesi tidak valid atau kedaluwarsa.');
  return JSON.parse(raw);
}

function resolveQrUnit(qrId, rawToken) {
  var qrs = readTable_('QR_Code');
  var qr = null;
  for (var i = 0; i < qrs.length; i++) {
    if (qrs[i].QR_ID === qrId) { qr = qrs[i]; break; }
  }
  if (!qr || qr.Status !== 'Aktif') throw new Error('QR Code tidak aktif atau tidak ditemukan.');
  if (!constantTimeEquals_(sha256Hex_(rawToken), qr.QR_Token_Hash)) {
    throw new Error('Token QR tidak valid.');
  }
  var units = readTable_('Master_Unit');
  for (var j = 0; j < units.length; j++) {
    if (units[j].Master_Unit_ID === qr.Master_Unit_ID) {
      return { qrId: qr.QR_ID, unit: units[j] };
    }
  }
  throw new Error('Unit rumah tidak ditemukan.');
}

function saveBase64ImageToPrivateFolder_(folder, fileName, dataUrl) {
  var parts = String(dataUrl || '').split(',');
  var base64 = parts.length > 1 ? parts[1] : parts[0];
  var bytes = Utilities.base64Decode(base64);
  var blob = Utilities.newBlob(bytes, 'image/jpeg', fileName);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  return file.getId();
}

function submitQrAccess(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var resolved = resolveQrUnit(payload.qrId, payload.token);
    var unit = resolved.unit;
    if (unit.Master_Unit_ID !== payload.masterUnitId || unit.Nomor_Rumah.toUpperCase() !== String(payload.nomorRumah || '').trim().toUpperCase()) {
      throw new Error('Nomor rumah tidak sesuai dengan QR yang dipindai.');
    }
    var rootId = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
    var root = DriveApp.getFolderById(rootId);
    var selfieRoot = getOrCreateFolder_(root, 'Selfie_Akses');
    var wilayahDir = getOrCreateFolder_(selfieRoot, unit.Wilayah);
    var nowIso = new Date().toISOString();
    var ts = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmmss');
    var fileId = saveBase64ImageToPrivateFolder_(wilayahDir, unit.Nomor_Rumah + '_Selfie_' + ts + '.jpg', payload.selfieDataUrl);

    var accessId = 'ACC-' + Date.now();
    appendRow_('QR_Access_Log', {
      Access_ID: accessId,
      QR_ID: resolved.qrId,
      Master_Unit_ID: unit.Master_Unit_ID,
      Wilayah: unit.Wilayah,
      Nomor_Rumah: unit.Nomor_Rumah,
      Nama: payload.nama,
      Jabatan: payload.jabatan,
      Selfie_File_ID: fileId,
      Client_Capture_Time: payload.clientCaptureTime || '',
      Server_Received_At: nowIso,
      Access_Status: 'Berhasil'
    });

    var qrSessionToken = Utilities.getUuid();
    CacheService.getScriptCache().put('QRSESS_' + qrSessionToken, JSON.stringify({
      accessId: accessId,
      qrId: resolved.qrId,
      masterUnitId: unit.Master_Unit_ID,
      wilayah: unit.Wilayah,
      nomorRumah: unit.Nomor_Rumah,
      nama: payload.nama,
      jabatan: payload.jabatan
    }), QR_SESSION_TTL_SECONDS);

    return { qrSessionToken: qrSessionToken, unit: unit };
  } finally {
    lock.releaseLock();
  }
}

function submitQrInventoryRequest(payload) {
  var rawSess = CacheService.getScriptCache().get('QRSESS_' + payload.qrSessionToken);
  if (!rawSess) throw new Error('Sesi QR kedaluwarsa.');
  var sess = JSON.parse(rawSess);
  if (sess.masterUnitId !== payload.masterUnitId || sess.nomorRumah !== payload.nomorRumah) {
    throw new Error('Akses rumah tidak cocok.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var nowIso = new Date().toISOString();
    var dateTag = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd');
    var existing = readTable_('Pengajuan');
    var reqId = 'REQ-' + sess.nomorRumah + '-' + dateTag + '-' + String(existing.length + 1).padStart(4, '0');

    var rootId = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
    var root = DriveApp.getFolderById(rootId);
    var reqRoot = getOrCreateFolder_(root, 'Pengajuan_Inventaris');
    var wilayahDir = getOrCreateFolder_(reqRoot, sess.wilayah);
    var houseDir = getOrCreateFolder_(wilayahDir, sess.nomorRumah);

    var ts = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmmss');
    var fileName = sess.nomorRumah + '_Inventaris_' + String(payload.namaBarang || 'Barang').replace(/[^a-zA-Z0-9]/g, '_') + '_' + ts + '.jpg';
    var fileId = saveBase64ImageToPrivateFolder_(houseDir, fileName, payload.photoDataUrl);

    appendRow_('Pengajuan', {
      Pengajuan_ID: reqId,
      Master_Unit_ID: sess.masterUnitId,
      Wilayah: sess.wilayah,
      Nomor_Rumah: sess.nomorRumah,
      Nama_Pengaju: sess.nama,
      Jabatan: sess.jabatan,
      Tanggal_Pengajuan: nowIso.slice(0, 10),
      Jenis_Pengajuan: payload.jenisPengajuan,
      Status: 'Baru',
      Pemeriksa: '',
      Waktu_Pemeriksaan: '',
      Catatan_Pemeriksaan: '',
      Server_Received_At: nowIso,
      Created_At: nowIso,
      Updated_At: nowIso
    });

    appendRow_('Pengajuan_Detail', {
      Detail_ID: 'DET-' + Date.now(),
      Pengajuan_ID: reqId,
      Inventory_ID: payload.inventoryId || '',
      Nama_Barang: payload.namaBarang,
      Lokasi_Kamar: payload.lokasiKamar || 'Kamar 1',
      Jumlah_Barang: payload.jumlahBarang || 1,
      Tanggal_Masuk_Barang: payload.tanggalMasukBarang || '',
      Kondisi_Barang: payload.kondisiBarang || 'Rusak',
      Keterangan_Kerusakan: payload.keteranganKerusakan,
      Alasan_Pengajuan: payload.alasanPengajuan
    });

    appendRow_('Lampiran', {
      Lampiran_ID: 'LAM-' + Date.now(),
      Pengajuan_ID: reqId,
      Master_Unit_ID: sess.masterUnitId,
      Wilayah: sess.wilayah,
      Nomor_Rumah: sess.nomorRumah,
      Tipe_Dokumentasi: 'Inventaris_Rusak',
      Drive_File_ID: fileId,
      Nama_File: fileName,
      Time_Mark_Text: 'MANAGEMENT MESS HOUSING | ' + sess.nomorRumah + ' | ' + nowIso,
      Client_Capture_Time: payload.clientCaptureTime || '',
      Server_Received_At: nowIso
    });

    return { requestId: reqId, serverReceivedAt: nowIso };
  } finally {
    lock.releaseLock();
  }
}

function saveMapLayout(sessionToken, wilayah, expectedVersion, objects) {
  var staff = requireStaff_(sessionToken);
  if (staff.role !== 'PA' && staff.role !== 'HROps' && staff.role !== 'Admin') {
    throw new Error('Tidak memiliki izin menyimpan denah.');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getSs_().getSheetByName('Map_Layout');
    var all = readTable_('Map_Layout');
    var currentVersion = 0;
    var kept = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].Wilayah.toUpperCase() === wilayah.toUpperCase()) {
        currentVersion = Math.max(currentVersion, Number(all[i].Layout_Version || 0));
      } else {
        kept.push(all[i]);
      }
    }
    if (expectedVersion > 0 && currentVersion !== expectedVersion) {
      throw new Error('Konflik versi denah (' + currentVersion + ' vs ' + expectedVersion + ').');
    }
    var nextVersion = currentVersion + 1;
    var now = new Date().toISOString();
    objects.forEach(function(o) {
      o.Wilayah = wilayah;
      o.Updated_By = staff.userId;
      o.Updated_At = now;
      o.Layout_Version = nextVersion;
      kept.push(o);
    });
    var headers = SCHEMAS.Map_Layout;
    sheet.clearContents();
    var rows = [headers].concat(kept.map(function(row) {
      return headers.map(function(h) { return row[h] !== undefined ? row[h] : ''; });
    }));
    sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);
    return { version: nextVersion };
  } finally {
    lock.releaseLock();
  }
}

function updateMonitoringStatus(sessionToken, pengajuanId, statusBaru, catatan) {
  var staff = requireStaff_(sessionToken);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = getSs_().getSheetByName('Pengajuan');
    var all = readTable_('Pengajuan');
    var now = new Date().toISOString();
    var prevStatus = '';
    for (var i = 0; i < all.length; i++) {
      if (all[i].Pengajuan_ID === pengajuanId) {
        prevStatus = all[i].Status;
        all[i].Status = statusBaru;
        all[i].Pemeriksa = staff.namaLengkap + ' (' + staff.role + ')';
        all[i].Waktu_Pemeriksaan = now;
        all[i].Catatan_Pemeriksaan = catatan || all[i].Catatan_Pemeriksaan;
        all[i].Updated_At = now;
        break;
      }
    }
    var headers = SCHEMAS.Pengajuan;
    sheet.clearContents();
    var rows = [headers].concat(all.map(function(row) {
      return headers.map(function(h) { return row[h] !== undefined ? row[h] : ''; });
    }));
    sheet.getRange(1, 1, rows.length, headers.length).setValues(rows);

    appendRow_('Monitoring_History', {
      History_ID: 'HIS-' + Date.now(),
      Pengajuan_ID: pengajuanId,
      Status_Sebelumnya: prevStatus,
      Status_Baru: statusBaru,
      Pemeriksa: staff.namaLengkap,
      Role_Pemeriksa: staff.role,
      Waktu_Pemeriksaan: now,
      Catatan: catatan || ''
    });
    return { ok: true, status: statusBaru };
  } finally {
    lock.releaseLock();
  }
}
`;

export const DOCS_FILES: Record<string, string> = {
  'Dokumentasi/Panduan_Instalasi.txt': `PANDUAN INSTALASI — MANAGEMENT MESS HOUSING
==========================================
1. Siapkan akun Google Workspace / Google Drive dan Google Sheets.
2. Buka https://script.google.com dan buat Project baru bernama "Management Mess Housing".
3. Salin seluruh isi file Kode.gs.txt ke dalam file Code.gs pada Apps Script Editor.
4. Jalankan fungsi setupDatabaseAndDrive() satu kali dari Apps Script Editor untuk membuat:
   - Folder Google Drive: "Management Mess Housing - Dokumentasi"
   - Subfolder: QR_Code, Selfie_Akses, Pengajuan_Inventaris, Laporan_Excel, Dokumentasi_Sistem
   - Spreadsheet Google Sheets: "Management Mess Housing - Database" beserta 15 tabel schema.
5. Buat akun Administrator pertama melalui fungsi createInitialAdmin('admin01', 'Administrator Utama', 'PasswordKuatAnda!') atau melalui form First-Run Admin Setup pada aplikasi web.`,

  'Dokumentasi/Panduan_Deployment.txt': `PANDUAN DEPLOYMENT — MANAGEMENT MESS HOUSING
===========================================
OPSI A: DEPLOY FULL-STACK WEB APP (DIREKOMENDASIKAN)
1. Jalankan "npm install" lalu "npm run build".
2. Pastikan variabel environment PORT=3000 dan APP_URL mengarah ke domain HTTPS aktif.
3. Aktifkan Google Workspace OAuth (Google Sheets API & Google Drive API v3).
4. Jalankan server dengan "npm start" (node server.ts).
5. Login menggunakan akun Google Workspace lalu selesaikan First-Run Admin Setup.

OPSI B: GOOGLE APPS SCRIPT WEB APP
1. Pada Apps Script Editor, klik Deploy -> New deployment -> Web app.
2. Execute as: Me (pemilik folder Drive & Spreadsheet).
3. Who has access: Anyone (agar kamera smartphone dapat memindai QR tanpa login Google, sementara validasi akses tetap dikunci oleh QR Token + Sesi Server).
4. Salin URL Web App (/exec) ke menu Pengaturan Sistem -> Integrasi Google Apps Script.`,

  'Dokumentasi/Struktur_Database.txt': `STRUKTUR DATABASE GOOGLE SHEETS — MANAGEMENT MESS HOUSING
=========================================================
1. Users: User_ID, Nama_Lengkap, Password_Hash, Password_Salt, Role (KTU|PA|HROps|Admin), Wilayah, Status_Aktif, Created_At, Updated_At
2. Wilayah: Wilayah_ID, Kode_Wilayah, Nama_Wilayah, Keterangan, Status_Aktif, Created_At, Updated_At
3. Master_Unit: Master_Unit_ID, Wilayah, Nomor_Rumah, Nama_Unit, Kategori_Mess, Jumlah_Kamar, Kapasitas_Maksimum, Status_Unit, QR_ID, QR_Status, Created_At, Updated_At
4. Room_Master: Room_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, Nama_Kamar, Kapasitas, Posisi_Denah, Status_Kamar
5. Penghuni: Penghuni_ID, Nama, Nomor_Identitas, Jabatan, Wilayah, Master_Unit_ID, Nomor_Rumah, Nomor_Kamar, Tanggal_Masuk, Tanggal_Keluar, Status_Penghuni
6. Inventaris: Inventory_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, Kode_Barang, Nama_Barang, Kategori_Barang, Jumlah, Lokasi_Kamar, Tanggal_Masuk_Barang, Kondisi_Barang, Status_Barang, Keterangan, Foto_Dokumentasi, Created_At, Updated_At
7. QR_Code: QR_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, QR_Token_Hash, QR_URL, Status, Created_At, Updated_At
8. QR_Access_Log: Access_ID, QR_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, Nama, Jabatan, Selfie_File_ID, Client_Capture_Time, Server_Received_At, Access_Status
9. Map_Layout: Object_ID, Wilayah, Object_Type, Master_Unit_ID, Object_Name, Position_X, Position_Y, Position_Z, Rotation_X, Rotation_Y, Rotation_Z, Scale_X, Scale_Y, Scale_Z, Updated_By, Updated_At, Layout_Version
10. Pengajuan: Pengajuan_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, Nama_Pengaju, Jabatan, Tanggal_Pengajuan, Jenis_Pengajuan, Status, Pemeriksa, Waktu_Pemeriksaan, Catatan_Pemeriksaan, Server_Received_At, Created_At, Updated_At
11. Pengajuan_Detail: Detail_ID, Pengajuan_ID, Inventory_ID, Nama_Barang, Lokasi_Kamar, Jumlah_Barang, Tanggal_Masuk_Barang, Kondisi_Barang, Keterangan_Kerusakan, Alasan_Pengajuan
12. Lampiran: Lampiran_ID, Pengajuan_ID, Master_Unit_ID, Wilayah, Nomor_Rumah, Tipe_Dokumentasi, Drive_File_ID, Nama_File, Time_Mark_Text, Client_Capture_Time, Server_Received_At
13. Monitoring_History: History_ID, Pengajuan_ID, Status_Sebelumnya, Status_Baru, Pemeriksa, Role_Pemeriksa, Waktu_Pemeriksaan, Catatan
14. App_Config: Config_Key, Config_Value, Updated_By, Updated_At
15. Activity_Log: Log_ID, Actor_ID, Actor_Role, Action, Target_Entity, Detail, Timestamp`,

  'Dokumentasi/Panduan_Penggunaan.txt': `PANDUAN PENGGUNAAN — MANAGEMENT MESS HOUSING
============================================
1. Dashboard: Ringkasan jumlah unit aktif, penghuni, inventaris bermasalah, dan pengajuan terbaru.
2. Manajemen Rumah: Mengelola Wilayah, Master Unit (otomatis menerbitkan QR Code unik), Penghuni, Inventaris, dan Cetak QR.
3. 3D & 2D Builder Map: Mode View untuk inspeksi denah kompleks dan detail rumah; Mode Edit (PA/HROps/Admin) untuk menempatkan bangunan & objek lingkungan (Select, Move, Clone, Delete, Rotate R, Undo/Redo, Grid/Snap, 2D/3D).
4. Monitoring Pengajuan: Memeriksa pengajuan, memverifikasi foto melalui lightbox aman (zoom tanpa tombol unduh), dan memperbarui status tindak lanjut.
5. Laporan & Download Lampiran: Filter tanggal/wilayah, ringkasan jumlah, unduh Excel (.xlsx), ZIP foto terstruktur, atau Paket Lengkap.
6. Pengaturan Sistem: Manajemen akun pengguna (Admin) dan integrasi API.`,

  'Dokumentasi/Panduan_QR_dan_Kamera.txt': `PANDUAN QR CODE DAN KAMERA LANGSUNG
====================================
1. Setiap rumah memiliki QR_ID dan token acak 24-byte (disimpan sebagai hash SHA-256).
2. Pemindaian QR melalui kamera smartphone membuka halaman khusus rumah tersebut (misal Rumah D1).
3. Pengguna wajib mengisi Nama, Jabatan, konfirmasi Nomor Rumah, dan mengambil Selfie langsung melalui kamera depan (getUserMedia facingMode: "user").
4. Tidak ada opsi upload galeri pada selfie maupun foto pengajuan barang.
5. Foto barang rusak diambil melalui kamera belakang (facingMode: "environment") dan langsung diberi stempel Time Mark berbasis waktu server otoritatif.`,

  'Dokumentasi/Panduan_Monitoring_Pengajuan.txt': `PANDUAN MONITORING PENGAJUAN (PA & HROPS)
=========================================
1. Status pengajuan: Baru -> Dalam Pemeriksaan -> Disetujui / Ditolak -> Dalam Tindak Lanjut -> Selesai.
2. Klik "Periksa" pada baris pengajuan untuk melihat detail barang, riwayat pemeriksaan, dan dokumentasi foto.
3. Semua perubahan status mencatat nama pemeriksa, role, waktu server, dan catatan ke tabel Monitoring_History.`,

  'Dokumentasi/Panduan_Download_Lampiran.txt': `PANDUAN DOWNLOAD EXCEL & LAMPIRAN ZIP
=====================================
1. Buka menu "Laporan & Download Lampiran".
2. Tentukan Tanggal Mulai, Tanggal Akhir, Wilayah, Nomor Rumah, Jenis, dan Status.
3. Periksa ringkasan jumlah pengajuan, rumah, dan foto sebelum mengunduh.
4. Klik "Download Excel" untuk laporan .xlsx, "Download Foto (ZIP)" untuk seluruh selfie & dokumentasi barang pada periode tersebut, atau "Download Paket Lengkap" untuk menggabungkan keduanya.`,
};
