import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Building2,
  FileDown,
  FileSpreadsheet,
  FileUp,
  MapPin,
  Package,
  Plus,
  QrCode,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getCategoryColorInfo } from '../lib/qr';
import type {
  HousingDatabaseState,
  KategoriMess,
  KondisiBarang,
  HouseImportPayload,
  HouseImportResult,
  MasterUnit,
  QRCodeRecord,
  StatusUnit,
} from '../types/housing';
import { LiveCameraCapture } from './LiveCameraCapture';
import { GlassTabs, TabPanelTransition, type GlassTabItem } from './GlassTabNav';

interface HouseManagementViewProps {
  data: HousingDatabaseState;
  canManage: boolean;
  onImportExcel: (payload: HouseImportPayload, dryRun: boolean) => Promise<HouseImportResult>;
  onSaveWilayah: (payload: Record<string, unknown>) => Promise<void>;
  onSaveUnit: (payload: Record<string, unknown>) => Promise<void>;
  onDeactivateUnit: (unitId: string) => Promise<void>;
  onSavePenghuni: (payload: Record<string, unknown>) => Promise<void>;
  onSaveInventaris: (payload: Record<string, unknown>) => Promise<void>;
  onPreviewQr: (unit: MasterUnit, qr: QRCodeRecord) => void;
}

type HouseTab = 'master-unit' | 'penghuni' | 'inventaris' | 'qr-rumah';
const PAGE_SIZE = 10;

export function HouseManagementView({
  data,
  canManage,
  onImportExcel,
  onSaveWilayah,
  onSaveUnit,
  onDeactivateUnit,
  onSavePenghuni,
  onSaveInventaris,
  onPreviewQr,
}: HouseManagementViewProps) {
  const [activeTab, setActiveTab] = useState<HouseTab>('master-unit');
  const [tabDirection, setTabDirection] = useState<'forward' | 'backward' | 'fade'>('fade');
  const houseTabOrder: HouseTab[] = ['master-unit', 'penghuni', 'inventaris', 'qr-rumah'];
  const handleSelectTab = (next: HouseTab) => {
    if (next === activeTab) return;
    const prevIdx = houseTabOrder.indexOf(activeTab);
    const nextIdx = houseTabOrder.indexOf(next);
    setTabDirection(nextIdx > prevIdx ? 'forward' : 'backward');
    setActiveTab(next);
    setPage(1);
  };
  const [wilayahFilter, setWilayahFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    payload: HouseImportPayload;
    result: HouseImportResult;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Modal toggles
  const [showWilayahModal, setShowWilayahModal] = useState(false);
  const [showUnitModal, setShowUnitModal] = useState(false);
  const [showPenghuniModal, setShowPenghuniModal] = useState(false);
  const [showInventarisModal, setShowInventarisModal] = useState(false);

  // Wilayah form
  const [wKode, setWKode] = useState('');
  const [wNama, setWNama] = useState('');
  const [wKet, setWKet] = useState('');

  // Unit form
  const [uId, setUId] = useState('');
  const [uWilayah, setUWilayah] = useState(data.wilayah[0]?.Kode_Wilayah || '');
  const [uNomor, setUNomor] = useState('');
  const [uNama, setUNama] = useState('');
  const [uKategori, setUKategori] = useState<KategoriMess>('Mess Couple');
  const [uKamar, setUKamar] = useState(2);
  const [uKapasitas, setUKapasitas] = useState(4);
  const [uStatus, setUStatus] = useState<StatusUnit>('Tersedia');

  // Penghuni form
  const [pId, setPId] = useState('');
  const [pNama, setPNama] = useState('');
  const [pNik, setPNik] = useState('');
  const [pJabatan, setPJabatan] = useState('');
  const [pUnitId, setPUnitId] = useState(data.units[0]?.Master_Unit_ID || '');
  const [pKamar, setPKamar] = useState('Kamar 1');
  const [pMasuk, setPMasuk] = useState(new Date().toISOString().slice(0, 10));
  const [pStatus, setPStatus] = useState<'Aktif' | 'Keluar' | 'Cuti'>('Aktif');

  // Inventaris form
  const [iId, setIId] = useState('');
  const [iUnitId, setIUnitId] = useState(data.units[0]?.Master_Unit_ID || '');
  const [iKode, setIKode] = useState('');
  const [iNama, setINama] = useState('');
  const [iKategori, setIKategori] = useState('Furnitur');
  const [iJumlah, setIJumlah] = useState(1);
  const [iKamar, setIKamar] = useState('Kamar 1');
  const [iTanggalMasuk, setITanggalMasuk] = useState(new Date().toISOString().slice(0, 10));
  const [iKondisi, setIKondisi] = useState<KondisiBarang>('Baik');
  const [iKet, setIKet] = useState('');
  const [iPhoto, setIPhoto] = useState('');

  const excelHeaders = {
    units: ['Master_Unit_ID', 'Wilayah', 'Nomor_Rumah', 'Nama_Unit', 'Kategori_Mess', 'Jumlah_Kamar', 'Kapasitas_Maksimum', 'Status_Unit'],
    penghuni: ['Penghuni_ID', 'Master_Unit_ID', 'Wilayah', 'Nomor_Rumah', 'Nama', 'Nomor_Identitas', 'Jabatan', 'Nomor_Kamar', 'Tanggal_Masuk', 'Tanggal_Keluar', 'Status_Penghuni'],
    inventaris: ['Inventory_ID', 'Master_Unit_ID', 'Wilayah', 'Nomor_Rumah', 'Kode_Barang', 'Nama_Barang', 'Kategori_Barang', 'Jumlah', 'Lokasi_Kamar', 'Tanggal_Masuk_Barang', 'Kondisi_Barang', 'Status_Barang', 'Keterangan'],
  } as const;

  const downloadHouseWorkbook = (asTemplate: boolean) => {
    try {
      const workbook = XLSX.utils.book_new();
      const addDataSheet = (name: string, headers: readonly string[], rows: object[]) => {
        const matrix = [
          [...headers],
          ...rows.map((row) => headers.map((header) => (row as Record<string, unknown>)[header] ?? '')),
        ];
        const worksheet = XLSX.utils.aoa_to_sheet(matrix);
        worksheet['!cols'] = headers.map((header) => ({ wch: Math.max(15, Math.min(28, header.length + 3)) }));
        if (matrix.length > 1) {
          worksheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(headers.length - 1)}${matrix.length}` };
        }
        XLSX.utils.book_append_sheet(workbook, worksheet, name);
      };

      if (asTemplate) {
        const guideRows = [
          ['PANDUAN TEMPLATE ISI RUMAH'],
          ['1. Workbook ini memuat snapshot data yang sudah ada pada aplikasi saat template diunduh.'],
          ['2. Baris yang dihapus dari Excel TIDAK akan menghapus data yang sudah ada di aplikasi.'],
          ['3. Import hanya menambah data baru atau memperbarui data yang cocok; tidak ada proses replace seluruh isi database.'],
          ['4. Jangan mengubah Master_Unit_ID, Penghuni_ID, dan Inventory_ID pada data lama. ID kosong digunakan untuk data baru.'],
          ['5. Untuk data lama, pertahankan Master_Unit_ID. Untuk rumah baru yang ID-nya masih kosong, isi Wilayah dan Nomor_Rumah yang sama persis pada sheet Penghuni/Inventaris.'],
          ['6. Wilayah untuk unit baru harus sudah dibuat terlebih dahulu melalui aplikasi.'],
          ['7. Sel kosong pada data lama dianggap tidak mengubah nilai sebelumnya.'],
          ['8. QR Code, foto dokumentasi, ID kamar, posisi denah kamar, dan riwayat sistem tidak diedit melalui Excel.'],
          ['9. Gunakan pilihan nilai yang tersedia: kategori rumah (Mess Couple, Mess Single, Mess MM, GH); status unit (Tersedia, Terisi, Perbaikan, Nonaktif).'],
          ['10. Status penghuni: Aktif, Cuti, Keluar. Kondisi barang: Baik, Perlu Perbaikan, Rusak, Tidak Tersedia.'],
          ['11. Format tanggal yang disarankan: YYYY-MM-DD. Jangan mengubah nama sheet dan nama kolom.'],
          ['12. Setelah upload, aplikasi akan memeriksa data dan menampilkan preview sebelum penyimpanan.'],
        ];
        const guide = XLSX.utils.aoa_to_sheet(guideRows);
        guide['!cols'] = [{ wch: 115 }];
        XLSX.utils.book_append_sheet(workbook, guide, 'Petunjuk');
      }

      const unitRows = data.units.map((unit) => ({
        Master_Unit_ID: unit.Master_Unit_ID,
        Wilayah: unit.Wilayah,
        Nomor_Rumah: unit.Nomor_Rumah,
        Nama_Unit: unit.Nama_Unit,
        Kategori_Mess: unit.Kategori_Mess,
        Jumlah_Kamar: unit.Jumlah_Kamar,
        Kapasitas_Maksimum: unit.Kapasitas_Maksimum,
        Status_Unit: unit.Status_Unit,
      }));
      const penghuniRows = data.penghuni.map((person) => ({
        Penghuni_ID: person.Penghuni_ID,
        Master_Unit_ID: person.Master_Unit_ID,
        Wilayah: person.Wilayah,
        Nomor_Rumah: person.Nomor_Rumah,
        Nama: person.Nama,
        Nomor_Identitas: person.Nomor_Identitas,
        Jabatan: person.Jabatan,
        Nomor_Kamar: person.Nomor_Kamar,
        Tanggal_Masuk: person.Tanggal_Masuk,
        Tanggal_Keluar: person.Tanggal_Keluar,
        Status_Penghuni: person.Status_Penghuni,
      }));
      const inventarisRows = data.inventaris.map((item) => ({
        Inventory_ID: item.Inventory_ID,
        Master_Unit_ID: item.Master_Unit_ID,
        Wilayah: item.Wilayah,
        Nomor_Rumah: item.Nomor_Rumah,
        Kode_Barang: item.Kode_Barang,
        Nama_Barang: item.Nama_Barang,
        Kategori_Barang: item.Kategori_Barang,
        Jumlah: item.Jumlah,
        Lokasi_Kamar: item.Lokasi_Kamar,
        Tanggal_Masuk_Barang: item.Tanggal_Masuk_Barang,
        Kondisi_Barang: item.Kondisi_Barang,
        Status_Barang: item.Status_Barang,
        Keterangan: item.Keterangan,
      }));

      addDataSheet('Master Unit', excelHeaders.units, unitRows);
      addDataSheet('Penghuni', excelHeaders.penghuni, penghuniRows);
      addDataSheet('Inventaris', excelHeaders.inventaris, inventarisRows);
      const date = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(workbook, `${asTemplate ? 'Template' : 'Export'}_Isi_Rumah_${date}.xlsx`);
      setImportNotice(asTemplate ? 'Template Excel berhasil diunduh.' : 'Export Excel berhasil diunduh.');
      setErrorMsg('');
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal membuat file Excel.');
    }
  };

  const normalizeExcelDate = (value: unknown): unknown => {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
    if (typeof value === 'string') {
      const input = value.trim();
      const dmy = input.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
      if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      return input;
    }
    return value ?? '';
  };

  const handleExcelFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg('');
    setImportNotice('');
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Pilih file Excel berformat .xlsx atau .xls.');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const findSheet = (names: string[]) => {
        const found = workbook.SheetNames.find((sheetName) => names.includes(sheetName.trim().toLowerCase()));
        return found ? workbook.Sheets[found] : undefined;
      };
      const parseSheet = (sheetNames: string[], requiredHeaders: string[], label: string) => {
        const worksheet = findSheet(sheetNames);
        if (!worksheet) throw new Error(`Sheet "${label}" tidak ditemukan.`);
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '', blankrows: false });
        const headers = Array.isArray(matrix[0]) ? matrix[0].map((value) => String(value).trim()) : [];
        const missing = requiredHeaders.filter((header) => !headers.includes(header));
        if (missing.length) throw new Error(`Sheet "${label}" kehilangan kolom wajib: ${missing.join(', ')}.`);
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '', raw: true, blankrows: false });
        return rows.map((row) => {
          const normalized: Record<string, unknown> = { ...row };
          for (const key of ['Tanggal_Masuk', 'Tanggal_Keluar', 'Tanggal_Masuk_Barang']) {
            if (key in normalized) normalized[key] = normalizeExcelDate(normalized[key]);
          }
          return normalized;
        });
      };

      const payload: HouseImportPayload = {
        units: parseSheet(['master unit', 'master_unit'], ['Wilayah', 'Nomor_Rumah'], 'Master Unit'),
        penghuni: parseSheet(['penghuni'], ['Nama'], 'Penghuni'),
        inventaris: parseSheet(['inventaris'], ['Nama_Barang'], 'Inventaris'),
      };
      const result = await onImportExcel(payload, true);
      setImportPreview({ fileName: file.name, payload, result });
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal membaca file Excel.');
    } finally {
      setBusy(false);
    }
  };

  const confirmExcelImport = async () => {
    if (!importPreview || importPreview.result.errors.length > 0) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const result = await onImportExcel(importPreview.payload, false);
      setImportPreview((current) => current ? { ...current, result } : current);
      if (result.success) {
        const totalAdded = result.summary.units.added + result.summary.penghuni.added + result.summary.inventaris.added;
        const totalUpdated = result.summary.units.updated + result.summary.penghuni.updated + result.summary.inventaris.updated;
        setImportNotice(`Import berhasil: ${totalAdded} data baru dan ${totalUpdated} data diperbarui. Data yang tidak ada di Excel tetap dipertahankan.`);
        setImportPreview(null);
      }
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Gagal menyimpan hasil Import Excel.');
    } finally {
      setBusy(false);
    }
  };

  const qLower = search.trim().toLowerCase();

  const filteredUnits = useMemo(
    () =>
      data.units.filter((u) => {
        if (wilayahFilter && u.Wilayah !== wilayahFilter) return false;
        if (qLower && !`${u.Nomor_Rumah} ${u.Nama_Unit} ${u.Kategori_Mess}`.toLowerCase().includes(qLower)) {
          return false;
        }
        return true;
      }),
    [data.units, wilayahFilter, qLower],
  );

  const filteredPenghuni = useMemo(
    () =>
      data.penghuni.filter((p) => {
        if (wilayahFilter && p.Wilayah !== wilayahFilter) return false;
        if (qLower && !`${p.Nama} ${p.Nomor_Rumah} ${p.Jabatan}`.toLowerCase().includes(qLower)) {
          return false;
        }
        return true;
      }),
    [data.penghuni, wilayahFilter, qLower],
  );

  const filteredInventaris = useMemo(
    () =>
      data.inventaris.filter((i) => {
        if (wilayahFilter && i.Wilayah !== wilayahFilter) return false;
        if (qLower && !`${i.Nama_Barang} ${i.Nomor_Rumah} ${i.Lokasi_Kamar}`.toLowerCase().includes(qLower)) {
          return false;
        }
        return true;
      }),
    [data.inventaris, wilayahFilter, qLower],
  );

  const currentTotal =
    activeTab === 'master-unit' || activeTab === 'qr-rumah'
      ? filteredUnits.length
      : activeTab === 'penghuni'
        ? filteredPenghuni.length
        : filteredInventaris.length;
  const totalPages = Math.max(1, Math.ceil(currentTotal / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sliceStart = (safePage - 1) * PAGE_SIZE;

  const openUnitCreate = () => {
    setUId('');
    setUWilayah(data.wilayah[0]?.Kode_Wilayah || '');
    setUNomor('');
    setUNama('');
    setUKategori('Mess Couple');
    setUKamar(2);
    setUKapasitas(4);
    setUStatus('Tersedia');
    setErrorMsg('');
    setShowUnitModal(true);
  };

  const openUnitEdit = (u: MasterUnit) => {
    setUId(u.Master_Unit_ID);
    setUWilayah(u.Wilayah);
    setUNomor(u.Nomor_Rumah);
    setUNama(u.Nama_Unit);
    setUKategori(u.Kategori_Mess);
    setUKamar(u.Jumlah_Kamar);
    setUKapasitas(u.Kapasitas_Maksimum);
    setUStatus(u.Status_Unit);
    setErrorMsg('');
    setShowUnitModal(true);
  };

  const handleWilayahSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await onSaveWilayah({ Kode_Wilayah: wKode, Nama_Wilayah: wNama, Keterangan: wKet });
      setShowWilayahModal(false);
      setWKode('');
      setWNama('');
      setWKet('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan wilayah.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await onSaveUnit({
        Master_Unit_ID: uId || undefined,
        Wilayah: uWilayah,
        Nomor_Rumah: uNomor,
        Nama_Unit: uNama || `Rumah ${uNomor}`,
        Kategori_Mess: uKategori,
        Jumlah_Kamar: uKamar,
        Kapasitas_Maksimum: uKapasitas,
        Status_Unit: uStatus,
      });
      setShowUnitModal(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan unit.');
    } finally {
      setBusy(false);
    }
  };

  const handlePenghuniSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await onSavePenghuni({
        Penghuni_ID: pId || undefined,
        Nama: pNama,
        Nomor_Identitas: pNik,
        Jabatan: pJabatan,
        Master_Unit_ID: pUnitId,
        Nomor_Kamar: pKamar,
        Tanggal_Masuk: pMasuk,
        Status_Penghuni: pStatus,
      });
      setShowPenghuniModal(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penghuni.');
    } finally {
      setBusy(false);
    }
  };

  const handleInventarisSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await onSaveInventaris({
        Inventory_ID: iId || undefined,
        Master_Unit_ID: iUnitId,
        Kode_Barang: iKode,
        Nama_Barang: iNama,
        Kategori_Barang: iKategori,
        Jumlah: iJumlah,
        Lokasi_Kamar: iKamar,
        Tanggal_Masuk_Barang: iTanggalMasuk,
        Kondisi_Barang: iKondisi,
        Keterangan: iKet,
        photoDataUrl: iPhoto || undefined,
      });
      setShowInventarisModal(false);
      setIPhoto('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan inventaris.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <input ref={importInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleExcelFile} />
      {importNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {importNotice}
        </div>
      )}
      {errorMsg && !showWilayahModal && !showUnitModal && !showPenghuniModal && !showInventarisModal && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMsg}</div>
      )}
      {/* Header + Sub-tabs */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Manajemen Rumah</h2>
          <p className="text-xs text-slate-500">
            Terintegrasi: Master Unit · Penghuni · Inventaris · QR Rumah
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => downloadHouseWorkbook(true)} disabled={busy} className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">
              <FileSpreadsheet className="h-4 w-4" /> Template Excel
            </button>
            <button type="button" onClick={() => importInputRef.current?.click()} disabled={busy} className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50">
              <FileUp className="h-4 w-4" /> Import Excel
            </button>
            <button type="button" onClick={() => downloadHouseWorkbook(false)} disabled={busy} className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <FileDown className="h-4 w-4" /> Export Excel
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setShowWilayahModal(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <MapPin className="h-4 w-4" />
              + Wilayah
            </button>
            {activeTab === 'master-unit' && (
              <button
                type="button"
                onClick={openUnitCreate}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Tambah Unit
              </button>
            )}
            {activeTab === 'penghuni' && (
              <button
                type="button"
                onClick={() => {
                  setPId('');
                  setPNama('');
                  setPNik('');
                  setPJabatan('');
                  setPUnitId(data.units[0]?.Master_Unit_ID || '');
                  setErrorMsg('');
                  setShowPenghuniModal(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Tambah Penghuni
              </button>
            )}
            {activeTab === 'inventaris' && (
              <button
                type="button"
                onClick={() => {
                  setIId('');
                  setIUnitId(data.units[0]?.Master_Unit_ID || '');
                  setINama('');
                  setIKode('');
                  setIPhoto('');
                  setErrorMsg('');
                  setShowInventarisModal(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Tambah Inventaris
              </button>
            )}
          </div>
        )}
      </div>

      {/* Glassmorphism Segmented Tabs */}
      <GlassTabs<HouseTab>
        ariaLabel="Submenu Manajemen Rumah"
        variant="light-glass"
        layout="fill"
        value={activeTab}
        onChange={handleSelectTab}
        items={
          [
            {
              key: 'master-unit',
              label: 'Master Unit',
              icon: Building2,
              badge: filteredUnits.length,
              badgeTone: 'blue',
            },
            {
              key: 'penghuni',
              label: 'Penghuni',
              icon: Users,
              badge: filteredPenghuni.length,
              badgeTone: 'emerald',
            },
            {
              key: 'inventaris',
              label: 'Inventaris',
              icon: Package,
              badge: filteredInventaris.length,
              badgeTone: 'amber',
            },
            {
              key: 'qr-rumah',
              label: 'QR Rumah',
              icon: QrCode,
              badge: filteredUnits.filter((u) => u.QR_Status === 'Aktif').length,
              badgeTone: 'blue',
            },
          ] satisfies GlassTabItem<HouseTab>[]
        }
      />

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nomor rumah, nama penghuni, atau barang..."
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900"
          />
        </div>
        <select
          value={wilayahFilter}
          onChange={(e) => {
            setWilayahFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter wilayah"
          className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 sm:w-52"
        >
          <option value="">Semua Wilayah</option>
          {data.wilayah.map((w) => (
            <option key={w.Wilayah_ID} value={w.Kode_Wilayah}>
              {w.Kode_Wilayah} — {w.Nama_Wilayah}
            </option>
          ))}
        </select>
      </div>

      {/* Tab Content */}
      <div className="overflow-hidden rounded-2xl border border-blue-100/80 bg-white/90 shadow-sm shadow-blue-100/30 backdrop-blur-sm">
        <TabPanelTransition transitionKey={activeTab} direction={tabDirection}>
        {activeTab === 'master-unit' && (
          <>
            {filteredUnits.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada unit rumah. Tambahkan Wilayah dan Master Unit pertama.
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Wilayah</th>
                        <th className="px-4 py-3 font-semibold">Nomor Rumah</th>
                        <th className="px-4 py-3 font-semibold">Kategori</th>
                        <th className="px-4 py-3 font-semibold text-right">Kamar</th>
                        <th className="px-4 py-3 font-semibold text-right">Kapasitas</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">QR</th>
                        <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUnits.slice(sliceStart, sliceStart + PAGE_SIZE).map((u) => {
                        const cat = getCategoryColorInfo(u.Kategori_Mess);
                        const qr = data.qrCodes.find((q) => q.QR_ID === u.QR_ID && q.Status === 'Aktif');
                        return (
                          <tr key={u.Master_Unit_ID} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-mono-tabular font-semibold text-slate-900">
                              {u.Wilayah}
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              {u.Nomor_Rumah} · <span className="font-normal text-slate-500">{u.Nama_Unit}</span>
                            </td>
                            <td className={`px-4 py-3 font-semibold ${cat.textClass}`}>
                              {u.Kategori_Mess}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-tabular">{u.Jumlah_Kamar}</td>
                            <td className="px-4 py-3 text-right font-mono-tabular">{u.Kapasitas_Maksimum}</td>
                            <td className="px-4 py-3">{u.Status_Unit}</td>
                            <td className="px-4 py-3 font-mono-tabular text-slate-600">{u.QR_Status}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                {qr && (
                                  <button
                                    type="button"
                                    onClick={() => onPreviewQr(u, qr)}
                                    className="font-semibold text-blue-700 hover:underline"
                                  >
                                    QR
                                  </button>
                                )}
                                {canManage && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openUnitEdit(u)}
                                      className="font-semibold text-slate-700 hover:underline"
                                    >
                                      Ubah
                                    </button>
                                    {u.Status_Unit !== 'Nonaktif' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (
                                            window.confirm(
                                              `Nonaktifkan Rumah ${u.Nomor_Rumah} dan QR Code-nya? Riwayat tetap tersimpan.`,
                                            )
                                          ) {
                                            void onDeactivateUnit(u.Master_Unit_ID);
                                          }
                                        }}
                                        aria-label={`Nonaktifkan ${u.Nomor_Rumah}`}
                                        className="text-red-600 hover:text-red-800"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="divide-y divide-slate-100 md:hidden">
                  {filteredUnits.slice(sliceStart, sliceStart + PAGE_SIZE).map((u) => {
                    const cat = getCategoryColorInfo(u.Kategori_Mess);
                    const qr = data.qrCodes.find((q) => q.QR_ID === u.QR_ID && q.Status === 'Aktif');
                    return (
                      <div key={u.Master_Unit_ID} className="space-y-2 p-4">
                        <div className="flex items-start justify-between">
                          <div>
                            <p className={`text-xs font-semibold ${cat.textClass}`}>
                              {u.Kategori_Mess} · {u.Wilayah}
                            </p>
                            <h4 className="text-base font-bold text-slate-900">
                              Rumah {u.Nomor_Rumah}
                            </h4>
                            <p className="text-xs text-slate-500">
                              {u.Jumlah_Kamar} Kamar · Kapasitas {u.Kapasitas_Maksimum} · {u.Status_Unit}
                            </p>
                          </div>
                          {qr && (
                            <button
                              type="button"
                              onClick={() => onPreviewQr(u, qr)}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-blue-700"
                            >
                              <QrCode className="h-4 w-4" />
                              QR
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}

        {activeTab === 'penghuni' && (
          <>
            {filteredPenghuni.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada data penghuni yang tercatat.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredPenghuni.slice(sliceStart, sliceStart + PAGE_SIZE).map((p) => (
                  <div
                    key={p.Penghuni_ID}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">{p.Nama}</p>
                      <p className="mt-0.5 text-slate-500">
                        {p.Jabatan || 'Karyawan'} · {p.Wilayah} / Rumah {p.Nomor_Rumah} · {p.Nomor_Kamar}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
                        ID: {p.Nomor_Identitas || p.Penghuni_ID} · Masuk {p.Tanggal_Masuk}
                      </p>
                    </div>
                    <span
                      className={`font-semibold ${
                        p.Status_Penghuni === 'Aktif' ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {p.Status_Penghuni}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'inventaris' && (
          <>
            {filteredInventaris.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada data inventaris rumah.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredInventaris.slice(sliceStart, sliceStart + PAGE_SIZE).map((inv) => (
                  <div
                    key={inv.Inventory_ID}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {inv.Nama_Barang}{' '}
                        <span className="font-mono-tabular text-xs font-normal text-slate-500">
                          ({inv.Jumlah} unit)
                        </span>
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {inv.Wilayah} / Rumah {inv.Nomor_Rumah} · {inv.Lokasi_Kamar} · Masuk{' '}
                        <span className="font-mono-tabular">{inv.Tanggal_Masuk_Barang}</span>
                      </p>
                    </div>
                    <span
                      className={`font-semibold ${
                        inv.Kondisi_Barang === 'Baik'
                          ? 'text-emerald-700'
                          : inv.Kondisi_Barang === 'Perlu Perbaikan'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {inv.Kondisi_Barang}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'qr-rumah' && (
          <>
            {filteredUnits.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada unit rumah yang memiliki QR Code.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredUnits.slice(sliceStart, sliceStart + PAGE_SIZE).map((u) => {
                  const qr = data.qrCodes.find((q) => q.QR_ID === u.QR_ID && q.Status === 'Aktif');
                  const cat = getCategoryColorInfo(u.Kategori_Mess);
                  return (
                    <div
                      key={u.Master_Unit_ID}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
                    >
                      <div>
                        <p className={`font-semibold ${cat.textClass}`}>
                          {u.Wilayah} · {u.Kategori_Mess}
                        </p>
                        <p className="text-sm font-bold text-slate-900">
                          Rumah {u.Nomor_Rumah}
                        </p>
                        <p className="font-mono-tabular text-[11px] text-slate-500">
                          {qr ? `${qr.QR_ID} · Dibuat ${qr.Created_At.slice(0, 10)}` : 'QR Belum Tersedia'}
                        </p>
                      </div>
                      {qr && (
                        <button
                          type="button"
                          onClick={() => onPreviewQr(u, qr)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <QrCode className="h-4 w-4" />
                          Preview / Cetak QR
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        </TabPanelTransition>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span className="font-mono-tabular">
              Halaman {safePage} dari {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 font-medium disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 font-medium disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Wilayah Modal */}
      {showWilayahModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tambah Wilayah Mess</h3>
              <button type="button" onClick={() => setShowWilayahModal(false)} aria-label="Tutup" className="h-10 w-10 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center">
                <X className="h-5 w-5" />
              </button>
            </div>
            {errorMsg && <p className="mb-3 rounded bg-red-50 p-2 text-xs text-red-700">{errorMsg}</p>}
            <form onSubmit={handleWilayahSubmit} className="space-y-3">
              <input required value={wKode} onChange={(e) => setWKode(e.target.value.toUpperCase())} placeholder="Kode Wilayah (contoh: K10)" className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <input required value={wNama} onChange={(e) => setWNama(e.target.value)} placeholder="Nama Wilayah (contoh: Kompleks K10)" className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <input value={wKet} onChange={(e) => setWKet(e.target.value)} placeholder="Keterangan lokasi" className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <button disabled={busy} type="submit" className="min-h-[44px] w-full rounded-lg bg-blue-700 text-sm font-semibold text-white">
                {busy ? 'Menyimpan...' : 'Simpan Wilayah'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Master Unit Modal */}
      {showUnitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">{uId ? 'Ubah Master Unit' : 'Tambah Master Unit'}</h3>
              <button type="button" onClick={() => setShowUnitModal(false)} aria-label="Tutup" className="h-10 w-10 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center">
                <X className="h-5 w-5" />
              </button>
            </div>
            {errorMsg && <p className="mb-3 rounded bg-red-50 p-2 text-xs text-red-700">{errorMsg}</p>}
            <form onSubmit={handleUnitSubmit} className="space-y-3">
              <select required value={uWilayah} onChange={(e) => setUWilayah(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">Pilih Wilayah</option>
                {data.wilayah.map((w) => (
                  <option key={w.Wilayah_ID} value={w.Kode_Wilayah}>{w.Kode_Wilayah} — {w.Nama_Wilayah}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input required value={uNomor} onChange={(e) => setUNomor(e.target.value.toUpperCase())} placeholder="Nomor Rumah (D1)" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input value={uNama} onChange={(e) => setUNama(e.target.value)} placeholder="Nama Unit" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <select value={uKategori} onChange={(e) => setUKategori(e.target.value as KategoriMess)} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="Mess Couple">Mess Couple</option>
                <option value="Mess Single">Mess Single</option>
                <option value="Mess MM">Mess MM</option>
                <option value="GH">GH</option>
              </select>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Jumlah Kamar</label>
                  <input type="number" min={1} max={12} value={uKamar} onChange={(e) => setUKamar(Number(e.target.value))} className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Kapasitas</label>
                  <input type="number" min={1} value={uKapasitas} onChange={(e) => setUKapasitas(Number(e.target.value))} className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </div>
              </div>
              <button disabled={busy} type="submit" className="min-h-[44px] w-full rounded-lg bg-blue-700 text-sm font-semibold text-white">
                {busy ? 'Menyimpan & Membuat QR...' : 'Simpan Unit & QR Otomatis'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Penghuni Modal */}
      {showPenghuniModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tambah Penghuni</h3>
              <button type="button" onClick={() => setShowPenghuniModal(false)} aria-label="Tutup" className="h-10 w-10 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center">
                <X className="h-5 w-5" />
              </button>
            </div>
            {errorMsg && <p className="mb-3 rounded bg-red-50 p-2 text-xs text-red-700">{errorMsg}</p>}
            <form onSubmit={handlePenghuniSubmit} className="space-y-3">
              <input required value={pNama} onChange={(e) => setPNama(e.target.value)} placeholder="Nama Lengkap" className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <div className="grid grid-cols-2 gap-3">
                <input value={pNik} onChange={(e) => setPNik(e.target.value)} placeholder="NIK / ID Karyawan" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input value={pJabatan} onChange={(e) => setPJabatan(e.target.value)} placeholder="Jabatan" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <select required value={pUnitId} onChange={(e) => setPUnitId(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">Pilih Rumah</option>
                {data.units.map((u) => (
                  <option key={u.Master_Unit_ID} value={u.Master_Unit_ID}>{u.Wilayah} / {u.Nomor_Rumah} ({u.Kategori_Mess})</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input value={pKamar} onChange={(e) => setPKamar(e.target.value)} placeholder="Kamar 1" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input type="date" value={pMasuk} onChange={(e) => setPMasuk(e.target.value)} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <select value={pStatus} onChange={(e) => setPStatus(e.target.value as 'Aktif' | 'Keluar' | 'Cuti')} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="Aktif">Aktif</option>
                <option value="Cuti">Cuti</option>
                <option value="Keluar">Keluar</option>
              </select>
              <button disabled={busy} type="submit" className="min-h-[44px] w-full rounded-lg bg-blue-700 text-sm font-semibold text-white">
                {busy ? 'Menyimpan...' : 'Simpan Penghuni'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Inventaris Modal */}
      {showInventarisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tambah Inventaris Rumah</h3>
              <button type="button" onClick={() => setShowInventarisModal(false)} aria-label="Tutup" className="h-10 w-10 rounded-lg text-slate-500 hover:bg-slate-100 flex items-center justify-center">
                <X className="h-5 w-5" />
              </button>
            </div>
            {errorMsg && <p className="mb-3 rounded bg-red-50 p-2 text-xs text-red-700">{errorMsg}</p>}
            <form onSubmit={handleInventarisSubmit} className="space-y-3">
              <select required value={iUnitId} onChange={(e) => setIUnitId(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                <option value="">Pilih Unit Rumah</option>
                {data.units.map((u) => (
                  <option key={u.Master_Unit_ID} value={u.Master_Unit_ID}>{u.Wilayah} / {u.Nomor_Rumah}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input required value={iNama} onChange={(e) => setINama(e.target.value)} placeholder="Nama Barang (AC, Kasur)" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input value={iKode} onChange={(e) => setIKode(e.target.value)} placeholder="Kode Barang" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input value={iKategori} onChange={(e) => setIKategori(e.target.value)} placeholder="Kategori" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input type="number" min={1} value={iJumlah} onChange={(e) => setIJumlah(Number(e.target.value))} className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input value={iKamar} onChange={(e) => setIKamar(e.target.value)} placeholder="Lokasi Kamar" className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Tanggal Masuk Barang</label>
                  <input type="date" value={iTanggalMasuk} onChange={(e) => setITanggalMasuk(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-600">Kondisi</label>
                  <select value={iKondisi} onChange={(e) => setIKondisi(e.target.value as KondisiBarang)} className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="Baik">Baik</option>
                    <option value="Perlu Perbaikan">Perlu Perbaikan</option>
                    <option value="Rusak">Rusak</option>
                    <option value="Tidak Tersedia">Tidak Tersedia</option>
                  </select>
                </div>
              </div>
              <input value={iKet} onChange={(e) => setIKet(e.target.value)} placeholder="Keterangan tambahan" className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              <LiveCameraCapture
                mode="documentation"
                label="Foto Barang Opsional (Kamera Langsung)"
                enableTimeMark
                nomorRumah={data.units.find((u) => u.Master_Unit_ID === iUnitId)?.Nomor_Rumah || '-'}
                namaBarang={iNama || 'Barang'}
                jenisDokumentasi="Inventaris Masuk"
                capturedDataUrl={iPhoto}
                onCaptureConfirmed={(res) => setIPhoto(res.dataUrl)}
              />
              <button disabled={busy} type="submit" className="min-h-[44px] w-full rounded-lg bg-blue-700 text-sm font-semibold text-white">
                {busy ? 'Menyimpan...' : 'Simpan Inventaris'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importPreview && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5" role="dialog" aria-modal="true">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Preview Import Excel</h3>
                <p className="mt-1 break-all text-xs text-slate-500">{importPreview.fileName}</p>
              </div>
              <button type="button" onClick={() => setImportPreview(null)} aria-label="Tutup" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
              <strong>Mode Merge aman:</strong> baris yang tidak ada di Excel tidak akan dihapus dari aplikasi. Sel kosong pada data lama juga tidak menimpa nilai yang sudah tersimpan. QR Code, foto dokumentasi, dan riwayat sistem dipertahankan.
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {([
                ['Master Unit', importPreview.result.summary.units],
                ['Penghuni', importPreview.result.summary.penghuni],
                ['Inventaris', importPreview.result.summary.inventaris],
              ] as const).map(([label, summary]) => (
                <div key={label} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-semibold text-slate-500">{label}</p>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div><p className="text-xl font-bold text-emerald-700">{summary.added}</p><p className="text-[11px] text-slate-500">Data baru</p></div>
                    <div className="text-right"><p className="text-xl font-bold text-blue-700">{summary.updated}</p><p className="text-[11px] text-slate-500">Diperbarui</p></div>
                  </div>
                </div>
              ))}
            </div>

            {importPreview.result.errors.length > 0 ? (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-sm font-bold text-red-800">Ditemukan {importPreview.result.errors.length} kesalahan. Data belum disimpan.</p>
                <div className="mt-2 max-h-52 space-y-2 overflow-y-auto">
                  {importPreview.result.errors.slice(0, 100).map((issue, index) => (
                    <p key={`${issue.sheet}-${issue.row}-${index}`} className="text-xs leading-5 text-red-800">
                      <strong>{issue.sheet}, baris {issue.row}:</strong> {issue.message}
                    </p>
                  ))}
                  {importPreview.result.errors.length > 100 && <p className="text-xs text-red-700">Dan {importPreview.result.errors.length - 100} kesalahan lainnya.</p>}
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                Pemeriksaan awal berhasil. Tidak ditemukan kesalahan pada data yang akan diimpor.
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setImportPreview(null)} className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Batal
              </button>
              <button
                type="button"
                onClick={() => void confirmExcelImport()}
                disabled={busy || !importPreview.result.success || (importPreview.result.summary.units.added + importPreview.result.summary.units.updated + importPreview.result.summary.penghuni.added + importPreview.result.summary.penghuni.updated + importPreview.result.summary.inventaris.added + importPreview.result.summary.inventaris.updated === 0)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileUp className="h-4 w-4" /> {busy ? 'Menyimpan...' : 'Konfirmasi Import'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
