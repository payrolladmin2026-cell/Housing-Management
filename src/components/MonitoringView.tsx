import { useEffect, useMemo, useState } from 'react';
import { ClipboardPlus, Eye, Image as ImageIcon, Search, X, ZoomIn, ZoomOut } from 'lucide-react';
import { LiveCameraCapture } from './LiveCameraCapture';
import { fetchAuthorizedPhotoBlobUrl } from '../lib/api';
import { filterRequestsByCriteria } from '../lib/reports';
import type {
  HousingDatabaseState,
  JenisPengajuan,
  KondisiBarang,
  LampiranRecord,
  PengajuanRecord,
  StatusPengajuan,
} from '../types/housing';

interface MonitoringViewProps {
  data: HousingDatabaseState;
  googleToken: string | null;
  currentRole?: 'KTU' | 'PA' | 'HROps' | 'Admin';
  canUpdateStatus: boolean;
  onUpdateStatus: (payload: {
    Pengajuan_ID: string;
    Status_Baru: StatusPengajuan;
    Catatan: string;
  }) => Promise<void>;
  onCreatePengajuan?: (payload: {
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
  }) => Promise<void>;
}

const ALL_STATUSES: StatusPengajuan[] = [
  'Baru',
  'Dalam Pemeriksaan',
  'Disetujui',
  'Ditolak',
  'Dalam Tindak Lanjut',
  'Selesai',
];

export function MonitoringView({
  data,
  googleToken,
  currentRole,
  canUpdateStatus,
  onUpdateStatus,
  onCreatePengajuan,
}: MonitoringViewProps) {
  const [wilayah, setWilayah] = useState('');
  const [nomorRumah, setNomorRumah] = useState('');
  const [jenis, setJenis] = useState<JenisPengajuan | ''>('');
  const [statusFilter, setStatusFilter] = useState<StatusPengajuan | ''>('');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [selectedReq, setSelectedReq] = useState<PengajuanRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<StatusPengajuan>('Dalam Pemeriksaan');
  const [catatan, setCatatan] = useState('');
  const [updating, setUpdating] = useState(false);

  // Secure lightbox photo modal (NO download button on preview!)
  const [lightboxLampiran, setLightboxLampiran] = useState<LampiranRecord | null>(null);
  const [lightboxBlobUrl, setLightboxBlobUrl] = useState<string>('');
  const [lightboxLoading, setLightboxLoading] = useState(false);
  const [lightboxError, setLightboxError] = useState('');
  const [zoomed, setZoomed] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUnitId, setNewUnitId] = useState('');
  const [newInvId, setNewInvId] = useState('');
  const [newNamaBarang, setNewNamaBarang] = useState('');
  const [newLokasiKamar, setNewLokasiKamar] = useState('');
  const [newJumlah, setNewJumlah] = useState(1);
  const [newKondisi, setNewKondisi] = useState<KondisiBarang>('Rusak');
  const [newJenis, setNewJenis] = useState<JenisPengajuan>('Perbaikan Barang Rusak');
  const [newKeterangan, setNewKeterangan] = useState('');
  const [newAlasan, setNewAlasan] = useState('');
  const [newPhoto, setNewPhoto] = useState<{ dataUrl: string; clientCaptureTime: string } | null>(null);
  const [creatingReq, setCreatingReq] = useState(false);
  const [createErr, setCreateErr] = useState('');

  const filteredRequests = useMemo(
    () =>
      filterRequestsByCriteria(data.pengajuan, data.pengajuanDetails, {
        wilayah,
        nomorRumah,
        jenisPengajuan: jenis,
        status: statusFilter,
        search,
        startDate,
        endDate,
      }).sort((a, b) => (b.Server_Received_At || '').localeCompare(a.Server_Received_At || '')),
    [
      data.pengajuan,
      data.pengajuanDetails,
      wilayah,
      nomorRumah,
      jenis,
      statusFilter,
      search,
      startDate,
      endDate,
    ],
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      Total: data.pengajuan.length,
      Baru: 0,
      'Dalam Pemeriksaan': 0,
      Disetujui: 0,
      Ditolak: 0,
      'Dalam Tindak Lanjut': 0,
      Selesai: 0,
    };
    for (const p of data.pengajuan) {
      map[p.Status] = (map[p.Status] || 0) + 1;
    }
    return map;
  }, [data.pengajuan]);

  useEffect(() => {
    let active = true;
    let currentUrl = '';
    if (!lightboxLampiran) {
      setLightboxBlobUrl('');
      return;
    }
    setLightboxLoading(true);
    setLightboxError('');
    setZoomed(false);

    fetchAuthorizedPhotoBlobUrl(googleToken, lightboxLampiran.Drive_File_ID)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setLightboxBlobUrl(url);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLightboxError(err instanceof Error ? err.message : 'Gagal memuat foto.');
      })
      .finally(() => {
        if (active) setLightboxLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [lightboxLampiran, googleToken]);

  const selectedDetails = selectedReq
    ? data.pengajuanDetails.filter((d) => d.Pengajuan_ID === selectedReq.Pengajuan_ID)
    : [];
  const selectedPhotos = selectedReq
    ? data.lampiran.filter((l) => l.Pengajuan_ID === selectedReq.Pengajuan_ID)
    : [];
  const selectedHistory = selectedReq
    ? data.monitoringHistory.filter((h) => h.Pengajuan_ID === selectedReq.Pengajuan_ID)
    : [];

  const allowedStatusOptions: StatusPengajuan[] =
    currentRole === 'KTU'
      ? ['Dalam Pemeriksaan', 'Ditolak']
      : currentRole === 'PA'
        ? ['Dalam Tindak Lanjut', 'Ditolak']
        : currentRole === 'HROps'
          ? ['Disetujui', 'Selesai', 'Ditolak']
          : ALL_STATUSES;

  const handleStatusSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReq) return;
    setUpdating(true);
    try {
      await onUpdateStatus({
        Pengajuan_ID: selectedReq.Pengajuan_ID,
        Status_Baru: nextStatus,
        Catatan: catatan,
      });
      setSelectedReq((prev) => (prev ? { ...prev, Status: nextStatus, Catatan_Pemeriksaan: catatan } : null));
      setCatatan('');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Monitoring Pengajuan</h2>
        <p className="text-xs text-slate-500">
          Pemantauan pengajuan kerusakan & penggantian inventaris oleh PA, HROps, dan Admin
        </p>
      </div>

      {/* Interactive Glass Status Filter Tabs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7" role="group" aria-label="Filter status pengajuan">
        {(
          [
            { label: 'Total', value: counts.Total, status: '' as StatusPengajuan | '', dot: 'bg-slate-400' },
            { label: 'Baru', value: counts.Baru, status: 'Baru' as StatusPengajuan, dot: 'bg-sky-500' },
            { label: 'Diperiksa', value: counts['Dalam Pemeriksaan'], status: 'Dalam Pemeriksaan' as StatusPengajuan, dot: 'bg-amber-500' },
            { label: 'Disetujui', value: counts.Disetujui, status: 'Disetujui' as StatusPengajuan, dot: 'bg-emerald-500' },
            { label: 'Ditolak', value: counts.Ditolak, status: 'Ditolak' as StatusPengajuan, dot: 'bg-rose-500' },
            { label: 'Tindak Lanjut', value: counts['Dalam Tindak Lanjut'], status: 'Dalam Tindak Lanjut' as StatusPengajuan, dot: 'bg-violet-500' },
            { label: 'Selesai', value: counts.Selesai, status: 'Selesai' as StatusPengajuan, dot: 'bg-teal-500' },
          ]
        ).map((c) => {
          const active = statusFilter === c.status;
          return (
            <button
              key={c.label}
              type="button"
              aria-pressed={active}
              onClick={() => setStatusFilter(c.status)}
              className={`group relative cursor-pointer overflow-hidden rounded-2xl p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 active:scale-[0.98] ${
                active ? 'glass-status-tab-active text-white' : 'glass-status-tab text-slate-900'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="glass-beam pointer-events-none absolute inset-x-4 bottom-0 h-[1.5px] rounded-full"
                />
              )}
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`truncate text-[11px] font-semibold ${
                    active ? 'text-sky-100' : 'text-slate-500 group-hover:text-blue-700'
                  }`}
                >
                  {c.label}
                </p>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full transition-transform duration-200 ${
                    active
                      ? 'scale-110 bg-sky-200 shadow-[0_0_8px_rgba(186,230,253,0.95)]'
                      : c.dot
                  }`}
                />
              </div>
              <p
                className={`mt-1.5 font-mono-tabular text-2xl font-bold ${
                  active ? 'text-white [text-shadow:0_1px_10px_rgba(125,211,252,0.5)]' : 'text-slate-900'
                }`}
              >
                {c.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor pengajuan, barang, pengaju..."
            className="min-h-[42px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
          />
        </div>
        <select
          value={wilayah}
          onChange={(e) => setWilayah(e.target.value)}
          className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        >
          <option value="">Semua Wilayah</option>
          {data.wilayah.map((w) => (
            <option key={w.Wilayah_ID} value={w.Kode_Wilayah}>
              {w.Kode_Wilayah}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={nomorRumah}
          onChange={(e) => setNomorRumah(e.target.value)}
          placeholder="No. Rumah (D1)"
          className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusPengajuan | '')}
          className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        >
          <option value="">Semua Status</option>
          {allowedStatusOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={jenis}
          onChange={(e) => setJenis(e.target.value as JenisPengajuan | '')}
          className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        >
          <option value="">Semua Jenis</option>
          <option value="Perbaikan Barang Rusak">Perbaikan Barang Rusak</option>
          <option value="Penggantian Inventaris">Penggantian Inventaris</option>
          <option value="Penambahan Inventaris">Penambahan Inventaris</option>
        </select>
        <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
          <input
            type="date"
            aria-label="Tanggal Mulai"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="min-h-[42px] flex-1 rounded-lg border border-slate-300 px-3 text-xs"
          />
          <span className="text-xs text-slate-400">s/d</span>
          <input
            type="date"
            aria-label="Tanggal Akhir"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="min-h-[42px] flex-1 rounded-lg border border-slate-300 px-3 text-xs"
          />
        </div>
      </div>

      {/* Request List */}
      <div className="rounded-xl border border-slate-200 bg-white">
        {filteredRequests.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Tidak ada pengajuan yang sesuai filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredRequests.map((req) => {
              const det = data.pengajuanDetails.find((d) => d.Pengajuan_ID === req.Pengajuan_ID);
              const photoCount = data.lampiran.filter(
                (l) => l.Pengajuan_ID === req.Pengajuan_ID,
              ).length;
              return (
                <div
                  key={req.Pengajuan_ID}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-mono-tabular text-xs font-semibold text-blue-700">
                      {req.Pengajuan_ID} · {req.Tanggal_Pengajuan}
                    </p>
                    <h4 className="mt-0.5 text-sm font-bold text-slate-900">
                      {req.Wilayah} / Rumah {req.Nomor_Rumah} — {det?.Nama_Barang || req.Jenis_Pengajuan}
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Pengaju: {req.Nama_Pengaju} ({req.Jabatan}) · Kondisi: {det?.Kondisi_Barang || '-'} ·{' '}
                      {photoCount} foto
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-slate-800">{req.Status}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedReq(req);
      const suggestedNext: StatusPengajuan =
        currentRole === 'KTU'
          ? 'Dalam Pemeriksaan'
          : currentRole === 'PA'
            ? 'Dalam Tindak Lanjut'
            : currentRole === 'HROps'
              ? 'Disetujui'
              : req.Status === 'Baru'
                ? 'Dalam Pemeriksaan'
                : req.Status === 'Dalam Pemeriksaan'
                  ? 'Dalam Tindak Lanjut'
                  : 'Disetujui';
      setNextStatus(suggestedNext);
                        setNextStatus(req.Status);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-4 w-4" />
                      Periksa
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Request Detail Modal */}
      {selectedReq && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${selectedReq.Pengajuan_ID}`}
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-2xl">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <p className="font-mono-tabular text-xs font-semibold text-blue-700">
                  {selectedReq.Pengajuan_ID}
                </p>
                <h3 className="text-lg font-bold text-slate-900">
                  Rumah {selectedReq.Nomor_Rumah} · Wilayah {selectedReq.Wilayah}
                </h3>
                <p className="text-xs text-slate-500">
                  Pengaju: {selectedReq.Nama_Pengaju} ({selectedReq.Jabatan}) ·{' '}
                  {selectedReq.Tanggal_Pengajuan}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReq(null)}
                aria-label="Tutup detail pengajuan"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {selectedDetails.map((d) => (
                <div key={d.Detail_ID} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-sm font-bold text-slate-900">
                    {d.Nama_Barang} ({d.Jumlah_Barang} unit)
                  </p>
                  <p className="mt-1 text-slate-600">
                    Lokasi: {d.Lokasi_Kamar} · Masuk: {d.Tanggal_Masuk_Barang || '-'} · Kondisi:{' '}
                    <strong>{d.Kondisi_Barang}</strong>
                  </p>
                  <p className="mt-2 text-slate-800">
                    <strong>Kerusakan:</strong> {d.Keterangan_Kerusakan}
                  </p>
                  <p className="mt-1 text-slate-800">
                    <strong>Alasan:</strong> {d.Alasan_Pengajuan}
                  </p>
                </div>
              ))}

              {/* Photos (Click to open Lightbox without Download button) */}
              <div>
                <p className="mb-2 font-bold text-slate-900">
                  Dokumentasi Foto (Klik untuk periksa ukuran penuh)
                </p>
                {selectedPhotos.length === 0 ? (
                  <p className="text-slate-500">Tidak ada foto terlampir.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {selectedPhotos.map((lam) => (
                      <button
                        key={lam.Lampiran_ID}
                        type="button"
                        onClick={() => setLightboxLampiran(lam)}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-blue-500"
                      >
                        <ImageIcon className="h-5 w-5 shrink-0 text-blue-700" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{lam.Nama_File}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {lam.Time_Mark_Text}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Monitoring Status Update */}
              {canUpdateStatus && (
                <form
                  onSubmit={handleStatusSave}
                  className="space-y-3 rounded-xl border border-slate-200 p-4"
                >
                  <p className="font-bold text-slate-900">Tindak Lanjut & Pemeriksaan</p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <select
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as StatusPengajuan)}
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold"
                    >
                      {ALL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <input
                      value={catatan}
                      onChange={(e) => setCatatan(e.target.value)}
                      placeholder="Catatan pemeriksaan..."
                      className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={updating}
                    className="min-h-[44px] rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    {updating ? 'Memperbarui...' : 'Simpan Status Pemeriksaan'}
                  </button>
                </form>
              )}

              {/* Audit Trail */}
              <div>
                <p className="mb-2 font-bold text-slate-900">Riwayat Pemeriksaan</p>
                <div className="space-y-2">
                  {selectedHistory.map((h) => (
                    <div key={h.History_ID} className="rounded-lg bg-slate-50 p-2.5 text-[11px]">
                      <p className="font-semibold text-slate-800">
                        {h.Status_Sebelumnya} → {h.Status_Baru} · {h.Pemeriksa} ({h.Role_Pemeriksa})
                      </p>
                      <p className="text-slate-500">
                        {new Date(h.Waktu_Pemeriksaan).toLocaleString('id-ID')}
                        {h.Catatan ? ` — ${h.Catatan}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox (Strictly NO download button per Section 10.2) */}
      {lightboxLampiran && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-slate-950/95 p-4 text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Pemeriksaan Foto Dokumentasi"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <p className="text-sm font-bold">
                Rumah {lightboxLampiran.Nomor_Rumah} ({lightboxLampiran.Wilayah}) ·{' '}
                {lightboxLampiran.Tipe_Dokumentasi}
              </p>
              <p className="font-mono-tabular text-xs text-slate-300">
                {lightboxLampiran.Time_Mark_Text}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
                {zoomed ? 'Perkecil' : 'Zoom'}
              </button>
              <button
                type="button"
                onClick={() => setLightboxLampiran(null)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
                Tutup
              </button>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-auto">
            {lightboxLoading && <p className="text-sm text-slate-300">Mengambil foto terenkripsi dari Drive...</p>}
            {lightboxError && <p className="text-sm text-red-400">{lightboxError}</p>}
            {!lightboxLoading && !lightboxError && lightboxBlobUrl && (
              <img
                src={lightboxBlobUrl}
                alt={lightboxLampiran.Nama_File}
                referrerPolicy="no-referrer"
                className={`transition-transform duration-200 ${
                  zoomed ? 'max-w-none scale-150 cursor-zoom-out' : 'max-h-[78vh] max-w-full object-contain'
                }`}
                onClick={() => setZoomed((z) => !z)}
              />
            )}
          </div>
        </div>
      )}

      {showCreateModal && onCreatePengajuan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Form Pengajuan Barang Rumah</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createErr && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {createErr}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCreateErr('');
                if (!newUnitId || !newNamaBarang.trim() || !newKeterangan.trim() || !newAlasan.trim()) {
                  setCreateErr('Unit Rumah, Nama Barang, Keterangan Kerusakan, dan Alasan Pengajuan wajib diisi.');
                  return;
                }
                if (!newPhoto?.dataUrl) {
                  setCreateErr('Foto dokumentasi barang melalui kamera langsung wajib diambil.');
                  return;
                }
                setCreatingReq(true);
                try {
                  const invMatch = data.inventaris.find((i) => i.Inventory_ID === newInvId);
                  await onCreatePengajuan({
                    masterUnitId: newUnitId,
                    inventoryId: newInvId || undefined,
                    namaBarang: newNamaBarang.trim(),
                    lokasiKamar: newLokasiKamar.trim() || 'Umum',
                    jumlahBarang: newJumlah,
                    tanggalMasukBarang: invMatch?.Tanggal_Masuk_Barang || '',
                    kondisiBarang: newKondisi,
                    jenisPengajuan: newJenis,
                    keteranganKerusakan: newKeterangan.trim(),
                    alasanPengajuan: newAlasan.trim(),
                    clientCaptureTime: newPhoto.clientCaptureTime,
                    photoDataUrl: newPhoto.dataUrl,
                  });
                  setShowCreateModal(false);
                  setNewInvId('');
                  setNewNamaBarang('');
                  setNewKeterangan('');
                  setNewAlasan('');
                  setNewPhoto(null);
                } catch (err: unknown) {
                  setCreateErr(err instanceof Error ? err.message : 'Gagal mengirim pengajuan.');
                } finally {
                  setCreatingReq(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Unit Rumah Mess</label>
                <select
                  value={newUnitId}
                  onChange={(e) => {
                    setNewUnitId(e.target.value);
                    setNewInvId('');
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                >
                  <option value="">-- Pilih Unit Rumah --</option>
                  {data.units.map((u) => (
                    <option key={u.Master_Unit_ID} value={u.Master_Unit_ID}>
                      {u.Wilayah} - Rumah {u.Nomor_Rumah} ({u.Nama_Unit})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pilih Barang Inventaris Terdaftar (Opsional)
                </label>
                <select
                  value={newInvId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewInvId(id);
                    const found = data.inventaris.find((i) => i.Inventory_ID === id);
                    if (found) {
                      setNewNamaBarang(found.Nama_Barang);
                      setNewLokasiKamar(found.Lokasi_Kamar);
                    }
                  }}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                >
                  <option value="">-- Input Manual / Barang Baru --</option>
                  {data.inventaris
                    .filter((i) => !newUnitId || i.Master_Unit_ID === newUnitId)
                    .map((i) => (
                      <option key={i.Inventory_ID} value={i.Inventory_ID}>
                        {i.Nama_Barang} ({i.Lokasi_Kamar || 'Umum'})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Barang</label>
                  <input
                    type="text"
                    value={newNamaBarang}
                    onChange={(e) => setNewNamaBarang(e.target.value)}
                    placeholder="Contoh: Pompa Air / Kasur"
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Lokasi Kamar / Ruangan</label>
                  <input
                    type="text"
                    value={newLokasiKamar}
                    onChange={(e) => setNewLokasiKamar(e.target.value)}
                    placeholder="Kamar 1 / Dapur"
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Jenis Pengajuan</label>
                  <select
                    value={newJenis}
                    onChange={(e) => setNewJenis(e.target.value as JenisPengajuan)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                  >
                    <option value="Perbaikan Barang Rusak">Perbaikan Barang Rusak</option>
                    <option value="Penggantian Inventaris">Penggantian Inventaris</option>
                    <option value="Penambahan Inventaris">Penambahan Inventaris</option>

                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Kondisi</label>
                  <select
                    value={newKondisi}
                    onChange={(e) => setNewKondisi(e.target.value as KondisiBarang)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                  >
                    <option value="Rusak">Rusak</option>
                    <option value="Perlu Perbaikan">Perlu Perbaikan</option>
                    <option value="Hilang">Hilang</option>
                    <option value="Baik">Baik</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Jumlah</label>
                  <input
                    type="number"
                    min={1}
                    value={newJumlah}
                    onChange={(e) => setNewJumlah(Math.max(1, Number(e.target.value) || 1))}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Keterangan Kerusakan / Kebutuhan</label>
                <textarea
                  rows={2}
                  value={newKeterangan}
                  onChange={(e) => setNewKeterangan(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Alasan Pengajuan</label>
                <textarea
                  rows={2}
                  value={newAlasan}
                  onChange={(e) => setNewAlasan(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Foto Bukti Langsung (Kamera)</label>
                <LiveCameraCapture
                  mode="documentation"
                  label="Ambil Foto Barang"
                  onCaptureConfirmed={({ dataUrl, clientCaptureTime }) => setNewPhoto({ dataUrl, clientCaptureTime })}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingReq}
                  className="min-h-[42px] rounded-lg bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {creatingReq ? 'Mengirim...' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
