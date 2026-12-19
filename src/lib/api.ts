import type {
  HousingDatabaseState,
  KondisiBarang,
  JenisPengajuan,
  PublicHouseContext,
  StaffSession,
  StaffUser,
  HouseImportPayload,
  HouseImportResult,
} from '../types/housing';

const LS_STAFF_KEY = 'sim_mess_staff_session';
const LS_SHEET_KEY = 'sim_mess_spreadsheet_id';
const LS_GTOKEN_KEY = 'sim_mess_google_token';

function loadStoredStaffSession(): StaffSession | null {
  try {
    const raw = window.localStorage.getItem(LS_STAFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffSession;
    if (parsed?.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
      window.localStorage.removeItem(LS_STAFF_KEY);
      return null;
    }
    return parsed?.token ? parsed : null;
  } catch {
    return null;
  }
}

function loadStoredString(key: string): string | null {
  try {
    return window.localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

let cachedStaffSession: StaffSession | null = loadStoredStaffSession();
let cachedSpreadsheetId: string | null = loadStoredString(LS_SHEET_KEY);
let cachedGoogleToken: string | null = loadStoredString(LS_GTOKEN_KEY);

export function setMemoryStaffSession(session: StaffSession | null) {
  cachedStaffSession = session;
  try {
    if (session) {
      window.localStorage.setItem(LS_STAFF_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(LS_STAFF_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getMemoryStaffSession(): StaffSession | null {
  return cachedStaffSession;
}

export function setMemorySpreadsheetId(id: string | null) {
  cachedSpreadsheetId = id;
  try {
    if (id) {
      window.localStorage.setItem(LS_SHEET_KEY, id);
    } else {
      window.localStorage.removeItem(LS_SHEET_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getMemorySpreadsheetId(): string | null {
  return cachedSpreadsheetId;
}

export function setMemoryGoogleToken(token: string | null) {
  cachedGoogleToken = token;
  try {
    if (token) {
      window.localStorage.setItem(LS_GTOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(LS_GTOKEN_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getMemoryGoogleToken(): string | null {
  return cachedGoogleToken;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit & {
    googleToken?: string | null;
    staffToken?: string | null;
    qrToken?: string | null;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const {
    googleToken: explicitGoogleToken,
    staffToken: explicitStaffToken,
    qrToken,
    timeoutMs = 30_000,
    signal: externalSignal,
    ...fetchOptions
  } = options;
  const headers = new Headers(fetchOptions.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const gToken = explicitGoogleToken ?? cachedGoogleToken;
  const sToken = explicitStaffToken ?? cachedStaffSession?.token;
  if (gToken) {
    headers.set('Authorization', `Bearer ${gToken}`);
    headers.set('X-Google-Token', gToken);
  } else if (sToken) {
    headers.set('Authorization', `Bearer ${sToken}`);
  }
  if (sToken) {
    headers.set('X-Staff-Session', sToken);
  }
  if (cachedSpreadsheetId) {
    headers.set('X-Spreadsheet-Id', cachedSpreadsheetId);
  }
  if (qrToken) {
    headers.set('X-QR-Session', qrToken);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const res = await fetch(url, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      let errMessage = `Permintaan gagal (${res.status})`;
      if (contentType.includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data?.error) errMessage = data.error;
      } else {
        const bodyText = await res.text().catch(() => '');
        if (bodyText) errMessage = bodyText.slice(0, 200);
      }
      const err = new Error(errMessage) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    return (await res.json()) as T;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        `Waktu tunggu koneksi habis setelah ${Math.ceil(timeoutMs / 1000)} detik. Periksa koneksi server dan coba lagi.`,
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', forwardAbort);
  }
}

export async function fetchServerTime(): Promise<{
  iso: string;
  epochMs: number;
  formatted: string;
}> {
  return apiRequest('/api/time');
}

export async function fetchAuthStatus(): Promise<{
  workspaceReady: boolean;
  hasAdmin: boolean;
  spreadsheetId?: string;
}> {
  return apiRequest('/api/auth/status', { timeoutMs: 20_000 });
}

export async function bootstrapWorkspace(
  googleToken: string,
  spreadsheetId?: string,
): Promise<{
  spreadsheetId: string;
  folders: Record<string, string>;
  hasAdmin: boolean;
  userCount: number;
}> {
  const res = await apiRequest<{
    spreadsheetId: string;
    folders: Record<string, string>;
    hasAdmin: boolean;
    userCount: number;
  }>('/api/workspace/bootstrap', {
    method: 'POST',
    googleToken,
    body: JSON.stringify({ spreadsheetId: spreadsheetId || '' }),
  });
  setMemorySpreadsheetId(res.spreadsheetId);
  setMemoryGoogleToken(googleToken);
  return res;
}

export async function setupFirstAdmin(
  googleToken: string | null | undefined,
  payload: { userId: string; namaLengkap: string; password: string; spreadsheetId?: string },
): Promise<StaffSession> {
  const session = await apiRequest<StaffSession>('/api/auth/setup-admin', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
  setMemoryStaffSession(session);
  return session;
}

export async function loginStaff(
  googleToken: string | null | undefined,
  payload: { userId: string; password: string; spreadsheetId?: string },
): Promise<StaffSession> {
  const session = await apiRequest<StaffSession>('/api/auth/login', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
  setMemoryStaffSession(session);
  return session;
}

export async function logoutStaff(): Promise<void> {
  if (cachedStaffSession?.token) {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
  }
  setMemoryStaffSession(null);
}

export async function fetchAllHousingData(
  googleToken?: string | null,
): Promise<HousingDatabaseState> {
  return apiRequest<HousingDatabaseState>('/api/data/all', {
    method: 'GET',
    googleToken,
    timeoutMs: 60_000,
  });
}

export async function importHouseExcel(
  googleToken: string | null | undefined,
  payload: HouseImportPayload,
  dryRun = false,
): Promise<HouseImportResult> {
  return apiRequest<HouseImportResult>('/api/houses/import', {
    method: 'POST',
    googleToken,
    body: JSON.stringify({ ...payload, dryRun }),
  });
}

export async function saveWilayah(
  googleToken: string | null | undefined,
  payload: Record<string, unknown>,
) {
  return apiRequest('/api/wilayah', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function saveMasterUnit(
  googleToken: string | null | undefined,
  payload: Record<string, unknown>,
) {
  return apiRequest('/api/units', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function regenerateUnitQr(
  googleToken: string | null | undefined,
  unitId: string,
) {
  return apiRequest(`/api/units/${encodeURIComponent(unitId)}/qr/regenerate`, {
    method: 'POST',
    googleToken,
  });
}

export async function deactivateUnit(
  googleToken: string | null | undefined,
  unitId: string,
) {
  return apiRequest(`/api/units/${encodeURIComponent(unitId)}/deactivate`, {
    method: 'POST',
    googleToken,
  });
}

export async function savePenghuni(
  googleToken: string | null | undefined,
  payload: Record<string, unknown>,
) {
  return apiRequest('/api/penghuni', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function saveInventaris(
  googleToken: string | null | undefined,
  payload: Record<string, unknown>,
) {
  return apiRequest('/api/inventaris', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function saveBuilderLayout(
  googleToken: string | null | undefined,
  payload: { wilayah: string; expectedVersion: number; objects: unknown[] },
): Promise<{ version: number; objects: unknown[] }> {
  return apiRequest('/api/builder/layout', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function updateMonitoringStatus(
  googleToken: string | null | undefined,
  payload: { Pengajuan_ID: string; Status_Baru: string; Catatan: string },
) {
  return apiRequest('/api/monitoring/status', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function saveStaffUser(
  googleToken: string | null | undefined,
  payload: Partial<StaffUser> & { Password?: string },
) {
  return apiRequest('/api/users', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function saveSystemConfig(
  googleToken: string | null | undefined,
  payload: { Config_Key: string; Config_Value: string },
) {
  return apiRequest('/api/config', {
    method: 'POST',
    googleToken,
    body: JSON.stringify(payload),
  });
}

export async function archiveExcelToDrive(
  googleToken: string | null | undefined,
  fileName: string,
  base64: string,
) {
  return apiRequest('/api/reports/archive-excel', {
    method: 'POST',
    googleToken,
    body: JSON.stringify({ fileName, base64 }),
  });
}

export async function fetchAuthorizedPhotoArrayBuffer(
  googleToken: string | null | undefined,
  fileId: string,
): Promise<ArrayBuffer> {
  const headers = new Headers();
  if (googleToken) {
    headers.set('Authorization', `Bearer ${googleToken}`);
    headers.set('X-Google-Token', googleToken);
  } else if (cachedStaffSession?.token) {
    headers.set('Authorization', `Bearer ${cachedStaffSession.token}`);
  }
  if (cachedStaffSession?.token) {
    headers.set('X-Staff-Session', cachedStaffSession.token);
  }
  if (cachedSpreadsheetId) {
    headers.set('X-Spreadsheet-Id', cachedSpreadsheetId);
  }
  const res = await fetch(`/api/drive/photo/${encodeURIComponent(fileId)}`, { headers });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file Drive (${fileId})`);
  }
  return res.arrayBuffer();
}

export async function fetchAuthorizedPhotoBlobUrl(
  googleToken: string | null | undefined,
  fileId: string,
): Promise<string> {
  const buffer = await fetchAuthorizedPhotoArrayBuffer(googleToken, fileId);
  const blob = new Blob([buffer]);
  return URL.createObjectURL(blob);
}

// Public QR API calls
export async function resolveQrHouse(qrId: string, token: string): Promise<{
  qrId: string;
  masterUnitId: string;
  wilayah: string;
  nomorRumah: string;
  namaUnit: string;
  kategoriMess: string;
  jumlahKamar: number;
  statusUnit: string;
}> {
  return apiRequest(`/api/qr/resolve?qr=${encodeURIComponent(qrId)}&t=${encodeURIComponent(token)}`, { timeoutMs: 20_000 });
}

export async function submitQrAccessForm(payload: {
  qrId: string;
  token: string;
  masterUnitId: string;
  nomorRumah: string;
  nama: string;
  jabatan: string;
  clientCaptureTime: string;
  selfieDataUrl: string;
}): Promise<{ qrSessionToken: string; expiresAt: string }> {
  return apiRequest('/api/qr/access', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 60_000,
  });
}

export async function fetchQrHouseDetails(
  qrSessionToken: string,
): Promise<PublicHouseContext & { visitor: { nama: string; jabatan: string } }> {
  return apiRequest('/api/qr/house', {
    method: 'GET',
    qrToken: qrSessionToken,
    timeoutMs: 25_000,
  });
}

export async function submitQrInventoryRequest(
  qrSessionToken: string,
  payload: Record<string, unknown>,
): Promise<{ requestId: string; serverReceivedAt: string; fileName: string }> {
  return apiRequest('/api/qr/submission', {
    method: 'POST',
    qrToken: qrSessionToken,
    body: JSON.stringify(payload),
    timeoutMs: 60_000,
  });
}

export async function submitStaffInventoryRequest(payload: {
  masterUnitId: string;
  inventoryId?: string;
  namaBarang: string;
  lokasiKamar: string;
  jumlahBarang: number;
  tanggalMasukBarang?: string;
  kondisiBarang: KondisiBarang;
  jenisPengajuan: JenisPengajuan;
  keteranganKerusakan: string;
  alasanPengajuan: string;
  clientCaptureTime: string;
  photoDataUrl: string;
}): Promise<{ requestId: string; serverReceivedAt: string; fileName: string }> {
  return apiRequest('/api/pengajuan', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteStaffUser(userId: string): Promise<{ success: boolean }> {
  return apiRequest(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}
