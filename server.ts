import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
// Vite imported dynamically in local dev
import {
  generateDefaultRoomsForUnit,
  detectLayoutConflict,
} from './src/lib/builder';
import { buildQrAccessUrl, validateQrHouseMatch } from './src/lib/qr';
import {
  canAccessWilayah,
  filterByWilayahScope,
  getRolePermissions,
} from './src/lib/rbac';
import {
  formatCompactTimestamp,
  formatTimeMarkLines,
  generateRequestId,
  sanitizeFileSegment,
} from './src/lib/reports';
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
  type StaffTokenPayload,
} from './src/server/security';
import {
  DEFAULT_ROOT_FOLDER_ID,
  DEFAULT_SPREADSHEET_ID,
  GAS_BRIDGE_TOKEN,
  appendSheetRow,
  batchReadAllSheets,
  downloadPrivateFileFromDrive,
  ensureDatabaseSpreadsheet,
  ensureDriveFolderStructure,
  findOrCreateDriveFolder,
  mapDatabaseState,
  readSheetObjects,
  replaceSheetRows,
  uploadPrivateFileToDrive,
  verifyWorkspaceScopes,
  withWriteLock,
  type WorkspaceFolders,
} from './src/server/workspace';
import type {
  InventarisItem,
  KategoriMess,
  KondisiBarang,
  MapLayoutObject,
  MasterUnit,
  PengajuanRecord,
  PenghuniRecord,
  QRCodeRecord,
  RoomMaster,
  StatusPengajuan,
  StatusUnit,
  UserRole,
  WilayahRecord,
} from './src/types/housing';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Active Google Workspace bridge state in server memory (cleared on restart).
// No credentials or tokens are ever written to disk.
interface ActiveWorkspaceBridge {
  googleAccessToken: string;
  spreadsheetId: string;
  folders: WorkspaceFolders;
  updatedAt: number;
}

let activeBridge: ActiveWorkspaceBridge | null = null;
const revokedStaffTokens = new Set<string>();
const recentSubmissionFingerprints = new Map<string, number>();

async function ensureDefaultBridge(): Promise<ActiveWorkspaceBridge> {
  if (activeBridge && activeBridge.folders) {
    return activeBridge;
  }
  const folders = await ensureDriveFolderStructure(GAS_BRIDGE_TOKEN);
  activeBridge = {
    googleAccessToken: GAS_BRIDGE_TOKEN,
    spreadsheetId: DEFAULT_SPREADSHEET_ID,
    folders,
    updatedAt: Date.now(),
  };
  return activeBridge;
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function getGoogleTokenForStaffRequest(_req: Request): string {
  return activeBridge?.googleAccessToken || GAS_BRIDGE_TOKEN;
}

function requireStaffSession(req: Request, res: Response): StaffTokenPayload | null {
  const token =
    (req.headers['x-staff-session'] as string | undefined)?.trim() || extractBearer(req);
  if (!token || revokedStaffTokens.has(token)) {
    res.status(401).json({ error: 'Sesi pengguna tidak valid atau telah berakhir.' });
    return null;
  }
  const payload = verifyStaffSessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi pengguna kedaluwarsa. Silakan login ulang.' });
    return null;
  }
  return payload;
}

async function resolveBridge(req: Request): Promise<{
  googleAccessToken: string;
  spreadsheetId: string;
  folders: WorkspaceFolders;
} | null> {
  const googleAccessToken = getGoogleTokenForStaffRequest(req);
  const spreadsheetId =
    (req.headers['x-spreadsheet-id'] as string | undefined)?.trim() ||
    activeBridge?.spreadsheetId ||
    DEFAULT_SPREADSHEET_ID;
  if (!googleAccessToken || !spreadsheetId) return null;

  if (
    activeBridge &&
    activeBridge.googleAccessToken === googleAccessToken &&
    activeBridge.spreadsheetId === spreadsheetId &&
    activeBridge.folders
  ) {
    return { googleAccessToken, spreadsheetId, folders: activeBridge.folders };
  }

  const folders = await ensureDriveFolderStructure(googleAccessToken);
  activeBridge = { googleAccessToken, spreadsheetId, folders, updatedAt: Date.now() };
  return { googleAccessToken, spreadsheetId, folders };
}

function getAppOrigin(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

async function logActivity(
  accessToken: string,
  spreadsheetId: string,
  actorId: string,
  actorRole: string,
  action: string,
  targetEntity: string,
  detail: string,
) {
  await appendSheetRow(accessToken, spreadsheetId, 'Activity_Log', {
    Log_ID: `LOG-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    Actor_ID: actorId,
    Actor_Role: actorRole,
    Action: action,
    Target_Entity: targetEntity,
    Detail: detail,
    Timestamp: new Date().toISOString(),
  });
}

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  // 1. Health & Authoritative Server Time
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'Management Mess Housing',
      serverTime: new Date().toISOString(),
      workspaceReady: Boolean(activeBridge?.spreadsheetId),
    });
  });

  app.get('/api/time', (_req, res) => {
    const now = new Date();
    res.json({
      iso: now.toISOString(),
      epochMs: now.getTime(),
      formatted: now.toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    });
  });

  app.get('/api/auth/status', async (_req, res) => {
    try {
      const bridge = await ensureDefaultBridge();
      const users = await readSheetObjects<Record<string, string>>(
        bridge.googleAccessToken,
        bridge.spreadsheetId,
        'Users',
      );
      const hasAdmin = users.some(
        (u) => u.Role === 'Admin' && u.Status_Aktif === 'Aktif',
      );
      return res.json({
        workspaceReady: true,
        hasAdmin,
        spreadsheetId: bridge.spreadsheetId,
      });
    } catch (err: unknown) {
      console.error('Google Workspace status check failed:', err);
      activeBridge = null;
      return res.json({
        workspaceReady: false,
        hasAdmin: false,
        spreadsheetId: DEFAULT_SPREADSHEET_ID,
      });
    }
  });

  // 2. Google Workspace Bootstrap (Folders + 15-Tab Spreadsheet)
  app.post('/api/workspace/bootstrap', async (req, res) => {
    try {
      const googleAccessToken = extractBearer(req);
      if (!googleAccessToken) {
        return res.status(401).json({ error: 'Token Google Workspace wajib disertakan.' });
      }
      await verifyWorkspaceScopes(googleAccessToken);

      const preferredSpreadsheetId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';

      const folders = await ensureDriveFolderStructure(googleAccessToken);
      const spreadsheetId = await ensureDatabaseSpreadsheet(
        googleAccessToken,
        folders.rootFolderId,
        preferredSpreadsheetId,
      );

      activeBridge = {
        googleAccessToken,
        spreadsheetId,
        folders,
        updatedAt: Date.now(),
      };

      const raw = await batchReadAllSheets(googleAccessToken, spreadsheetId);
      const { internalUsers, state } = mapDatabaseState(
        spreadsheetId,
        folders.rootFolderId,
        raw,
      );

      // Ensure default App_Config entries exist once
      if (state.appConfig.length === 0) {
        const now = new Date().toISOString();
        await replaceSheetRows(googleAccessToken, spreadsheetId, 'App_Config', [
          {
            Config_Key: 'System_Name',
            Config_Value: 'Management Mess Housing',
            Updated_By: 'SYSTEM',
            Updated_At: now,
          },
          {
            Config_Key: 'Layout_Version',
            Config_Value: '1',
            Updated_By: 'SYSTEM',
            Updated_At: now,
          },
          {
            Config_Key: 'Root_Drive_Folder_ID',
            Config_Value: folders.rootFolderId,
            Updated_By: 'SYSTEM',
            Updated_At: now,
          },
        ]);
      }

      return res.json({
        spreadsheetId,
        folders,
        hasAdmin: internalUsers.some((u) => u.Role === 'Admin' && u.Status_Aktif === 'Aktif'),
        userCount: internalUsers.length,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungkan Google Workspace.';
      const status = (err as { status?: number })?.status || 500;
      const httpStatus = status === 401 || status === 403 ? status : 500;
      return res.status(httpStatus).json({ error: message });
    }
  });

  // 3. First-Run Admin Claim (only when Users sheet is empty)
  app.post('/api/auth/setup-admin', async (req, res) => {
    try {
      const googleAccessToken = getGoogleTokenForStaffRequest(req);
      const spreadsheetId =
        (req.body?.spreadsheetId as string | undefined)?.trim() || (req.headers['x-spreadsheet-id'] as string | undefined)?.trim() || activeBridge?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
      if (!googleAccessToken || !spreadsheetId) {
        return res.status(503).json({
          error:
            'Koneksi Google Sheets & Drive belum aktif di server. Administrator perlu menghubungkan Google Workspace terlebih dahulu.',
          workspaceRequired: true,
        });
      }

      const userId = String(req.body?.userId || '').trim();
      const namaLengkap = String(req.body?.namaLengkap || '').trim();
      const password = String(req.body?.password || '');

      if (userId.length < 3 || namaLengkap.length < 2 || password.length < 8) {
        return res.status(400).json({
          error: 'User ID minimal 3 karakter, Nama minimal 2 karakter, dan Password minimal 8 karakter.',
        });
      }

      const result = await withWriteLock(spreadsheetId, async () => {
        const users = await readSheetObjects<Record<string, string>>(
          googleAccessToken,
          spreadsheetId,
          'Users',
        );
        if (users.length > 0) {
          return { conflict: true as const };
        }
        const now = new Date().toISOString();
        const { hash, salt } = hashPassword(password);
        const newUser = {
          User_ID: userId,
          Nama_Lengkap: namaLengkap,
          Password_Hash: hash,
          Password_Salt: salt,
          Role: 'Admin' as UserRole,
          Wilayah: 'ALL',
          Status_Aktif: 'Aktif' as const,
          Created_At: now,
          Updated_At: now,
        };
        await appendSheetRow(googleAccessToken, spreadsheetId, 'Users', newUser);
        await logActivity(
          googleAccessToken,
          spreadsheetId,
          userId,
          'Admin',
          'SETUP_FIRST_ADMIN',
          'Users',
          `Akun Administrator pertama dibuat (${userId})`,
        );

        const session = issueStaffSessionToken({
          userId,
          namaLengkap,
          role: 'Admin',
          wilayah: 'ALL',
        });

        return {
          conflict: false as const,
          session: {
            token: session.token,
            expiresAt: session.expiresAt,
            user: {
              User_ID: userId,
              Nama_Lengkap: namaLengkap,
              Role: 'Admin' as UserRole,
              Wilayah: 'ALL',
              Status_Aktif: 'Aktif' as const,
              Created_At: now,
              Updated_At: now,
            },
          },
        };
      });

      if (result.conflict) {
        return res.status(409).json({
          error: 'Akun Administrator sudah terdaftar. Gunakan formulir login.',
        });
      }
      return res.json(result.session);
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membuat akun Administrator.',
      });
    }
  });

  // 4. Server-Validated Login (Users table in Google Sheets)
  app.post('/api/auth/login', async (req, res) => {
    try {
      const googleAccessToken = getGoogleTokenForStaffRequest(req);
      const spreadsheetId =
        (req.body?.spreadsheetId as string | undefined)?.trim() || (req.headers['x-spreadsheet-id'] as string | undefined)?.trim() || activeBridge?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
      if (!googleAccessToken || !spreadsheetId) {
        return res.status(503).json({
          error:
            'Koneksi Google Sheets & Drive belum aktif di server. Administrator perlu menghubungkan Google Workspace terlebih dahulu.',
          workspaceRequired: true,
        });
      }

      const userId = String(req.body?.userId || '').trim();
      const password = String(req.body?.password || '');
      if (!userId || !password) {
        return res.status(400).json({ error: 'User ID dan Password wajib diisi.' });
      }

      const users = await readSheetObjects<Record<string, string>>(
        googleAccessToken,
        spreadsheetId,
        'Users',
      );
      const found = users.find(
        (u) => (u.User_ID || '').trim().toLowerCase() === userId.toLowerCase(),
      );
      if (!found) {
        return res.status(401).json({ error: 'User ID atau Password salah.' });
      }
      if (found.Status_Aktif !== 'Aktif') {
        return res.status(403).json({
          error: 'Akun pengguna berstatus Nonaktif. Hubungi Administrator.',
        });
      }
      const valid = verifyPassword(password, found.Password_Salt || '', found.Password_Hash || '');
      if (!valid) {
        return res.status(401).json({ error: 'User ID atau Password salah.' });
      }

      if (activeBridge) {
        activeBridge.googleAccessToken = googleAccessToken;
        activeBridge.spreadsheetId = spreadsheetId;
        activeBridge.updatedAt = Date.now();
      }

      const role = (found.Role as UserRole) || 'KTU';
      const session = issueStaffSessionToken({
        userId: found.User_ID,
        namaLengkap: found.Nama_Lengkap,
        role,
        wilayah: found.Wilayah || '',
      });

      await logActivity(
        googleAccessToken,
        spreadsheetId,
        found.User_ID,
        role,
        'LOGIN',
        'Auth',
        `Login berhasil (${role})`,
      );

      return res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          User_ID: found.User_ID,
          Nama_Lengkap: found.Nama_Lengkap,
          Role: role,
          Wilayah: found.Wilayah || '',
          Status_Aktif: found.Status_Aktif,
          Created_At: found.Created_At || '',
          Updated_At: found.Updated_At || '',
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memproses login.',
      });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token =
      (req.headers['x-staff-session'] as string | undefined)?.trim() || extractBearer(req);
    if (token) revokedStaffTokens.add(token);
    res.json({ ok: true });
  });

  // 5. Read All Scoped Data
  app.get('/api/data/all', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) {
      return res.status(503).json({
        error: 'Koneksi Google Workspace diperlukan.',
        workspaceRequired: true,
      });
    }

    try {
      const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
      const { state, internalUsers } = mapDatabaseState(
        bridge.spreadsheetId,
        bridge.folders.rootFolderId,
        raw,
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
        users: perms.canManageUsers ? state.users.map((u) => { const rawU = internalUsers.find((iu) => iu.User_ID === u.User_ID); return { ...u, Password_Plain: (rawU as unknown as Record<string, string>)?.Password_Plain || '' }; }) : [],
      });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status || 500;
      if (status === 401) {
        activeBridge = null;
        return res.status(503).json({
          error:
            'Sesi Google Workspace pada server telah berakhir. Administrator perlu menghubungkan ulang Google Workspace.',
          workspaceRequired: true,
        });
      }
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca data Google Sheets.',
      });
    }
  });

  // 6. Wilayah Management
  app.post('/api/wilayah', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const perms = getRolePermissions(staff.role);
    if (!perms.canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengelola wilayah.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const kode = String(req.body?.Kode_Wilayah || '').trim().toUpperCase();
    const nama = String(req.body?.Nama_Wilayah || '').trim();
    const keterangan = String(req.body?.Keterangan || '').trim();
    if (!kode || !nama) {
      return res.status(400).json({ error: 'Kode Wilayah dan Nama Wilayah wajib diisi.' });
    }
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, kode)) {
      return res.status(403).json({ error: 'Anda tidak memiliki wewenang pada wilayah ini.' });
    }

    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const existing = await readSheetObjects<WilayahRecord>(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Wilayah',
        );
        const now = new Date().toISOString();
        const foundIdx = existing.findIndex(
          (w) => w.Kode_Wilayah.toUpperCase() === kode || w.Wilayah_ID === req.body?.Wilayah_ID,
        );
        const item: WilayahRecord = {
          Wilayah_ID:
            foundIdx >= 0 ? existing[foundIdx].Wilayah_ID : `WIL-${kode}-${Date.now().toString(36)}`,
          Kode_Wilayah: kode,
          Nama_Wilayah: nama,
          Keterangan: keterangan,
          Status_Aktif: req.body?.Status_Aktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
          Created_At: foundIdx >= 0 ? existing[foundIdx].Created_At : now,
          Updated_At: now,
        };
        if (foundIdx >= 0) {
          existing[foundIdx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Wilayah',
            existing as unknown as Record<string, unknown>[],
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Wilayah',
            item as unknown as Record<string, unknown>,
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          foundIdx >= 0 ? 'UPDATE_WILAYAH' : 'CREATE_WILAYAH',
          'Wilayah',
          `${kode} - ${nama}`,
        );
        return item;
      });
      return res.json(record);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan wilayah.' });
    }
  });

  // 7. Master Unit + Auto Room_Master + Auto Unique QR Code
  app.post('/api/units', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengelola Master Unit.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const wilayah = String(req.body?.Wilayah || '').trim().toUpperCase();
    const nomorRumah = String(req.body?.Nomor_Rumah || '').trim().toUpperCase();
    const namaUnit = String(req.body?.Nama_Unit || `Rumah ${nomorRumah}`).trim();
    const kategori = (req.body?.Kategori_Mess as KategoriMess) || 'Mess Single';
    const jumlahKamar = Math.max(1, Math.min(12, Number(req.body?.Jumlah_Kamar) || 1));
    const kapasitas = Math.max(1, Number(req.body?.Kapasitas_Maksimum) || jumlahKamar);

    if (!wilayah || !nomorRumah) {
      return res.status(400).json({ error: 'Wilayah dan Nomor Rumah wajib diisi.' });
    }
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah)) {
      return res.status(403).json({ error: 'Wilayah di luar wewenang Anda.' });
    }

    try {
      const origin = getAppOrigin(req);
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const now = new Date().toISOString();
        const existingIdx = state.units.findIndex(
          (u) =>
            u.Master_Unit_ID === req.body?.Master_Unit_ID ||
            (u.Wilayah.toUpperCase() === wilayah && u.Nomor_Rumah.toUpperCase() === nomorRumah),
        );

        const unitId =
          existingIdx >= 0
            ? state.units[existingIdx].Master_Unit_ID
            : `UNIT-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        let qrId = existingIdx >= 0 ? state.units[existingIdx].QR_ID : '';
        let qrStatus = existingIdx >= 0 ? state.units[existingIdx].QR_Status : 'Aktif';
        let issuedQr: QRCodeRecord | null = null;

        if (!qrId || qrStatus === 'Belum Dibuat') {
          const { rawToken, tokenHash } = generateQrToken();
          qrId = `QR-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const qrUrl = buildQrAccessUrl(origin, qrId, rawToken);
          issuedQr = {
            QR_ID: qrId,
            Master_Unit_ID: unitId,
            Wilayah: wilayah,
            Nomor_Rumah: nomorRumah,
            QR_Token_Hash: tokenHash,
            QR_URL: qrUrl,
            Status: 'Aktif',
            Created_At: now,
            Updated_At: now,
          };
          qrStatus = 'Aktif';
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'QR_Code',
            issuedQr as unknown as Record<string, unknown>,
          );
        }

        const unitRecord: MasterUnit = {
          Master_Unit_ID: unitId,
          Wilayah: wilayah,
          Nomor_Rumah: nomorRumah,
          Nama_Unit: namaUnit,
          Kategori_Mess: kategori,
          Jumlah_Kamar: jumlahKamar,
          Kapasitas_Maksimum: kapasitas,
          Status_Unit: req.body?.Status_Unit || 'Tersedia',
          QR_ID: qrId,
          QR_Status: qrStatus as MasterUnit['QR_Status'],
          Created_At: existingIdx >= 0 ? state.units[existingIdx].Created_At : now,
          Updated_At: now,
        };

        if (existingIdx >= 0) {
          state.units[existingIdx] = unitRecord;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Master_Unit',
            state.units as unknown as Record<string, unknown>[],
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Master_Unit',
            unitRecord as unknown as Record<string, unknown>,
          );
        }

        // Sync Room_Master for this unit
        const otherRooms = state.rooms.filter((r) => r.Master_Unit_ID !== unitId);
        const generatedRooms = generateDefaultRoomsForUnit(unitRecord);
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Room_Master',
          [...otherRooms, ...generatedRooms] as unknown as Record<string, unknown>[],
        );

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          existingIdx >= 0 ? 'UPDATE_UNIT' : 'CREATE_UNIT',
          'Master_Unit',
          `${wilayah}/${nomorRumah} (${kategori}, ${jumlahKamar} kamar)`,
        );

        return { unit: unitRecord, rooms: generatedRooms, issuedQr };
      });
      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan Master Unit.' });
    }
  });

  // Regenerate unique QR for a house without losing history
  app.post('/api/units/:unitId/qr/regenerate', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin regenerasi QR.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    try {
      const origin = getAppOrigin(req);
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === req.params.unitId);
        if (!unit) throw new Error('Master Unit tidak ditemukan.');
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error('Wilayah di luar wewenang Anda.');
        }

        const now = new Date().toISOString();
        const updatedQrs = state.qrCodes.map((q) =>
          q.Master_Unit_ID === unit.Master_Unit_ID && q.Status === 'Aktif'
            ? { ...q, Status: 'Nonaktif' as const, Updated_At: now }
            : q,
        );

        const { rawToken, tokenHash } = generateQrToken();
        const newQrId = `QR-${unit.Wilayah}-${sanitizeFileSegment(unit.Nomor_Rumah)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const newQr: QRCodeRecord = {
          QR_ID: newQrId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          QR_Token_Hash: tokenHash,
          QR_URL: buildQrAccessUrl(origin, newQrId, rawToken),
          Status: 'Aktif',
          Created_At: now,
          Updated_At: now,
        };
        updatedQrs.push(newQr);

        const updatedUnits = state.units.map((u) =>
          u.Master_Unit_ID === unit.Master_Unit_ID
            ? { ...u, QR_ID: newQrId, QR_Status: 'Aktif' as const, Updated_At: now }
            : u,
        );

        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'QR_Code',
          updatedQrs as unknown as Record<string, unknown>[],
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Master_Unit',
          updatedUnits as unknown as Record<string, unknown>[],
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'REGENERATE_QR',
          'QR_Code',
          `${unit.Wilayah}/${unit.Nomor_Rumah} -> ${newQrId}`,
        );
        return newQr;
      });
      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal regenerasi QR.' });
    }
  });

  // Soft-deactivate unit & QR while preserving history
  app.post('/api/units/:unitId/deactivate', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin menonaktifkan unit.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === req.params.unitId);
        if (!unit) throw new Error('Unit tidak ditemukan.');
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error('Wilayah di luar wewenang Anda.');
        }

        const now = new Date().toISOString();
        const updatedUnits = state.units.map((u) =>
          u.Master_Unit_ID === unit.Master_Unit_ID
            ? { ...u, Status_Unit: 'Nonaktif' as const, QR_Status: 'Nonaktif' as const, Updated_At: now }
            : u,
        );
        const updatedQrs = state.qrCodes.map((q) =>
          q.Master_Unit_ID === unit.Master_Unit_ID
            ? { ...q, Status: 'Nonaktif' as const, Updated_At: now }
            : q,
        );

        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Master_Unit',
          updatedUnits as unknown as Record<string, unknown>[],
        );
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'QR_Code',
          updatedQrs as unknown as Record<string, unknown>[],
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'DEACTIVATE_UNIT',
          'Master_Unit',
          `${unit.Wilayah}/${unit.Nomor_Rumah} dinonaktifkan (riwayat tetap tersimpan)`,
        );
      });
      return res.json({ ok: true });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menonaktifkan unit.' });
    }
  });

  // 8. Penghuni Management
  app.post('/api/penghuni', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengelola penghuni.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const nama = String(req.body?.Nama || '').trim();
    const masterUnitId = String(req.body?.Master_Unit_ID || '').trim();
    if (!nama || !masterUnitId) {
      return res.status(400).json({ error: 'Nama penghuni dan Unit rumah wajib diisi.' });
    }

    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error('Master Unit tidak ditemukan.');
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error('Wilayah di luar wewenang Anda.');
        }

        const idx = state.penghuni.findIndex((p) => p.Penghuni_ID === req.body?.Penghuni_ID);
        const item: PenghuniRecord = {
          Penghuni_ID:
            idx >= 0 ? state.penghuni[idx].Penghuni_ID : `PGH-${Date.now().toString(36).toUpperCase()}`,
          Nama: nama,
          Nomor_Identitas: String(req.body?.Nomor_Identitas || '').trim(),
          Jabatan: String(req.body?.Jabatan || '').trim(),
          Wilayah: unit.Wilayah,
          Master_Unit_ID: unit.Master_Unit_ID,
          Nomor_Rumah: unit.Nomor_Rumah,
          Nomor_Kamar: String(req.body?.Nomor_Kamar || 'Kamar 1').trim(),
          Tanggal_Masuk: String(req.body?.Tanggal_Masuk || new Date().toISOString().slice(0, 10)),
          Tanggal_Keluar: String(req.body?.Tanggal_Keluar || ''),
          Status_Penghuni: req.body?.Status_Penghuni || 'Aktif',
        };

        if (idx >= 0) {
          state.penghuni[idx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Penghuni',
            state.penghuni as unknown as Record<string, unknown>[],
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Penghuni',
            item as unknown as Record<string, unknown>,
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? 'UPDATE_PENGHUNI' : 'CREATE_PENGHUNI',
          'Penghuni',
          `${nama} -> ${unit.Wilayah}/${unit.Nomor_Rumah}`,
        );
        return item;
      });
      return res.json(record);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan penghuni.' });
    }
  });

  // 9. Inventaris Management
  app.post('/api/inventaris', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengelola inventaris.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const masterUnitId = String(req.body?.Master_Unit_ID || '').trim();
    const namaBarang = String(req.body?.Nama_Barang || '').trim();
    if (!masterUnitId || !namaBarang) {
      return res.status(400).json({ error: 'Unit rumah dan Nama Barang wajib diisi.' });
    }

    try {
      const record = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error('Master Unit tidak ditemukan.');
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error('Wilayah di luar wewenang Anda.');
        }

        let fotoFileId = String(req.body?.Foto_Dokumentasi || '').trim();
        if (typeof req.body?.photoDataUrl === 'string' && req.body.photoDataUrl.startsWith('data:image/')) {
          const check = validateImageDataUrl(req.body.photoDataUrl);
          if (!check.valid) throw new Error(check.error);
          const wilayahFolder = await findOrCreateDriveFolder(
            bridge.googleAccessToken,
            unit.Wilayah,
            bridge.folders.pengajuanFolderId,
          );
          const houseFolder = await findOrCreateDriveFolder(
            bridge.googleAccessToken,
            unit.Nomor_Rumah,
            wilayahFolder,
          );
          const ts = formatCompactTimestamp(new Date().toISOString());
          const uploaded = await uploadPrivateFileToDrive({
            accessToken: bridge.googleAccessToken,
            folderId: houseFolder,
            fileName: `${unit.Nomor_Rumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`,
            mimeType: check.mimeType,
            buffer: check.buffer,
          });
          fotoFileId = uploaded.id;
        }

        const now = new Date().toISOString();
        const idx = state.inventaris.findIndex((i) => i.Inventory_ID === req.body?.Inventory_ID);
        const item: InventarisItem = {
          Inventory_ID:
            idx >= 0 ? state.inventaris[idx].Inventory_ID : `INV-${unit.Nomor_Rumah}-${Date.now().toString(36).toUpperCase()}`,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Kode_Barang: String(req.body?.Kode_Barang || `BRG-${Date.now().toString().slice(-4)}`).trim(),
          Nama_Barang: namaBarang,
          Kategori_Barang: String(req.body?.Kategori_Barang || 'Perlengkapan').trim(),
          Jumlah: Math.max(1, Number(req.body?.Jumlah) || 1),
          Lokasi_Kamar: String(req.body?.Lokasi_Kamar || 'Kamar 1').trim(),
          Tanggal_Masuk_Barang: String(req.body?.Tanggal_Masuk_Barang || now.slice(0, 10)),
          Kondisi_Barang: req.body?.Kondisi_Barang || 'Baik',
          Status_Barang: req.body?.Status_Barang || 'Aktif',
          Keterangan: String(req.body?.Keterangan || '').trim(),
          Foto_Dokumentasi: fotoFileId,
          Created_At: idx >= 0 ? state.inventaris[idx].Created_At : now,
          Updated_At: now,
        };

        if (idx >= 0) {
          state.inventaris[idx] = item;
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Inventaris',
            state.inventaris as unknown as Record<string, unknown>[],
          );
        } else {
          await appendSheetRow(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Inventaris',
            item as unknown as Record<string, unknown>,
          );
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? 'UPDATE_INVENTARIS' : 'CREATE_INVENTARIS',
          'Inventaris',
          `${unit.Wilayah}/${unit.Nomor_Rumah} - ${namaBarang}`,
        );
        return item;
      });
      return res.json(record);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan inventaris.' });
    }
  });

  // 10. Import Excel isi rumah (merge-only: missing rows are never deleted)
  app.post('/api/houses/import', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageHouses) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengimpor data rumah.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const dryRun = req.body?.dryRun === true;
    const readRows = (value: unknown): Array<Record<string, unknown>> =>
      Array.isArray(value)
        ? value.filter((row): row is Record<string, unknown> =>
            Boolean(row) && typeof row === 'object' && !Array.isArray(row),
          )
        : [];
    const unitRows = readRows(req.body?.units);
    const penghuniRows = readRows(req.body?.penghuni);
    const inventarisRows = readRows(req.body?.inventaris);
    if (!Array.isArray(req.body?.units) || !Array.isArray(req.body?.penghuni) || !Array.isArray(req.body?.inventaris)) {
      return res.status(400).json({ error: 'Workbook harus memiliki sheet Master Unit, Penghuni, dan Inventaris.' });
    }
    if (unitRows.length > 2000 || penghuniRows.length > 5000 || inventarisRows.length > 10000) {
      return res.status(413).json({ error: 'Jumlah baris melebihi batas import (Unit 2.000, Penghuni 5.000, Inventaris 10.000).' });
    }

    const cell = (row: Record<string, unknown>, key: string): string => {
      const value = row[key];
      return value === null || value === undefined ? '' : String(value).trim();
    };
    const isBlankRow = (row: Record<string, unknown>): boolean =>
      Object.values(row).every((value) => value === null || value === undefined || String(value).trim() === '');
    const parsePositiveInt = (value: string, fallback: number): number | null => {
      if (!value) return fallback;
      const number = Number(value);
      return Number.isInteger(number) && number > 0 ? number : null;
    };
    const nowIso = new Date().toISOString();
    const origin = getAppOrigin(req);

    try {
      const outcome = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        // Work on copies. A failed validation never changes any sheet.
        const units: MasterUnit[] = [...state.units];
        const rooms: RoomMaster[] = [...state.rooms];
        const qrCodes: QRCodeRecord[] = [...state.qrCodes];
        const penghuni: PenghuniRecord[] = [...state.penghuni];
        const inventaris: InventarisItem[] = [...state.inventaris];
        const errors: Array<{ sheet: string; row: number; message: string }> = [];
        const summary = {
          units: { added: 0, updated: 0 },
          penghuni: { added: 0, updated: 0 },
          inventaris: { added: 0, updated: 0 },
        };
        let roomsChanged = false;
        let qrChanged = false;

        const seenUnitIds = new Set<string>();
        const seenUnitKeys = new Set<string>();
        for (let index = 0; index < unitRows.length; index += 1) {
          const row = unitRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, 'Master_Unit_ID');
          if (requestedId && seenUnitIds.has(requestedId)) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Master_Unit_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenUnitIds.add(requestedId);

          const idIndex = requestedId ? units.findIndex((unit) => unit.Master_Unit_ID === requestedId) : -1;
          const requestedWilayah = cell(row, 'Wilayah').toUpperCase();
          const requestedNomor = cell(row, 'Nomor_Rumah').toUpperCase();
          const naturalIndex = requestedWilayah && requestedNomor
            ? units.findIndex((unit) => unit.Wilayah.toUpperCase() === requestedWilayah && unit.Nomor_Rumah.toUpperCase() === requestedNomor)
            : -1;
          if (idIndex >= 0 && naturalIndex >= 0 && idIndex !== naturalIndex) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: 'ID Rumah dan kombinasi Wilayah/Nomor Rumah menunjuk ke unit yang berbeda.' });
            continue;
          }
          const existingIndex = idIndex >= 0 ? idIndex : naturalIndex;
          const previous = existingIndex >= 0 ? units[existingIndex] : undefined;
          const wilayah = requestedWilayah || previous?.Wilayah || '';
          const nomorRumah = requestedNomor || previous?.Nomor_Rumah || '';
          if (!wilayah || !nomorRumah) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: 'Wilayah dan Nomor_Rumah wajib diisi untuk unit baru.' });
            continue;
          }
          const naturalKey = `${wilayah}|${nomorRumah}`.toUpperCase();
          if (seenUnitKeys.has(naturalKey)) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Rumah ${wilayah}/${nomorRumah} tercantum lebih dari sekali.` });
            continue;
          }
          seenUnitKeys.add(naturalKey);
          if (!state.wilayah.some((item) => item.Kode_Wilayah.toUpperCase() === wilayah)) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Wilayah ${wilayah} belum terdaftar. Buat Wilayah melalui aplikasi terlebih dahulu.` });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah) || (previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah))) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${wilayah}.` });
            continue;
          }

          const kategoriText = cell(row, 'Kategori_Mess') || previous?.Kategori_Mess || 'Mess Single';
          const validKategori: KategoriMess[] = ['Mess Couple', 'Mess Single', 'Mess MM', 'GH'];
          if (!validKategori.includes(kategoriText as KategoriMess)) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Kategori_Mess tidak valid: ${kategoriText}.` });
            continue;
          }
          const kamar = parsePositiveInt(cell(row, 'Jumlah_Kamar'), previous?.Jumlah_Kamar || 1);
          const kapasitas = parsePositiveInt(cell(row, 'Kapasitas_Maksimum'), previous?.Kapasitas_Maksimum || (kamar || 1));
          if (!kamar || kamar > 12 || !kapasitas) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: 'Jumlah_Kamar harus 1–12 dan Kapasitas_Maksimum harus bilangan bulat positif.' });
            continue;
          }
          const statusText = cell(row, 'Status_Unit') || previous?.Status_Unit || 'Tersedia';
          const validStatus: StatusUnit[] = ['Tersedia', 'Terisi', 'Perbaikan', 'Nonaktif'];
          if (!validStatus.includes(statusText as StatusUnit)) {
            errors.push({ sheet: 'Master Unit', row: excelRow, message: `Status_Unit tidak valid: ${statusText}.` });
            continue;
          }

          const unitId = previous?.Master_Unit_ID || `UNIT-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          let qrId = previous?.QR_ID || '';
          let qrStatus: MasterUnit['QR_Status'] = previous?.QR_Status || 'Belum Dibuat';
          const linkedActiveQr = qrCodes.some((qr) => qr.Master_Unit_ID === unitId && qr.QR_ID === qrId && qr.Status === 'Aktif');
          const wasQrDisabled = previous?.QR_Status === 'Nonaktif';

          if (statusText === 'Nonaktif') {
            for (let qrIndex = 0; qrIndex < qrCodes.length; qrIndex += 1) {
              if (qrCodes[qrIndex].Master_Unit_ID === unitId && qrCodes[qrIndex].Status === 'Aktif') {
                qrCodes[qrIndex] = { ...qrCodes[qrIndex], Status: 'Nonaktif', Updated_At: nowIso };
                qrChanged = true;
              }
            }
            qrStatus = qrId ? 'Nonaktif' : 'Belum Dibuat';
          } else if (!wasQrDisabled && (!qrId || qrStatus === 'Belum Dibuat' || !linkedActiveQr)) {
            const { rawToken, tokenHash } = generateQrToken();
            qrId = `QR-${wilayah}-${sanitizeFileSegment(nomorRumah)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
            qrCodes.push({
              QR_ID: qrId,
              Master_Unit_ID: unitId,
              Wilayah: wilayah,
              Nomor_Rumah: nomorRumah,
              QR_Token_Hash: tokenHash,
              QR_URL: buildQrAccessUrl(origin, qrId, rawToken),
              Status: 'Aktif',
              Created_At: nowIso,
              Updated_At: nowIso,
            });
            qrStatus = 'Aktif';
            qrChanged = true;
          }

          const unit: MasterUnit = {
            Master_Unit_ID: unitId,
            Wilayah: wilayah,
            Nomor_Rumah: nomorRumah,
            Nama_Unit: cell(row, 'Nama_Unit') || previous?.Nama_Unit || `Rumah ${nomorRumah}`,
            Kategori_Mess: kategoriText as KategoriMess,
            Jumlah_Kamar: kamar,
            Kapasitas_Maksimum: kapasitas,
            Status_Unit: statusText as StatusUnit,
            QR_ID: qrId,
            QR_Status: qrStatus,
            Created_At: previous?.Created_At || nowIso,
            Updated_At: nowIso,
          };
          if (existingIndex >= 0) {
            units[existingIndex] = unit;
            summary.units.updated += 1;
          } else {
            units.push(unit);
            summary.units.added += 1;
          }

          // Keep the QR identity/token intact while synchronizing its visible house labels.
          for (let qrIndex = 0; qrIndex < qrCodes.length; qrIndex += 1) {
            const qr = qrCodes[qrIndex];
            if (qr.Master_Unit_ID === unitId && (qr.Wilayah !== wilayah || qr.Nomor_Rumah !== nomorRumah)) {
              qrCodes[qrIndex] = { ...qr, Wilayah: wilayah, Nomor_Rumah: nomorRumah, Updated_At: nowIso };
              qrChanged = true;
            }
          }

          // Existing room IDs, custom layout positions, and room statuses are preserved.
          const existingRoomIndexes: number[] = [];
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

        // If a unit's region/house label changed, synchronize linked records by stable Unit ID.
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

        const unitForRow = (row: Record<string, unknown>, previousUnitId?: string): MasterUnit | undefined => {
          const masterUnitId = cell(row, 'Master_Unit_ID');
          if (masterUnitId) return units.find((unit) => unit.Master_Unit_ID === masterUnitId);
          const wilayah = cell(row, 'Wilayah').toUpperCase();
          const nomorRumah = cell(row, 'Nomor_Rumah').toUpperCase();
          if (wilayah && nomorRumah) {
            return units.find((unit) => unit.Wilayah.toUpperCase() === wilayah && unit.Nomor_Rumah.toUpperCase() === nomorRumah);
          }
          return previousUnitId ? units.find((unit) => unit.Master_Unit_ID === previousUnitId) : undefined;
        };

        const seenPenghuniIds = new Set<string>();
        const seenPenghuniKeys = new Set<string>();
        for (let index = 0; index < penghuniRows.length; index += 1) {
          const row = penghuniRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, 'Penghuni_ID');
          if (requestedId && seenPenghuniIds.has(requestedId)) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: `Penghuni_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenPenghuniIds.add(requestedId);
          let existingIndex = requestedId ? penghuni.findIndex((item) => item.Penghuni_ID === requestedId) : -1;
          const nik = cell(row, 'Nomor_Identitas');
          if (existingIndex < 0 && nik) {
            const matches = penghuni.map((item, itemIndex) => ({ item, itemIndex })).filter(({ item }) => item.Nomor_Identitas.trim().toUpperCase() === nik.toUpperCase());
            if (matches.length === 1) existingIndex = matches[0].itemIndex;
          }
          let previous = existingIndex >= 0 ? penghuni[existingIndex] : undefined;
          const unit = unitForRow(row, previous?.Master_Unit_ID);
          if (!unit) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: 'Master_Unit_ID tidak ditemukan. Isi Master_Unit_ID atau Wilayah dan Nomor_Rumah yang terdaftar.' });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah) || (previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah))) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${unit.Wilayah}.` });
            continue;
          }
          const nama = cell(row, 'Nama') || previous?.Nama || '';
          if (!nama) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: 'Nama penghuni wajib diisi.' });
            continue;
          }
          const kamarNama = cell(row, 'Nomor_Kamar') || previous?.Nomor_Kamar || 'Kamar 1';
          if (existingIndex < 0 && !nik) {
            const matches = penghuni.map((item, itemIndex) => ({ item, itemIndex })).filter(({ item }) =>
              item.Master_Unit_ID === unit.Master_Unit_ID &&
              item.Nama.trim().toUpperCase() === nama.toUpperCase() &&
              item.Nomor_Kamar.trim().toUpperCase() === kamarNama.toUpperCase(),
            );
            if (matches.length === 1) {
              existingIndex = matches[0].itemIndex;
              previous = matches[0].item;
            }
          }
          const key = nik ? `NIK:${nik.toUpperCase()}` : (!requestedId ? `NAME:${unit.Master_Unit_ID}:${nama.toUpperCase()}:${kamarNama.toUpperCase()}` : '');
          if (key && seenPenghuniKeys.has(key)) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: 'Data penghuni ganda (Nomor_Identitas atau Nama/Unit/Kamar).' });
            continue;
          }
          if (key) seenPenghuniKeys.add(key);
          const statusText = cell(row, 'Status_Penghuni') || previous?.Status_Penghuni || 'Aktif';
          if (!['Aktif', 'Keluar', 'Cuti'].includes(statusText)) {
            errors.push({ sheet: 'Penghuni', row: excelRow, message: `Status_Penghuni tidak valid: ${statusText}.` });
            continue;
          }
          const item: PenghuniRecord = {
            Penghuni_ID: previous?.Penghuni_ID || `PGH-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            Nama: nama,
            Nomor_Identitas: nik || previous?.Nomor_Identitas || '',
            Jabatan: cell(row, 'Jabatan') || previous?.Jabatan || '',
            Wilayah: unit.Wilayah,
            Master_Unit_ID: unit.Master_Unit_ID,
            Nomor_Rumah: unit.Nomor_Rumah,
            Nomor_Kamar: kamarNama,
            Tanggal_Masuk: cell(row, 'Tanggal_Masuk') || previous?.Tanggal_Masuk || nowIso.slice(0, 10),
            Tanggal_Keluar: cell(row, 'Tanggal_Keluar') || previous?.Tanggal_Keluar || '',
            Status_Penghuni: statusText as PenghuniRecord['Status_Penghuni'],
          };
          if (existingIndex >= 0) {
            penghuni[existingIndex] = item;
            summary.penghuni.updated += 1;
          } else {
            penghuni.push(item);
            summary.penghuni.added += 1;
          }
        }

        const seenInventoryIds = new Set<string>();
        const seenInventoryKeys = new Set<string>();
        for (let index = 0; index < inventarisRows.length; index += 1) {
          const row = inventarisRows[index];
          if (isBlankRow(row)) continue;
          const excelRow = index + 2;
          const requestedId = cell(row, 'Inventory_ID');
          if (requestedId && seenInventoryIds.has(requestedId)) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: `Inventory_ID ${requestedId} muncul lebih dari sekali.` });
            continue;
          }
          if (requestedId) seenInventoryIds.add(requestedId);
          let existingIndex = requestedId ? inventaris.findIndex((item) => item.Inventory_ID === requestedId) : -1;
          const previous = existingIndex >= 0 ? inventaris[existingIndex] : undefined;
          const unit = unitForRow(row, previous?.Master_Unit_ID);
          if (!unit) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: 'Master_Unit_ID tidak ditemukan. Isi Master_Unit_ID atau Wilayah dan Nomor_Rumah yang terdaftar.' });
            continue;
          }
          if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah) || (previous && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, previous.Wilayah))) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: `Tidak memiliki wewenang untuk Wilayah ${unit.Wilayah}.` });
            continue;
          }
          const kode = cell(row, 'Kode_Barang') || previous?.Kode_Barang || '';
          const incomingName = cell(row, 'Nama_Barang') || previous?.Nama_Barang || '';
          const incomingLocation = cell(row, 'Lokasi_Kamar') || previous?.Lokasi_Kamar || 'Kamar 1';
          if (existingIndex < 0 && kode) {
            existingIndex = inventaris.findIndex((item) => item.Master_Unit_ID === unit.Master_Unit_ID && item.Kode_Barang.toUpperCase() === kode.toUpperCase());
          } else if (existingIndex < 0 && incomingName) {
            const matches = inventaris.map((item, itemIndex) => ({ item, itemIndex })).filter(({ item }) =>
              item.Master_Unit_ID === unit.Master_Unit_ID &&
              item.Nama_Barang.trim().toUpperCase() === incomingName.toUpperCase() &&
              item.Lokasi_Kamar.trim().toUpperCase() === incomingLocation.toUpperCase(),
            );
            if (matches.length === 1) existingIndex = matches[0].itemIndex;
          }
          const existingItem = existingIndex >= 0 ? inventaris[existingIndex] : previous;
          const namaBarang = cell(row, 'Nama_Barang') || existingItem?.Nama_Barang || '';
          if (!namaBarang) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: 'Nama_Barang wajib diisi.' });
            continue;
          }
          const duplicateKey = kode
            ? `${unit.Master_Unit_ID}:CODE:${kode.toUpperCase()}`
            : (existingIndex < 0 ? `${unit.Master_Unit_ID}:ITEM:${namaBarang.toUpperCase()}:${incomingLocation.toUpperCase()}` : '');
          if (duplicateKey && seenInventoryKeys.has(duplicateKey)) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: 'Barang ganda pada rumah yang sama (Kode_Barang atau Nama/Lokasi).' });
            continue;
          }
          if (duplicateKey) seenInventoryKeys.add(duplicateKey);
          const jumlah = parsePositiveInt(cell(row, 'Jumlah'), existingItem?.Jumlah || 1);
          if (!jumlah) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: 'Jumlah harus bilangan bulat positif.' });
            continue;
          }
          const kondisiText = cell(row, 'Kondisi_Barang') || existingItem?.Kondisi_Barang || 'Baik';
          const validKondisi: KondisiBarang[] = ['Baik', 'Perlu Perbaikan', 'Rusak', 'Tidak Tersedia'];
          if (!validKondisi.includes(kondisiText as KondisiBarang)) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: `Kondisi_Barang tidak valid: ${kondisiText}.` });
            continue;
          }
          const statusText = cell(row, 'Status_Barang') || existingItem?.Status_Barang || 'Aktif';
          if (!['Aktif', 'Perlu Penggantian', 'Dalam Perbaikan', 'Dihapuskan'].includes(statusText)) {
            errors.push({ sheet: 'Inventaris', row: excelRow, message: `Status_Barang tidak valid: ${statusText}.` });
            continue;
          }
          const item: InventarisItem = {
            Inventory_ID: existingItem?.Inventory_ID || `INV-${sanitizeFileSegment(unit.Nomor_Rumah)}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            Master_Unit_ID: unit.Master_Unit_ID,
            Wilayah: unit.Wilayah,
            Nomor_Rumah: unit.Nomor_Rumah,
            Kode_Barang: kode || `BRG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            Nama_Barang: namaBarang,
            Kategori_Barang: cell(row, 'Kategori_Barang') || existingItem?.Kategori_Barang || 'Furnitur',
            Jumlah: jumlah,
            Lokasi_Kamar: cell(row, 'Lokasi_Kamar') || existingItem?.Lokasi_Kamar || 'Kamar 1',
            Tanggal_Masuk_Barang: cell(row, 'Tanggal_Masuk_Barang') || existingItem?.Tanggal_Masuk_Barang || nowIso.slice(0, 10),
            Kondisi_Barang: kondisiText as KondisiBarang,
            Status_Barang: statusText as InventarisItem['Status_Barang'],
            Keterangan: cell(row, 'Keterangan') || existingItem?.Keterangan || '',
            // Photos are intentionally excluded from Excel and never overwritten by a blank cell.
            Foto_Dokumentasi: existingItem?.Foto_Dokumentasi || '',
            Created_At: existingItem?.Created_At || nowIso,
            Updated_At: nowIso,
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

        // The writes use merged arrays (existing rows plus imported rows), never workbook-only arrays.
        if (summary.units.added + summary.units.updated > 0) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'Master_Unit', units as unknown as Record<string, unknown>[]);
        }
        if (roomsChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'Room_Master', rooms as unknown as Record<string, unknown>[]);
        }
        if (qrChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'QR_Code', qrCodes as unknown as Record<string, unknown>[]);
        }
        if (summary.penghuni.added + summary.penghuni.updated > 0 || linkedPenghuniChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'Penghuni', penghuni as unknown as Record<string, unknown>[]);
        }
        if (summary.inventaris.added + summary.inventaris.updated > 0 || linkedInventarisChanged) {
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'Inventaris', inventaris as unknown as Record<string, unknown>[]);
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'IMPORT_EXCEL_ISI_RUMAH',
          'Master_Unit/Penghuni/Inventaris',
          `Unit +${summary.units.added}/~${summary.units.updated}; Penghuni +${summary.penghuni.added}/~${summary.penghuni.updated}; Inventaris +${summary.inventaris.added}/~${summary.inventaris.updated}. Baris lama yang tidak ada di Excel dipertahankan.`,
        );
        return result;
      });
      return res.json(outcome);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses Import Excel.' });
    }
  });

  // 11. 3D & 2D Builder Map Save (with LockService mutex & conflict version check + auto-QR)
  app.post('/api/builder/layout', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canSaveLayout) {
      return res.status(403).json({ error: 'Hanya PA, HROps, atau Admin yang dapat menyimpan denah.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const wilayah = String(req.body?.wilayah || '').trim().toUpperCase();
    const expectedVersion = Number(req.body?.expectedVersion ?? 0);
    const objects = Array.isArray(req.body?.objects) ? (req.body.objects as MapLayoutObject[]) : [];
    if (!wilayah) return res.status(400).json({ error: 'Wilayah wajib dipilih.' });
    if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, wilayah)) {
      return res.status(403).json({ error: 'Wilayah di luar wewenang Anda.' });
    }

    try {
      const origin = getAppOrigin(req);
      const outcome = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );

        const wilayahLayouts = state.mapLayouts.filter(
          (l) => l.Wilayah.toUpperCase() === wilayah,
        );
        const currentVersion = wilayahLayouts.reduce(
          (max, item) => Math.max(max, item.Layout_Version || 0),
          0,
        );

        if (expectedVersion > 0 && detectLayoutConflict(currentVersion, expectedVersion)) {
          return { conflict: true as const, currentVersion };
        }

        const nextVersion = currentVersion + 1;
        const now = new Date().toISOString();

        const normalizedObjects: MapLayoutObject[] = objects.map((obj) => ({
          ...obj,
          Wilayah: wilayah,
          Updated_By: staff.userId,
          Updated_At: now,
          Layout_Version: nextVersion,
        }));

        const otherLayouts = state.mapLayouts.filter(
          (l) => l.Wilayah.toUpperCase() !== wilayah,
        );

        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Map_Layout',
          [...otherLayouts, ...normalizedObjects] as unknown as Record<string, unknown>[],
        );

        // Auto-ensure every Unit in the saved layout has an active unique QR Code
        let unitsChanged = false;
        let qrChanged = false;
        const unitIdsInLayout = new Set(
          normalizedObjects
            .filter((o) => o.Object_Type === 'Unit' && o.Master_Unit_ID)
            .map((o) => o.Master_Unit_ID),
        );

        for (const unit of state.units) {
          if (unitIdsInLayout.has(unit.Master_Unit_ID) && (!unit.QR_ID || unit.QR_Status !== 'Aktif')) {
            const { rawToken, tokenHash } = generateQrToken();
            const qrId = `QR-${unit.Wilayah}-${sanitizeFileSegment(unit.Nomor_Rumah)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
            state.qrCodes.push({
              QR_ID: qrId,
              Master_Unit_ID: unit.Master_Unit_ID,
              Wilayah: unit.Wilayah,
              Nomor_Rumah: unit.Nomor_Rumah,
              QR_Token_Hash: tokenHash,
              QR_URL: buildQrAccessUrl(origin, qrId, rawToken),
              Status: 'Aktif',
              Created_At: now,
              Updated_At: now,
            });
            unit.QR_ID = qrId;
            unit.QR_Status = 'Aktif';
            unit.Updated_At = now;
            unitsChanged = true;
            qrChanged = true;
          }
        }

        if (qrChanged) {
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'QR_Code',
            state.qrCodes as unknown as Record<string, unknown>[],
          );
        }
        if (unitsChanged) {
          await replaceSheetRows(
            bridge.googleAccessToken,
            bridge.spreadsheetId,
            'Master_Unit',
            state.units as unknown as Record<string, unknown>[],
          );
        }

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'SAVE_MAP_LAYOUT',
          'Map_Layout',
          `Wilayah ${wilayah} v${nextVersion} (${normalizedObjects.length} objek)`,
        );

        return {
          conflict: false as const,
          version: nextVersion,
          objects: normalizedObjects,
        };
      });

      if (outcome.conflict) {
        return res.status(409).json({
          error: `Konflik versi denah (server versi ${outcome.currentVersion}). Muat ulang data terbaru sebelum menyimpan.`,
          currentVersion: outcome.currentVersion,
        });
      }

      return res.json(outcome);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan denah.' });
    }
  });

  // 11. Monitoring Status Update (PA & HROps & Admin & scoped KTU)
  app.post('/api/monitoring/status', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canUpdateMonitoringStatus) {
      return res.status(403).json({ error: 'Tidak memiliki izin memperbarui status pengajuan.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const pengajuanId = String(req.body?.Pengajuan_ID || '').trim();
    const statusBaru = req.body?.Status_Baru as StatusPengajuan;
    const catatan = String(req.body?.Catatan || '').trim();
    if (!pengajuanId || !statusBaru) {
      return res.status(400).json({ error: 'Pengajuan ID dan Status Baru wajib diisi.' });
    }

    try {
      const updated = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const idx = state.pengajuan.findIndex((p) => p.Pengajuan_ID === pengajuanId);
        if (idx < 0) throw new Error('Pengajuan tidak ditemukan.');
        const target = state.pengajuan[idx];
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, target.Wilayah)) {
          throw new Error('Pengajuan ini berada di luar wilayah wewenang Anda.');
        }

        const now = new Date().toISOString();
        const prevStatus = target.Status;
        const nextRow: PengajuanRecord = {
          ...target,
          Status: statusBaru,
          Pemeriksa: `${staff.namaLengkap} (${staff.role})`,
          Waktu_Pemeriksaan: now,
          Catatan_Pemeriksaan: catatan || target.Catatan_Pemeriksaan,
          Updated_At: now,
        };
        state.pengajuan[idx] = nextRow;

        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Pengajuan',
          state.pengajuan as unknown as Record<string, unknown>[],
        );

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Monitoring_History', {
          History_ID: `HIS-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: pengajuanId,
          Status_Sebelumnya: prevStatus,
          Status_Baru: statusBaru,
          Pemeriksa: staff.namaLengkap,
          Role_Pemeriksa: staff.role,
          Waktu_Pemeriksaan: now,
          Catatan: catatan,
        });

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'UPDATE_MONITORING_STATUS',
          'Pengajuan',
          `${pengajuanId}: ${prevStatus} -> ${statusBaru}`,
        );
        return nextRow;
      });
      return res.json(updated);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status.' });
    }
  });

  // 11b. Authenticated Staff / KTU Inventory Request Submission
  app.post('/api/pengajuan', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi database belum siap.' });

    const masterUnitId = String(req.body?.masterUnitId || '').trim();
    const namaBarang = String(req.body?.namaBarang || '').trim();
    const lokasiKamar = String(req.body?.lokasiKamar || '').trim();
    const jumlahBarang = Math.max(1, Number(req.body?.jumlahBarang) || 1);
    const kondisiBarang = req.body?.kondisiBarang || 'Rusak';
    const jenisPengajuan = req.body?.jenisPengajuan || 'Perbaikan Barang Rusak';
    const keterangan = String(req.body?.keteranganKerusakan || '').trim();
    const alasan = String(req.body?.alasanPengajuan || '').trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || '').trim();
    const photoDataUrl = String(req.body?.photoDataUrl || '');

    if (!masterUnitId || !namaBarang || !keterangan || !alasan) {
      return res.status(400).json({
        error: 'Unit Rumah, Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi.',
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
          raw,
        );

        const unit = state.units.find((u) => u.Master_Unit_ID === masterUnitId);
        if (!unit) throw new Error('Unit rumah tidak ditemukan.');
        if (!canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, unit.Wilayah)) {
          throw new Error('Unit rumah berada di luar wilayah wewenang Anda.');
        }

        const serverReceivedAt = new Date().toISOString();
        const requestId = generateRequestId(
          unit.Nomor_Rumah,
          serverReceivedAt,
          state.pengajuan.map((p) => p.Pengajuan_ID),
        );

        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Wilayah,
          bridge.folders.pengajuanFolderId,
        );
        const houseFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Nomor_Rumah,
          wilayahFolder,
        );

        const ts = formatCompactTimestamp(serverReceivedAt);
        const fileName = `${unit.Nomor_Rumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: houseFolder,
          fileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer,
        });

        const timeMarkText = [
          ...formatTimeMarkLines({
            nomorRumah: unit.Nomor_Rumah,
            namaBarang,
            jenisDokumentasi: jenisPengajuan,
            serverTimeIso: serverReceivedAt,
          }),
          `Wilayah: ${unit.Wilayah}`,
          `Pengaju: ${staff.namaLengkap}`,
        ].join(' | ');

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Pengajuan', {
          Pengajuan_ID: requestId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Nama_Pengaju: staff.namaLengkap,
          Jabatan: staff.role,
          Tanggal_Pengajuan: serverReceivedAt.slice(0, 10),
          Jenis_Pengajuan: jenisPengajuan,
          Status: 'Baru',
          Pemeriksa: '',
          Waktu_Pemeriksaan: '',
          Catatan_Pemeriksaan: '',
          Server_Received_At: serverReceivedAt,
          Created_At: serverReceivedAt,
          Updated_At: serverReceivedAt,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Pengajuan_Detail', {
          Detail_ID: `DET-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Inventory_ID: String(req.body?.inventoryId || ''),
          Nama_Barang: namaBarang,
          Lokasi_Kamar: lokasiKamar || 'Umum',
          Jumlah_Barang: jumlahBarang,
          Tanggal_Masuk_Barang: String(req.body?.tanggalMasukBarang || ''),
          Kondisi_Barang: kondisiBarang,
          Keterangan_Kerusakan: keterangan,
          Alasan_Pengajuan: alasan,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Lampiran', {
          Lampiran_ID: `LAM-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Master_Unit_ID: unit.Master_Unit_ID,
          Wilayah: unit.Wilayah,
          Nomor_Rumah: unit.Nomor_Rumah,
          Tipe_Dokumentasi: 'Inventaris_Rusak',
          Drive_File_ID: uploaded.id,
          Nama_File: fileName,
          Time_Mark_Text: timeMarkText,
          Client_Capture_Time: clientCaptureTime,
          Server_Received_At: serverReceivedAt,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Monitoring_History', {
          History_ID: `HIS-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Status_Sebelumnya: '-',
          Status_Baru: 'Baru',
          Pemeriksa: staff.namaLengkap,
          Role_Pemeriksa: staff.role,
          Waktu_Pemeriksaan: serverReceivedAt,
          Catatan: `Pengajuan baru dibuat oleh ${staff.role} (${staff.namaLengkap}).`,
        });

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'CREATE_PENGAJUAN',
          requestId,
          `${unit.Wilayah}/${unit.Nomor_Rumah} - ${namaBarang}`,
        );

        return { requestId, serverReceivedAt, fileName };
      });

      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengirim pengajuan.' });
    }
  });

  // 12. Authenticated Private Drive Photo Proxy
  app.get('/api/drive/photo/:fileId', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const fileId = String(req.params.fileId || '').trim();
    if (!fileId || !/^[a-zA-Z0-9_-]+$/.test(fileId)) {
      return res.status(400).json({ error: 'ID file tidak valid.' });
    }

    try {
      // Verify file belongs to a house within the staff user's authorized wilayah
      const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
      const { state } = mapDatabaseState(
        bridge.spreadsheetId,
        bridge.folders.rootFolderId,
        raw,
      );
      const lampiranMatch = state.lampiran.find((l) => l.Drive_File_ID === fileId);
      const selfieMatch = state.qrAccessLogs.find((a) => a.Selfie_File_ID === fileId);
      const invMatch = state.inventaris.find((i) => i.Foto_Dokumentasi === fileId);
      const targetWilayah =
        lampiranMatch?.Wilayah || selfieMatch?.Wilayah || invMatch?.Wilayah || '';

      if (targetWilayah && !canAccessWilayah({ Role: staff.role, Wilayah: staff.wilayah }, targetWilayah)) {
        return res.status(403).json({ error: 'Tidak memiliki izin mengakses foto wilayah ini.' });
      }

      const file = await downloadPrivateFileFromDrive(bridge.googleAccessToken, fileId);
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.send(file.buffer);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat foto.' });
    }
  });

  // 13. Admin User Management & System Config
  app.post('/api/users', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageUsers) {
      return res.status(403).json({ error: 'Hanya Admin yang dapat mengelola pengguna.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const userId = String(req.body?.User_ID || '').trim();
    const nama = String(req.body?.Nama_Lengkap || '').trim();
    const role = (req.body?.Role as UserRole) || 'KTU';
    const wilayah = String(req.body?.Wilayah || 'ALL').trim().toUpperCase();
    const statusAktif = req.body?.Status_Aktif === 'Nonaktif' ? 'Nonaktif' : 'Aktif';
    const password = typeof req.body?.Password === 'string' ? req.body.Password : '';

    if (!userId || !nama) {
      return res.status(400).json({ error: 'User ID dan Nama Lengkap wajib diisi.' });
    }

    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { internalUsers } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const idx = internalUsers.findIndex(
          (u) => u.User_ID.toLowerCase() === userId.toLowerCase(),
        );
        const now = new Date().toISOString();

        if (idx >= 0) {
          const prev = internalUsers[idx] as unknown as Record<string, string>;
          let hash = prev.Password_Hash;
          let salt = prev.Password_Salt;
          let plain = prev.Password_Plain || '';
          if (password) {
            if (password.length < 8) {
              throw new Error('Password minimal 8 karakter.');
            }
            const passwordRecord = hashPassword(password);
            hash = passwordRecord.hash;
            salt = passwordRecord.salt;
            plain = password;
          }
          internalUsers[idx] = {
            ...(prev as unknown as typeof internalUsers[number]),
            User_ID: prev.User_ID,
            Nama_Lengkap: nama,
            Role: role,
            Wilayah: wilayah || 'ALL',
            Status_Aktif: statusAktif,
            Password_Hash: hash,
            Password_Salt: salt,
            Password_Plain: plain,
            Updated_At: now,
          } as unknown as typeof internalUsers[number];
        } else {
          if (!password || password.length < 8) {
            throw new Error('Password wajib diisi minimal 8 karakter untuk akun baru.');
          }
          const passwordRecord = hashPassword(password);
          internalUsers.push({
            User_ID: userId,
            Nama_Lengkap: nama,
            Role: role,
            Wilayah: wilayah || 'ALL',
            Status_Aktif: statusAktif,
            Password_Hash: passwordRecord.hash,
            Password_Salt: passwordRecord.salt,
            Password_Plain: password,
            Created_At: now,
            Updated_At: now,
          } as unknown as typeof internalUsers[number]);
        }

        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Users',
          internalUsers as unknown as Record<string, unknown>[],
        );

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          idx >= 0 ? 'UPDATE_USER' : 'CREATE_USER',
          userId,
          `${nama} (${role} / ${wilayah})`,
        );
      });
      return res.json({ success: true });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengguna.' });
    }
  });

  app.delete('/api/users/:userId', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    if (!getRolePermissions(staff.role).canManageUsers) {
      return res.status(403).json({ error: 'Hanya Admin yang dapat menghapus akun pengguna.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const targetUserId = decodeURIComponent(String(req.params.userId || '')).trim();
    if (!targetUserId) {
      return res.status(400).json({ error: 'User ID tidak valid.' });
    }
    if (targetUserId.toLowerCase() === staff.userId.toLowerCase()) {
      return res.status(400).json({ error: 'Akun Admin yang sedang aktif digunakan tidak dapat dihapus.' });
    }

    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(bridge.googleAccessToken, bridge.spreadsheetId);
        const { internalUsers } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );
        const remaining = internalUsers.filter(
          (u) => u.User_ID.toLowerCase() !== targetUserId.toLowerCase(),
        );
        if (remaining.length === internalUsers.length) {
          throw new Error('Akun pengguna tidak ditemukan.');
        }
        await replaceSheetRows(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'Users',
          remaining as unknown as Record<string, unknown>[],
        );
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'DELETE_USER',
          targetUserId,
          'Akun dihapus oleh Admin',
        );
      });
      return res.json({ success: true });
    } catch (err: unknown) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus akun.' });
    }
  });

  app.post('/api/config', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const perms = getRolePermissions(staff.role);
    if (!perms.canManageSystemSettings && !perms.canManageApiSettings) {
      return res.status(403).json({ error: 'Tidak memiliki izin mengubah konfigurasi sistem.' });
    }
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const key = String(req.body?.Config_Key || '').trim();
    const val = String(req.body?.Config_Value || '').trim();
    if (!key) return res.status(400).json({ error: 'Config_Key wajib diisi.' });
    if (key.includes('API') || key.includes('GAS_URL') || key.includes('Spreadsheet')) {
      if (!perms.canManageApiSettings) {
        return res.status(403).json({ error: 'Pengaturan API hanya dapat diubah oleh Admin.' });
      }
    }

    try {
      await withWriteLock(bridge.spreadsheetId, async () => {
        const rows = await readSheetObjects<Record<string, string>>(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          'App_Config',
        );
        const now = new Date().toISOString();
        const idx = rows.findIndex((r) => r.Config_Key === key);
        const entry = {
          Config_Key: key,
          Config_Value: val,
          Updated_By: staff.userId,
          Updated_At: now,
        };
        if (idx >= 0) {
          rows[idx] = entry;
          await replaceSheetRows(bridge.googleAccessToken, bridge.spreadsheetId, 'App_Config', rows);
        } else {
          await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'App_Config', entry);
        }
        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          staff.userId,
          staff.role,
          'UPDATE_CONFIG',
          'App_Config',
          key,
        );
      });
      return res.json({ ok: true });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.' });
    }
  });

  app.post('/api/reports/archive-excel', async (req, res) => {
    const staff = requireStaffSession(req, res);
    if (!staff) return;
    const bridge = await resolveBridge(req);
    if (!bridge) return res.status(401).json({ error: 'Koneksi Google Workspace diperlukan.' });

    const fileName = String(req.body?.fileName || 'Laporan_Pengajuan.xlsx').trim();
    const base64Data = String(req.body?.base64 || '');
    if (base64Data) {
      const buffer = Buffer.from(base64Data, 'base64');
      const uploaded = await uploadPrivateFileToDrive({
        accessToken: bridge.googleAccessToken,
        folderId: bridge.folders.laporanFolderId,
        fileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer,
      });
      await logActivity(
        bridge.googleAccessToken,
        bridge.spreadsheetId,
        staff.userId,
        staff.role,
        'EXPORT_REPORT',
        'Laporan_Excel',
        fileName,
      );
      return res.json({ ok: true, fileId: uploaded.id });
    }
    return res.json({ ok: true });
  });

  // 14. PUBLIC QR ACCESS FLOW (Scoped strictly to the scanned house)
  app.get('/api/qr/resolve', async (req, res) => {
    const qrId = String(req.query.qr || '').trim();
    const rawToken = String(req.query.t || '').trim();
    if (!qrId || !rawToken) {
      return res.status(400).json({ error: 'Parameter QR tidak lengkap atau tidak valid.' });
    }
    try {
      const qrBridge = await ensureDefaultBridge();
      const raw = await batchReadAllSheets(
        qrBridge.googleAccessToken,
        qrBridge.spreadsheetId,
        ['QR_Code', 'Master_Unit'],
      );
      const { state } = mapDatabaseState(
        qrBridge.spreadsheetId,
        qrBridge.folders.rootFolderId,
        raw,
      );
      const qr = state.qrCodes.find((q) => q.QR_ID === qrId);
      if (!qr || qr.Status !== 'Aktif' || !verifyQrToken(rawToken, qr.QR_Token_Hash)) {
        return res.status(403).json({ error: 'QR Code tidak valid, kedaluwarsa, atau sudah dinonaktifkan.' });
      }
      const unit = state.units.find((u) => u.Master_Unit_ID === qr.Master_Unit_ID);
      if (!unit || unit.Status_Unit === 'Nonaktif') {
        return res.status(403).json({ error: 'Unit rumah tidak aktif.' });
      }

      return res.json({
        qrId: qr.QR_ID,
        masterUnitId: unit.Master_Unit_ID,
        wilayah: unit.Wilayah,
        nomorRumah: unit.Nomor_Rumah,
        namaUnit: unit.Nama_Unit,
        kategoriMess: unit.Kategori_Mess,
        jumlahKamar: unit.Jumlah_Kamar,
        statusUnit: unit.Status_Unit,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memvalidasi QR.' });
    }
  });

  app.post('/api/qr/access', async (req, res) => {
    const qrId = String(req.body?.qrId || '').trim();
    const rawToken = String(req.body?.token || '').trim();
    const submittedUnitId = String(req.body?.masterUnitId || '').trim();
    const submittedHouse = String(req.body?.nomorRumah || '').trim();
    const nama = String(req.body?.nama || '').trim();
    const jabatan = String(req.body?.jabatan || '').trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || '').trim();
    const selfieDataUrl = String(req.body?.selfieDataUrl || '');

    if (!nama || !jabatan) {
      return res.status(400).json({ error: 'Nama Lengkap dan Jabatan wajib diisi.' });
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
          ['QR_Code', 'Master_Unit'],
        );
        const { state } = mapDatabaseState(
          bridge.spreadsheetId,
          bridge.folders.rootFolderId,
          raw,
        );

        const qr = state.qrCodes.find((q) => q.QR_ID === qrId);
        if (!qr || qr.Status !== 'Aktif' || !verifyQrToken(rawToken, qr.QR_Token_Hash)) {
          return { errorStatus: 403, error: 'Token QR tidak valid atau tidak aktif.' };
        }
        const unit = state.units.find((u) => u.Master_Unit_ID === qr.Master_Unit_ID);
        if (!unit || unit.Status_Unit === 'Nonaktif') {
          return { errorStatus: 403, error: 'Unit rumah tidak tersedia.' };
        }

        const houseMatches = validateQrHouseMatch({
          expectedUnitId: unit.Master_Unit_ID,
          expectedNomorRumah: unit.Nomor_Rumah,
          submittedUnitId,
          submittedNomorRumah: submittedHouse,
        });

        const serverReceivedAt = new Date().toISOString();
        if (!houseMatches) {
          await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'QR_Access_Log', {
            Access_ID: `ACC-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            QR_ID: qr.QR_ID,
            Master_Unit_ID: unit.Master_Unit_ID,
            Wilayah: unit.Wilayah,
            Nomor_Rumah: `${unit.Nomor_Rumah} (Manipulasi: ${submittedHouse})`,
            Nama: nama,
            Jabatan: jabatan,
            Selfie_File_ID: '',
            Client_Capture_Time: clientCaptureTime,
            Server_Received_At: serverReceivedAt,
            Access_Status: 'Ditolak',
          });
          return {
            errorStatus: 403,
            error: 'Nomor rumah tidak sesuai dengan QR yang dipindai. Akses ditolak.',
          };
        }

        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          unit.Wilayah,
          bridge.folders.selfieFolderId,
        );
        const ts = formatCompactTimestamp(serverReceivedAt);
        const selfieFileName = `${unit.Nomor_Rumah}_Selfie_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: wilayahFolder,
          fileName: selfieFileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer,
        });

        const accessId = `ACC-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'QR_Access_Log', {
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
          Access_Status: 'Berhasil',
        });

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          nama,
          'QR_PUBLIC',
          'QR_ACCESS_VERIFIED',
          unit.Master_Unit_ID,
          `Akses rumah ${unit.Wilayah}/${unit.Nomor_Rumah}`,
        );

        const qrSession = issueQrSessionToken({
          accessId,
          qrId: qr.QR_ID,
          masterUnitId: unit.Master_Unit_ID,
          wilayah: unit.Wilayah,
          nomorRumah: unit.Nomor_Rumah,
          nama,
          jabatan,
        });

        return {
          errorStatus: 200,
          qrSessionToken: qrSession.token,
          expiresAt: qrSession.expiresAt,
        };
      });

      if (result.errorStatus !== 200) {
        return res.status(result.errorStatus).json({ error: result.error });
      }
      return res.json({
        qrSessionToken: result.qrSessionToken,
        expiresAt: result.expiresAt,
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses akses QR.' });
    }
  });

  app.get('/api/qr/house', async (req, res) => {
    const qrToken = (req.headers['x-qr-session'] as string | undefined)?.trim() || '';
    const session = verifyQrSessionToken(qrToken);
    if (!session) {
      return res.status(401).json({ error: 'Sesi akses rumah QR tidak valid atau kedaluwarsa.' });
    }
    try {
      const qrBridge = await ensureDefaultBridge();
      const raw = await batchReadAllSheets(
        qrBridge.googleAccessToken,
        qrBridge.spreadsheetId,
        ['Master_Unit', 'Room_Master', 'Inventaris', 'Map_Layout'],
      );
      const { state } = mapDatabaseState(
        qrBridge.spreadsheetId,
        qrBridge.folders.rootFolderId,
        raw,
      );
      const unit = state.units.find((u) => u.Master_Unit_ID === session.masterUnitId);
      if (!unit) {
        return res.status(404).json({ error: 'Data rumah tidak ditemukan.' });
      }

      const rooms = state.rooms.filter((r) => r.Master_Unit_ID === unit.Master_Unit_ID);
      const inventaris = state.inventaris
        .filter((i) => i.Master_Unit_ID === unit.Master_Unit_ID)
        .map(({ Foto_Dokumentasi: _f, ...safeItem }) => safeItem); // never expose raw drive IDs publicly
      const layoutExists = state.mapLayouts.some(
        (l) => l.Master_Unit_ID === unit.Master_Unit_ID,
      );

      return res.json({
        unit,
        rooms: rooms.length > 0 ? rooms : generateDefaultRoomsForUnit(unit),
        inventaris,
        hasInteriorLayout: layoutExists && rooms.length > 0,
        qrId: session.qrId,
        visitor: {
          nama: session.nama,
          jabatan: session.jabatan,
        },
      });
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat layout rumah.' });
    }
  });

  app.post('/api/qr/submission', async (req, res) => {
    const qrToken = (req.headers['x-qr-session'] as string | undefined)?.trim() || '';
    const session = verifyQrSessionToken(qrToken);
    if (!session) {
      return res.status(401).json({ error: 'Sesi QR kedaluwarsa. Pindai ulang QR rumah.' });
    }
    const submittedNomorRumah = String(req.body?.nomorRumah || '').trim();
    const submittedUnitId = String(req.body?.masterUnitId || '').trim();
    if (
      !validateQrHouseMatch({
        expectedUnitId: session.masterUnitId,
        expectedNomorRumah: session.nomorRumah,
        submittedUnitId,
        submittedNomorRumah,
      })
    ) {
      return res.status(403).json({ error: 'Sesi QR hanya berlaku untuk rumah yang dipindai.' });
    }

    const namaBarang = String(req.body?.namaBarang || '').trim();
    const lokasiKamar = String(req.body?.lokasiKamar || '').trim();
    const jumlahBarang = Math.max(1, Number(req.body?.jumlahBarang) || 1);
    const kondisiBarang = req.body?.kondisiBarang || 'Rusak';
    const jenisPengajuan = req.body?.jenisPengajuan || 'Perbaikan Barang Rusak';
    const keterangan = String(req.body?.keteranganKerusakan || '').trim();
    const alasan = String(req.body?.alasanPengajuan || '').trim();
    const clientCaptureTime = String(req.body?.clientCaptureTime || '').trim();
    const photoDataUrl = String(req.body?.photoDataUrl || '');

    if (!namaBarang || !keterangan || !alasan) {
      return res.status(400).json({
        error: 'Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi.',
      });
    }

    const imgCheck = validateImageDataUrl(photoDataUrl);
    if (!imgCheck.valid) {
      return res.status(400).json({ error: imgCheck.error });
    }

    // Duplicate submission guard (within 30 seconds for identical unit + item + description)
    const dedupeKey = `${session.masterUnitId}::${namaBarang.toLowerCase()}::${keterangan.toLowerCase()}`;
    const prevSubmitTime = recentSubmissionFingerprints.get(dedupeKey) || 0;
    if (Date.now() - prevSubmitTime < 30_000) {
      return res.status(429).json({
        error: 'Pengajuan identik baru saja dikirim. Tunggu beberapa saat sebelum mengirim lagi.',
      });
    }

    try {
      const bridge = await ensureDefaultBridge();
      const result = await withWriteLock(bridge.spreadsheetId, async () => {
        const raw = await batchReadAllSheets(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          ['Pengajuan'],
        );

        const serverReceivedAt = new Date().toISOString();
        const requestId = generateRequestId(
          session.nomorRumah,
          serverReceivedAt,
          (raw.Pengajuan || []).map((p) => p.Pengajuan_ID || ''),
        );

        const wilayahFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          session.wilayah,
          bridge.folders.pengajuanFolderId,
        );
        const houseFolder = await findOrCreateDriveFolder(
          bridge.googleAccessToken,
          session.nomorRumah,
          wilayahFolder,
        );

        const ts = formatCompactTimestamp(serverReceivedAt);
        const fileName = `${session.nomorRumah}_Inventaris_${sanitizeFileSegment(namaBarang)}_${ts}.jpg`;
        const uploaded = await uploadPrivateFileToDrive({
          accessToken: bridge.googleAccessToken,
          folderId: houseFolder,
          fileName,
          mimeType: imgCheck.mimeType,
          buffer: imgCheck.buffer,
        });

        const timeMarkText = formatTimeMarkLines({
          nomorRumah: session.nomorRumah,
          namaBarang,
          jenisDokumentasi: jenisPengajuan,
          serverTimeIso: serverReceivedAt,
        }).join(' | ');

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Pengajuan', {
          Pengajuan_ID: requestId,
          Master_Unit_ID: session.masterUnitId,
          Wilayah: session.wilayah,
          Nomor_Rumah: session.nomorRumah,
          Nama_Pengaju: session.nama,
          Jabatan: session.jabatan,
          Tanggal_Pengajuan: serverReceivedAt.slice(0, 10),
          Jenis_Pengajuan: jenisPengajuan,
          Status: 'Baru',
          Pemeriksa: '',
          Waktu_Pemeriksaan: '',
          Catatan_Pemeriksaan: '',
          Server_Received_At: serverReceivedAt,
          Created_At: serverReceivedAt,
          Updated_At: serverReceivedAt,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Pengajuan_Detail', {
          Detail_ID: `DET-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Inventory_ID: String(req.body?.inventoryId || ''),
          Nama_Barang: namaBarang,
          Lokasi_Kamar: lokasiKamar || 'Umum',
          Jumlah_Barang: jumlahBarang,
          Tanggal_Masuk_Barang: String(req.body?.tanggalMasukBarang || ''),
          Kondisi_Barang: kondisiBarang,
          Keterangan_Kerusakan: keterangan,
          Alasan_Pengajuan: alasan,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Lampiran', {
          Lampiran_ID: `LAM-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Master_Unit_ID: session.masterUnitId,
          Wilayah: session.wilayah,
          Nomor_Rumah: session.nomorRumah,
          Tipe_Dokumentasi: 'Inventaris_Rusak',
          Drive_File_ID: uploaded.id,
          Nama_File: fileName,
          Time_Mark_Text: timeMarkText,
          Client_Capture_Time: clientCaptureTime,
          Server_Received_At: serverReceivedAt,
        });

        await appendSheetRow(bridge.googleAccessToken, bridge.spreadsheetId, 'Monitoring_History', {
          History_ID: `HIS-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          Pengajuan_ID: requestId,
          Status_Sebelumnya: '-',
          Status_Baru: 'Baru',
          Pemeriksa: session.nama,
          Role_Pemeriksa: 'SYSTEM',
          Waktu_Pemeriksaan: serverReceivedAt,
          Catatan: 'Pengajuan baru dikirim melalui akses QR rumah.',
        });

        await logActivity(
          bridge.googleAccessToken,
          bridge.spreadsheetId,
          session.nama,
          'QR_PUBLIC',
          'CREATE_PENGAJUAN',
          requestId,
          `${session.wilayah}/${session.nomorRumah} - ${namaBarang}`,
        );

        recentSubmissionFingerprints.set(dedupeKey, Date.now());
        return { requestId, serverReceivedAt, fileName };
      });

      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengirim pengajuan.' });
    }
  });

  // Vite Dev Middleware or Static Production Build (skip on Vercel serverless)
  if (!process.env.VERCEL) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distPath)) {
        app.use(express.static(distPath));
        app.get('*', (_req, res) => {
          res.sendFile(path.join(distPath, 'index.html'));
        });
      }
    }
  }

  return app;
}

if (!process.env.VERCEL) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Management Mess Housing server running on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
