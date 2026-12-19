import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode,
  KeyRound,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { DOCS_FILES, KODE_GS_CONTENT } from '../data/gasDeliverables';
import type { HousingDatabaseState, StaffUser, UserRole } from '../types/housing';

interface SettingsViewProps {
  data: HousingDatabaseState;
  currentUserId?: string;
  canManageUsers: boolean;
  canManageApi: boolean;
  onSaveUser: (payload: Partial<StaffUser> & { Password?: string }) => Promise<void>;
  onDeleteUser?: (userId: string) => Promise<void>;
  onSaveConfig: (payload: { Config_Key: string; Config_Value: string }) => Promise<void>;
  onReconnectWorkspace?: () => Promise<void>;
}

export function SettingsView({
  data,
  currentUserId,
  canManageUsers,
  canManageApi,
  onSaveUser,
  onDeleteUser,
  onSaveConfig,
  onReconnectWorkspace,
}: SettingsViewProps) {
  // Only authorized administrators can see API and deployment tools.
  // HROps may open the settings route, but should not receive the GAS package panel.
  const [activeTab, setActiveTab] = useState<'users' | 'api' | 'deployment' | 'none'>(() =>
    canManageUsers ? 'users' : canManageApi ? 'api' : 'none',
  );

  useEffect(() => {
    if (activeTab === 'users' && !canManageUsers) {
      setActiveTab(canManageApi ? 'api' : 'none');
      return;
    }
    if ((activeTab === 'api' || activeTab === 'deployment') && !canManageApi) {
      setActiveTab(canManageUsers ? 'users' : 'none');
      return;
    }
    if (activeTab === 'none') {
      if (canManageUsers) setActiveTab('users');
      else if (canManageApi) setActiveTab('api');
    }
  }, [activeTab, canManageApi, canManageUsers]);

  // User form
  const [userId, setUserId] = useState('');
  const [nama, setNama] = useState('');
  const [role, setRole] = useState<UserRole>('KTU');
  const [wilayah, setWilayah] = useState('ALL');
  const [statusAktif, setStatusAktif] = useState<'Aktif' | 'Nonaktif'>('Aktif');
  const [password, setPassword] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Tampilkan password & Reset Password per akun
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string>('');
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);

  // API / GAS WebApp config
  const existingGasUrl =
    data.appConfig.find((c) => c.Config_Key === 'GAS_WEBAPP_URL')?.Config_Value || '';
  const [gasUrl, setGasUrl] = useState(existingGasUrl);

  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedUserId = userId.trim();
    const normalizedNama = nama.trim();
    const existingUser = data.users.some(
      (u) => String(u.User_ID || '').trim().toLowerCase() === normalizedUserId.toLowerCase(),
    );

    if (!normalizedUserId || !normalizedNama) {
      setErrorMsg('User ID dan Nama Lengkap wajib diisi.');
      setNotice('');
      return;
    }
    if (password.length > 0 && password.length < 8) {
      setErrorMsg('Password minimal 8 karakter.');
      setNotice('');
      return;
    }
    if (!existingUser && password.length < 8) {
      setErrorMsg('Password wajib diisi minimal 8 karakter untuk akun baru.');
      setNotice('');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setNotice('');
    try {
      await onSaveUser({
        User_ID: normalizedUserId,
        Nama_Lengkap: normalizedNama,
        Role: role,
        Wilayah: wilayah,
        Status_Aktif: statusAktif,
        Password: password || undefined,
      });
      setNotice(`Pengguna ${normalizedUserId} berhasil disimpan.`);
      setUserId('');
      setNama('');
      setPassword('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengguna.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUserStatus = async (u: StaffUser) => {
    setBusy(true);
    setErrorMsg('');
    try {
      await onSaveUser({
        ...u,
        Status_Aktif: u.Status_Aktif === 'Aktif' ? 'Nonaktif' : 'Aktif',
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status akun.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetNewPass.length < 8) {
      setErrorMsg('Password baru minimal 8 karakter.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setNotice('');
    try {
      await onSaveUser({
        ...resetTarget,
        Password: resetNewPass,
      });
      setNotice(`Password untuk akun ${resetTarget.User_ID} berhasil di-reset.`);
      setVisiblePasswords((prev) => ({ ...prev, [resetTarget.User_ID]: true }));
      setResetTarget(null);
      setResetNewPass('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset password.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (u: StaffUser) => {
    if (!onDeleteUser) return;

    const targetUserId = String(u.User_ID || '').trim();
    if (!targetUserId) {
      setErrorMsg('Akun ini tidak memiliki User_ID. Sinkronkan data dan pilih akun yang valid.');
      setNotice('');
      return;
    }

    const confirmed = window.confirm(
      `Hapus akun "${u.Nama_Lengkap}" (${targetUserId}) secara permanen? Tindakan ini tidak dapat dibatalkan.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setErrorMsg('');
    setNotice('');
    try {
      await onDeleteUser(targetUserId);
      setNotice(`Akun ${targetUserId} berhasil dihapus.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCredentials = (uid: string, pwd: string) => {
    const text = `User ID: ${uid}\nPassword: ${pwd}`;
    void navigator.clipboard?.writeText(text);
    setCopiedId(uid);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const handleSaveApiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setNotice('');
    try {
      await onSaveConfig({
        Config_Key: 'GAS_WEBAPP_URL',
        Config_Value: gasUrl.trim(),
      });
      setNotice('Konfigurasi API Apps Script disimpan ke Google Sheets.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadAppsScriptBundle = async () => {
    const zip = new JSZip();
    const root = zip.folder('Management-Mess-Housing')!;
    root.file('Kode.gs.txt', KODE_GS_CONTENT);
    for (const [relPath, content] of Object.entries(DOCS_FILES)) {
      root.file(relPath, content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Management-Mess-Housing-KodeGS-Dokumentasi.zip';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const visibleUsers = data.users.filter(
    (u) => String(u.User_ID || '').trim().length > 0,
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Pengaturan Sistem</h2>
        <p className="text-xs text-slate-500">
          Manajemen akun pengguna, kredensial login, hak akses role, dan pembagian wilayah kerja
        </p>
      </div>

      {(canManageUsers || canManageApi) && (
      <div className="flex flex-wrap overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1">
        {canManageUsers && (
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
              activeTab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Users className="h-4 w-4" />
            Pengguna & Role
          </button>
        )}
        {canManageApi && (
          <button
            type="button"
            onClick={() => setActiveTab('api')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
              activeTab === 'api' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <KeyRound className="h-4 w-4" />
            Pengaturan API
          </button>
        )}
        {canManageApi && (
          <button
            type="button"
            onClick={() => setActiveTab('deployment')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
              activeTab === 'deployment' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <FileCode className="h-4 w-4" />
            Kode.gs & Dokumentasi
          </button>
        )}
      </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {activeTab === 'users' && canManageUsers && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={handleUserSubmit}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 self-start"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Plus className="h-4 w-4 text-blue-700" />
              Tambah / Perbarui Pengguna
            </h3>
            <input
              required
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="Username / User ID (contoh: ktu_k10)"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <input
              required
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="Nama Lengkap"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="KTU">KTU</option>
              <option value="PA">PA</option>
              <option value="HROps">HROps</option>
              <option value="Admin">Admin</option>
            </select>
            <input
              value={wilayah}
              onChange={(e) => setWilayah(e.target.value.toUpperCase())}
              placeholder="Wilayah (ALL atau K10,K13)"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
            <select
              value={statusAktif}
              onChange={(e) => setStatusAktif(e.target.value as 'Aktif' | 'Nonaktif')}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="Aktif">Aktif</option>
              <option value="Nonaktif">Nonaktif</option>
            </select>
            <div className="relative">
              <input
                type={showFormPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min. 8 karakter untuk akun baru)"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 pl-3 pr-10 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowFormPassword((prev) => !prev)}
                aria-label="Tampilkan atau sembunyikan password"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-800"
              >
                {showFormPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-lg bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {busy ? 'Menyimpan...' : 'Simpan Pengguna'}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
              <Shield className="h-4 w-4 text-slate-700" />
              Daftar Akun Terdaftar ({visibleUsers.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {visibleUsers.map((u) => {
                const plainPass = (u as StaffUser & { Password_Plain?: string }).Password_Plain || '';
                const isRevealed = Boolean(visiblePasswords[u.User_ID]);
                const isCurrentUser =
                  currentUserId && u.User_ID.toLowerCase() === currentUserId.toLowerCase();

                return (
                  <div
                    key={u.User_ID}
                    className="flex flex-col justify-between gap-3 py-3.5 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-slate-900">
                        {u.Nama_Lengkap}{' '}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-tabular font-semibold text-slate-700">
                          Username: {u.User_ID}
                        </span>
                      </p>
                      <p className="text-slate-500">
                        Role: <strong>{u.Role}</strong> · Wilayah: <strong>{u.Wilayah || 'ALL'}</strong>
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-slate-500">Password:</span>
                        <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-tabular text-slate-800">
                          {plainPass
                            ? isRevealed
                              ? plainPass
                              : '••••••••'
                            : 'Belum tercatat (klik Reset)'}
                        </span>
                        {plainPass && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setVisiblePasswords((prev) => ({
                                  ...prev,
                                  [u.User_ID]: !prev[u.User_ID],
                                }))
                              }
                              title={isRevealed ? 'Sembunyikan Password' : 'Lihat Password'}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {isRevealed ? (
                                <>
                                  <EyeOff className="h-3 w-3" /> Sembunyikan
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3 w-3" /> Lihat
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyCredentials(u.User_ID, plainPass)}
                              title="Salin Username & Password"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {copiedId === u.User_ID ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" /> Tersalin
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" /> Salin
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleUserStatus(u)}
                        className={`min-h-[36px] rounded-lg border px-3 font-semibold ${
                          u.Status_Aktif === 'Aktif'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-red-200 bg-red-50 text-red-700'
                        }`}
                      >
                        {u.Status_Aktif}
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setErrorMsg('');
                          setResetTarget(u);
                          setResetNewPass('');
                          setShowResetPass(false);
                        }}
                        title="Reset Password Akun"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset Password
                      </button>

                      {onDeleteUser && (
                        <button
                          type="button"
                          disabled={busy || Boolean(isCurrentUser)}
                          onClick={() => void handleDeleteAccount(u)}
                          title={
                            isCurrentUser
                              ? 'Akun yang sedang aktif login tidak dapat dihapus'
                              : 'Hapus Akun Pengguna'
                          }
                          aria-label={`Hapus akun ${u.User_ID}`}
                          className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Reset Password — {resetTarget.Nama_Lengkap} ({resetTarget.User_ID})
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmResetPassword} className="space-y-3">
              <p className="text-xs text-slate-600">
                Masukkan password baru untuk akun <strong>{resetTarget.User_ID}</strong> (minimal 8 karakter).
              </p>
              <div className="relative">
                <input
                  type={showResetPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={resetNewPass}
                  onChange={(e) => setResetNewPass(e.target.value)}
                  placeholder="Password baru (min. 8 karakter)"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 pl-3 pr-10 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPass((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-800"
                >
                  {showResetPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'api' && canManageApi && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Settings className="h-4 w-4 text-slate-700" />
            Integrasi Google Sheets, Drive & Apps Script
          </h3>
          <div className="mb-4 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 text-xs sm:grid-cols-2">
            <div>
              <span className="text-slate-500">Google Spreadsheet ID:</span>
              <p className="mt-0.5 break-all font-mono-tabular font-semibold text-slate-900">
                {data.spreadsheetId}
              </p>
            </div>
            <div>
              <span className="text-slate-500">Folder Drive Dokumentasi ID:</span>
              <p className="mt-0.5 break-all font-mono-tabular font-semibold text-slate-900">
                {data.rootFolderId}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveApiConfig} className="space-y-3">
            <div>
              <label htmlFor="gas-url" className="mb-1 block text-xs font-semibold text-slate-700">
                URL Web App Google Apps Script (Opsional untuk bridge Apps Script)
              </label>
              <input
                id="gas-url"
                type="url"
                value={gasUrl}
                onChange={(e) => setGasUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Simpan Pengaturan API
              </button>
              {onReconnectWorkspace && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onReconnectWorkspace()}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Perbarui Koneksi Google Sheets & Drive
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {!canManageUsers && !canManageApi && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-start gap-3">
            <Shield className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Tidak ada pengaturan yang tersedia</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Akun Anda dapat menggunakan menu aplikasi sesuai hak akses, tetapi tidak memiliki izin
                untuk mengelola akun, konfigurasi API, atau paket Google Apps Script.
              </p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'deployment' && canManageApi && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Paket Google Apps Script (Kode.gs.txt) & Dokumentasi Lengkap
              </h3>
              <p className="text-xs text-slate-500">
                Berisi Kode.gs.txt, Panduan Instalasi, Deployment, Struktur Database, QR & Kamera, Monitoring, dan Laporan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadAppsScriptBundle()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              Unduh Paket ZIP (Kode.gs + Docs)
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Object.entries(DOCS_FILES).map(([fileName, content]) => (
              <details key={fileName} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <summary className="cursor-pointer font-mono-tabular text-xs font-semibold text-slate-800">
                  {fileName}
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-[11px] text-slate-600">
                  {content}
                </pre>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
