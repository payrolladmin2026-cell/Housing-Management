import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { Archive, FileSpreadsheet, FolderArchive } from 'lucide-react';
import {
  archiveExcelToDrive,
  fetchAuthorizedPhotoArrayBuffer,
} from '../lib/api';
import {
  buildExcelRows,
  buildPhotoZipPath,
  buildReportSummary,
  filterAttachmentsForRequests,
  filterRequestsByCriteria,
} from '../lib/reports';
import type {
  HousingDatabaseState,
  JenisPengajuan,
  StatusPengajuan,
} from '../types/housing';

interface ReportsExportViewProps {
  data: HousingDatabaseState;
  googleToken: string | null;
}

export function ReportsExportView({ data, googleToken }: ReportsExportViewProps) {
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = `${today.slice(0, 8)}01`;

  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(today);
  const [wilayah, setWilayah] = useState('');
  const [nomorRumah, setNomorRumah] = useState('');
  const [jenis, setJenis] = useState<JenisPengajuan | ''>('');
  const [status, setStatus] = useState<StatusPengajuan | ''>('');

  const [progressText, setProgressText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const criteria = useMemo(
    () => ({
      startDate,
      endDate,
      wilayah,
      nomorRumah,
      jenisPengajuan: jenis,
      status,
    }),
    [startDate, endDate, wilayah, nomorRumah, jenis, status],
  );

  const filteredRequests = useMemo(
    () => filterRequestsByCriteria(data.pengajuan, data.pengajuanDetails, criteria),
    [data.pengajuan, data.pengajuanDetails, criteria],
  );

  const { lampiranFiltered, selfiesFiltered } = useMemo(
    () =>
      filterAttachmentsForRequests(
        filteredRequests,
        data.lampiran,
        data.qrAccessLogs,
        criteria,
      ),
    [filteredRequests, data.lampiran, data.qrAccessLogs, criteria],
  );

  const summary = useMemo(
    () => buildReportSummary(filteredRequests, lampiranFiltered, selfiesFiltered),
    [filteredRequests, lampiranFiltered, selfiesFiltered],
  );

  const periodTag = `${startDate || 'awal'}_sd_${endDate || 'akhir'}`;

  const createWorkbookArrayBuffer = (): ArrayBuffer => {
    const rows = buildExcelRows(
      filteredRequests,
      data.pengajuanDetails,
      lampiranFiltered,
    );
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Laporan Pengajuan');
    return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  };

  const triggerDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fetchAuthorizedPhotoBytes = async (fileId: string): Promise<ArrayBuffer> =>
    fetchAuthorizedPhotoArrayBuffer(googleToken, fileId);

  const handleDownloadExcel = async () => {
    setErrorMsg('');
    setExporting(true);
    setProgressText('Menyiapkan file Excel dari data Google Sheets...');
    try {
      const buffer = createWorkbookArrayBuffer();
      const fileName = `Management_Mess_Housing_Laporan_Pengajuan_${periodTag}.xlsx`;
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      triggerDownload(blob, fileName);

      // Archive copy to Google Drive Laporan_Excel folder
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      await archiveExcelToDrive(googleToken, fileName, btoa(binary)).catch(() => undefined);

      setProgressText(`Selesai: ${fileName} berhasil diunduh.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const buildPhotosIntoZip = async (zip: JSZip) => {
    const total = lampiranFiltered.length + selfiesFiltered.length;
    let done = 0;

    for (const lam of lampiranFiltered) {
      done += 1;
      setProgressText(`Mengunduh lampiran foto ${done} / ${total}: ${lam.Nama_File}...`);
      const detail = data.pengajuanDetails.find((d) => d.Pengajuan_ID === lam.Pengajuan_ID);
      const zipPath = buildPhotoZipPath({
        wilayah: lam.Wilayah,
        nomorRumah: lam.Nomor_Rumah,
        tipe: lam.Tipe_Dokumentasi === 'Selfie_Akses' ? 'Selfie' : 'Inventaris',
        namaBarang: detail?.Nama_Barang,
        timestampIso: lam.Server_Received_At || new Date().toISOString(),
      });
      const bytes = await fetchAuthorizedPhotoBytes(lam.Drive_File_ID);
      zip.file(zipPath, bytes);
    }

    for (const s of selfiesFiltered) {
      done += 1;
      setProgressText(`Mengunduh foto selfie akses ${done} / ${total}: Rumah ${s.Nomor_Rumah}...`);
      const zipPath = buildPhotoZipPath({
        wilayah: s.Wilayah,
        nomorRumah: s.Nomor_Rumah,
        tipe: 'Selfie',
        timestampIso: s.Server_Received_At || new Date().toISOString(),
      });
      const bytes = await fetchAuthorizedPhotoBytes(s.Selfie_File_ID);
      zip.file(zipPath, bytes);
    }
  };

  const handleDownloadPhotosZip = async () => {
    setErrorMsg('');
    if (summary.totalFoto === 0) {
      setErrorMsg('Tidak ada lampiran foto pada periode & filter yang dipilih.');
      return;
    }
    setExporting(true);
    try {
      const zip = new JSZip();
      await buildPhotosIntoZip(zip);
      setProgressText('Mengemas arsip ZIP...');
      const blob = await zip.generateAsync({ type: 'blob' });
      const fileName = `Management_Mess_Housing_Lampiran_Foto_${periodTag}.zip`;
      triggerDownload(blob, fileName);
      setProgressText(`Selesai: ${fileName} berhasil dibuat (${summary.totalFoto} foto).`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat ZIP foto.');
      setProgressText('');
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadFullPackage = async () => {
    setErrorMsg('');
    setExporting(true);
    try {
      const zip = new JSZip();
      setProgressText('Membuat laporan Excel untuk paket lengkap...');
      const excelBuffer = createWorkbookArrayBuffer();
      zip.file(
        `Management_Mess_Housing/Laporan_Pengajuan_${periodTag}.xlsx`,
        excelBuffer,
      );
      if (summary.totalFoto > 0) {
        await buildPhotosIntoZip(zip);
      }
      setProgressText('Mengompresi paket lengkap ZIP...');
      const blob = await zip.generateAsync({ type: 'blob' });
      const fileName = `Management_Mess_Housing_Paket_Lengkap_${periodTag}.zip`;
      triggerDownload(blob, fileName);
      setProgressText(`Selesai: ${fileName} berhasil diunduh.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat paket lengkap.');
      setProgressText('');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Laporan & Download Lampiran
        </h2>
        <p className="text-xs text-slate-500">
          Ekspor laporan Excel (.xlsx) dan paket foto privat berdasarkan rentang tanggal dan wilayah
        </p>
      </div>

      {/* Filter Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-4 text-sm font-bold text-slate-900">
          Download Lampiran Pengajuan
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="rep-start" className="mb-1 block text-xs font-semibold text-slate-700">
              Tanggal Mulai
            </label>
            <input
              id="rep-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rep-end" className="mb-1 block text-xs font-semibold text-slate-700">
              Tanggal Akhir
            </label>
            <input
              id="rep-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rep-wilayah" className="mb-1 block text-xs font-semibold text-slate-700">
              Wilayah
            </label>
            <select
              id="rep-wilayah"
              value={wilayah}
              onChange={(e) => setWilayah(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Semua Wilayah</option>
              {data.wilayah.map((w) => (
                <option key={w.Wilayah_ID} value={w.Kode_Wilayah}>
                  {w.Kode_Wilayah} — {w.Nama_Wilayah}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rep-rumah" className="mb-1 block text-xs font-semibold text-slate-700">
              Nomor Rumah
            </label>
            <input
              id="rep-rumah"
              type="text"
              value={nomorRumah}
              onChange={(e) => setNomorRumah(e.target.value)}
              placeholder="Contoh: D1"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rep-jenis" className="mb-1 block text-xs font-semibold text-slate-700">
              Jenis Pengajuan
            </label>
            <select
              id="rep-jenis"
              value={jenis}
              onChange={(e) => setJenis(e.target.value as JenisPengajuan | '')}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Semua Jenis</option>
              <option value="Perbaikan Barang Rusak">Perbaikan Barang Rusak</option>
              <option value="Penggantian Inventaris">Penggantian Inventaris</option>
              <option value="Penambahan Inventaris">Penambahan Inventaris</option>
            </select>
          </div>
          <div>
            <label htmlFor="rep-status" className="mb-1 block text-xs font-semibold text-slate-700">
              Status Pengajuan
            </label>
            <select
              id="rep-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusPengajuan | '')}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">Semua Status</option>
              <option value="Baru">Baru</option>
              <option value="Dalam Pemeriksaan">Dalam Pemeriksaan</option>
              <option value="Disetujui">Disetujui</option>
              <option value="Ditolak">Ditolak</option>
              <option value="Dalam Tindak Lanjut">Dalam Tindak Lanjut</option>
              <option value="Selesai">Selesai</option>
            </select>
          </div>
        </div>

        {/* Summary Before Download */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-200 pt-5 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Jumlah Pengajuan</p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
              {summary.totalPengajuan}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Rumah yang Mengajukan</p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
              {summary.totalRumahMengajukan}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Total Lampiran Foto</p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
              {summary.totalFoto}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
            {errorMsg}
          </div>
        )}
        {progressText && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs font-medium text-blue-900">
            {progressText}
          </div>
        )}

        {/* Export Actions */}
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={exporting || summary.totalPengajuan === 0}
            onClick={() => void handleDownloadExcel()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Download Excel
          </button>
          <button
            type="button"
            disabled={exporting || summary.totalFoto === 0}
            onClick={() => void handleDownloadPhotosZip()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <FolderArchive className="h-4 w-4" />
            Download Foto (ZIP)
          </button>
          <button
            type="button"
            disabled={exporting || summary.totalPengajuan === 0}
            onClick={() => void handleDownloadFullPackage()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Archive className="h-4 w-4" />
            Download Paket Lengkap
          </button>
        </div>
      </section>
    </div>
  );
}
