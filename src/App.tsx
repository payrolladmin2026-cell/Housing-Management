import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  ChevronDown,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  Bell,
} from 'lucide-react';
import { BuilderMap3D } from './components/BuilderMap3D';
import { DashboardHome } from './components/DashboardHome';
import {
  GlassTabs,
  MobileGlassBottomNav,
  TabPanelTransition,
  type GlassTabItem,
} from './components/GlassTabNav';
import { HouseManagementView } from './components/HouseManagementView';
import { MonitoringView } from './components/MonitoringView';
import { PublicQrPortal } from './components/PublicQrPortal';
import { QrPreviewModal } from './components/QrPreviewModal';
import { QrScannerView } from './components/QrScannerView';
import { ReportsExportView } from './components/ReportsExportView';
import { SettingsView } from './components/SettingsView';
import {
  bootstrapWorkspace,
  deactivateUnit,
  deleteStaffUser,
  fetchAllHousingData,
  fetchAuthStatus,
  importHouseExcel,
  getMemoryGoogleToken,
  getMemorySpreadsheetId,
  getMemoryStaffSession,
  loginStaff,
  logoutStaff,
  regenerateUnitQr,
  saveBuilderLayout,
  saveInventaris,
  saveMasterUnit,
  savePenghuni,
  saveStaffUser,
  saveSystemConfig,
  saveWilayah,
  submitStaffInventoryRequest,
  setMemorySpreadsheetId,
  setMemoryGoogleToken,
  setMemoryStaffSession,
  setupFirstAdmin,
  updateMonitoringStatus,
} from './lib/api';
import { canAccessMenu, getRolePermissions } from './lib/rbac';
import {
  initWorkspaceAuth,
  signInWithGoogleWorkspace,
  signOutWorkspace,
} from './lib/workspaceAuth';
import type {
  AppMenuKey,
  HousingDatabaseState,
  MasterUnit,
  MapLayoutObject,
  QRCodeRecord,
  StaffSession,
  StaffUser,
  StatusPengajuan,
  HouseImportPayload,
} from './types/housing';

function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="gsi-material-button w-full"
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: 'block' }}
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
        </div>
        <span className="gsi-material-button-contents">{label}</span>
      </div>
    </button>
  );
}

export default function App() {
  // Public QR mode routing from URL query (?qr=...&t=... or ?mode=qr-scanner)
  const [qrRoute, setQrRoute] = useState<{ qrId: string; token: string } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const qr = params.get('qr');
    const t = params.get('t');
    return qr && t ? { qrId: qr, token: t } : null;
  });
  const [scannerMode, setScannerMode] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'qr-scanner';
  });

  // Server Workspace & Staff Login state (User ID + Password first, no forced Google login)
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [workspaceReady, setWorkspaceReady] = useState(true);
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [spreadsheetId, setSpreadsheetId] = useState<string>(() => getMemorySpreadsheetId() || '1FqtpxGv6_KxaMwe-DLgoj_BgefHf-SdAtJUAr_ut2fg');
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(() => getMemoryGoogleToken());
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [staffSession, setStaffSession] = useState<StaffSession | null>(() =>
    getMemoryStaffSession(),
  );

  // First-run Admin Setup / Staff Login form inputs
  const [loginUserId, setLoginUserId] = useState('');
  const [loginNama, setLoginNama] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Authenticated Dashboard State
  const [activeMenu, setActiveMenu] = useState<AppMenuKey>('dashboard');
  const [navDirection, setNavDirection] = useState<'forward' | 'backward' | 'fade'>('fade');
  const [data, setData] = useState<HousingDatabaseState | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const refreshInFlightRef = useRef(false);
  const headerControlsRef = useRef<HTMLDivElement>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [dataError, setDataError] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // Close top header glass popovers on outside click / Escape
  useEffect(() => {
    if (!notifOpen && !userMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (headerControlsRef.current && !headerControlsRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [notifOpen, userMenuOpen]);

  // Shared QR Preview modal
  const [qrModalTarget, setQrModalTarget] = useState<{
    unit: MasterUnit;
    qr: QRCodeRecord;
  } | null>(null);

  const checkServerStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setWorkspaceReady(status.workspaceReady);
      setHasAdmin(status.hasAdmin);
      if (status.spreadsheetId) {
        setSpreadsheetId(status.spreadsheetId);
        setMemorySpreadsheetId(status.spreadsheetId);
      }
    } catch {
      // Keep workspaceReady false if status check fails
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    void checkServerStatus();
    const unsubscribe = initWorkspaceAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        if (accessToken) {
          setGoogleToken(accessToken);
          setMemoryGoogleToken(accessToken);
        }
      },
      () => {
        setGoogleUser(null);
      },
    );
    return unsubscribe;
  }, [checkServerStatus]);

  const refreshData = useCallback(async () => {
    if (!staffSession || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setLoadingData(true);
    setDataError('');
    try {
      const next = await fetchAllHousingData(googleToken);
      setData(next);
      setWorkspaceReady(true);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        // Only an invalid/expired staff session should end the user's login.
        setStaffSession(null);
        setMemoryStaffSession(null);
        setDataError('Sesi login Anda telah berakhir. Silakan masuk kembali dengan User ID dan Password.');
      } else if (status === 503) {
        // A Google Sheets/Apps Script outage is not a staff logout condition.
        // Preserve the session and the last successfully loaded data.
        setWorkspaceReady(false);
        setDataError(
          err instanceof Error
            ? `${err.message} Sesi login tetap dipertahankan. Coba sinkronkan kembali setelah koneksi pulih.`
            : 'Google Sheets sedang tidak tersedia. Sesi login tetap dipertahankan.',
        );
      } else {
        setDataError(err instanceof Error ? err.message : 'Gagal memuat data Google Sheets.');
      }
    } finally {
      refreshInFlightRef.current = false;
      setLoadingData(false);
    }
  }, [googleToken, staffSession]);

  useEffect(() => {
    if (staffSession) {
      void refreshData();
    }
  }, [staffSession, refreshData]);

  const handleGoogleConnect = async () => {
    setIsSigningInGoogle(true);
    setAuthNotice(null);
    setLoginError('');
    try {
      const { user, accessToken } = await signInWithGoogleWorkspace();
      setGoogleUser(user);
      setGoogleToken(accessToken);
      setMemoryGoogleToken(accessToken);

      setBootstrapping(true);
      const boot = await bootstrapWorkspace(accessToken);
      setSpreadsheetId(boot.spreadsheetId);
      setMemorySpreadsheetId(boot.spreadsheetId);
      setHasAdmin(boot.hasAdmin);
      setWorkspaceReady(true);
      if (boot.hasAdmin) {
        setAuthNotice(
          `Google Sheets & Drive terhubung (${user.email}). Silakan masuk menggunakan User ID dan Password Anda.`,
        );
      }
    } catch (err: unknown) {
      await signOutWorkspace().catch(() => undefined);
      setGoogleToken(null);
      setMemoryGoogleToken(null);
      setGoogleUser(null);
      setAuthNotice(
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan Google Sheets & Drive. Pastikan pop-up diizinkan dan centang semua izin Google Sheets & Drive.',
      );
    } finally {
      setIsSigningInGoogle(false);
      setBootstrapping(false);
    }
  };

  const handleSetupFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      const sess = await setupFirstAdmin(googleToken, {
        userId: loginUserId.trim(),
        namaLengkap: loginNama.trim(),
        password: loginPassword,
        spreadsheetId: spreadsheetId || undefined,
      });
      setHasAdmin(true);
      setWorkspaceReady(true);
      setStaffSession(sess);
      setLoginPassword('');
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : 'Gagal membuat akun Admin.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    setAuthNotice(null);
    try {
      const sess = await loginStaff(googleToken, {
        userId: loginUserId.trim(),
        password: loginPassword,
        spreadsheetId: spreadsheetId || undefined,
      });
      setStaffSession(sess);
      setLoginPassword('');
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 503) {
        setWorkspaceReady(false);
      }
      setLoginError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleFullLogout = async () => {
    await logoutStaff();
    if (googleToken) {
      await signOutWorkspace().catch(() => undefined);
    }
    setStaffSession(null);
    setData(null);
    setLoginPassword('');
    void checkServerStatus();
  };

  useEffect(() => {
    if (!staffSession) return;
    // Avoid downloading all 15 tables every 30 seconds. The user can still
    // refresh manually at any time; background refresh now runs every 3 minutes.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !refreshInFlightRef.current) {
        void refreshData();
      }
    }, 180_000);
    return () => window.clearInterval(timer);
  }, [staffSession, refreshData]);

  // Public QR Routes take priority when scanned from a smartphone camera
  if (qrRoute) {
    return (
      <PublicQrPortal
        qrId={qrRoute.qrId}
        token={qrRoute.token}
        onExitToHome={() => {
          setQrRoute(null);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (scannerMode) {
    return (
      <QrScannerView
        onQrDetected={(qrId, token) => {
          setScannerMode(false);
          setQrRoute({ qrId, token });
        }}
        onBack={() => {
          setScannerMode(false);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (checkingStatus) {
    return (
      <div className="ambient-glass-canvas flex min-h-screen items-center justify-center p-6">
        <div className="glass-nav-rail-light flex items-center gap-3 rounded-2xl px-5 py-3.5">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-blue-600 shadow-[0_0_12px_rgba(37,99,235,0.85)]" />
          <p className="font-display text-sm font-semibold text-slate-700">Memeriksa status sistem...</p>
        </div>
      </div>
    );
  }

  // Screen 1: Username (User ID) + Password Login (No Google login required for staff; no demo accounts; no API config on login)
  if (!staffSession) {
    return (
      <div className="ambient-glass-canvas relative flex min-h-screen flex-col justify-center overflow-hidden px-4 py-10">
        <div aria-hidden="true" className="ambient-glass-grid pointer-events-none absolute inset-0" />
        <div aria-hidden="true" className="glass-ambient-orb pointer-events-none absolute -left-24 top-10 h-80 w-80 rounded-full bg-sky-400/25 blur-3xl" />
        <div aria-hidden="true" className="glass-ambient-orb-delayed pointer-events-none absolute -right-20 bottom-10 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl" />
        <div className="glass-popover-light relative z-10 mx-auto w-full max-w-md rounded-3xl p-7">
          <div className="mb-5">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl glass-brand-mark text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Management Mess Housing
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              Masuk dengan akun perusahaan yang terdaftar pada tabel <strong>Users</strong> di Google Sheets.
            </p>
            {googleUser?.email && workspaceReady && (
              <p className="mt-1 text-[11px] font-medium text-emerald-700">
                Database terhubung: {googleUser.email}
              </p>
            )}
          </div>

          {authNotice && (
            <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs font-medium text-blue-900">
              {authNotice}
            </div>
          )}

          {bootstrapping ? (
            <div className="py-10 text-center text-sm text-slate-600">
              Menyiapkan folder Google Drive & database 15 tabel Google Sheets...
            </div>
          ) : workspaceReady && !hasAdmin ? (
            <form onSubmit={handleSetupFirstAdmin} className="space-y-4">
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                <p className="font-bold">Inisialisasi Administrator Pertama</p>
                <p className="mt-1">
                  Tabel Users masih kosong. Buat akun Administrator pertama untuk mengaktifkan sistem.
                </p>
              </div>
              {loginError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {loginError}
                </div>
              )}
              <div>
                <label htmlFor="setup-userid" className="mb-1 block text-xs font-semibold text-slate-700">
                  User ID Administrator
                </label>
                <input
                  id="setup-userid"
                  required
                  value={loginUserId}
                  onChange={(e) => setLoginUserId(e.target.value)}
                  placeholder="Contoh: admin01"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="setup-nama" className="mb-1 block text-xs font-semibold text-slate-700">
                  Nama Lengkap
                </label>
                <input
                  id="setup-nama"
                  required
                  value={loginNama}
                  onChange={(e) => setLoginNama(e.target.value)}
                  placeholder="Nama Lengkap Administrator"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="setup-pass" className="mb-1 block text-xs font-semibold text-slate-700">
                  Password (Minimal 8 Karakter)
                </label>
                <input
                  id="setup-pass"
                  type="password"
                  required
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loginBusy}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {loginBusy ? 'Menyimpan...' : 'Buat Akun Administrator'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleStaffLogin} className="space-y-4">
              {loginError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {loginError}
                </div>
              )}
              <div>
                <label htmlFor="login-userid" className="mb-1 block text-xs font-semibold text-slate-700">
                  User ID / Username
                </label>
                <input
                  id="login-userid"
                  required
                  autoComplete="username"
                  value={loginUserId}
                  onChange={(e) => setLoginUserId(e.target.value)}
                  placeholder="Masukkan User ID"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="login-pass" className="mb-1 block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <input
                  id="login-pass"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Masukkan Password"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loginBusy}
                className="min-h-[46px] w-full rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {loginBusy ? 'Memverifikasi...' : 'Masuk'}
              </button>
            </form>
          )}

          {!workspaceReady && !bootstrapping && (
            <div className="hidden mt-5 border-t border-slate-200 pt-4">
              <p className="mb-2.5 text-xs text-slate-500">
                Database Google Sheets & Drive belum aktif di server. Administrator dapat mengaktifkan koneksi satu kali:
              </p>
              <GoogleSignInButton
                onClick={() => void handleGoogleConnect()}
                disabled={isSigningInGoogle}
                label="Hubungkan Google Sheets (Admin)"
              />
            </div>
          )}

          <div className="mt-5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setScannerMode(true)}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <QrCode className="h-4 w-4 text-blue-700" />
              Scan QR Rumah (Kamera)
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Screen 3: Authenticated Enterprise Workspace (Floating Glass Tab Navigation + Mobile Glass Dock)
  const user = staffSession.user;
  const perms = getRolePermissions(user.Role);
  const role = user.Role;

  const allActiveRequests = (data?.pengajuan || []).filter((p) =>
    role === 'KTU'
      ? p.Status === 'Baru'
      : role === 'PA'
        ? p.Status === 'Dalam Pemeriksaan'
        : role === 'HROps'
          ? p.Status === 'Dalam Tindak Lanjut'
          : p.Status === 'Baru' ||
            p.Status === 'Dalam Pemeriksaan' ||
            p.Status === 'Dalam Tindak Lanjut',
  );
  const incomingRequests = [...allActiveRequests].sort((a, b) =>
    (b.Server_Received_At || b.Created_At || '').localeCompare(
      a.Server_Received_At || a.Created_At || '',
    ),
  );
  const hasNewNotif = incomingRequests.length > 0;
  const stageHint =
    role === 'KTU'
      ? 'Perlu diperiksa KTU'
      : role === 'PA'
        ? 'Perlu tindak lanjut PA'
        : role === 'HROps'
          ? 'Perlu persetujuan HROps'
          : 'Antrean aktif proses';

  const baseNavItems: Array<GlassTabItem<AppMenuKey> & { fullLabel: string }> = [
    { key: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', fullLabel: 'Dashboard', icon: LayoutDashboard, title: 'Dashboard — Ringkasan Operasional' },
    { key: 'manajemen-rumah', label: 'Rumah', shortLabel: 'Rumah', fullLabel: 'Manajemen Rumah', icon: Building2, title: 'Manajemen Rumah — Unit, Penghuni, Inventaris & QR' },
    { key: 'builder-map', label: 'Peta 3D', shortLabel: 'Peta 3D', fullLabel: '3D & 2D Builder Map', icon: MapIcon, title: '3D & 2D Builder Map' },
    {
      key: 'monitoring',
      label: 'Monitoring',
      shortLabel: 'Monitoring',
      fullLabel: 'Monitoring Pengajuan',
      icon: ClipboardList,
      title: 'Monitoring Pengajuan',
      badge: hasNewNotif ? incomingRequests.length : undefined,
      badgeTone: 'red',
    },
    { key: 'laporan', label: 'Laporan', shortLabel: 'Laporan', fullLabel: 'Laporan & Download Lampiran', icon: FileSpreadsheet, title: 'Laporan & Download Lampiran' },
    { key: 'pengaturan', label: 'Pengaturan', shortLabel: 'Pengaturan', fullLabel: 'Pengaturan Sistem', icon: Settings, title: 'Pengaturan Sistem' },
  ];

  const navItems = baseNavItems.filter((item) => canAccessMenu(user.Role, item.key));
  const activeNavItem = navItems.find((n) => n.key === activeMenu);

  const navigateToMenu = (nextKey: AppMenuKey) => {
    if (nextKey === activeMenu) return;
    const prevIdx = navItems.findIndex((item) => item.key === activeMenu);
    const nextIdx = navItems.findIndex((item) => item.key === nextKey);
    if (prevIdx >= 0 && nextIdx >= 0) {
      setNavDirection(nextIdx > prevIdx ? 'forward' : 'backward');
    } else {
      setNavDirection('fade');
    }
    setActiveMenu(nextKey);
    setNotifOpen(false);
    setUserMenuOpen(false);
    setMobileMoreOpen(false);
  };

  const primaryMobileTabs = navItems.slice(0, 4);
  const extraMobileTabs = navItems.slice(4).map((item) => ({
    ...item,
    label: item.fullLabel,
  }));

  const userInitials = (user.Nama_Lengkap || user.User_ID || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="ambient-glass-canvas relative flex min-h-screen flex-col overflow-x-clip">
      {/* Ambient Sapphire Glass Depth Layer */}
      <div aria-hidden="true" className="ambient-glass-grid pointer-events-none fixed inset-0 z-0" />
      <div
        aria-hidden="true"
        className="glass-ambient-orb pointer-events-none fixed -top-28 left-[14%] z-0 h-80 w-80 rounded-full bg-sky-400/22 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="glass-ambient-orb-delayed pointer-events-none fixed -top-24 right-[10%] z-0 h-96 w-96 rounded-full bg-blue-600/18 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="glass-ambient-orb pointer-events-none fixed bottom-10 right-[22%] z-0 h-72 w-72 rounded-full bg-cyan-400/14 blur-3xl"
      />

      {/* Sticky Top Floating Glass Navigation Header */}
      <header className="glass-header-shell lg:py-3.5 sticky top-0 z-30 w-full">
        {/* Mobile & Tablet Compact Glass Header */}
        <div className="glass-mobile-header flex h-14 items-center justify-between gap-2 px-4 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="glass-brand-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold leading-tight text-slate-900">
                {activeNavItem?.fullLabel || 'Management Mess Housing'}
              </h1>
              <p className="truncate text-[10px] font-medium text-blue-700/80">
                {user.Role} · Wilayah {user.Wilayah || 'ALL'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(false);
                setNotifOpen((prev) => !prev);
              }}
              aria-label="Notifikasi Pengajuan"
              className="glass-action-btn relative inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-700"
            >
              <Bell className="h-4 w-4" />
              {hasNewNotif && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)] ring-2 ring-white" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={loadingData}
              aria-label="Sinkronisasi data"
              className="glass-action-btn inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin text-blue-600' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleFullLogout()}
              aria-label="Keluar"
              className="glass-action-btn inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Desktop Floating Glass Capsule Navigation */}
        <div
          ref={headerControlsRef}
          className="relative mx-auto hidden max-w-[1600px] items-center justify-between gap-3 px-6 lg:flex"
        >
          {/* Left: Luminous Brand Emblem */}
          <button
            type="button"
            onClick={() => navigateToMenu('dashboard')}
            className="group flex shrink-0 items-center gap-2.5 rounded-2xl pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            <div className="glass-brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition-transform duration-200 group-hover:scale-105">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="hidden min-w-0 xl:block">
              <p className="truncate font-display text-sm font-bold leading-tight text-slate-900">
                Management Mess
              </p>
              <p className="truncate text-[10.5px] font-semibold text-blue-700/80">
                {user.Role} · {user.Wilayah || 'ALL'}
              </p>
            </div>
          </button>

          {/* Center: Signature Dark Sapphire Glass Tab Navigation Rail */}
          <GlassTabs
            items={navItems}
            value={activeMenu}
            onChange={navigateToMenu}
            ariaLabel="Menu Utama"
            variant="dark-rail"
            layout="hug"
            className="max-w-full"
          />

          {/* Right: Frosted Glass Utility Controls + User Profile Popover */}
          <div className="relative flex shrink-0 items-center gap-2">
            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  setNotifOpen((prev) => !prev);
                }}
                aria-label="Notifikasi Pengajuan"
                aria-expanded={notifOpen}
                className={`glass-action-btn relative inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-700 ${
                  notifOpen ? 'border-blue-400 text-blue-700 shadow-[0_0_20px_-4px_rgba(56,189,248,0.55)]' : ''
                }`}
              >
                <Bell className="h-4 w-4" />
                {hasNewNotif && (
                  <span
                    title={`${incomingRequests.length} pengajuan ${stageHint.toLowerCase()}`}
                    className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.9)] ring-2 ring-white"
                  />
                )}
              </button>

              {notifOpen && (
                <div className="glass-popover-light glass-popover-enter absolute right-0 z-50 mt-2.5 w-80 overflow-hidden rounded-2xl">
                  <div className="flex items-center justify-between border-b border-blue-100/80 bg-blue-50/45 px-4 py-3">
                    <div>
                      <p className="font-display text-xs font-bold text-slate-900">
                        Notifikasi Pengajuan ({incomingRequests.length})
                      </p>
                      <p className="text-[10.5px] text-slate-500">{stageHint}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition-colors hover:bg-blue-100/60 hover:text-blue-800"
                    >
                      Tutup
                    </button>
                  </div>
                  <div className="max-h-72 divide-y divide-slate-200/50 overflow-y-auto">
                    {incomingRequests.length === 0 ? (
                      <div className="px-4 py-7 text-center text-xs text-slate-500">
                        Tidak ada pengajuan baru pada tahap Anda saat ini.
                      </div>
                    ) : (
                      incomingRequests.slice(0, 6).map((item) => (
                        <button
                          key={item.Pengajuan_ID}
                          type="button"
                          onClick={() => navigateToMenu('monitoring')}
                          className="block w-full px-4 py-3 text-left transition-colors hover:bg-blue-50/70"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-xs font-bold text-slate-900">
                              {item.Wilayah} · Rumah {item.Nomor_Rumah}
                            </span>
                            <span className="rounded-full bg-red-100/90 px-2 py-0.5 text-[10px] font-semibold text-red-700 ring-1 ring-red-200/70">
                              {item.Status}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-700">
                            {item.Jenis_Pengajuan} — {item.Nama_Pengaju} ({item.Jabatan})
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {item.Tanggal_Pengajuan || item.Pengajuan_ID}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="border-t border-blue-100/80 bg-white/55 p-2.5">
                    <button
                      type="button"
                      onClick={() => navigateToMenu('monitoring')}
                      className="glass-active-pill-light w-full rounded-xl py-2.5 font-display text-xs font-semibold text-white transition-transform hover:scale-[1.01] active:scale-[0.98]"
                    >
                      Buka Monitoring Pengajuan
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Sync Button */}
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={loadingData}
              title={loadingData ? 'Menyinkronkan...' : 'Sinkronisasi data Google Sheets'}
              className="glass-action-btn inline-flex h-10 items-center gap-1.5 rounded-xl px-3 font-display text-xs font-semibold text-slate-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin text-blue-600' : 'text-blue-700'}`} />
              <span className="hidden 2xl:inline">{loadingData ? 'Memuat...' : 'Sinkron'}</span>
            </button>

            {/* User Profile Glass Pill + Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setUserMenuOpen((prev) => !prev);
                }}
                aria-expanded={userMenuOpen}
                aria-label="Profil Pengguna"
                className={`glass-action-btn inline-flex h-10 items-center gap-2 rounded-xl pl-1.5 pr-2 text-left ${
                  userMenuOpen ? 'border-blue-400 shadow-[0_0_20px_-4px_rgba(56,189,248,0.5)]' : ''
                }`}
              >
                <span className="glass-brand-mark flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-display text-[11px] font-bold text-white">
                  {userInitials}
                </span>
                <span className="hidden max-w-[110px] truncate font-display text-xs font-semibold text-slate-800 2xl:inline">
                  {user.Nama_Lengkap}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${
                    userMenuOpen ? 'rotate-180 text-blue-700' : ''
                  }`}
                />
              </button>

              {userMenuOpen && (
                <div className="glass-popover-light glass-popover-enter absolute right-0 z-50 mt-2.5 w-64 overflow-hidden rounded-2xl p-2">
                  <div className="rounded-xl border border-blue-100/80 bg-blue-50/55 p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="glass-brand-mark flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-display text-xs font-bold text-white">
                        {userInitials}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-xs font-bold text-slate-900">
                          {user.Nama_Lengkap}
                        </p>
                        <p className="truncate font-mono-tabular text-[10.5px] text-slate-500">
                          {user.User_ID}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                        {user.Role}
                      </span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200/70">
                        Wilayah {user.Wilayah || 'ALL'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFullLogout()}
                    className="mt-2 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-red-200/80 bg-red-50/75 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100/90"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Keluar dari Sistem
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Notification Popover */}
        {notifOpen && (
          <div className="glass-popover-light glass-popover-enter fixed right-3 top-16 z-50 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl lg:hidden">
            <div className="flex items-center justify-between border-b border-blue-100/80 bg-blue-50/45 px-4 py-3">
              <div>
                <p className="font-display text-xs font-bold text-slate-900">
                  Notifikasi Pengajuan ({incomingRequests.length})
                </p>
                <p className="text-[10.5px] text-slate-500">{stageHint}</p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-blue-100/60"
              >
                Tutup
              </button>
            </div>
            <div className="max-h-72 divide-y divide-slate-200/50 overflow-y-auto">
              {incomingRequests.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Tidak ada pengajuan baru pada tahap Anda saat ini.
                </div>
              ) : (
                incomingRequests.slice(0, 6).map((item) => (
                  <button
                    key={item.Pengajuan_ID}
                    type="button"
                    onClick={() => navigateToMenu('monitoring')}
                    className="block w-full px-4 py-3 text-left transition-colors hover:bg-blue-50/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs font-bold text-slate-900">
                        {item.Wilayah} · Rumah {item.Nomor_Rumah}
                      </span>
                      <span className="rounded-full bg-red-100/90 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                        {item.Status}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-700">
                      {item.Jenis_Pengajuan} — {item.Nama_Pengaju} ({item.Jabatan})
                    </p>
                  </button>
                ))
              )}
            </div>
            <div className="border-t border-blue-100/80 bg-white/55 p-2.5">
              <button
                type="button"
                onClick={() => navigateToMenu('monitoring')}
                className="glass-active-pill-light w-full rounded-xl py-2.5 font-display text-xs font-semibold text-white"
              >
                Buka Monitoring Pengajuan
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 mx-auto w-full max-w-[1600px] flex-1 px-4 pb-28 pt-4 lg:px-6 lg:pb-8 lg:pt-3">
        {dataError && (
          <div className="mb-4 rounded-2xl border border-red-200/80 bg-red-50/85 p-4 text-xs font-medium text-red-800 backdrop-blur-md">
            {dataError}
          </div>
        )}

        {!data && loadingData ? (
          <div className="glass-nav-rail-light flex items-center justify-center gap-3 rounded-2xl p-12 text-center text-sm font-medium text-slate-600">
            <RefreshCw className="h-4 w-4 animate-spin text-blue-600" />
            Memuat data dari Google Sheets...
          </div>
        ) : data ? (
          <TabPanelTransition
            transitionKey={activeMenu}
            direction={activeMenu === 'builder-map' ? 'fade' : navDirection}
          >
            {activeMenu === 'dashboard' && (
              <DashboardHome data={data} onNavigate={navigateToMenu} />
            )}

              {activeMenu === 'manajemen-rumah' && (
                <HouseManagementView
                  data={data}
                  canManage={perms.canManageHouses}
                  onImportExcel={async (payload: HouseImportPayload, dryRun: boolean) => {
                    const result = await importHouseExcel(googleToken, payload, dryRun);
                    if (!dryRun && result.success) await refreshData();
                    return result;
                  }}
                  onSaveWilayah={async (p) => {
                    await saveWilayah(googleToken, p);
                    await refreshData();
                  }}
                  onSaveUnit={async (p) => {
                    await saveMasterUnit(googleToken, p);
                    await refreshData();
                  }}
                  onDeactivateUnit={async (unitId) => {
                    await deactivateUnit(googleToken, unitId);
                    await refreshData();
                  }}
                  onSavePenghuni={async (p) => {
                    await savePenghuni(googleToken, p);
                    await refreshData();
                  }}
                  onSaveInventaris={async (p) => {
                    await saveInventaris(googleToken, p);
                    await refreshData();
                  }}
                  onPreviewQr={(unit, qr) => setQrModalTarget({ unit, qr })}
                />
              )}

              {activeMenu === 'builder-map' && (
                <BuilderMap3D
                  wilayahList={data.wilayah}
                  units={data.units}
                  penghuni={data.penghuni}
                  inventaris={data.inventaris}
                  qrCodes={data.qrCodes}
                  mapLayouts={data.mapLayouts}
                  canEdit={perms.canEditBuilderMap}
                  onSaveLayout={async (wilayah, expectedVersion, objects) => {
                    await saveBuilderLayout(googleToken, {
                      wilayah,
                      expectedVersion,
                      objects: objects as MapLayoutObject[],
                    });
                    await refreshData();
                  }}
                  onPreviewQr={(unit, qr) => setQrModalTarget({ unit, qr })}
                />
              )}

              {activeMenu === 'monitoring' && (
                <MonitoringView
              currentRole={staffSession.user.Role}
              onCreatePengajuan={async (payload) => {
                await submitStaffInventoryRequest(payload);
                await refreshData();
              }}
                  data={data}
                  googleToken={googleToken}
                  canUpdateStatus={perms.canUpdateMonitoringStatus}
                  onUpdateStatus={async (p) => {
                    await updateMonitoringStatus(googleToken, {
                      Pengajuan_ID: p.Pengajuan_ID,
                      Status_Baru: p.Status_Baru as StatusPengajuan,
                      Catatan: p.Catatan,
                    });
                    await refreshData();
                  }}
                />
              )}

              {activeMenu === 'laporan' && (
                <ReportsExportView data={data} googleToken={googleToken} />
              )}

              {activeMenu === 'pengaturan' && (
                <SettingsView
              currentUserId={staffSession.user.User_ID}
              onDeleteUser={async (uid) => {
                await deleteStaffUser(uid);
                await refreshData();
              }}
                  data={data}
                  canManageUsers={perms.canManageUsers}
                  canManageApi={perms.canManageApiSettings}
                  onSaveUser={async (p) => {
                    await saveStaffUser(googleToken, p);
                    await refreshData();
                  }}
                  onSaveConfig={async (p) => {
                    await saveSystemConfig(googleToken, p);
                    await refreshData();
                  }}
                  onReconnectWorkspace={handleGoogleConnect}
                />
              )}
            </TabPanelTransition>
          ) : !loadingData ? (
            <div className="rounded-2xl border border-amber-200/90 bg-amber-50/85 p-5 text-sm text-amber-900 backdrop-blur-md">
              <p className="font-semibold">Data belum dapat dimuat</p>
              <p className="mt-1 text-xs leading-relaxed">{dataError || 'Periksa koneksi Google Sheets, lalu coba sinkronisasi kembali.'}</p>
              <button
                type="button"
                onClick={() => void refreshData()}
                disabled={loadingData}
                className="mt-3 inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white disabled:opacity-60"
              >
                Coba Sinkronisasi Lagi
              </button>
            </div>
          ) : null}
      </main>

      {/* Mobile Floating Glass Bottom Navigation Dock */}
      <MobileGlassBottomNav
        primaryItems={primaryMobileTabs}
        extraItems={extraMobileTabs}
        value={activeMenu}
        onChange={navigateToMenu}
        moreOpen={mobileMoreOpen}
        onToggleMore={setMobileMoreOpen}
      />

      {/* QR Preview & Print Modal */}
      {qrModalTarget && (
        <QrPreviewModal
          unit={qrModalTarget.unit}
          qr={qrModalTarget.qr}
          canRegenerate={perms.canManageHouses}
          onRegenerate={async () => {
            const newQr = (await regenerateUnitQr(
              googleToken,
              qrModalTarget.unit.Master_Unit_ID,
            )) as QRCodeRecord;
            await refreshData();
            setQrModalTarget((prev) => (prev ? { ...prev, qr: newQr } : null));
          }}
          onClose={() => setQrModalTarget(null)}
        />
      )}
    </div>
  );
}
