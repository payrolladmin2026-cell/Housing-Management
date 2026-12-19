import type {
  JenisPengajuan,
  LampiranRecord,
  PengajuanDetailRecord,
  PengajuanRecord,
  QRAccessLog,
  StatusPengajuan,
} from '../types/housing';

export interface ReportFilterCriteria {
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  wilayah?: string;
  nomorRumah?: string;
  jenisPengajuan?: JenisPengajuan | '';
  status?: StatusPengajuan | '';
  search?: string;
}

export interface ReportSummary {
  totalPengajuan: number;
  totalRumahMengajukan: number;
  totalFoto: number;
  byJenis: Record<string, number>;
  byStatus: Record<string, number>;
}

export interface ExcelReportRow {
  Nomor_Pengajuan: string;
  Tanggal: string;
  Nama_Pengaju: string;
  Jabatan: string;
  Wilayah: string;
  Nomor_Rumah: string;
  Nama_Barang: string;
  Lokasi_Kamar: string;
  Tanggal_Masuk_Barang: string;
  Kondisi: string;
  Jenis_Pengajuan: string;
  Keterangan: string;
  Status: string;
  Pemeriksa: string;
  Waktu_Pemeriksaan: string;
  Identitas_Lampiran_Foto: string;
}

export function normalizeDateKey(isoOrDate: string): string {
  if (!isoOrDate) return '';
  const match = isoOrDate.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

export function filterRequestsByCriteria(
  requests: PengajuanRecord[],
  details: PengajuanDetailRecord[],
  criteria: ReportFilterCriteria,
): PengajuanRecord[] {
  const detailMap = new Map<string, PengajuanDetailRecord[]>();
  for (const d of details) {
    const list = detailMap.get(d.Pengajuan_ID) || [];
    list.push(d);
    detailMap.set(d.Pengajuan_ID, list);
  }

  return requests.filter((req) => {
    const reqDate = normalizeDateKey(req.Tanggal_Pengajuan || req.Server_Received_At);
    if (criteria.startDate && reqDate && reqDate < criteria.startDate) return false;
    if (criteria.endDate && reqDate && reqDate > criteria.endDate) return false;
    if (criteria.wilayah && req.Wilayah.toUpperCase() !== criteria.wilayah.toUpperCase()) {
      return false;
    }
    if (
      criteria.nomorRumah &&
      req.Nomor_Rumah.toUpperCase() !== criteria.nomorRumah.toUpperCase()
    ) {
      return false;
    }
    if (criteria.jenisPengajuan && req.Jenis_Pengajuan !== criteria.jenisPengajuan) {
      return false;
    }
    if (criteria.status && req.Status !== criteria.status) {
      return false;
    }
    if (criteria.search && criteria.search.trim()) {
      const q = criteria.search.trim().toLowerCase();
      const itemNames = (detailMap.get(req.Pengajuan_ID) || [])
        .map((d) => `${d.Nama_Barang} ${d.Keterangan_Kerusakan}`.toLowerCase())
        .join(' ');
      const haystack = [
        req.Pengajuan_ID,
        req.Nama_Pengaju,
        req.Nomor_Rumah,
        req.Wilayah,
        itemNames,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function filterAttachmentsForRequests(
  filteredRequests: PengajuanRecord[],
  lampiran: LampiranRecord[],
  accessLogs: QRAccessLog[],
  criteria: ReportFilterCriteria,
): {
  lampiranFiltered: LampiranRecord[];
  selfiesFiltered: QRAccessLog[];
} {
  const requestIds = new Set(filteredRequests.map((r) => r.Pengajuan_ID));
  const houseKeys = new Set(
    filteredRequests.map((r) => `${r.Wilayah.toUpperCase()}::${r.Nomor_Rumah.toUpperCase()}`),
  );

  const lampiranFiltered = lampiran.filter((l) => {
    if (requestIds.has(l.Pengajuan_ID)) return true;
    const lDate = normalizeDateKey(l.Server_Received_At);
    if (criteria.startDate && lDate && lDate < criteria.startDate) return false;
    if (criteria.endDate && lDate && lDate > criteria.endDate) return false;
    if (criteria.wilayah && l.Wilayah.toUpperCase() !== criteria.wilayah.toUpperCase()) {
      return false;
    }
    if (
      criteria.nomorRumah &&
      l.Nomor_Rumah.toUpperCase() !== criteria.nomorRumah.toUpperCase()
    ) {
      return false;
    }
    return requestIds.size === 0 ? false : requestIds.has(l.Pengajuan_ID);
  });

  const selfiesFiltered = accessLogs.filter((log) => {
    if (!log.Selfie_File_ID) return false;
    const logDate = normalizeDateKey(log.Server_Received_At);
    if (criteria.startDate && logDate && logDate < criteria.startDate) return false;
    if (criteria.endDate && logDate && logDate > criteria.endDate) return false;
    if (criteria.wilayah && log.Wilayah.toUpperCase() !== criteria.wilayah.toUpperCase()) {
      return false;
    }
    if (
      criteria.nomorRumah &&
      log.Nomor_Rumah.toUpperCase() !== criteria.nomorRumah.toUpperCase()
    ) {
      return false;
    }
    if (houseKeys.size > 0) {
      return houseKeys.has(`${log.Wilayah.toUpperCase()}::${log.Nomor_Rumah.toUpperCase()}`);
    }
    return false;
  });

  return { lampiranFiltered, selfiesFiltered };
}

export function buildReportSummary(
  filteredRequests: PengajuanRecord[],
  lampiranFiltered: LampiranRecord[],
  selfiesFiltered: QRAccessLog[],
): ReportSummary {
  const uniqueHouses = new Set(
    filteredRequests.map((r) => `${r.Wilayah}::${r.Nomor_Rumah}`),
  );
  const byJenis: Record<string, number> = {};
  const byStatus: Record<string, number> = {};

  for (const r of filteredRequests) {
    byJenis[r.Jenis_Pengajuan] = (byJenis[r.Jenis_Pengajuan] || 0) + 1;
    byStatus[r.Status] = (byStatus[r.Status] || 0) + 1;
  }

  return {
    totalPengajuan: filteredRequests.length,
    totalRumahMengajukan: uniqueHouses.size,
    totalFoto: lampiranFiltered.length + selfiesFiltered.length,
    byJenis,
    byStatus,
  };
}

export function buildExcelRows(
  filteredRequests: PengajuanRecord[],
  details: PengajuanDetailRecord[],
  lampiran: LampiranRecord[],
): ExcelReportRow[] {
  const detailMap = new Map<string, PengajuanDetailRecord[]>();
  for (const d of details) {
    const arr = detailMap.get(d.Pengajuan_ID) || [];
    arr.push(d);
    detailMap.set(d.Pengajuan_ID, arr);
  }

  const fileMap = new Map<string, string[]>();
  for (const l of lampiran) {
    const arr = fileMap.get(l.Pengajuan_ID) || [];
    arr.push(l.Nama_File || l.Drive_File_ID);
    fileMap.set(l.Pengajuan_ID, arr);
  }

  const rows: ExcelReportRow[] = [];
  for (const req of filteredRequests) {
    const reqDetails = detailMap.get(req.Pengajuan_ID) || [];
    const files = (fileMap.get(req.Pengajuan_ID) || []).join(', ');
    if (reqDetails.length === 0) {
      rows.push({
        Nomor_Pengajuan: req.Pengajuan_ID,
        Tanggal: req.Tanggal_Pengajuan,
        Nama_Pengaju: req.Nama_Pengaju,
        Jabatan: req.Jabatan,
        Wilayah: req.Wilayah,
        Nomor_Rumah: req.Nomor_Rumah,
        Nama_Barang: '-',
        Lokasi_Kamar: '-',
        Tanggal_Masuk_Barang: '-',
        Kondisi: '-',
        Jenis_Pengajuan: req.Jenis_Pengajuan,
        Keterangan: req.Catatan_Pemeriksaan || '-',
        Status: req.Status,
        Pemeriksa: req.Pemeriksa || '-',
        Waktu_Pemeriksaan: req.Waktu_Pemeriksaan || '-',
        Identitas_Lampiran_Foto: files || '-',
      });
    } else {
      for (const d of reqDetails) {
        rows.push({
          Nomor_Pengajuan: req.Pengajuan_ID,
          Tanggal: req.Tanggal_Pengajuan,
          Nama_Pengaju: req.Nama_Pengaju,
          Jabatan: req.Jabatan,
          Wilayah: req.Wilayah,
          Nomor_Rumah: req.Nomor_Rumah,
          Nama_Barang: d.Nama_Barang,
          Lokasi_Kamar: d.Lokasi_Kamar,
          Tanggal_Masuk_Barang: d.Tanggal_Masuk_Barang,
          Kondisi: d.Kondisi_Barang,
          Jenis_Pengajuan: req.Jenis_Pengajuan,
          Keterangan: d.Keterangan_Kerusakan,
          Status: req.Status,
          Pemeriksa: req.Pemeriksa || '-',
          Waktu_Pemeriksaan: req.Waktu_Pemeriksaan || '-',
          Identitas_Lampiran_Foto: files || '-',
        });
      }
    }
  }
  return rows;
}

export function formatCompactTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '00000000_000000';
  }
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}

export function sanitizeFileSegment(segment: string): string {
  return (segment || 'Item')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Item';
}

export function buildPhotoZipPath(params: {
  wilayah: string;
  nomorRumah: string;
  tipe: 'Selfie' | 'Inventaris';
  namaBarang?: string;
  timestampIso: string;
}): string {
  const wilayah = sanitizeFileSegment(params.wilayah);
  const house = sanitizeFileSegment(params.nomorRumah);
  const ts = formatCompactTimestamp(params.timestampIso);
  const fileName =
    params.tipe === 'Selfie'
      ? `${house}_Selfie_${ts}.jpg`
      : `${house}_Inventaris_${sanitizeFileSegment(params.namaBarang || 'Barang')}_${ts}.jpg`;

  return `Management_Mess_Housing/Lampiran_Foto/${wilayah}/${house}/${fileName}`;
}

export function generateRequestId(
  nomorRumah: string,
  dateIso: string,
  existingIds: string[],
): string {
  const house = sanitizeFileSegment(nomorRumah).toUpperCase();
  const compactDate = normalizeDateKey(dateIso).replace(/-/g, '') || '20261216';
  const prefix = `REQ-${house}-${compactDate}-`;
  let maxSeq = 0;
  for (const id of existingIds) {
    if (id.startsWith(prefix)) {
      const seq = Number.parseInt(id.slice(prefix.length), 10);
      if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function formatTimeMarkLines(params: {
  nomorRumah: string;
  namaBarang?: string;
  jenisDokumentasi: string;
  serverTimeIso: string;
}): string[] {
  const date = new Date(params.serverTimeIso);
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const tanggal = validDate.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const waktu = validDate.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  return [
    `MANAGEMENT MESS HOUSING`,
    `Rumah: ${params.nomorRumah} | ${params.jenisDokumentasi}`,
    params.namaBarang ? `Barang: ${params.namaBarang}` : 'Dokumentasi Resmi',
    `Server Time: ${tanggal} ${waktu} WIB/UTC`,
  ];
}
