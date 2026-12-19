import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPlus,
  DoorOpen,
  Home,
  Loader2,
  Package,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchQrHouseDetails,
  resolveQrHouse,
  submitQrAccessForm,
  submitQrInventoryRequest,
} from '../lib/api';
import { getCategoryColorInfo } from '../lib/qr';
import type {
  JenisPengajuan,
  KategoriMess,
  KondisiBarang,
  PublicHouseContext,
} from '../types/housing';
import { LiveCameraCapture } from './LiveCameraCapture';

interface PublicQrPortalProps {
  qrId: string;
  token: string;
  onExitToHome: () => void;
}

export function PublicQrPortal({
  qrId,
  token,
  onExitToHome,
}: PublicQrPortalProps) {
  const [stage, setStage] = useState<'loading' | 'error' | 'access-form' | 'house-view'>(
    'loading',
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [loadingMessage, setLoadingMessage] = useState('Memeriksa QR rumah...');
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [resolvedUnit, setResolvedUnit] = useState<{
    qrId: string;
    masterUnitId: string;
    wilayah: string;
    nomorRumah: string;
    namaUnit: string;
    kategoriMess: string;
    jumlahKamar: number;
    statusUnit: string;
  } | null>(null);

  // Access form state
  const [nama, setNama] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [confirmedHouse, setConfirmedHouse] = useState(false);
  const [selfieData, setSelfieData] = useState<{
    dataUrl: string;
    clientCaptureTime: string;
  } | null>(null);
  const [submittingAccess, setSubmittingAccess] = useState(false);
  const [accessProgress, setAccessProgress] = useState('');

  // Authenticated house-scoped session state
  const [qrSessionToken, setQrSessionToken] = useState('');
  const [houseContext, setHouseContext] = useState<
    (PublicHouseContext & { visitor: { nama: string; jabatan: string } }) | null
  >(null);

  // Submission modal state
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [selectedInventoryId, setSelectedInventoryId] = useState('');
  const [namaBarang, setNamaBarang] = useState('');
  const [lokasiKamar, setLokasiKamar] = useState('');
  const [jumlahBarang, setJumlahBarang] = useState(1);
  const [tanggalMasukBarang, setTanggalMasukBarang] = useState('');
  const [kondisiBarang, setKondisiBarang] = useState<KondisiBarang>('Rusak');
  const [jenisPengajuan, setJenisPengajuan] = useState<JenisPengajuan>(
    'Perbaikan Barang Rusak',
  );
  const [keteranganKerusakan, setKeteranganKerusakan] = useState('');
  const [alasanPengajuan, setAlasanPengajuan] = useState('');
  const [docPhoto, setDocPhoto] = useState<{
    dataUrl: string;
    clientCaptureTime: string;
  } | null>(null);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [submissionSuccess, setSubmissionSuccess] = useState<{
    requestId: string;
    serverReceivedAt: string;
  } | null>(null);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let active = true;
    setStage('loading');
    setErrorMsg('');
    setLoadingMessage('Memeriksa QR rumah...');

    const slowNotice = window.setTimeout(() => {
      if (active) setLoadingMessage('Server sedang memeriksa QR dan data rumah. Mohon tunggu...');
    }, 4_000);

    resolveQrHouse(qrId, token)
      .then((res) => {
        if (!active) return;
        setResolvedUnit(res);
        setStage('access-form');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'QR Code tidak dapat divalidasi.');
        setStage('error');
      })
      .finally(() => window.clearTimeout(slowNotice));

    return () => {
      active = false;
      window.clearTimeout(slowNotice);
    };
  }, [qrId, token, validationAttempt]);

  const handleAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!resolvedUnit) return;
    if (!nama.trim() || !jabatan.trim()) {
      setFormError('Nama Lengkap dan Jabatan wajib diisi.');
      return;
    }
    if (!confirmedHouse) {
      setFormError(`Centang konfirmasi bahwa Anda berada di Rumah ${resolvedUnit.nomorRumah}.`);
      return;
    }
    if (!selfieData?.dataUrl) {
      setFormError('Selfie melalui kamera langsung wajib diambil terlebih dahulu.');
      return;
    }

    setSubmittingAccess(true);
    setAccessProgress('Menyimpan verifikasi pengunjung dan foto selfie...');
    try {
      const accessRes = await submitQrAccessForm({
        qrId: resolvedUnit.qrId,
        token,
        masterUnitId: resolvedUnit.masterUnitId,
        nomorRumah: resolvedUnit.nomorRumah,
        nama: nama.trim(),
        jabatan: jabatan.trim(),
        clientCaptureTime: selfieData.clientCaptureTime,
        selfieDataUrl: selfieData.dataUrl,
      });
      setQrSessionToken(accessRes.qrSessionToken);
      setAccessProgress('Mengambil informasi rumah dan inventaris...');
      const details = await fetchQrHouseDetails(accessRes.qrSessionToken);
      setHouseContext(details);
      setStage('house-view');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal memverifikasi akses QR.');
    } finally {
      setSubmittingAccess(false);
      setAccessProgress('');
    }
  };

  const handleInventorySelect = (invId: string) => {
    setSelectedInventoryId(invId);
    const item = houseContext?.inventaris.find((i) => i.Inventory_ID === invId);
    if (item) {
      setNamaBarang(item.Nama_Barang);
      setLokasiKamar(item.Lokasi_Kamar);
      setTanggalMasukBarang(item.Tanggal_Masuk_Barang);
      setKondisiBarang(item.Kondisi_Barang === 'Baik' ? 'Perlu Perbaikan' : item.Kondisi_Barang);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!houseContext) return;
    if (!namaBarang.trim() || !keteranganKerusakan.trim() || !alasanPengajuan.trim()) {
      setFormError('Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi.');
      return;
    }
    if (!docPhoto?.dataUrl) {
      setFormError('Foto kondisi barang melalui kamera langsung wajib diambil.');
      return;
    }

    setSubmittingRequest(true);
    try {
      const res = await submitQrInventoryRequest(qrSessionToken, {
        masterUnitId: houseContext.unit.Master_Unit_ID,
        nomorRumah: houseContext.unit.Nomor_Rumah,
        inventoryId: selectedInventoryId,
        namaBarang: namaBarang.trim(),
        lokasiKamar: lokasiKamar.trim() || 'Kamar 1',
        jumlahBarang,
        tanggalMasukBarang,
        kondisiBarang,
        jenisPengajuan,
        keteranganKerusakan: keteranganKerusakan.trim(),
        alasanPengajuan: alasanPengajuan.trim(),
        clientCaptureTime: docPhoto.clientCaptureTime,
        photoDataUrl: docPhoto.dataUrl,
      });
      setSubmissionSuccess({
        requestId: res.requestId,
        serverReceivedAt: res.serverReceivedAt,
      });
      setShowRequestForm(false);
      setDocPhoto(null);
      setKeteranganKerusakan('');
      setAlasanPengajuan('');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengirim pengajuan.');
    } finally {
      setSubmittingRequest(false);
    }
  };

  if (stage === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Loader2 className="mx-auto mb-4 h-9 w-9 animate-spin text-blue-700" />
          <h1 className="text-base font-bold text-slate-900">Memvalidasi QR Rumah</h1>
          <p className="mt-2 text-sm text-slate-600">{loadingMessage}</p>
          <p className="mt-3 text-[11px] text-slate-400">Management Mess Housing</p>
        </div>
      </div>
    );
  }

  if (stage === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6">
          <div className="mb-3 flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-base font-bold">Akses QR Ditolak</h1>
          </div>
          <p className="mb-5 text-sm text-slate-600">{errorMsg}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setValidationAttempt((value) => value + 1)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white"
            >
              <Loader2 className="h-4 w-4" />
              Coba Validasi Lagi
            </button>
            <button
              type="button"
              onClick={onExitToHome}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Kembali
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'access-form' && resolvedUnit) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-6">
        <div className="mx-auto max-w-lg">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">Management Mess Housing</span>
            <button
              type="button"
              onClick={onExitToHome}
              className="min-h-[40px] text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Keluar
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 border-b border-slate-200 pb-4">
              <p className="text-xs font-medium text-blue-700">
                Verifikasi Akses QR Terkunci
              </p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">
                Nomor Rumah: {resolvedUnit.nomorRumah}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Wilayah {resolvedUnit.wilayah} · {resolvedUnit.kategoriMess} ·{' '}
                {resolvedUnit.jumlahKamar} Kamar
              </p>
            </div>

            {formError && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <form onSubmit={handleAccessSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="qr-nama"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Nama Lengkap
                </label>
                <input
                  id="qr-nama"
                  type="text"
                  required
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Masukkan nama lengkap Anda"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="qr-jabatan"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Jabatan
                </label>
                <input
                  id="qr-jabatan"
                  type="text"
                  required
                  value={jabatan}
                  onChange={(e) => setJabatan(e.target.value)}
                  placeholder="Contoh: Teknisi / Penghuni / Pengawas"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="qr-house-locked"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Nomor Rumah (Otomatis dari QR)
                </label>
                <input
                  id="qr-house-locked"
                  type="text"
                  readOnly
                  value={resolvedUnit.nomorRumah}
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 font-mono-tabular text-sm font-semibold text-slate-700"
                />
                <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={confirmedHouse}
                    onChange={(e) => setConfirmedHouse(e.target.checked)}
                    className="h-5 w-5 rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    Saya mengonfirmasi berada di unit <strong>Rumah {resolvedUnit.nomorRumah}</strong> (Wilayah {resolvedUnit.wilayah}).
                  </span>
                </label>
              </div>

              <LiveCameraCapture
                mode="selfie"
                label="Selfie Wajib Kamera Langsung"
                capturedDataUrl={selfieData?.dataUrl}
                onCaptureConfirmed={(res) => setSelfieData(res)}
              />

              <button
                type="submit"
                disabled={submittingAccess}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {submittingAccess ? 'Memverifikasi Akses...' : `Masuk ke Rumah ${resolvedUnit.nomorRumah}`}
              </button>
              {submittingAccess && accessProgress && (
                <p role="status" aria-live="polite" className="text-center text-xs text-slate-500">
                  {accessProgress}
                </p>
              )}
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'house-view' && houseContext) {
    const { unit, rooms, inventaris, hasInteriorLayout } = houseContext;
    const catInfo = getCategoryColorInfo(unit.Kategori_Mess as KategoriMess);

    return (
      <div className="min-h-screen bg-slate-50 pb-24">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-slate-900">
                Management Mess Housing — Rumah {unit.Nomor_Rumah}
              </h1>
              <p className="text-xs text-slate-500">
                Wilayah {unit.Wilayah} · {unit.Kategori_Mess} · {unit.Jumlah_Kamar} Kamar
              </p>
            </div>
            <button
              type="button"
              onClick={onExitToHome}
              className="min-h-[44px] shrink-0 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Tutup
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-3xl space-y-5 px-4 py-5">
          {submissionSuccess && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                <span>Pengajuan Berhasil Dikirim</span>
              </div>
              <p className="mt-1 text-xs">
                Nomor Pengajuan:{' '}
                <strong className="font-mono-tabular">{submissionSuccess.requestId}</strong> · Diterima server{' '}
                {new Date(submissionSuccess.serverReceivedAt).toLocaleString('id-ID')}
              </p>
            </div>
          )}

          {/* House Header Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className={`text-xs font-semibold ${catInfo.textClass}`}>
                  {unit.Kategori_Mess}
                </p>
                <h2 className="mt-1 text-2xl font-bold text-slate-900">
                  Rumah {unit.Nomor_Rumah}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {unit.Nama_Unit} · Status: {unit.Status_Unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setShowRequestForm(true);
                }}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <ClipboardPlus className="h-4 w-4" />
                + Pengajuan
              </button>
            </div>
          </section>

          {/* 2D House Room Layout */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Home className="h-4 w-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Denah Ruangan ({rooms.length} Kamar)
                </h3>
              </div>
              {!hasInteriorLayout && (
                <span className="text-xs text-amber-700">
                  Denah interior belum diatur
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {rooms.map((room) => {
                const roomItems = inventaris.filter(
                  (i) => i.Lokasi_Kamar.toLowerCase() === room.Nama_Kamar.toLowerCase(),
                );
                return (
                  <div
                    key={room.Room_ID}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <DoorOpen className="h-4 w-4 text-blue-700" />
                        <span className="text-sm font-semibold text-slate-900">
                          {room.Nama_Kamar}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">
                        Kapasitas {room.Kapasitas} org
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      Inventaris terdaftar: {roomItems.length} item
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* House-only Inventory List */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2">
              <Package className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Inventaris Rumah {unit.Nomor_Rumah}
              </h3>
            </div>

            {inventaris.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Belum ada barang inventaris yang tercatat pada rumah ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {inventaris.map((item) => (
                  <div
                    key={item.Inventory_ID}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {item.Nama_Barang}{' '}
                        <span className="font-mono-tabular text-xs font-normal text-slate-500">
                          ({item.Jumlah} unit)
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {item.Lokasi_Kamar} · Masuk {item.Tanggal_Masuk_Barang || '-'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        item.Kondisi_Barang === 'Baik'
                          ? 'text-emerald-700'
                          : item.Kondisi_Barang === 'Perlu Perbaikan'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {item.Kondisi_Barang}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>

        {/* Bottom Sticky CTA for mobile ergonomics (<=15% viewport height) */}
        <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200 bg-white px-4 py-2.5 sm:hidden pb-safe">
          <button
            type="button"
            onClick={() => {
              setFormError('');
              setShowRequestForm(true);
            }}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white"
          >
            <ClipboardPlus className="h-4 w-4" />
            + Pengajuan Inventaris
          </button>
        </div>

        {/* Inventory Damage / Replacement Submission Modal */}
        {showRequestForm && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Formulir Pengajuan Inventaris"
          >
            <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Formulir Pengajuan Inventaris
                  </h3>
                  <p className="text-xs text-slate-500">
                    Rumah {unit.Nomor_Rumah} · Wilayah {unit.Wilayah}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRequestForm(false)}
                  aria-label="Tutup formulir pengajuan"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {formError && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <form onSubmit={handleRequestSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nomor Rumah
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={unit.Nomor_Rumah}
                      className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 font-mono-tabular text-sm font-semibold text-slate-700"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nama Pengaju
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={`${houseContext.visitor.nama} (${houseContext.visitor.jabatan})`}
                      className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-100 px-3 text-sm text-slate-700"
                    />
                  </div>
                </div>

                {inventaris.length > 0 && (
                  <div>
                    <label
                      htmlFor="req-inv-select"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Pilih Barang dari Inventaris Rumah {unit.Nomor_Rumah}
                    </label>
                    <select
                      id="req-inv-select"
                      value={selectedInventoryId}
                      onChange={(e) => handleInventorySelect(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="">-- Pilih barang atau ketik manual --</option>
                      {inventaris.map((inv) => (
                        <option key={inv.Inventory_ID} value={inv.Inventory_ID}>
                          {inv.Nama_Barang} ({inv.Lokasi_Kamar} · {inv.Kondisi_Barang})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="req-nama-barang"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Nama Barang
                    </label>
                    <input
                      id="req-nama-barang"
                      type="text"
                      required
                      value={namaBarang}
                      onChange={(e) => setNamaBarang(e.target.value)}
                      placeholder="Contoh: AC Split / Kasur"
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="req-lokasi-kamar"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Lokasi / Nomor Kamar
                    </label>
                    <select
                      id="req-lokasi-kamar"
                      value={lokasiKamar}
                      onChange={(e) => setLokasiKamar(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="">Pilih Lokasi Kamar</option>
                      {rooms.map((r) => (
                        <option key={r.Room_ID} value={r.Nama_Kamar}>
                          {r.Nama_Kamar}
                        </option>
                      ))}
                      <option value="Ruang Bersama">Ruang Bersama</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="req-jumlah"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Jumlah
                    </label>
                    <input
                      id="req-jumlah"
                      type="number"
                      min={1}
                      value={jumlahBarang}
                      onChange={(e) => setJumlahBarang(Math.max(1, Number(e.target.value)))}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono-tabular text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="req-kondisi"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Kondisi Barang
                    </label>
                    <select
                      id="req-kondisi"
                      value={kondisiBarang}
                      onChange={(e) => setKondisiBarang(e.target.value as KondisiBarang)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="Perlu Perbaikan">Perlu Perbaikan</option>
                      <option value="Rusak">Rusak</option>
                      <option value="Tidak Tersedia">Tidak Tersedia</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="req-jenis"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Jenis Pengajuan
                    </label>
                    <select
                      id="req-jenis"
                      value={jenisPengajuan}
                      onChange={(e) => setJenisPengajuan(e.target.value as JenisPengajuan)}
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="Perbaikan Barang Rusak">Perbaikan Barang Rusak</option>
                      <option value="Penggantian Inventaris">Penggantian Inventaris</option>
                      <option value="Penambahan Inventaris">Penambahan Inventaris</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="req-keterangan"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Keterangan Kerusakan
                  </label>
                  <textarea
                    id="req-keterangan"
                    rows={2}
                    required
                    value={keteranganKerusakan}
                    onChange={(e) => setKeteranganKerusakan(e.target.value)}
                    placeholder="Jelaskan kerusakan atau kondisi barang secara jelas"
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="req-alasan"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Alasan Pengajuan
                  </label>
                  <textarea
                    id="req-alasan"
                    rows={2}
                    required
                    value={alasanPengajuan}
                    onChange={(e) => setAlasanPengajuan(e.target.value)}
                    placeholder="Contoh: Mengganggu kenyamanan penghuni kamar"
                    className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                  />
                </div>

                <LiveCameraCapture
                  mode="documentation"
                  label="Foto Kondisi Barang (Kamera Langsung + Time Mark)"
                  enableTimeMark
                  nomorRumah={unit.Nomor_Rumah}
                  namaBarang={namaBarang || 'Inventaris'}
                  jenisDokumentasi={jenisPengajuan}
                  capturedDataUrl={docPhoto?.dataUrl}
                  onCaptureConfirmed={(res) => setDocPhoto(res)}
                />

                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="min-h-[48px] w-full rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {submittingRequest ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
