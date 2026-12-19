// server.ts
import crypto2 from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import dotenv from "dotenv";

// src/lib/builder.ts
function detectLayoutConflict(currentVersion, expectedVersion) {
  return currentVersion !== expectedVersion;
}
function generateDefaultRoomsForUnit(unit) {
  const count = Math.max(1, Math.min(12, Math.floor(unit.Jumlah_Kamar || 1)));
  const capPerRoom = unit.Kategori_Mess === "Mess Couple" ? 2 : 1;
  const cols = Math.ceil(Math.sqrt(count));
  const rooms = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    rooms.push({
      Room_ID: `RM-${unit.Wilayah}-${unit.Nomor_Rumah}-${i + 1}`,
      Master_Unit_ID: unit.Master_Unit_ID,
      Wilayah: unit.Wilayah,
      Nomor_Rumah: unit.Nomor_Rumah,
      Nama_Kamar: `Kamar ${i + 1}`,
      Kapasitas: capPerRoom,
      Posisi_Denah: `${col},${row}`,
      Status_Kamar: "Tersedia"
    });
  }
  return rooms;
}

// src/lib/qr.ts
function buildQrAccessUrl(baseOrigin, qrId, rawToken) {
  const cleanOrigin = baseOrigin.replace(/\/+$/, "");
  const params = new URLSearchParams({
    qr: qrId,
    t: rawToken
  });
  return `${cleanOrigin}/?${params.toString()}`;
}
function validateQrHouseMatch(params) {
  const expId = (params.expectedUnitId || "").trim();
  const subId = (params.submittedUnitId || "").trim();
  const expHouse = (params.expectedNomorRumah || "").trim().toUpperCase();
  const subHouse = (params.submittedNomorRumah || "").trim().toUpperCase();
  if (!expId || !subId || !expHouse || !subHouse) return false;
  return expId === subId && expHouse === subHouse;
}

// src/lib/rbac.ts
var ROLE_MATRIX = {
  KTU: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    // scoped to wilayah
    canEditBuilderMap: false,
    canSaveLayout: false,
    canViewMonitoring: true,
    // scoped to wilayah
    canUpdateMonitoringStatus: true,
    // scoped to wilayah
    canDownloadReports: true,
    // scoped to wilayah
    canManageApiSettings: false,
    canManageSystemSettings: false,
    canManageUsers: false
  },
  PA: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: false,
    canManageSystemSettings: false,
    canManageUsers: false
  },
  HROps: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: false,
    canManageSystemSettings: true,
    canManageUsers: false
  },
  Admin: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: true,
    canManageSystemSettings: true,
    canManageUsers: true
  }
};
function getRolePermissions(role) {
  return ROLE_MATRIX[role];
}
function parseAllowedWilayah(wilayahField) {
  const trimmed = (wilayahField || "").trim();
  if (!trimmed || trimmed.toUpperCase() === "ALL") {
    return "ALL";
  }
  return trimmed.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
}
function canAccessWilayah(user, targetWilayah) {
  if (user.Role === "Admin") return true;
  const allowed = parseAllowedWilayah(user.Wilayah);
  if (allowed === "ALL") return true;
  return allowed.includes((targetWilayah || "").trim().toUpperCase());
}
function filterByWilayahScope(user, rows) {
  if (user.Role === "Admin") return rows;
  const allowed = parseAllowedWilayah(user.Wilayah);
  if (allowed === "ALL") return rows;
  return rows.filter((row) => {
    const code = (row.Wilayah || row.Kode_Wilayah || "").trim().toUpperCase();
    return allowed.includes(code);
  });
}

// src/lib/reports.ts
function normalizeDateKey(isoOrDate) {
  if (!isoOrDate) return "";
  const match = isoOrDate.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}
function formatCompactTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "00000000_000000";
  }
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}
function sanitizeFileSegment(segment) {
  return (segment || "Item").trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "Item";
}
function generateRequestId(nomorRumah, dateIso, existingIds) {
  const house = sanitizeFileSegment(nomorRumah).toUpperCase();
  const compactDate = normalizeDateKey(dateIso).replace(/-/g, "") || "20261216";
  const prefix = `REQ-${house}-${compactDate}-`;
  let maxSeq = 0;
  for (const id of existingIds) {
    if (id.startsWith(prefix)) {
      const seq = Number.parseInt(id.slice(prefix.length), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}
function formatTimeMarkLines(params) {
  const date = new Date(params.serverTimeIso);
  const validDate = Number.isNaN(date.getTime()) ? /* @__PURE__ */ new Date() : date;
  const tanggal = validDate.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
  const waktu = validDate.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  return [
    `MANAGEMENT MESS HOUSING`,
    `Rumah: ${params.nomorRumah} | ${params.jenisDokumentasi}`,
    params.namaBarang ? `Barang: ${params.namaBarang}` : "Dokumentasi Resmi",
    `Server Time: ${tanggal} ${waktu} WIB/UTC`
  ];
}

// src/server/security.ts
import crypto from "node:crypto";
var FALLBACK_SESSION_SECRET = crypto.createHash("sha256").update("management-mess-housing::gen-lang-client-0491831803::1:35498355932:web:f3aab6b512c117961ed819").digest("hex");
function getSigningSecret() {
  return process.env.SESSION_SECRET || FALLBACK_SESSION_SECRET;
}
function generateSalt() {
  return crypto.randomBytes(16).toString("hex");
}
function hashPassword(password, salt) {
  const actualSalt = salt || generateSalt();
  const derived = crypto.scryptSync(password, actualSalt, 64).toString("hex");
  return { hash: derived, salt: actualSalt };
}
function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, "hex");
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}
function generateQrToken() {
  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = hashQrToken(rawToken);
  return { rawToken, tokenHash };
}
function hashQrToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function verifyQrToken(rawToken, storedHash) {
  if (!rawToken || !storedHash) return false;
  try {
    const actual = Buffer.from(hashQrToken(rawToken), "hex");
    const expected = Buffer.from(storedHash, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function signPayload(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySignedToken(token) {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function issueStaffSessionToken(user, ttlMs = 8 * 60 * 60 * 1e3) {
  const exp = Date.now() + ttlMs;
  const payload = {
    kind: "staff",
    userId: user.userId,
    namaLengkap: user.namaLengkap,
    role: user.role,
    wilayah: user.wilayah,
    exp
  };
  return {
    token: signPayload(payload),
    expiresAt: new Date(exp).toISOString()
  };
}
function verifyStaffSessionToken(token) {
  const payload = verifySignedToken(token);
  if (!payload || payload.kind !== "staff") return null;
  return payload;
}
function issueQrSessionToken(ctx, ttlMs = 2 * 60 * 60 * 1e3) {
  const exp = Date.now() + ttlMs;
  const payload = {
    kind: "qr",
    ...ctx,
    exp
  };
  return {
    token: signPayload(payload),
    expiresAt: new Date(exp).toISOString()
  };
}
function verifyQrSessionToken(token) {
  const payload = verifySignedToken(token);
  if (!payload || payload.kind !== "qr") return null;
  return payload;
}
function validateImageDataUrl(dataUrl, maxBytes = 5 * 1024 * 1024) {
  if (!dataUrl || typeof dataUrl !== "string") {
    return { valid: false, error: "Foto kamera wajib disertakan." };
  }
  const match = dataUrl.match(/^data:(image\/jpeg|image\/jpg|image\/png);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { valid: false, error: "Format gambar tidak valid. Gunakan kamera langsung (JPEG/PNG)." };
  }
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length < 128 || buffer.length > maxBytes) {
    return { valid: false, error: "Ukuran gambar harus antara 128 byte hingga 5 MB." };
  }
  const isJpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  const isPng = buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71;
  if (!isJpeg && !isPng) {
    return { valid: false, error: "Header biner gambar tidak valid." };
  }
  return {
    valid: true,
    buffer,
    mimeType: isPng ? "image/png" : "image/jpeg"
  };
}

// src/server/workspace.ts
import "dotenv/config";
var SHEET_SCHEMAS = {
  Users: [
    "User_ID",
    "Nama_Lengkap",
    "Password_Hash",
    "Password_Salt",
    "Role",
    "Wilayah",
    "Status_Aktif",
    "Created_At",
    "Updated_At"
  ],
  Wilayah: [
    "Wilayah_ID",
    "Kode_Wilayah",
    "Nama_Wilayah",
    "Keterangan",
    "Status_Aktif",
    "Created_At",
    "Updated_At"
  ],
  Master_Unit: [
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Nama_Unit",
    "Kategori_Mess",
    "Jumlah_Kamar",
    "Kapasitas_Maksimum",
    "Status_Unit",
    "QR_ID",
    "QR_Status",
    "Created_At",
    "Updated_At"
  ],
  Room_Master: [
    "Room_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Nama_Kamar",
    "Kapasitas",
    "Posisi_Denah",
    "Status_Kamar"
  ],
  Penghuni: [
    "Penghuni_ID",
    "Nama",
    "Nomor_Identitas",
    "Jabatan",
    "Wilayah",
    "Master_Unit_ID",
    "Nomor_Rumah",
    "Nomor_Kamar",
    "Tanggal_Masuk",
    "Tanggal_Keluar",
    "Status_Penghuni"
  ],
  Inventaris: [
    "Inventory_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Kode_Barang",
    "Nama_Barang",
    "Kategori_Barang",
    "Jumlah",
    "Lokasi_Kamar",
    "Tanggal_Masuk_Barang",
    "Kondisi_Barang",
    "Status_Barang",
    "Keterangan",
    "Foto_Dokumentasi",
    "Created_At",
    "Updated_At"
  ],
  QR_Code: [
    "QR_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "QR_Token_Hash",
    "QR_URL",
    "Status",
    "Created_At",
    "Updated_At"
  ],
  QR_Access_Log: [
    "Access_ID",
    "QR_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Nama",
    "Jabatan",
    "Selfie_File_ID",
    "Client_Capture_Time",
    "Server_Received_At",
    "Access_Status"
  ],
  Map_Layout: [
    "Object_ID",
    "Wilayah",
    "Object_Type",
    "Master_Unit_ID",
    "Object_Name",
    "Position_X",
    "Position_Y",
    "Position_Z",
    "Rotation_X",
    "Rotation_Y",
    "Rotation_Z",
    "Scale_X",
    "Scale_Y",
    "Scale_Z",
    "Updated_By",
    "Updated_At",
    "Layout_Version"
  ],
  Pengajuan: [
    "Pengajuan_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Nama_Pengaju",
    "Jabatan",
    "Tanggal_Pengajuan",
    "Jenis_Pengajuan",
    "Status",
    "Pemeriksa",
    "Waktu_Pemeriksaan",
    "Catatan_Pemeriksaan",
    "Server_Received_At",
    "Created_At",
    "Updated_At"
  ],
  Pengajuan_Detail: [
    "Detail_ID",
    "Pengajuan_ID",
    "Inventory_ID",
    "Nama_Barang",
    "Lokasi_Kamar",
    "Jumlah_Barang",
    "Tanggal_Masuk_Barang",
    "Kondisi_Barang",
    "Keterangan_Kerusakan",
    "Alasan_Pengajuan"
  ],
  Lampiran: [
    "Lampiran_ID",
    "Pengajuan_ID",
    "Master_Unit_ID",
    "Wilayah",
    "Nomor_Rumah",
    "Tipe_Dokumentasi",
    "Drive_File_ID",
    "Nama_File",
    "Time_Mark_Text",
    "Client_Capture_Time",
    "Server_Received_At"
  ],
  Monitoring_History: [
    "History_ID",
    "Pengajuan_ID",
    "Status_Sebelumnya",
    "Status_Baru",
    "Pemeriksa",
    "Role_Pemeriksa",
    "Waktu_Pemeriksaan",
    "Catatan"
  ],
  App_Config: ["Config_Key", "Config_Value", "Updated_By", "Updated_At"],
  Activity_Log: [
    "Log_ID",
    "Actor_ID",
    "Actor_Role",
    "Action",
    "Target_Entity",
    "Detail",
    "Timestamp"
  ]
};
var writeQueues = /* @__PURE__ */ new Map();
function withWriteLock(key, fn) {
  const prev = writeQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  writeQueues.set(
    key,
    next.then(
      () => void 0,
      () => void 0
    )
  );
  return next;
}
var DEFAULT_GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbxU1vZD2CmaZJ3xOS_hF5wrV_V4JD7Xrh_y4Lj5JYQWYjiv5EsDaQiREgswbg6zgXEbuA/exec";
var DEFAULT_SPREADSHEET_ID = "1FqtpxGv6_KxaMwe-DLgoj_BgefHf-SdAtJUAr_ut2fg";
var DEFAULT_ROOT_FOLDER_ID = "1eFZVakO3c_qlx23BepBOq04A99G_4HAX";
var GAS_BRIDGE_TOKEN = "GAS_BRIDGE";
function getGasBridgeUrl() {
  return (process.env.GAS_WEB_APP_URL || DEFAULT_GAS_WEB_APP_URL).trim();
}
function getGasBridgeSecret() {
  const secret = process.env.GAS_BRIDGE_SECRET?.trim();
  if (!secret) {
    throw new Error("GAS_BRIDGE_SECRET belum dikonfigurasi pada server.");
  }
  return secret;
}
async function callGasBridge(action, payload = {}) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(getGasBridgeUrl(), {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      signal: controller.signal,
      body: JSON.stringify({
        bridgeKey: getGasBridgeSecret(),
        spreadsheetId: DEFAULT_SPREADSHEET_ID,
        rootFolderId: DEFAULT_ROOT_FOLDER_ID,
        action,
        ...payload
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Apps Script Bridge error (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = await res.json();
    if (data && typeof data === "object" && data.error) {
      throw new Error(data.error);
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("Google Apps Script Bridge tidak merespons dalam 30 detik. Coba sinkronkan kembali.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
async function verifyWorkspaceScopes(_accessToken) {
  return;
}
async function findOrCreateDriveFolder(_accessToken, name, parentId) {
  const res = await callGasBridge("findOrCreateDriveFolder", {
    name,
    parentId: parentId || DEFAULT_ROOT_FOLDER_ID
  });
  return res.id;
}
async function ensureDriveFolderStructure(_accessToken) {
  return callGasBridge("ensureDriveFolderStructure", {
    rootFolderId: DEFAULT_ROOT_FOLDER_ID
  });
}
async function ensureDatabaseSpreadsheet(_accessToken, _rootFolderId, preferredSpreadsheetId) {
  const res = await callGasBridge("ensureDatabaseSpreadsheet", {
    spreadsheetId: preferredSpreadsheetId?.trim() || DEFAULT_SPREADSHEET_ID
  });
  return res.spreadsheetId;
}
async function readSheetObjects(_accessToken, spreadsheetId, sheetName) {
  const res = await callGasBridge("readSheetObjects", {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName
  });
  return res.rows || [];
}
async function batchReadAllSheets(_accessToken, spreadsheetId, sheetNames = Object.keys(SHEET_SCHEMAS)) {
  const allowedNames = [...new Set(sheetNames)].filter((name) => Object.prototype.hasOwnProperty.call(SHEET_SCHEMAS, name));
  if (allowedNames.length === 0) return {};
  const res = await callGasBridge(
    "batchReadAllSheets",
    {
      spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
      sheetNames: allowedNames
    }
  );
  return res.sheets || {};
}
async function appendSheetRow(_accessToken, spreadsheetId, sheetName, rowObj) {
  const headers = SHEET_SCHEMAS[sheetName];
  if (!headers) throw new Error(`Unknown sheet ${sheetName}`);
  await callGasBridge("appendSheetRow", {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName,
    headers,
    rowObj
  });
}
async function replaceSheetRows(_accessToken, spreadsheetId, sheetName, rows) {
  const headers = SHEET_SCHEMAS[sheetName];
  if (!headers) throw new Error(`Unknown sheet ${sheetName}`);
  await callGasBridge("replaceSheetRows", {
    spreadsheetId: spreadsheetId || DEFAULT_SPREADSHEET_ID,
    sheetName,
    headers,
    rows
  });
}
async function uploadPrivateFileToDrive(params) {
  return callGasBridge("uploadFile", {
    folderId: params.folderId || DEFAULT_ROOT_FOLDER_ID,
    fileName: params.fileName,
    mimeType: params.mimeType,
    base64: params.buffer.toString("base64")
  });
}
async function downloadPrivateFileFromDrive(_accessToken, fileId) {
  const res = await callGasBridge("downloadFile", {
    fileId
  });
  return {
    buffer: Buffer.from(res.base64, "base64"),
    contentType: res.contentType || "image/jpeg"
  };
}
function mapDatabaseState(spreadsheetId, rootFolderId, raw) {
  const toNum = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const internalUsers = (raw.Users || []).filter((r) => String(r.User_ID || '').trim() !== '').map((r) => ({
    User_ID: r.User_ID || "",
    Nama_Lengkap: r.Nama_Lengkap || "",
    Password_Hash: r.Password_Hash || "",
    Password_Salt: r.Password_Salt || "",
    Role: r.Role || "KTU",
    Wilayah: r.Wilayah || "",
    Status_Aktif: r.Status_Aktif === "Nonaktif" ? "Nonaktif" : "Aktif",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const users = internalUsers.map(({ Password_Hash: _h, Password_Salt: _s, ...u }) => u);
  const wilayah = (raw.Wilayah || []).map((r) => ({
    Wilayah_ID: r.Wilayah_ID || "",
    Kode_Wilayah: r.Kode_Wilayah || "",
    Nama_Wilayah: r.Nama_Wilayah || "",
    Keterangan: r.Keterangan || "",
    Status_Aktif: r.Status_Aktif === "Nonaktif" ? "Nonaktif" : "Aktif",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const units = (raw.Master_Unit || []).map((r) => ({
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Nama_Unit: r.Nama_Unit || "",
    Kategori_Mess: r.Kategori_Mess || "Mess Single",
    Jumlah_Kamar: toNum(r.Jumlah_Kamar, 1),
    Kapasitas_Maksimum: toNum(r.Kapasitas_Maksimum, 1),
    Status_Unit: r.Status_Unit || "Tersedia",
    QR_ID: r.QR_ID || "",
    QR_Status: r.QR_Status || "Belum Dibuat",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const rooms = (raw.Room_Master || []).map((r) => ({
    Room_ID: r.Room_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Nama_Kamar: r.Nama_Kamar || "",
    Kapasitas: toNum(r.Kapasitas, 1),
    Posisi_Denah: r.Posisi_Denah || "0,0",
    Status_Kamar: r.Status_Kamar || "Tersedia"
  }));
  const penghuni = (raw.Penghuni || []).map((r) => ({
    Penghuni_ID: r.Penghuni_ID || "",
    Nama: r.Nama || "",
    Nomor_Identitas: r.Nomor_Identitas || "",
    Jabatan: r.Jabatan || "",
    Wilayah: r.Wilayah || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Nomor_Kamar: r.Nomor_Kamar || "",
    Tanggal_Masuk: r.Tanggal_Masuk || "",
    Tanggal_Keluar: r.Tanggal_Keluar || "",
    Status_Penghuni: r.Status_Penghuni || "Aktif"
  }));
  const inventaris = (raw.Inventaris || []).map((r) => ({
    Inventory_ID: r.Inventory_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Kode_Barang: r.Kode_Barang || "",
    Nama_Barang: r.Nama_Barang || "",
    Kategori_Barang: r.Kategori_Barang || "",
    Jumlah: toNum(r.Jumlah, 1),
    Lokasi_Kamar: r.Lokasi_Kamar || "",
    Tanggal_Masuk_Barang: r.Tanggal_Masuk_Barang || "",
    Kondisi_Barang: r.Kondisi_Barang || "Baik",
    Status_Barang: r.Status_Barang || "Aktif",
    Keterangan: r.Keterangan || "",
    Foto_Dokumentasi: r.Foto_Dokumentasi || "",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const qrCodes = (raw.QR_Code || []).map((r) => ({
    QR_ID: r.QR_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    QR_Token_Hash: r.QR_Token_Hash || "",
    QR_URL: r.QR_URL || "",
    Status: r.Status === "Nonaktif" ? "Nonaktif" : "Aktif",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const qrAccessLogs = (raw.QR_Access_Log || []).map((r) => ({
    Access_ID: r.Access_ID || "",
    QR_ID: r.QR_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Nama: r.Nama || "",
    Jabatan: r.Jabatan || "",
    Selfie_File_ID: r.Selfie_File_ID || "",
    Client_Capture_Time: r.Client_Capture_Time || "",
    Server_Received_At: r.Server_Received_At || "",
    Access_Status: r.Access_Status === "Ditolak" ? "Ditolak" : "Berhasil"
  }));
  const mapLayouts = (raw.Map_Layout || []).map((r) => ({
    Object_ID: r.Object_ID || "",
    Wilayah: r.Wilayah || "",
    Object_Type: r.Object_Type || "Unit",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Object_Name: r.Object_Name || "",
    Position_X: toNum(r.Position_X, 0),
    Position_Y: toNum(r.Position_Y, 0),
    Position_Z: toNum(r.Position_Z, 0),
    Rotation_X: toNum(r.Rotation_X, 0),
    Rotation_Y: toNum(r.Rotation_Y, 0),
    Rotation_Z: toNum(r.Rotation_Z, 0),
    Scale_X: toNum(r.Scale_X, 1),
    Scale_Y: toNum(r.Scale_Y, 1),
    Scale_Z: toNum(r.Scale_Z, 1),
    Updated_By: r.Updated_By || "",
    Updated_At: r.Updated_At || "",
    Layout_Version: toNum(r.Layout_Version, 1)
  }));
  const pengajuan = (raw.Pengajuan || []).map((r) => ({
    Pengajuan_ID: r.Pengajuan_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Nama_Pengaju: r.Nama_Pengaju || "",
    Jabatan: r.Jabatan || "",
    Tanggal_Pengajuan: r.Tanggal_Pengajuan || "",
    Jenis_Pengajuan: r.Jenis_Pengajuan || "Perbaikan Barang Rusak",
    Status: r.Status || "Baru",
    Pemeriksa: r.Pemeriksa || "",
    Waktu_Pemeriksaan: r.Waktu_Pemeriksaan || "",
    Catatan_Pemeriksaan: r.Catatan_Pemeriksaan || "",
    Server_Received_At: r.Server_Received_At || "",
    Created_At: r.Created_At || "",
    Updated_At: r.Updated_At || ""
  }));
  const pengajuanDetails = (raw.Pengajuan_Detail || []).map((r) => ({
    Detail_ID: r.Detail_ID || "",
    Pengajuan_ID: r.Pengajuan_ID || "",
    Inventory_ID: r.Inventory_ID || "",
    Nama_Barang: r.Nama_Barang || "",
    Lokasi_Kamar: r.Lokasi_Kamar || "",
    Jumlah_Barang: toNum(r.Jumlah_Barang, 1),
    Tanggal_Masuk_Barang: r.Tanggal_Masuk_Barang || "",
    Kondisi_Barang: r.Kondisi_Barang || "Rusak",
    Keterangan_Kerusakan: r.Keterangan_Kerusakan || "",
    Alasan_Pengajuan: r.Alasan_Pengajuan || ""
  }));
  const lampiran = (raw.Lampiran || []).map((r) => ({
    Lampiran_ID: r.Lampiran_ID || "",
    Pengajuan_ID: r.Pengajuan_ID || "",
    Master_Unit_ID: r.Master_Unit_ID || "",
    Wilayah: r.Wilayah || "",
    Nomor_Rumah: r.Nomor_Rumah || "",
    Tipe_Dokumentasi: r.Tipe_Dokumentasi || "Inventaris_Rusak",
    Drive_File_ID: r.Drive_File_ID || "",
    Nama_File: r.Nama_File || "",
    Time_Mark_Text: r.Time_Mark_Text || "",
    Client_Capture_Time: r.Client_Capture_Time || "",
    Server_Received_At: r.Server_Received_At || ""
  }));
  const monitoringHistory = (raw.Monitoring_History || []).map((r) => ({
    History_ID: r.History_ID || "",
    Pengajuan_ID: r.Pengajuan_ID || "",
    Status_Sebelumnya: r.Status_Sebelumnya || "",
    Status_Baru: r.Status_Baru || "Baru",
    Pemeriksa: r.Pemeriksa || "",
    Role_Pemeriksa: r.Role_Pemeriksa || "SYSTEM",
    Waktu_Pemeriksaan: r.Waktu_Pemeriksaan || "",
    Catatan: r.Catatan || ""
  }));
  const appConfig = (raw.App_Config || []).map((r) => ({
    Config_Key: r.Config_Key || "",
    Config_Value: r.Config_Value || "",
    Updated_By: r.Updated_By || "",
    Updated_At: r.Updated_At || ""
  }));
  const activityLogs = (raw.Activity_Log || []).map((r) => ({
    Log_ID: r.Log_ID || "",
    Actor_ID: r.Actor_ID || "",
    Actor_Role: r.Actor_Role || "",
    Action: r.Action || "",
    Target_Entity: r.Target_Entity || "",
    Detail: r.Detail || "",
    Timestamp: r.Timestamp || ""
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
      users
    },
    internalUsers
  };
}

// server.ts
dotenv.config();
var PORT = Number(process.env.PORT || 3e3);
var isProduction = process.env.NODE_ENV === "production";
var activeBridge = null;
var revokedStaffTokens = /* @__PURE__ */ new Set();
var recentSubmissionFingerprints = /* @__PURE__ */ new Map();
async function ensureDefaultBridge() {
  if (activeBridge && activeBridge.folders) {
    return activeBridge;
  }
  const folders = await ensureDriveFolderStructure(GAS_BRIDGE_TOKEN);
  activeBridge = {
    googleAccessToken: GAS_BRIDGE_TOKEN,
    spreadsheetId: DEFAULT_SPREADSHEET_ID,
    folders,
    updatedAt: Date.now()
  };
  return activeBridge;
}
function extractBearer(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }
  return "";
}
function getGoogleTokenForStaffRequest(_req) {
  return activeBridge?.googleAccessToken || GAS_BRIDGE_TOKEN;
}
function requireStaffSession(req, res) {
  const token = req.headers["x-staff-session"]?.trim() || extractBearer(req);
  if (!token || revokedStaffTokens.has(token)) {
    res.status(401).json({ error: "Sesi pengguna tidak valid atau telah berakhir." });
    return null;
  }
  const payload = verifyStaffSessionToken(token);
  if (!payload) {
    res.status(401).json({ error: "Sesi pengguna kedaluwarsa. Silakan login ulang." });
    return null;
  }
  return payload;
}
async function resolveBridge(req) {
  const googleAccessToken = getGoogleTokenForStaffRequest(req);
  const spreadsheetId = req.headers["x-spreadsheet-id"]?.trim() || activeBridge?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
  if (!googleAccessToken || !spreadsheetId) return null;
  if (activeBridge && activeBridge.googleAccessToken === googleAccessToken && activeBridge.spreadsheetId === spreadsheetId && activeBridge.folders) {
    return { googleAccessToken, spreadsheetId, folders: activeBridge.folders };
  }
  const folders = await ensureDriveFolderStructure(googleAccessToken);
  activeBridge = { googleAccessToken, spreadsheetId, folders, updatedAt: Date.now() };
  return { googleAccessToken, spreadsheetId, folders };
}
function getAppOrigin(req) {
  if (process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL") {
    return process.env.APP_URL;
  }
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}
async function logActivity(accessToken, spreadsheetId, actorId, actorRole, action, targetEntity, detail) {
  await appendSheetRow(accessToken, spreadsheetId, "Activity_Log", {
    Log_ID: `LOG-${Date.now()}-${crypto2.randomBytes(3).toString("hex")}`,
    Actor_ID: actorId,
    Actor_Role: actorRole,
    Action: action,
    Target_Entity: targetEntity,
    Detail: detail,
    Timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "12mb" }));
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      app: "Management Mess Housing",
      serverTime: (/* @__PURE__ */ new Date()).toISOString(),
      workspaceReady: Boolean(activeBridge?.spreadsheetId)
    });
  });
  app.get("/api/time", (_req, res) => {
    const now = /* @__PURE__ */ new Date();
    res.json({
      iso: now.toISOString(),
      epochMs: now.getTime(),
      formatted: now.toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      })
    });
  });
  app.get("/api/auth/status", async (_req, res) => {
    try {
      const bridge = await ensureDefaultBridge();
      const users = await readSheetObjects(
        bridge.googleAccessToken,
        bridge.spreadsheetId,
        "Users"
      );
      const hasAdmin = users.some(
        (u) => u.Role === "Admin" && u.Status_Aktif === "Aktif"
      );
      return res.json({
        workspaceReady: true,
        hasAdmin,
        spreadsheetId: bridge.spreadsheetId
      });
    } catch (err) {
      console.error("Google Workspace status check failed:", err);
      activeBridge = null;
      return res.json({
        workspaceReady: false,
        hasAdmin: false,
        spreadsheetId: DEFAULT_SPREADSHEET_ID
      });
    }
  });
  app.post("/api/workspace/bootstrap", async (req, res) => {
    try {
      const googleAccessToken = extractBearer(req);
      if (!googleAccessToken) {
        return res.status(401).json({ error: "Token Google Workspace wajib disertakan." });
      }
      await verifyWorkspaceScopes(googleAccessToken);
      const preferredSpreadsheetId = typeof req.body?.spreadsheetId === "string" ? req.body.spreadsheetId.trim() : "";
      const folders = await ensureDriveFolderStructure(googleAccessToken);
      const spreadsheetId = await ensureDatabaseSpreadsheet(
        googleAccessToken,
        folders.rootFolderId,
        preferredSpreadsheetId
      );
      activeBridge = {
        googleAccessToken,
        spreadsheetId,
        folders,
        updatedAt: Date.now()
      };
      const raw = await batchReadAllSheets(googleAccessToken, spreadsheetId);
      const { internalUsers, state } = mapDatabaseState(
        spreadsheetId,
        folders.rootFolderId,
        raw
      );
      if (state.appConfig.length === 0) {
        const now = (/* @__PURE__ */ new Date()).toISOString();
        await replaceSheetRows(googleAccessToken, spreadsheetId, "App_Config", [
          {
            Config_Key: "System_Name",
            Config_Value: "Management Mess Housing",
            Updated_By: "SYSTEM",
            Updated_At: now
          },
          {
            Config_Key: "Layout_Version",
            Config_Value: "1",
            Updated_By: "SYSTEM",
            Updated_At: now
          },
          {
            Config_Key: "Root_Drive_Folder_ID",
            Config_Value: folders.rootFolderId,
            Updated_By: "SYSTEM",
            Updated_At: now
          }
        ]);
      }
      return res.json({
        spreadsheetId,
        folders,
        hasAdmin: internalUsers.some((u) => u.Role === "Admin" && u.Status_Aktif === "Aktif"),
        userCount: internalUsers.length
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menghubungkan Google Workspace.";
      const status = err?.status || 500;
      const httpStatus = status === 401 || status === 403 ? status : 500;
      return res.status(httpStatus).json({ error: message });
    }
  });
  app.post("/api/auth/setup-admin", async (req, res) => {
    try {
      const googleAccessToken = getGoogleTokenForStaffRequest(req);
      const spreadsheetId = req.body?.spreadsheetId?.trim() || req.headers["x-spreadsheet-id"]?.trim() || activeBridge?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
      if (!googleAccessToken || !spreadsheetId) {
        return res.status(503).json({
          error: "Koneksi Google Sheets & Drive belum aktif di server. Administrator perlu menghubungkan Google Workspace terlebih dahulu.",
          workspaceRequired: true
        });
      }
      const userId = String(req.body?.userId || "").trim();
      const namaLengkap = String(req.body?.namaLengkap || "").trim();
      const password = String(req.body?.password || "");
      if (userId.length < 3 || namaLengkap.length < 2 || password.length < 8) {
        return res.status(400).json({
          error: "User ID minimal 3 karakter, Nama minimal 2 karakter, dan Password minimal 8 karakter."
        });
      }
      const result = await withWriteLock(spreadsheetId, async () => {
        const users = await readSheetObjects(
          googleAccessToken,
          spreadsheetId,
          "Users"
        );
        if (users.length > 0) {
          return { conflict: true };
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const { hash, salt } = hashPassword(password);
        const newUser = {
          User_ID: userId,
          Nama_Lengkap: namaLengkap,
          Password_Hash: hash,
          Password_Salt: salt,
          Role: "Admin",
          Wilayah: "ALL",
          Status_Aktif: "Aktif",
          Created_At: now,
          Updated_At: now
        };
        await appendSheetRow(googleAccessToken, spreadsheetId, "Users", newUser);
        await logActivity(
          googleAccessToken,
          spreadsheetId,
          userId,
          "Admin",
          "SETUP_FIRST_ADMIN",
          "Users",
          `Akun Administrator pertama dibuat (${userId})`
        );
        const session = issueStaffSessionToken({
          userId,
          namaLengkap,
          role: "Admin",
          wilayah: "ALL"
        });
        return {
          conflict: false,
          session: {
            token: session.token,
            expiresAt: session.expiresAt,
            user: {
              User_ID: userId,
              Nama_Lengkap: namaLengkap,
              Role: "Admin",
              Wilayah: "ALL",
              Status_Aktif: "Aktif",
              Created_At: now,
              Updated_At: now
            }
          }
        };
      });
      if (result.conflict) {
        return res.status(409).json({
          error: "Akun Administrator sudah terdaftar. Gunakan formulir login."
        });
      }
      return res.json(result.session);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : "Gagal membuat akun Administrator."
      });
    }
  });
  app.post("/api/auth/login", async (req, res) => {
    try {
      const googleAccessToken = getGoogleTokenForStaffRequest(req);
      const spreadsheetId = req.body?.spreadsheetId?.trim() || req.headers["x-spreadsheet-id"]?.trim() || activeBridge?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
      if (!googleAccessToken || !spreadsheetId) {
        return res.status(503).json({
          error: "Koneksi Google Sheets & Drive belum aktif di server. Administrator perlu menghubungkan Google Workspace terlebih dahulu.",
          workspaceRequired: true
        });
      }
      const userId = String(req.body?.userId || "").trim();
      const password = String(req.body?.password || "");
      if (!userId || !password) {
        return res.status(400).json({ error: "User ID dan Password wajib diisi." });
      }
      const users = await readSheetObjects(
        googleAccessToken,
        spreadsheetId,
        "Users"
      );
      const found = users.find(
        (u) => (u.User_ID || "").trim().toLowerCase() === userId.toLowerCase()
      );
      if (!found) {
        return res.status(401).json({ error: "User ID atau Password salah." });
      }
      if (found.Status_Aktif !== "Aktif") {
        return res.status(403).json({
          error: "Akun pengguna berstatus Nonaktif. Hubungi Administrator."
        });
      }
      const valid = verifyPassword(password, found.Password_Salt || "", found.Password_Hash || "");
      if (!valid) {
        return res.status(401).json({ error: "User ID atau Password salah." });
      }
      if (activeBridge) {
        activeBridge.googleAccessToken = googleAccessToken;
        activeBridge.spreadsheetId = spreadsheetId;
        activeBridge.updatedAt = Date.now();
      }
      const role = found.Role || "KTU";
      const session = issueStaffSessionToken({
        userId: found.User_ID,
        namaLengkap: found.Nama_Lengkap,
        role,
        wilayah: found.Wilayah || ""
      });
      await logActivity(
        googleAccessToken,
        spreadsheetId,
        found.User_ID,
        role,
        "LOGIN",
        "Auth",
        `Login berhasil (${role})`
      );
      return res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          User_ID: found.User_ID,
          Nama_Lengkap: found.Nama_Lengkap,
          Role: role,
          Wilayah: found.Wilayah || "",
          Status_Aktif: found.Status_Aktif,
          Created_At: found.Created_At || "",
          Updated_At: found.Updated_At || ""
        }
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : "Gagal memproses login."
      });
    }
  });
  app.post("/api/auth/logout", (req, res) => {
    const token = req.headers["x-staff-session"]?.trim() || extractBearer(req);
    if (token) revokedStaffTokens.add(token);
    res.json({ ok: true });
  });
  app.get("/api/data/all", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) {
      return res.status(503).json({
        error: "Koneksi Google Workspace diperlukan.",
        workspaceRequired: true
      });
    }
    try {
      const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
      const { state, internalUsers } = mapDatabaseState(
        bridge.spreadsheetId,
        bridge.folders.rootFolderId,
        raw
      );
      const userCtx = { Role: staff.role, Wilayah: staff.wilayah };
      const perms = getRolePermissions(staff.role);
      return res.json({
        spreadsheetId: state.spreadsheetId,
        rootFolderId: state.rootFolderId,
        wilayah: filterByWilayahScope(userCtx, state.wilayah),
        units: filterByWilayahScope(userCtx, state.units),
        rooms: filterByWilayahScope(userCtx, state.rooms),
        penghuni: filterByWilayahScope(userCtx, state.penghuni),
        inventaris: filterByWilayahScope(userCtx, state.inventaris),
        qrCodes: filterByWilayahScope(userCtx, state.qrCodes),
        qrAccessLogs: filterByWilayahScope(userCtx, state.qrAccessLogs),
        mapLayouts: filterByWilayahScope(userCtx, state.mapLayouts),
        pengajuan: filterByWilayahScope(userCtx, state.pengajuan),
        pengajuanDetails: state.pengajuanDetails,
        lampiran: filterByWilayahScope(userCtx, state.lampiran),
        monitoringHistory: state.monitoringHistory,
        appConfig: perms.canManageSystemSettings || perms.canManageApiSettings ? state.appConfig : [],
        activityLogs: perms.canManageSystemSettings ? state.activityLogs.slice(-200) : [],
        users: perms.canManageUsers ? state.users.map((u) => {
          const rawU = internalUsers.find((iu) => iu.User_ID === u.User_ID);
          return { ...u, Password_Plain: rawU?.Password_Plain || "" };
        }) : []
      });
    } catch (err) {
      const status = err?.status || 500;
      if (status === 401) {
        activeBridge = null;
        return res.status(503).json({
          error: "Sesi Google Workspace pada server telah berakhir. Administrator perlu menghubungkan ulang Google Workspace.",
          workspaceRequired: true
        });
      }
      return res.status(500).json({
        error: err instanceof Error ? err.message : "Gagal membaca data Google Sheets."
      });
    }
  });
  app.post("/api/wilayah", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const perms = getRolePermissions(staff.role);
    if (!perms.canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin mengelola wilayah." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const kode = String(req.body?.Kode_Wilayah || "").trim().toUpperCase();
    const nama = String(req.body?.Nama_Wilayah || "").trim();
    const keterangan = String(req.body?.Keterangan || "").trim();
    if (!kode || !nama) {
      return res.status(400).json({ error: "Kode Wilayah dan Nama Wilayah wajib diisi." });
    }
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, kode)) {
      return res.status(403).json({ error: "Anda tidak memiliki wewenang pada wilayah ini." });
    }
    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const existing = await readSheetObjects(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Wilayah"
        );
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const foundIdx = existing.findIndex(
          (w) => w.Kode_Wilayah.toUpperCase() === kode || w.Wilayah_ID === req.body?.Wilayah_ID
        );
        const item = {
          Wilayah_ID: foundIdx >= 0 ? existing[foundIdx].Wilayah_ID : `WIL-${kode}-${Date.now().toString(36)}`,
          Kode_Wilayah: kode,
          Nama_Wilayah: nama,
          Keterangan: keterangan,
          Status_Aktif: req.body?.Status_Aktif === "Nonaktif" ? "Nonaktif" : "Aktif",
          Created_At: foundIdx >= 0 ? existing[foundIdx].Created_At : now,
          Updated_At: now
        };
        if (foundIdx >= 0) {
          existing[foundIdx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Wilayah",
            existing
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Wilayah",
            item
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          foundIdx >= 0 ? "UPDATE_WILAYAH" : "CREATE_WILAYAH",
          "Wilayah",
          `${kode} - ${nama}`
        );
        return item;
      });
      return res.json(record);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan wilayah." });
    }
  });
  app.post("/api/units", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin mengelola Master Unit." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const wilayah = String(req.body?.Wilayah || "").trim().toUpperCase();
    const nomorRumah = String(req.body?.Nomor_Rumah || "").trim().toUpperCase();
    const namaUnit = String(req.body?.Nama_Unit || `Rumah ${nomorRumah}`).trim();
    const kategori = req.body?.Kategori_Mess || "Mess Single";
    const jumlahKamar = Math.max(1, Math.min(12, Number(req.body?.Jumlah_Kamar) || 1));
    const kapasitas = Math.max(1, Number(req.body?.Kapasitas_Maksimum) || jumlahKamar);
    if (!wilayah || !nomorRumah) {
      return res.status(400).json({ error: "Wilayah dan Nomor Rumah wajib diisi." });
    }
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah)) {
      return res.status(403).json({ error: "Wilayah di luar wewenang Anda." });
    }
    try {
      const origin = getAppOrigin(req);
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const existingIdx = state.units.findIndex(
          (u) => u.Master_Unit_ID === req.body?.Master_Unit_ID || u.Wilayah.toUpperCase() === wilayah && u.Nomor_Rumah.toUpperCase() === nomorRumah
        );
        const unitId = existingIdx >= 0 ? state.units[existingIdx].Master_Unit_ID : `UNIT-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`;
        let qrId = existingIdx >= 0 ? state.units[existingIdx].QR_ID : "";
        let qrStatus = existingIdx >= 0 ? state.units[existingIdx].QR_Status : "Aktif";
        let issuedQr = null;
        if (!qrId || qrStatus === "Belum Dibuat") {
          const { rawToken, tokenHash } = generateQrToken();
          qrId = `QR-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
          const qrUrl = buildQrAccessUrl(origin, qrId, rawToken);
          issuedQr = {
            QR_ID: qrId,
            Master_Unit_ID: unitId,
            Wilayah: wilayah,
            Nomor_Rumah: nomorRumah,
            QR_Token_Hash: tokenHash,
            QR_URL: qrUrl,
            Status: "Aktif",
            Created_At: now,
            Updated_At: now
          };
          qrStatus = "Aktif";
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "QR_Code",
            issuedQr
          );
        }
        const unitRecord = {
          Master_Unit_ID: unitId,
          Wilayah: wilayah,
          Nomor_Rumah: nomorRumah,
          Nama_Unit: namaUnit,
          Kategori_Mess: kategori,
          Jumlah_Kamar: jumlahKamar,
          Kapasitas_Maksimum: kapasitas,
          Status_Unit: req.body?.Status_Unit || "Tersedia",
          QR_ID: qrId,
          QR_Status: qrStatus,
          Created_At: existingIdx >= 0 ? state.units[existingIdx].Created_At : now,
          Updated_At: now
        };
        if (existingIdx >= 0) {
          state.units[existingIdx] = unitRecord;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Master_Unit",
            state.units
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Master_Unit",
            unitRecord
          );
        }
        const otherRooms = state.rooms.filter((r) => r.Master_Unit_ID !== unitId);
        const generatedRooms = generateDefaultRoomsForUnit(unitRecord);
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Room_Master",
          [...otherRooms, ...generatedRooms]
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          existingIdx >= 0 ? "UPDATE_UNIT" : "CREATE_UNIT",
          "Master_Unit",
          `${wilayah}/${nomorRumah} (${kategori}, ${jumlahKamar} kamar)`
        );
        return { unit: unitRecord, rooms: generatedRooms, issuedQr };
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan Master Unit." });
    }
  });
  app.post("/api/units/:unitId/qr/regenerate", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin regenerasi QR." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    try {
      const origin = getAppOrigin(req);
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === req.params.unitId);
        if (!unit) throw new Error("Master Unit tidak ditemukan.");
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error("Wilayah di luar wewenang Anda.");
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const updatedQrs = state.qrCodes.map(
          (q) => q.Master_Unit_ID === unit.Master_Unit_ID && q.Status === "Aktif" ? { ...q, Status: "Nonaktif", Updated_At: now } : q
        );
        const { rawToken, tokenHash } = generateQrToken();
        const newQrId = `QR-${unit.Wilayah}-${sanitizeFileSegment(unit.Nomor_Rumah)}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
        const newQr = {
          QR_ID: newQrId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          QR_Token_Hash: tokenHash,
          QR_URL: buildQrAccessUrl(origin, newQrId, rawToken),
          Status: "Aktif",
          Created_At: now,
          Updated_At: now
        };
        updatedQrs.push(newQr);
        const updatedUnits = state.units.map(
          (u) => u.Master_Unit_ID === unit.Master_Unit_ID ? { ...u, QR_ID: newQrId, QR_Status: "Aktif", Updated_At: now } : u
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "QR_Code",
          updatedQrs
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Master_Unit",
          updatedUnits
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "REGENERATE_QR",
          "QR_Code",
          `${unit.Wilayah}/${unit.Nomor_Rumah} -> ${newQrId}`
        );
        return newQr;
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal regenerasi QR." });
    }
  });
  app.post("/api/units/:unitId/deactivate", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin menonaktifkan unit." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === req.params.unitId);
        if (!unit) throw new Error("Unit tidak ditemukan.");
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error("Wilayah di luar wewenang Anda.");
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const updatedUnits = state.units.map(
          (u) => u.Master_Unit_ID === unit.Master_Unit_ID ? { ...u, Status_Unit: "Nonaktif", QR_Status: "Nonaktif", Updated_At: now } : u
        );
        const updatedQrs = state.qrCodes.map(
          (q) => q.Master_Unit_ID === unit.Master_Unit_ID ? { ...q, Status: "Nonaktif", Updated_At: now } : q
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Master_Unit",
          updatedUnits
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "QR_Code",
          updatedQrs
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "DEACTIVATE_UNIT",
          "Master_Unit",
          `${unit.Wilayah}/${unit.Nomor_Rumah} dinonaktifkan (riwayat tetap tersimpan)`
        );
      });
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menonaktifkan unit." });
    }
  });
  app.post("/api/penghuni", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin mengelola penghuni." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const nama = String(req.body?.Nama || "").trim();
    const masterUnitId = String(req.body?.Master_Unit_ID || "").trim();
    if (!nama || !masterUnitId) {
      return res.status(400).json({ error: "Nama penghuni dan Unit rumah wajib diisi." });
    }
    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error("Master Unit tidak ditemukan.");
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error("Wilayah di luar wewenang Anda.");
        }
        const idx = state.penghuni.findIndex((p) => p.Penghuni_ID === req.body?.Penghuni_ID);
        const item = {
          Penghuni_ID: idx >= 0 ? state.penghuni[idx].Penghuni_ID : `PGH-${Date.now().toString(36).toUpperCase()}`,
          Nama: nama,
          Nomor_Identitas: String(req.body?.Nomor_Identitas || "").trim(),
          Jabatan: String(req.body?.Jabatan || "").trim(),
          Wilayah: unit.Wilayah,
          Master_Unit_ID: unit.Master_Unit_ID,
          Nomor_Rumah: unit.Nomor_Rumah,
          Nomor_Kamar: String(req.body?.Nomor_Kamar || "Kamar 1").trim(),
          Tanggal_Masuk: String(req.body?.Tanggal_Masuk || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
          Tanggal_Keluar: String(req.body?.Tanggal_Keluar || ""),
          Status_Penghuni: req.body?.Status_Penghuni || "Aktif"
        };
        if (idx >= 0) {
          state.penghuni[idx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Penghuni",
            state.penghuni
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Penghuni",
            item
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? "UPDATE_PENGHUNI" : "CREATE_PENGHUNI",
          "Penghuni",
          `${nama} -> ${unit.Wilayah}/${unit.Nomor_Rumah}`
        );
        return item;
      });
      return res.json(record);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan penghuni." });
    }
  });
  app.post("/api/inventaris", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin mengelola inventaris." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const masterUnitId = String(req.body?.Master_Unit_ID || "").trim();
    const namaBarang = String(req.body?.Nama_Barang || "").trim();
    if (!masterUnitId || !namaBarang) {
      return res.status(400).json({ error: "Unit rumah dan Nama Barang wajib diisi." });
    }
    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error("Master Unit tidak ditemukan.");
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error("Wilayah di luar wewenang Anda.");
        }
        let fotoFileId = String(req.body?.Foto_Dokumentasi || "").trim();
        if (typeof req.body?.photoDataUrl === "string" && req.body.photoDataUrl.startsWith("data:image/")) {
          const check = validateImageDataUrl(req.body.photoDataUrl);
          if (!check.valid) throw new Error(check.error);
          const wilayahFolder = await findOrCreateDriveFolder(
            bridge.googleAccessToken,
            unit.Wilayah,
            bridge.folders.pengajuanFolderId
          );
          const houseFolder = await findOrCreateDriveFolder(
            bridge.googleAccessToken,
            unit.Nomor_Rumah,
            wilayahFolder
          );
          const ts = formatCompactTimestamp((/* @__PURE__ */ new Date()).toISOString());
          const uploaded = await uploadPrivateFileToDrive({
            accessToken: bridge.googleAccessToken,
            folderId: houseFolder,
            fileName: `${unit.Nomor_Rumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`,
            mimeType: check.mimeType,
            buffer: check.buffer
          });
          fotoFileId = uploaded.id;
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const idx = state.inventaris.findIndex((i) => i.Inventory_ID === req.body?.Inventory_ID);
        const item = {
          Inventory_ID: idx >= 0 ? state.inventaris[idx].Inventory_ID : `INV-${unit.Nomor_Rumah}-${Date.now().toString(36).toUpperCase()}`,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Kode_Barang: String(req.body?.Kode_Barang || `BRG-${Date.now().toString().slice(-4)}`).trim(),
          Nama_Barang: namaBarang,
          Kategori_Barang: String(req.body?.Kategori_Barang || "Perlengkapan").trim(),
          Jumlah: Math.max(1, Number(req.body?.Jumlah) || 1),
          Lokasi_Kamar: String(req.body?.Lokasi_Kamar || "Kamar 1").trim(),
          Tanggal_Masuk_Barang: String(req.body?.Tanggal_Masuk_Barang || now.slice(0, 10)),
          Kondisi_Barang: req.body?.Kondisi_Barang || "Baik",
          Status_Barang: req.body?.Status_Barang || "Aktif",
          Keterangan: String(req.body?.Keterangan || "").trim(),
          Foto_Dokumentasi: fotoFileId,
          Created_At: idx >= 0 ? state.inventaris[idx].Created_At : now,
          Updated_At: now
        };
        if (idx >= 0) {
          state.inventaris[idx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Inventaris",
            state.inventaris
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Inventaris",
            item
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? "UPDATE_INVENTARIS" : "CREATE_INVENTARIS",
          "Inventaris",
          `${unit.Wilayah}/${unit.Nomor_Rumah} - ${namaBarang}`
        );
        return item;
      });
      return res.json(record);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan inventaris." });
    }
  });
  app.post("/api/houses/import", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: "Tidak memiliki izin mengimpor data rumah." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const dryRun = req.body?.dryRun === true;
    const readRows = (value) => Array.isArray(value) ? value.filter(
      (row) => Boolean(row) && typeof row === "object" && !Array.isArray(row)
    ) : [];
    const unitRows = readRows(req.body?.units);
    const penghuniRows = readRows(req.body?.penghuni);
    const inventarisRows = readRows(req.body?.inventaris);
    if (!Array.isArray(req.body?.units) || !Array.isArray(req.body?.penghuni) || !Array.isArray(req.body?.inventaris)) {
      return res.status(400).json({ error: "Workbook harus memiliki sheet Master Unit, Penghuni, dan Inventaris." });
    }
    if (unitRows.length > 2e3 || penghuniRows.length > 5e3 || inventarisRows.length > 1e4) {
      return res.status(413).json({ error: "Jumlah baris melebihi batas import (Unit 2.000, Penghuni 5.000, Inventaris 10.000)." });
    }
    const cell = (row, key) => {
      const value = row[key];
      return value === null || value === void 0 ? "" : String(value).trim();
    };
    const isBlankRow = (row) => Object.values(row).every((value) => value === null || value === void 0 || String(value).trim() === "");
    const parsePositiveInt = (value, fallback) => {
      if (!value) return fallback;
      const number = Number(value);
      return Number.isInteger(number) && number > 0 ? number : null;
    };
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const origin = getAppOrigin(req);
    try {
      const outcome = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const units = [...state.units];
        const rooms = [...state.rooms];
        const qrCodes = [...state.qrCodes];
        const penghuni = [...state.penghuni];
        const inventaris = [...state.inventaris];
        const errors = [];
        const summary = {
          units: { added: 0, updated: 0 },
          penghuni: { added: 0, updated: 0 },
          inventaris: { added: 0, updated: 0 }
        };
        let roomsChanged = false;
        let qrChanged = false;
        const seenUnitIds = /* @__PURE__ */ new Set();
        const seenUnitKeys = /* @__PURE__ */ new Set();
        for (let index = 0; index < unitRows.length; index += 1) {
          const row = unitRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, "Master_Unit_ID");
          if (requestedId && seenUnitIds.has(requestedId)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Master_Unit_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenUnitIds.add(requestedId);
          const idIndex = requestedId ? units.findIndex((unit2) => unit2.Master_Unit_ID === requestedId) : -1;
          const requestedWilayah = cell(row, "Wilayah").toUpperCase();
          const requestedNomor = cell(row, "Nomor_Rumah").toUpperCase();
          const naturalIndex = requestedWilayah && requestedNomor ? units.findIndex((unit2) => unit2.Wilayah.toUpperCase() === requestedWilayah && unit2.Nomor_Rumah.toUpperCase() === requestedNomor) : -1;
          if (idIndex >= 0 && naturalIndex >= 0 && idIndex !== naturalIndex) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: "ID Rumah dan kombinasi Wilayah/Nomor Rumah menunjuk ke unit yang berbeda." });
            continue;
          }
          const existingIndex = idIndex >= 0 ? idIndex : naturalIndex;
          const previous = existingIndex >= 0 ? units[existingIndex] : void 0;
          const wilayah = requestedWilayah || previous?.Wilayah || "";
          const nomorRumah = requestedNomor || previous?.Nomor_Rumah || "";
          if (!wilayah || !nomorRumah) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: "Wilayah dan Nomor_Rumah wajib diisi untuk unit baru." });
            continue;
          }
          const naturalKey = `${wilayah}|${nomorRumah}`.toUpperCase();
          if (seenUnitKeys.has(naturalKey)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Rumah ${wilayah}/${nomorRumah} tercantum lebih dari sekali.` });
            continue;
          }
          seenUnitKeys.add(naturalKey);
          if (!state.wilayah.some((item) => item.Kode_Wilayah.toUpperCase() === wilayah)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Wilayah ${wilayah} belum terdaftar. Buat Wilayah melalui aplikasi terlebih dahulu.` });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah) || previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${wilayah}.` });
            continue;
          }
          const kategoriText = cell(row, "Kategori_Mess") || previous?.Kategori_Mess || "Mess Single";
          const validKategori = ["Mess Couple", "Mess Single", "Mess MM", "GH"];
          if (!validKategori.includes(kategoriText)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Kategori_Mess tidak valid: ${kategoriText}.` });
            continue;
          }
          const kamar = parsePositiveInt(cell(row, "Jumlah_Kamar"), previous?.Jumlah_Kamar || 1);
          const kapasitas = parsePositiveInt(cell(row, "Kapasitas_Maksimum"), previous?.Kapasitas_Maksimum || (kamar || 1));
          if (!kamar || kamar > 12 || !kapasitas) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: "Jumlah_Kamar harus 1\u201312 dan Kapasitas_Maksimum harus bilangan bulat positif." });
            continue;
          }
          const statusText = cell(row, "Status_Unit") || previous?.Status_Unit || "Tersedia";
          const validStatus = ["Tersedia", "Terisi", "Perbaikan", "Nonaktif"];
          if (!validStatus.includes(statusText)) {
            errors.push({ sheet: "Master Unit", row: excelRow, message: `Status_Unit tidak valid: ${statusText}.` });
            continue;
          }
          const unitId = previous?.Master_Unit_ID || `UNIT-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
          let qrId = previous?.QR_ID || "";
          let qrStatus = previous?.QR_Status || "Belum Dibuat";
          const linkedActiveQr = qrCodes.some((qr) => qr.Master_Unit_ID === unitId && qr.QR_ID === qrId && qr.Status === "Aktif");
          const wasQrDisabled = previous?.QR_Status === "Nonaktif";
          if (statusText === "Nonaktif") {
            for (let qrIndex = 0; qrIndex < qrCodes.length; qrIndex += 1) {
              if (qrCodes[qrIndex].Master_Unit_ID === unitId && qrCodes[qrIndex].Status === "Aktif") {
                qrCodes[qrIndex] = { ...qrCodes[qrIndex], Status: "Nonaktif", Updated_At: nowIso };
                qrChanged = true;
              }
            }
            qrStatus = qrId ? "Nonaktif" : "Belum Dibuat";
          } else if (!wasQrDisabled && (!qrId || qrStatus === "Belum Dibuat" || !linkedActiveQr)) {
            const { rawToken, tokenHash } = generateQrToken();
            qrId = `QR-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
            qrCodes.push({
              QR_ID: qrId,
              Master_Unit_ID: unitId,
              Wilayah: wilayah,
              Nomor_Rumah: nomorRumah,
              QR_Token_Hash: tokenHash,
              QR_URL: buildQrAccessUrl(origin, qrId, rawToken),
              Status: "Aktif",
              Created_At: nowIso,
              Updated_At: nowIso
            });
            qrStatus = "Aktif";
            qrChanged = true;
          }
          const unit = {
            Master_Unit_ID: unitId,
            Wilayah: wilayah,
            Nomor_Rumah: nomorRumah,
            Nama_Unit: cell(row, "Nama_Unit") || previous?.Nama_Unit || `Rumah ${nomorRumah}`,
            Kategori_Mess: kategoriText,
            Jumlah_Kamar: kamar,
            Kapasitas_Maksimum: kapasitas,
            Status_Unit: statusText,
            QR_ID: qrId,
            QR_Status: qrStatus,
            Created_At: previous?.Created_At || nowIso,
            Updated_At: nowIso
          };
          if (existingIndex >= 0) {
            units[existingIndex] = unit;
            summary.units.updated += 1;
          } else {
            units.push(unit);
            summary.units.added += 1;
          }
          for (let qrIndex = 0; qrIndex < qrCodes.length; qrIndex += 1) {
            const qr = qrCodes[qrIndex];
            if (qr.Master_Unit_ID === unitId && (qr.Wilayah !== wilayah || qr.Nomor_Rumah !== nomorRumah)) {
              qrCodes[qrIndex] = { ...qr, Wilayah: wilayah, Nomor_Rumah: nomorRumah, Updated_At: nowIso };
              qrChanged = true;
            }
          }
          const existingRoomIndexes = [];
          rooms.forEach((room, roomIndex) => {
            if (room.Master_Unit_ID === unitId) {
              existingRoomIndexes.push(roomIndex);
              if (room.Wilayah !== wilayah || room.Nomor_Rumah !== nomorRumah) {
                rooms[roomIndex] = { ...room, Wilayah: wilayah, Nomor_Rumah: nomorRumah };
                roomsChanged = true;
              }
            }
          });
          const currentRoomNames = new Set(existingRoomIndexes.map((roomIndex) => rooms[roomIndex].Nama_Kamar.toLowerCase()));
          let currentRoomCount = existingRoomIndexes.length;
          for (const generatedRoom of generateDefaultRoomsForUnit(unit)) {
            if (currentRoomCount >= unit.Jumlah_Kamar) break;
            if (!currentRoomNames.has(generatedRoom.Nama_Kamar.toLowerCase())) {
              rooms.push(generatedRoom);
              currentRoomNames.add(generatedRoom.Nama_Kamar.toLowerCase());
              currentRoomCount += 1;
              roomsChanged = true;
            }
          }
        }
        let linkedPenghuniChanged = false;
        let linkedInventarisChanged = false;
        for (let personIndex = 0; personIndex < penghuni.length; personIndex += 1) {
          const linkedUnit = units.find((unit) => unit.Master_Unit_ID === penghuni[personIndex].Master_Unit_ID);
          if (linkedUnit && (penghuni[personIndex].Wilayah !== linkedUnit.Wilayah || penghuni[personIndex].Nomor_Rumah !== linkedUnit.Nomor_Rumah)) {
            penghuni[personIndex] = { ...penghuni[personIndex], Wilayah: linkedUnit.Wilayah, Nomor_Rumah: linkedUnit.Nomor_Rumah };
            linkedPenghuniChanged = true;
          }
        }
        for (let inventoryIndex = 0; inventoryIndex < inventaris.length; inventoryIndex += 1) {
          const linkedUnit = units.find((unit) => unit.Master_Unit_ID === inventaris[inventoryIndex].Master_Unit_ID);
          if (linkedUnit && (inventaris[inventoryIndex].Wilayah !== linkedUnit.Wilayah || inventaris[inventoryIndex].Nomor_Rumah !== linkedUnit.Nomor_Rumah)) {
            inventaris[inventoryIndex] = { ...inventaris[inventoryIndex], Wilayah: linkedUnit.Wilayah, Nomor_Rumah: linkedUnit.Nomor_Rumah };
            linkedInventarisChanged = true;
          }
        }
        const unitForRow = (row, previousUnitId) => {
          const masterUnitId = cell(row, "Master_Unit_ID");
          if (masterUnitId) return units.find((unit) => unit.Master_Unit_ID === masterUnitId);
          const wilayah = cell(row, "Wilayah").toUpperCase();
          const nomorRumah = cell(row, "Nomor_Rumah").toUpperCase();
          if (wilayah && nomorRumah) {
            return units.find((unit) => unit.Wilayah.toUpperCase() === wilayah && unit.Nomor_Rumah.toUpperCase() === nomorRumah);
          }
          return previousUnitId ? units.find((unit) => unit.Master_Unit_ID === previousUnitId) : void 0;
        };
        const seenPenghuniIds = /* @__PURE__ */ new Set();
        const seenPenghuniKeys = /* @__PURE__ */ new Set();
        for (let index = 0; index < penghuniRows.length; index += 1) {
          const row = penghuniRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, "Penghuni_ID");
          if (requestedId && seenPenghuniIds.has(requestedId)) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: `Penghuni_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenPenghuniIds.add(requestedId);
          let existingIndex = requestedId ? penghuni.findIndex((item2) => item2.Penghuni_ID === requestedId) : -1;
          const nik = cell(row, "Nomor_Identitas");
          if (existingIndex < 0 && nik) {
            const matches = penghuni.map((item2, itemIndex) => ({ item: item2, itemIndex })).filter(({ item: item2 }) => item2.Nomor_Identitas.trim().toUpperCase() === nik.toUpperCase());
            if (matches.length === 1) existingIndex = matches[0].itemIndex;
          }
          let previous = existingIndex >= 0 ? penghuni[existingIndex] : void 0;
          const unit = unitForRow(row, previous?.Master_Unit_ID);
          if (!unit) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: "Master_Unit_ID tidak ditemukan. Isi Master_Unit_ID atau Wilayah dan Nomor_Rumah yang terdaftar." });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah) || previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah)) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${unit.Wilayah}.` });
            continue;
          }
          const nama = cell(row, "Nama") || previous?.Nama || "";
          if (!nama) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: "Nama penghuni wajib diisi." });
            continue;
          }
          const kamarNama = cell(row, "Nomor_Kamar") || previous?.Nomor_Kamar || "Kamar 1";
          if (existingIndex < 0 && !nik) {
            const matches = penghuni.map((item2, itemIndex) => ({ item: item2, itemIndex })).filter(
              ({ item: item2 }) => item2.Master_Unit_ID === unit.Master_Unit_ID && item2.Nama.trim().toUpperCase() === nama.toUpperCase() && item2.Nomor_Kamar.trim().toUpperCase() === kamarNama.toUpperCase()
            );
            if (matches.length === 1) {
              existingIndex = matches[0].itemIndex;
              previous = matches[0].item;
            }
          }
          const key = nik ? `NIK:${nik.toUpperCase()}` : !requestedId ? `NAME:${unit.Master_Unit_ID}:${nama.toUpperCase()}:${kamarNama.toUpperCase()}` : "";
          if (key && seenPenghuniKeys.has(key)) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: "Data penghuni ganda (Nomor_Identitas atau Nama/Unit/Kamar)." });
            continue;
          }
          if (key) seenPenghuniKeys.add(key);
          const statusText = cell(row, "Status_Penghuni") || previous?.Status_Penghuni || "Aktif";
          if (!["Aktif", "Keluar", "Cuti"].includes(statusText)) {
            errors.push({ sheet: "Penghuni", row: excelRow, message: `Status_Penghuni tidak valid: ${statusText}.` });
            continue;
          }
          const item = {
            Penghuni_ID: previous?.Penghuni_ID || `PGH-${Date.now().toString(36).toUpperCase()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
            Nama: nama,
            Nomor_Identitas: nik || previous?.Nomor_Identitas || "",
            Jabatan: cell(row, "Jabatan") || previous?.Jabatan || "",
            Wilayah: unit.Wilayah,
            Master_Unit_ID: unit.Master_Unit_ID,
            Nomor_Rumah: unit.Nomor_Rumah,
            Nomor_Kamar: kamarNama,
            Tanggal_Masuk: cell(row, "Tanggal_Masuk") || previous?.Tanggal_Masuk || nowIso.slice(0, 10),
            Tanggal_Keluar: cell(row, "Tanggal_Keluar") || previous?.Tanggal_Keluar || "",
            Status_Penghuni: statusText
          };
          if (existingIndex >= 0) {
            penghuni[existingIndex] = item;
            summary.penghuni.updated += 1;
          } else {
            penghuni.push(item);
            summary.penghuni.added += 1;
          }
        }
        const seenInventoryIds = /* @__PURE__ */ new Set();
        const seenInventoryKeys = /* @__PURE__ */ new Set();
        for (let index = 0; index < inventarisRows.length; index += 1) {
          const row = inventarisRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, "Inventory_ID");
          if (requestedId && seenInventoryIds.has(requestedId)) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: `Inventory_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenInventoryIds.add(requestedId);
          let existingIndex = requestedId ? inventaris.findIndex((item2) => item2.Inventory_ID === requestedId) : -1;
          const previous = existingIndex >= 0 ? inventaris[existingIndex] : void 0;
          const unit = unitForRow(row, previous?.Master_Unit_ID);
          if (!unit) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: "Master_Unit_ID tidak ditemukan. Isi Master_Unit_ID atau Wilayah dan Nomor_Rumah yang terdaftar." });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah) || previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah)) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${unit.Wilayah}.` });
            continue;
          }
          const kode = cell(row, "Kode_Barang") || previous?.Kode_Barang || "";
          const incomingName = cell(row, "Nama_Barang") || previous?.Nama_Barang || "";
          const incomingLocation = cell(row, "Lokasi_Kamar") || previous?.Lokasi_Kamar || "Kamar 1";
          if (existingIndex < 0 && kode) {
            existingIndex = inventaris.findIndex((item2) => item2.Master_Unit_ID === unit.Master_Unit_ID && item2.Kode_Barang.toUpperCase() === kode.toUpperCase());
          } else if (existingIndex < 0 && incomingName) {
            const matches = inventaris.map((item2, itemIndex) => ({ item: item2, itemIndex })).filter(
              ({ item: item2 }) => item2.Master_Unit_ID === unit.Master_Unit_ID && item2.Nama_Barang.trim().toUpperCase() === incomingName.toUpperCase() && item2.Lokasi_Kamar.trim().toUpperCase() === incomingLocation.toUpperCase()
            );
            if (matches.length === 1) existingIndex = matches[0].itemIndex;
          }
          const existingItem = existingIndex >= 0 ? inventaris[existingIndex] : previous;
          const namaBarang = cell(row, "Nama_Barang") || existingItem?.Nama_Barang || "";
          if (!namaBarang) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: "Nama_Barang wajib diisi." });
            continue;
          }
          const duplicateKey = kode ? `${unit.Master_Unit_ID}:CODE:${kode.toUpperCase()}` : existingIndex < 0 ? `${unit.Master_Unit_ID}:ITEM:${namaBarang.toUpperCase()}:${incomingLocation.toUpperCase()}` : "";
          if (duplicateKey && seenInventoryKeys.has(duplicateKey)) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: "Barang ganda pada rumah yang sama (Kode_Barang atau Nama/Lokasi)." });
            continue;
          }
          if (duplicateKey) seenInventoryKeys.add(duplicateKey);
          const jumlah = parsePositiveInt(cell(row, "Jumlah"), existingItem?.Jumlah || 1);
          if (!jumlah) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: "Jumlah harus bilangan bulat positif." });
            continue;
          }
          const kondisiText = cell(row, "Kondisi_Barang") || existingItem?.Kondisi_Barang || "Baik";
          const validKondisi = ["Baik", "Perlu Perbaikan", "Rusak", "Tidak Tersedia"];
          if (!validKondisi.includes(kondisiText)) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: `Kondisi_Barang tidak valid: ${kondisiText}.` });
            continue;
          }
          const statusText = cell(row, "Status_Barang") || existingItem?.Status_Barang || "Aktif";
          if (!["Aktif", "Perlu Penggantian", "Dalam Perbaikan", "Dihapuskan"].includes(statusText)) {
            errors.push({ sheet: "Inventaris", row: excelRow, message: `Status_Barang tidak valid: ${statusText}.` });
            continue;
          }
          const item = {
            Inventory_ID: existingItem?.Inventory_ID || `INV-${sanitizeFileSegment(unit.Nomor_Rumah)}-${Date.now().toString(36).toUpperCase()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
            Master_Unit_ID: unit.Master_Unit_ID,
            Wilayah: unit.Wilayah,
            Nomor_Rumah: unit.Nomor_Rumah,
            Kode_Barang: kode || `BRG-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`,
            Nama_Barang: namaBarang,
            Kategori_Barang: cell(row, "Kategori_Barang") || existingItem?.Kategori_Barang || "Furnitur",
            Jumlah: jumlah,
            Lokasi_Kamar: cell(row, "Lokasi_Kamar") || existingItem?.Lokasi_Kamar || "Kamar 1",
            Tanggal_Masuk_Barang: cell(row, "Tanggal_Masuk_Barang") || existingItem?.Tanggal_Masuk_Barang || nowIso.slice(0, 10),
            Kondisi_Barang: kondisiText,
            Status_Barang: statusText,
            Keterangan: cell(row, "Keterangan") || existingItem?.Keterangan || "",
            // Photos are intentionally excluded from Excel and never overwritten by a blank cell.
            Foto_Dokumentasi: existingItem?.Foto_Dokumentasi || "",
            Created_At: existingItem?.Created_At || nowIso,
            Updated_At: nowIso
          };
          if (existingIndex >= 0) {
            inventaris[existingIndex] = item;
            summary.inventaris.updated += 1;
          } else {
            inventaris.push(item);
            summary.inventaris.added += 1;
          }
        }
        const result = { success: errors.length === 0, dryRun, summary, errors };
        if (errors.length > 0 || dryRun) return result;
        if (summary.units.added + summary.units.updated > 0) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "Master_Unit", units);
        }
        if (roomsChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "Room_Master", rooms);
        }
        if (qrChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "QR_Code", qrCodes);
        }
        if (summary.penghuni.added + summary.penghuni.updated > 0 || linkedPenghuniChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "Penghuni", penghuni);
        }
        if (summary.inventaris.added + summary.inventaris.updated > 0 || linkedInventarisChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "Inventaris", inventaris);
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "IMPORT_EXCEL_ISI_RUMAH",
          "Master_Unit/Penghuni/Inventaris",
          `Unit +${summary.units.added}/~${summary.units.updated}; Penghuni +${summary.penghuni.added}/~${summary.penghuni.updated}; Inventaris +${summary.inventaris.added}/~${summary.inventaris.updated}. Baris lama yang tidak ada di Excel dipertahankan.`
        );
        return result;
      });
      return res.json(outcome);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memproses Import Excel." });
    }
  });
  app.post("/api/builder/layout", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canSaveLayout) {
      return res.status(403).json({ error: "Hanya PA, HROps, atau Admin yang dapat menyimpan denah." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const wilayah = String(req.body?.wilayah || "").trim().toUpperCase();
    const expectedVersion = Number(req.body?.expectedVersion ?? 0);
    const objects = Array.isArray(req.body?.objects) ? req.body.objects : [];
    if (!wilayah) return res.status(400).json({ error: "Wilayah wajib dipilih." });
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah)) {
      return res.status(403).json({ error: "Wilayah di luar wewenang Anda." });
    }
    try {
      const origin = getAppOrigin(req);
      const outcome = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const wilayahLayouts = state.mapLayouts.filter(
          (l) => l.Wilayah.toUpperCase() === wilayah
        );
        const currentVersion = wilayahLayouts.reduce(
          (max, item) => Math.max(max, item.Layout_Version || 0),
          0
        );
        if (expectedVersion > 0 && detectLayoutConflict(currentVersion, expectedVersion)) {
          return { conflict: true, currentVersion };
        }
        const nextVersion = currentVersion + 1;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const normalizedObjects = objects.map((obj) => ({
          ...obj,
          Wilayah: wilayah,
          Updated_By: staff.userId,
          Updated_At: now,
          Layout_Version: nextVersion
        }));
        const otherLayouts = state.mapLayouts.filter(
          (l) => l.Wilayah.toUpperCase() !== wilayah
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Map_Layout",
          [...otherLayouts, ...normalizedObjects]
        );
        let unitsChanged = false;
        let qrChanged = false;
        const unitIdsInLayout = new Set(
          normalizedObjects.filter((o) => o.Object_Type === "Unit" && o.Master_Unit_ID).map((o) => o.Master_Unit_ID)
        );
        for (const unit of state.units) {
          if (unitIdsInLayout.has(unit.Master_Unit_ID) && (!unit.QR_ID || unit.QR_Status !== "Aktif")) {
            const { rawToken, tokenHash } = generateQrToken();
            const qrId = `QR-${unit.Wilayah}-${sanitizeFileSegment(unit.Nomor_Rumah)}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
            state.qrCodes.push({
              QR_ID: qrId,
              Master_Unit_ID: unit.Master_Unit_ID,
              Wilayah: unit.Wilayah,
              Nomor_Rumah: unit.Nomor_Rumah,
              QR_Token_Hash: tokenHash,
              QR_URL: buildQrAccessUrl(origin, qrId, rawToken),
              Status: "Aktif",
              Created_At: now,
              Updated_At: now
            });
            unit.QR_ID = qrId;
            unit.QR_Status = "Aktif";
            unit.Updated_At = now;
            unitsChanged = true;
            qrChanged = true;
          }
        }
        if (qrChanged) {
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "QR_Code",
            state.qrCodes
          );
        }
        if (unitsChanged) {
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            "Master_Unit",
            state.units
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "SAVE_MAP_LAYOUT",
          "Map_Layout",
          `Wilayah ${wilayah} v${nextVersion} (${normalizedObjects.length} objek)`
        );
        return {
          conflict: false,
          version: nextVersion,
          objects: normalizedObjects
        };
      });
      if (outcome.conflict) {
        return res.status(409).json({
          error: `Konflik versi denah (server versi ${outcome.currentVersion}). Muat ulang data terbaru sebelum menyimpan.`,
          currentVersion: outcome.currentVersion
        });
      }
      return res.json(outcome);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan denah." });
    }
  });
  app.post("/api/monitoring/status", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canUpdateMonitoringStatus) {
      return res.status(403).json({ error: "Tidak memiliki izin memperbarui status pengajuan." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const pengajuanId = String(req.body?.Pengajuan_ID || "").trim();
    const statusBaru = req.body?.Status_Baru;
    const catatan = String(req.body?.Catatan || "").trim();
    if (!pengajuanId || !statusBaru) {
      return res.status(400).json({ error: "Pengajuan ID dan Status Baru wajib diisi." });
    }
    try {
      const updated = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const idx = state.pengajuan.findIndex((p) => p.Pengajuan_ID === pengajuanId);
        if (idx < 0) throw new Error("Pengajuan tidak ditemukan.");
        const target = state.pengajuan[idx];
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, target.Wilayah)) {
          throw new Error("Pengajuan ini berada di luar wilayah wewenang Anda.");
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const prevStatus = target.Status;
        const nextRow = {
          ...target,
          Status: statusBaru,
          Pemeriksa: `${staff.namaLengkap} (${staff.role})`,
          Waktu_Pemeriksaan: now,
          Catatan_Pemeriksaan: catatan || target.Catatan_Pemeriksaan,
          Updated_At: now
        };
        state.pengajuan[idx] = nextRow;
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Pengajuan",
          state.pengajuan
        );
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Monitoring_History", {
          History_ID: `HIS-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: pengajuanId,
          Status_Sebelumnya: prevStatus,
          Status_Baru: statusBaru,
          Pemeriksa: staff.namaLengkap,
          Role_Pemeriksa: staff.role,
          Waktu_Pemeriksaan: now,
          Catatan: catatan
        });
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "UPDATE_MONITORING_STATUS",
          "Pengajuan",
          `${pengajuanId}: ${prevStatus} -> ${statusBaru}`
        );
        return nextRow;
      });
      return res.json(updated);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memperbarui status." });
    }
  });
  app.post("/api/pengajuan", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi database belum siap." });
    const masterUnitId = String(req.body?.masterUnitId || "").trim();
    const namaBarang = String(req.body?.namaBarang || "").trim();
    const lokasiKamar = String(req.body?.lokasiKamar || "").trim();
    const jumlahBarang = Math.max(1, Number(req.body?.jumlahBarang) || 1);
    const kondisiBarang = req.body?.kondisiBarang || "Rusak";
    const jenisPengajuan = req.body?.jenisPengajuan || "Perbaikan Barang Rusak";
    const keterangan = String(req.body?.keteranganKerusakan || "").trim();
    const alasan = String(req.body?.alasanPengajuan || "").trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || "").trim();
    const photoDataUrl = String(req.body?.photoDataUrl || "");
    if (!masterUnitId || !namaBarang || !keterangan || !alasan) {
      return res.status(400).json({
        error: "Unit Rumah, Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi."
      });
    }
    const imgCheck = validateImageDataUrl(photoDataUrl);
    if (!imgCheck.valid) {
      return res.status(400).json({ error: imgCheck.error });
    }
    try {
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error("Unit rumah tidak ditemukan.");
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error("Unit rumah berada di luar wilayah wewenang Anda.");
        }
        const serverReceivedAt = (/* @__PURE__ */ new Date()).toISOString();
        const requestId = generateRequestId(
          unit.Nomor_Rumah,
          serverReceivedAt,
          state.pengajuan.map((p) => p.Pengajuan_ID)
        );
        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Wilayah,
          bridge.folders.pengajuanFolderId
        );
        const houseFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Nomor_Rumah,
          wilayahFolder
        );
        const ts = formatCompactTimestamp(serverReceivedAt);
        const fileName = `${unit.Nomor_Rumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: houseFolder,
          fileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer
        });
        const timeMarkText = [
          ...formatTimeMarkLines({
            nomorRumah: unit.Nomor_Rumah,
            namaBarang,
            jenisDokumentasi: jenisPengajuan,
            serverTimeIso: serverReceivedAt
          }),
          `Wilayah: ${unit.Wilayah}`,
          `Pengaju: ${staff.namaLengkap}`
        ].join(" | ");
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Pengajuan", {
          Pengajuan_ID: requestId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Nama_Pengaju: staff.namaLengkap,
          Jabatan: staff.role,
          Tanggal_Pengajuan: serverReceivedAt.slice(0, 10),
          Jenis_Pengajuan: jenisPengajuan,
          Status: "Baru",
          Pemeriksa: "",
          Waktu_Pemeriksaan: "",
          Catatan_Pemeriksaan: "",
          Server_Received_At: serverReceivedAt,
          Created_At: serverReceivedAt,
          Updated_At: serverReceivedAt
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Pengajuan_Detail", {
          Detail_ID: `DET-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Inventory_ID: String(req.body?.inventoryId || ""),
          Nama_Barang: namaBarang,
          Lokasi_Kamar: lokasiKamar || "Umum",
          Jumlah_Barang: jumlahBarang,
          Tanggal_Masuk_Barang: String(req.body?.tanggalMasukBarang || ""),
          Kondisi_Barang: kondisiBarang,
          Keterangan_Kerusakan: keterangan,
          Alasan_Pengajuan: alasan
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Lampiran", {
          Lampiran_ID: `LAM-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Tipe_Dokumentasi: "Inventaris_Rusak",
          Drive_File_ID: uploaded.id,
          Nama_File: fileName,
          Time_Mark_Text: timeMarkText,
          Client_Capture_Time: clientCaptureTime,
          Server_Received_At: serverReceivedAt
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Monitoring_History", {
          History_ID: `HIS-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Status_Sebelumnya: "-",
          Status_Baru: "Baru",
          Pemeriksa: staff.namaLengkap,
          Role_Pemeriksa: staff.role,
          Waktu_Pemeriksaan: serverReceivedAt,
          Catatan: `Pengajuan baru dibuat oleh ${staff.role} (${staff.namaLengkap}).`
        });
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "CREATE_PENGAJUAN",
          requestId,
          `${unit.Wilayah}/${unit.Nomor_Rumah} - ${namaBarang}`
        );
        return { requestId, serverReceivedAt, fileName };
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal mengirim pengajuan." });
    }
  });
  app.get("/api/drive/photo/:fileId", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const fileId = String(req.params.fileId || "").trim();
    if (!fileId || !/^[a-zA-Z0-9_-]+$/.test(fileId)) {
      return res.status(400).json({ error: "ID file tidak valid." });
    }
    try {
      const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
      const { state } = mapDatabaseState(
        bridge.spreadsheetId,
        bridge.folders.rootFolderId,
        raw
      );
      const lampiranMatch = state.lampiran.find((l) => l.Drive_File_ID === fileId);
      const selfieMatch = state.qrAccessLogs.find((a) => a.Selfie_File_ID === fileId);
      const invMatch = state.inventaris.find((i) => i.Foto_Dokumentasi === fileId);
      const targetWilayah = lampiranMatch?.Wilayah || selfieMatch?.Wilayah || invMatch?.Wilayah || "";
      if (targetWilayah && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, targetWilayah)) {
        return res.status(403).json({ error: "Tidak memiliki izin mengakses foto wilayah ini." });
      }
      const file = await downloadPrivateFileFromDrive(bridge.googleAccessToken, fileId);
      res.setHeader("Content-Type", file.contentType);
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.send(file.buffer);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memuat foto." });
    }
  });
  app.post("/api/users", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageUsers) {
      return res.status(403).json({ error: "Hanya Admin yang dapat mengelola pengguna." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const userId = String(req.body?.User_ID || "").trim();
    const nama = String(req.body?.Nama_Lengkap || "").trim();
    const role = req.body?.Role || "KTU";
    const wilayah = String(req.body?.Wilayah || "ALL").trim().toUpperCase();
    const statusAktif = req.body?.Status_Aktif === "Nonaktif" ? "Nonaktif" : "Aktif";
    const password = typeof req.body?.Password === "string" ? req.body.Password : "";
    if (!userId || !nama) {
      return res.status(400).json({ error: "User ID dan Nama Lengkap wajib diisi." });
    }
    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { internalUsers } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const idx = internalUsers.findIndex(
          (u) => u.User_ID.toLowerCase() === userId.toLowerCase()
        );
        const now = (/* @__PURE__ */ new Date()).toISOString();
        if (idx >= 0) {
          const prev = internalUsers[idx];
          let hash = prev.Password_Hash;
          let salt = prev.Password_Salt;
          let plain = prev.Password_Plain || "";
          if (password) {
            if (password.length < 8) {
              throw new Error("Password minimal 8 karakter.");
            }
            const passwordRecord = hashPassword(password);
            hash = passwordRecord.hash;
            salt = passwordRecord.salt;
            plain = password;
          }
          internalUsers[idx] = {
            ...prev,
            User_ID: prev.User_ID,
            Nama_Lengkap: nama,
            Role: role,
            Wilayah: wilayah || "ALL",
            Status_Aktif: statusAktif,
            Password_Hash: hash,
            Password_Salt: salt,
            Password_Plain: plain,
            Updated_At: now
          };
        } else {
          if (!password || password.length < 8) {
            throw new Error("Password wajib diisi minimal 8 karakter untuk akun baru.");
          }
          const passwordRecord = hashPassword(password);
          internalUsers.push({
            User_ID: userId,
            Nama_Lengkap: nama,
            Role: role,
            Wilayah: wilayah || "ALL",
            Status_Aktif: statusAktif,
            Password_Hash: passwordRecord.hash,
            Password_Salt: passwordRecord.salt,
            Password_Plain: password,
            Created_At: now,
            Updated_At: now
          });
        }
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Users",
          internalUsers
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? "UPDATE_USER" : "CREATE_USER",
          userId,
          `${nama} (${role} / ${wilayah})`
        );
      });
      return res.json({ success: true });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal menyimpan pengguna." });
    }
  });
  app.delete("/api/users/:userId", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageUsers) {
      return res.status(403).json({ error: "Hanya Admin yang dapat menghapus akun pengguna." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const targetUserId = decodeURIComponent(String(req.params.userId || "")).trim();
    if (!targetUserId) {
      return res.status(400).json({ error: "User ID tidak valid." });
    }
    if (targetUserId.toLowerCase() === staff.userId.toLowerCase()) {
      return res.status(400).json({ error: "Akun Admin yang sedang aktif digunakan tidak dapat dihapus." });
    }
    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { internalUsers } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const remaining = internalUsers.filter(
          (u) => u.User_ID.toLowerCase() !== targetUserId.toLowerCase()
        );
        if (remaining.length === internalUsers.length) {
          throw new Error("Akun pengguna tidak ditemukan.");
        }
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "Users",
          remaining
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "DELETE_USER",
          targetUserId,
          "Akun dihapus oleh Admin"
        );
      });
      return res.json({ success: true });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : "Gagal menghapus akun." });
    }
  });
  app.post("/api/config", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const perms = getRolePermissions(staff.role);
    if (!perms.canManageSystemSettings && !perms.canManageApiSettings) {
      return res.status(403).json({ error: "Tidak memiliki izin mengubah konfigurasi sistem." });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const key = String(req.body?.Config_Key || "").trim();
    const val = String(req.body?.Config_Value || "").trim();
    if (!key) return res.status(400).json({ error: "Config_Key wajib diisi." });
    if (key.includes("API") || key.includes("GAS_URL") || key.includes("Spreadsheet")) {
      if (!perms.canManageApiSettings) {
        return res.status(403).json({ error: "Pengaturan API hanya dapat diubah oleh Admin." });
      }
    }
    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const rows = await readSheetObjects(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          "App_Config"
        );
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const idx = rows.findIndex((r) => r.Config_Key === key);
        const entry = {
          Config_Key: key,
          Config_Value: val,
          Updated_By: staff.userId,
          Updated_At: now
        };
        if (idx >= 0) {
          rows[idx] = entry;
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, "App_Config", rows);
        } else {
          await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "App_Config", entry);
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          "UPDATE_CONFIG",
          "App_Config",
          key
        );
      });
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal menyimpan konfigurasi." });
    }
  });
  app.post("/api/reports/archive-excel", async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: "Koneksi Google Workspace diperlukan." });
    const fileName = String(req.body?.fileName || "Laporan_Pengajuan.xlsx").trim();
    const base64Data = String(req.body?.base64 || "");
    if (base64Data) {
      const buffer = Buffer.from(base64Data, "base64");
      const uploaded = await uploadPrivateFileToDrive({
        accessToken: bridge.googleAccessToken,
        folderId: bridge.folders.laporanFolderId,
        fileName,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer
      });
      await logActivity(
        bridge.googleAccessToken,
        bridge.spreadsheetId,
        staff.userId,
        staff.role,
        "EXPORT_REPORT",
        "Laporan_Excel",
        fileName
      );
      return res.json({ ok: true, fileId: uploaded.id });
    }
    return res.json({ ok: true });
  });
  app.get("/api/qr/resolve", async (req, res) => {
    const qrId = String(req.query.qr || "").trim();
    const rawToken = String(req.query.t || "").trim();
    if (!qrId || !rawToken) {
      return res.status(400).json({ error: "Parameter QR tidak lengkap atau tidak valid." });
    }
    try {
      const qrBridge = await ensureDefaultBridge();
      const raw = await batchReadAllSheets(
        qrBridge.googleAccessToken,
        qrBridge.spreadsheetId,
        ["QR_Code", "Master_Unit"]
      );
      const { state } = mapDatabaseState(
        qrBridge.spreadsheetId,
        qrBridge.folders.rootFolderId,
        raw
      );
      const qr = state.qrCodes.find((q) => q.QR_ID === qrId);
      if (!qr || qr.Status !== "Aktif" || !verifyQrToken(rawToken, qr.QR_Token_Hash)) {
        return res.status(403).json({ error: "QR Code tidak valid, kedaluwarsa, atau sudah dinonaktifkan." });
      }
      const unit = state.units.find((u) => u.Master_Unit_ID === qr.Master_Unit_ID);
      if (!unit || unit.Status_Unit === "Nonaktif") {
        return res.status(403).json({ error: "Unit rumah tidak aktif." });
      }
      return res.json({
        qrId: qr.QR_ID,
        masterUnitId: unit.Master_Unit_ID,
        wilayah: unit.Wilayah,
        nomorRumah: unit.Nomor_Rumah,
        namaUnit: unit.Nama_Unit,
        kategoriMess: unit.Kategori_Mess,
        jumlahKamar: unit.Jumlah_Kamar,
        statusUnit: unit.Status_Unit
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memvalidasi QR." });
    }
  });
  app.post("/api/qr/access", async (req, res) => {
    const qrId = String(req.body?.qrId || "").trim();
    const rawToken = String(req.body?.token || "").trim();
    const submittedUnitId = String(req.body?.masterUnitId || "").trim();
    const submittedHouse = String(req.body?.nomorRumah || "").trim();
    const nama = String(req.body?.nama || "").trim();
    const jabatan = String(req.body?.jabatan || "").trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || "").trim();
    const selfieDataUrl = String(req.body?.selfieDataUrl || "");
    if (!nama || !jabatan) {
      return res.status(400).json({ error: "Nama Lengkap dan Jabatan wajib diisi." });
    }
    const imgCheck = validateImageDataUrl(selfieDataUrl);
    if (!imgCheck.valid) {
      return res.status(400).json({ error: imgCheck.error });
    }
    try {
      const bridge = await ensureDefaultBridge();
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          ["QR_Code", "Master_Unit"]
        );
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw
        );
        const qr = state.qrCodes.find((q) => q.QR_ID === qrId);
        if (!qr || qr.Status !== "Aktif" || !verifyQrToken(rawToken, qr.QR_Token_Hash)) {
          return { errorStatus: 403, error: "Token QR tidak valid atau tidak aktif." };
        }
        const unit = state.units.find((u) => u.Master_Unit_ID === qr.Master_Unit_ID);
        if (!unit || unit.Status_Unit === "Nonaktif") {
          return { errorStatus: 403, error: "Unit rumah tidak tersedia." };
        }
        const houseMatches = validateQrHouseMatch({
          expectedUnitId: unit.Master_Unit_ID,
          expectedNomorRumah: unit.Nomor_Rumah,
          submittedUnitId,
          submittedNomorRumah: submittedHouse
        });
        const serverReceivedAt = (/* @__PURE__ */ new Date()).toISOString();
        if (!houseMatches) {
          await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "QR_Access_Log", {
            Access_ID: `ACC-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
            QR_ID: qr.QR_ID,
            Master_Unit_ID: unit.Master_Unit_ID,
            Wilayah: unit.Wilayah,
            Nomor_Rumah: `${unit.Nomor_Rumah} (Manipulasi: ${submittedHouse})`,
            Nama: nama,
            Jabatan: jabatan,
            Selfie_File_ID: "",
            Client_Capture_Time: clientCaptureTime,
            Server_Received_At: serverReceivedAt,
            Access_Status: "Ditolak"
          });
          return {
            errorStatus: 403,
            error: "Nomor rumah tidak sesuai dengan QR yang dipindai. Akses ditolak."
          };
        }
        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Wilayah,
          bridge.folders.selfieFolderId
        );
        const ts = formatCompactTimestamp(serverReceivedAt);
        const selfieFileName = `${unit.Nomor_Rumah}_Selfie_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: wilayahFolder,
          fileName: selfieFileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer
        });
        const accessId = `ACC-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`;
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "QR_Access_Log", {
          Access_ID: accessId,
          QR_ID: qr.QR_ID,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Nama: nama,
          Jabatan: jabatan,
          Selfie_File_ID: uploaded.id,
          Client_Capture_Time: clientCaptureTime,
          Server_Received_At: serverReceivedAt,
          Access_Status: "Berhasil"
        });
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          nama,
          "QR_PUBLIC",
          "QR_ACCESS_VERIFIED",
          unit.Master_Unit_ID,
          `Akses rumah ${unit.Wilayah}/${unit.Nomor_Rumah}`
        );
        const qrSession = issueQrSessionToken({
          accessId,
          qrId: qr.QR_ID,
          masterUnitId: unit.Master_Unit_ID,
          wilayah: unit.Wilayah,
          nomorRumah: unit.Nomor_Rumah,
          nama,
          jabatan
        });
        return {
          errorStatus: 200,
          qrSessionToken: qrSession.token,
          expiresAt: qrSession.expiresAt
        };
      });
      if (result.errorStatus !== 200) {
        return res.status(result.errorStatus).json({ error: result.error });
      }
      return res.json({
        qrSessionToken: result.qrSessionToken,
        expiresAt: result.expiresAt
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memproses akses QR." });
    }
  });
  app.get("/api/qr/house", async (req, res) => {
    const qrToken = req.headers["x-qr-session"]?.trim() || "";
    const session = verifyQrSessionToken(qrToken);
    if (!session) {
      return res.status(401).json({ error: "Sesi akses rumah QR tidak valid atau kedaluwarsa." });
    }
    try {
      const qrBridge = await ensureDefaultBridge();
      const raw = await batchReadAllSheets(
        qrBridge.googleAccessToken,
        qrBridge.spreadsheetId,
        ["Master_Unit", "Room_Master", "Inventaris", "Map_Layout"]
      );
      const { state } = mapDatabaseState(
        qrBridge.spreadsheetId,
        qrBridge.folders.rootFolderId,
        raw
      );
      const unit = state.units.find((u) => u.Master_Unit_ID === session.masterUnitId);
      if (!unit) {
        return res.status(404).json({ error: "Data rumah tidak ditemukan." });
      }
      const rooms = state.rooms.filter((r) => r.Master_Unit_ID === unit.Master_Unit_ID);
      const inventaris = state.inventaris.filter((i) => i.Master_Unit_ID === unit.Master_Unit_ID).map(({ Foto_Dokumentasi: _f, ...safeItem }) => safeItem);
      const layoutExists = state.mapLayouts.some(
        (l) => l.Master_Unit_ID === unit.Master_Unit_ID
      );
      return res.json({
        unit,
        rooms: rooms.length > 0 ? rooms : generateDefaultRoomsForUnit(unit),
        inventaris,
        hasInteriorLayout: layoutExists && rooms.length > 0,
        qrId: session.qrId,
        visitor: {
          nama: session.nama,
          jabatan: session.jabatan
        }
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memuat layout rumah." });
    }
  });
  app.post("/api/qr/submission", async (req, res) => {
    const qrToken = req.headers["x-qr-session"]?.trim() || "";
    const session = verifyQrSessionToken(qrToken);
    if (!session) {
      return res.status(401).json({ error: "Sesi QR kedaluwarsa. Pindai ulang QR rumah." });
    }
    const submittedNomorRumah = String(req.body?.nomorRumah || "").trim();
    const submittedUnitId = String(req.body?.masterUnitId || "").trim();
    if (!validateQrHouseMatch({
      expectedUnitId: session.masterUnitId,
      expectedNomorRumah: session.nomorRumah,
      submittedUnitId,
      submittedNomorRumah
    })) {
      return res.status(403).json({ error: "Sesi QR hanya berlaku untuk rumah yang dipindai." });
    }
    const namaBarang = String(req.body?.namaBarang || "").trim();
    const lokasiKamar = String(req.body?.lokasiKamar || "").trim();
    const jumlahBarang = Math.max(1, Number(req.body?.jumlahBarang) || 1);
    const kondisiBarang = req.body?.kondisiBarang || "Rusak";
    const jenisPengajuan = req.body?.jenisPengajuan || "Perbaikan Barang Rusak";
    const keterangan = String(req.body?.keteranganKerusakan || "").trim();
    const alasan = String(req.body?.alasanPengajuan || "").trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || "").trim();
    const photoDataUrl = String(req.body?.photoDataUrl || "");
    if (!namaBarang || !keterangan || !alasan) {
      return res.status(400).json({
        error: "Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi."
      });
    }
    const imgCheck = validateImageDataUrl(photoDataUrl);
    if (!imgCheck.valid) {
      return res.status(400).json({ error: imgCheck.error });
    }
    const dedupeKey = `${session.masterUnitId}::${namaBarang.toLowerCase()}::${keterangan.toLowerCase()}`;
    const prevSubmitTime = recentSubmissionFingerprints.get(dedupeKey) || 0;
    if (Date.now() - prevSubmitTime < 3e4) {
      return res.status(429).json({
        error: "Pengajuan identik baru saja dikirim. Tunggu beberapa saat sebelum mengirim lagi."
      });
    }
    try {
      const bridge = await ensureDefaultBridge();
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          ["Pengajuan"]
        );
        const serverReceivedAt = (/* @__PURE__ */ new Date()).toISOString();
        const requestId = generateRequestId(
          session.nomorRumah,
          serverReceivedAt,
          (raw.Pengajuan || []).map((p) => p.Pengajuan_ID || "")
        );
        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          session.wilayah,
          bridge.folders.pengajuanFolderId
        );
        const houseFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          session.nomorRumah,
          wilayahFolder
        );
        const ts = formatCompactTimestamp(serverReceivedAt);
        const fileName = `${session.nomorRumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: houseFolder,
          fileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer
        });
        const timeMarkText = formatTimeMarkLines({
          nomorRumah: session.nomorRumah,
          namaBarang,
          jenisDokumentasi: jenisPengajuan,
          serverTimeIso: serverReceivedAt
        }).join(" | ");
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Pengajuan", {
          Pengajuan_ID: requestId,
          Master_Unit_ID: session.masterUnitId,
          Wilayah: session.wilayah,
          Nomor_Rumah: session.nomorRumah,
          Nama_Pengaju: session.nama,
          Jabatan: session.jabatan,
          Tanggal_Pengajuan: serverReceivedAt.slice(0, 10),
          Jenis_Pengajuan: jenisPengajuan,
          Status: "Baru",
          Pemeriksa: "",
          Waktu_Pemeriksaan: "",
          Catatan_Pemeriksaan: "",
          Server_Received_At: serverReceivedAt,
          Created_At: serverReceivedAt,
          Updated_At: serverReceivedAt
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Pengajuan_Detail", {
          Detail_ID: `DET-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Inventory_ID: String(req.body?.inventoryId || ""),
          Nama_Barang: namaBarang,
          Lokasi_Kamar: lokasiKamar || "Umum",
          Jumlah_Barang: jumlahBarang,
          Tanggal_Masuk_Barang: String(req.body?.tanggalMasukBarang || ""),
          Kondisi_Barang: kondisiBarang,
          Keterangan_Kerusakan: keterangan,
          Alasan_Pengajuan: alasan
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Lampiran", {
          Lampiran_ID: `LAM-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Master_Unit_ID: session.masterUnitId,
          Wilayah: session.wilayah,
          Nomor_Rumah: session.nomorRumah,
          Tipe_Dokumentasi: "Inventaris_Rusak",
          Drive_File_ID: uploaded.id,
          Nama_File: fileName,
          Time_Mark_Text: timeMarkText,
          Client_Capture_Time: clientCaptureTime,
          Server_Received_At: serverReceivedAt
        });
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, "Monitoring_History", {
          History_ID: `HIS-${Date.now()}-${crypto2.randomBytes(2).toString("hex").toUpperCase()}`,
          Pengajuan_ID: requestId,
          Status_Sebelumnya: "-",
          Status_Baru: "Baru",
          Pemeriksa: session.nama,
          Role_Pemeriksa: "SYSTEM",
          Waktu_Pemeriksaan: serverReceivedAt,
          Catatan: "Pengajuan baru dikirim melalui akses QR rumah."
        });
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          session.nama,
          "QR_PUBLIC",
          "CREATE_PENGAJUAN",
          requestId,
          `${session.wilayah}/${session.nomorRumah} - ${namaBarang}`
        );
        recentSubmissionFingerprints.set(dedupeKey, Date.now());
        return { requestId, serverReceivedAt, fileName };
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : "Gagal mengirim pengajuan." });
    }
  });
  if (!process.env.VERCEL) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa"
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), "dist");
      if (fs.existsSync(distPath)) {
        app.use(express.static(distPath));
        app.get("*", (_req, res) => {
          res.sendFile(path.join(distPath, "index.html"));
        });
      }
    }
  }
  return app;
}
if (!process.env.VERCEL) {
  createApp().then((app) => {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Management Mess Housing server running on http://0.0.0.0:${PORT}`);
    });
  }).catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

// vercel-api-entry.temp.ts
var appPromise = null;
async function handler(req, res) {
  if (!appPromise) {
    appPromise = createApp();
  }
  const app = await appPromise;
  return app(req, res);
}
export {
  handler as default
};
