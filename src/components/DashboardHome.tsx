import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  MapPin,
  Package,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { HousingDatabaseState, KategoriMess, AppMenuKey } from '../types/housing';

type TrendPoint = { label: string; value: number };

function parseDate(value?: string): Date | null {
  if (!value) return null;
  const input = value.trim();
  if (!input) return null;

  let match = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  match = input.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
  if (match) {
    const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('id-ID').format(value);
}

function formatDate(value?: string): string {
  const date = parseDate(value);
  return date
    ? new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date)
    : value || 'Tanggal belum tersedia';
}

function MetricCard({
  title,
  value,
  description,
  icon: Icon,
  tone,
}: {
  title: string;
  value: number | string;
  description: string;
  icon: typeof Building2;
  tone: 'blue' | 'emerald' | 'amber' | 'violet';
}) {
  const tones = {
    blue: {
      icon: 'bg-blue-50 text-blue-700',
      glow: 'from-blue-50/80',
      label: 'text-blue-700',
    },
    emerald: {
      icon: 'bg-emerald-50 text-emerald-700',
      glow: 'from-emerald-50/80',
      label: 'text-emerald-700',
    },
    amber: {
      icon: 'bg-amber-50 text-amber-700',
      glow: 'from-amber-50/80',
      label: 'text-amber-700',
    },
    violet: {
      icon: 'bg-violet-50 text-violet-700',
      glow: 'from-violet-50/80',
      label: 'text-violet-700',
    },
  };

  return (
    <article className={`dashboard-card relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br ${tones[tone].glow} via-white to-white p-5 shadow-sm shadow-slate-200/40`}>
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-500">{title}</p>
          <p className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatNumber(Number(value))}
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{description}</p>
        </div>
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tones[tone].icon}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
      <div className={`absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br ${tones[tone].glow} to-transparent opacity-70 blur-xl`} />
    </article>
  );
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const maxValue = Math.max(1, ...points.map((point) => point.value));
  const coordinates = points.map((point, index) => ({
    x: 38 + index * (644 / Math.max(points.length - 1, 1)),
    y: 158 - (point.value / maxValue) * 112,
  }));

  const linePath = coordinates
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');

  const areaPath = coordinates.length
    ? `${linePath} L ${coordinates[coordinates.length - 1].x} 174 L ${coordinates[0].x} 174 Z`
    : '';

  return (
    <div className="w-full">
      <svg
        viewBox="0 0 720 210"
        role="img"
        aria-label="Grafik tren jumlah pengajuan enam bulan terakhir"
        className="w-full overflow-visible"
      >
        <defs>
          <linearGradient id="dashboardTrendFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity=".22" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[46, 88, 130, 174].map((y) => (
          <line key={y} x1="30" x2="690" y1={y} y2={y} stroke="#E9EFF7" strokeDasharray="4 5" />
        ))}
        <path d={areaPath} fill="url(#dashboardTrendFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="#2563EB"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coordinates.map((point, index) => (
          <circle key={index} cx={point.x} cy={point.y} r="4.5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2.5" />
        ))}
        {points.map((point, index) => (
          <text
            key={point.label}
            x={coordinates[index]?.x ?? 0}
            y="198"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="11"
          >
            {point.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function CapacityRing({ percentage }: { percentage: number }) {
  const circumference = 2 * Math.PI * 43;
  const progress = Math.min(100, Math.max(0, percentage));

  return (
    <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
      <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
        <circle cx="55" cy="55" r="43" fill="none" stroke="#E8EEF7" strokeWidth="9" />
        <circle
          cx="55"
          cy="55"
          r="43"
          fill="none"
          stroke="#2563EB"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${circumference * progress / 100} ${circumference}`}
        />
      </svg>
      <div className="absolute text-center">
        <p className="font-display text-2xl font-bold text-slate-900 tabular-nums">{percentage}%</p>
        <p className="mt-0.5 text-[10px] font-medium text-slate-500">Terpakai</p>
      </div>
    </div>
  );
}

export function DashboardHome({
  data,
  onNavigate,
}: {
  data: HousingDatabaseState;
  onNavigate: (menu: AppMenuKey) => void;
}) {
  const activeUnits = data.units.filter((unit) => unit.Status_Unit !== 'Nonaktif');
  const availableUnits = activeUnits.filter((unit) => unit.Status_Unit === 'Tersedia');
  const occupiedUnits = activeUnits.filter((unit) => unit.Status_Unit === 'Terisi');
  const maintenanceUnits = activeUnits.filter((unit) => unit.Status_Unit === 'Perbaikan');

  const activeResidents = data.penghuni.filter((person) => person.Status_Penghuni === 'Aktif');

  const damagedItems = data.inventaris.filter(
    (item) => item.Kondisi_Barang === 'Perlu Perbaikan' || item.Kondisi_Barang === 'Rusak',
  );

  const openRequests = data.pengajuan.filter(
    (request) =>
      request.Status === 'Baru' ||
      request.Status === 'Dalam Pemeriksaan' ||
      request.Status === 'Dalam Tindak Lanjut',
  );

  const newRequests = data.pengajuan.filter((request) => request.Status === 'Baru').length;
  const reviewRequests = data.pengajuan.filter(
    (request) => request.Status === 'Dalam Pemeriksaan',
  ).length;

  const totalCapacity = activeUnits.reduce(
    (sum, unit) => sum + Math.max(0, unit.Kapasitas_Maksimum || 0),
    0,
  );

  const capacityRate = totalCapacity > 0
    ? Math.round((activeResidents.length / totalCapacity) * 100)
    : 0;

  const categories: KategoriMess[] = ['Mess Couple', 'Mess Single', 'Mess MM', 'GH'];
  const categoryColors = ['#2563EB', '#0D9488', '#8B5CF6', '#D97706'];

  const categoryStats = categories.map((category, index) => ({
    name: category,
    count: activeUnits.filter((unit) => unit.Kategori_Mess === category).length,
    color: categoryColors[index],
  }));

  const regionStats = data.wilayah
    .map((region) => {
      const code = region.Kode_Wilayah || region.Wilayah_ID;
      const count = activeUnits.filter((unit) => unit.Wilayah === code).length;
      return {
        name: region.Nama_Wilayah || code,
        code,
        count,
      };
    })
    .filter((region) => region.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const monthBase = new Date();
  const monthList = Array.from({ length: 6 }, (_, index) =>
    new Date(monthBase.getFullYear(), monthBase.getMonth() - 5 + index, 1),
  );

  const monthlyTrend: TrendPoint[] = monthList.map((month) => {
    const value = data.pengajuan.filter((request) => {
      const date = parseDate(
        request.Tanggal_Pengajuan || request.Server_Received_At || request.Created_At,
      );
      return date && date.getFullYear() === month.getFullYear() && date.getMonth() === month.getMonth();
    }).length;

    return {
      label: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(month),
      value,
    };
  });

  const trendTotal = monthlyTrend.reduce((sum, point) => sum + point.value, 0);

  const recentRequests = [...data.pengajuan]
    .sort((a, b) => {
      const dateA = parseDate(a.Server_Received_At || a.Created_At || a.Tanggal_Pengajuan)?.getTime() ?? 0;
      const dateB = parseDate(b.Server_Received_At || b.Created_At || b.Tanggal_Pengajuan)?.getTime() ?? 0;
      return dateB - dateA;
    })
    .slice(0, 5);

  const requestStatus: Array<{ label: string; count: number; color: string }> = [
    { label: 'Baru', count: data.pengajuan.filter((item) => item.Status === 'Baru').length, color: '#2563EB' },
    { label: 'Dalam Pemeriksaan', count: reviewRequests, color: '#D97706' },
    { label: 'Dalam Tindak Lanjut', count: data.pengajuan.filter((item) => item.Status === 'Dalam Tindak Lanjut').length, color: '#8B5CF6' },
    { label: 'Selesai', count: data.pengajuan.filter((item) => item.Status === 'Selesai').length, color: '#059669' },
  ];

  const todayLabel = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="dashboard-page space-y-6 pb-4">
      {/* Page heading */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-700">
              Management Overview
            </p>
          </div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Ringkasan Operasional
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-500 sm:text-sm">
            Pantau unit hunian, penghuni, inventaris, dan aktivitas pengajuan dalam satu tampilan.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <CalendarDays className="h-4 w-4 text-blue-600" />
          {todayLabel}
        </div>
      </div>

      {/* Hero banner */}
      <section className="relative overflow-hidden rounded-3xl border border-blue-100 bg-gradient-to-br from-white via-white to-blue-50/90 p-5 shadow-sm shadow-blue-100/50 sm:p-7">
        <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-blue-200/40 blur-3xl" />
        <div className="absolute -bottom-28 right-1/3 h-52 w-52 rounded-full bg-cyan-100/50 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white/80 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 shadow-sm">
              <Activity className="h-3.5 w-3.5" />
              Operational Intelligence
            </span>
            <h3 className="mt-4 font-display text-xl font-bold leading-tight text-slate-900 sm:text-2xl">
              Kendali hunian yang lebih terukur dan efisien.
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
              Ringkasan ini dihitung dari data unit, penghuni, inventaris, dan pengajuan yang tersedia pada sistem.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('manajemen-rumah')}
              className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white shadow-lg shadow-blue-700/20 transition-all hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow-blue-700/30"
            >
              Kelola Unit & Inventaris
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-white/80 bg-white/75 p-4 shadow-sm backdrop-blur-md md:min-w-[240px]">
            <CapacityRing percentage={capacityRate} />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">Pemanfaatan Kapasitas</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                {formatNumber(activeResidents.length)} penghuni dari {formatNumber(totalCapacity)} kapasitas tempat.
              </p>
              <p className="mt-2 text-[10px] font-semibold text-blue-700">
                {totalCapacity > 0 ? `${Math.max(0, totalCapacity - activeResidents.length)} kapasitas tersisa` : 'Kapasitas belum tersedia'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* KPI cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="Total Unit Aktif"
          value={activeUnits.length}
          description={`${availableUnits.length} tersedia · ${occupiedUnits.length} terisi · ${maintenanceUnits.length} perbaikan`}
          icon={Building2}
          tone="blue"
        />
        <MetricCard
          title="Penghuni Aktif"
          value={activeResidents.length}
          description={`Dari kapasitas ${formatNumber(totalCapacity)} tempat`}
          icon={Users}
          tone="emerald"
        />
        <MetricCard
          title="Inventaris Bermasalah"
          value={damagedItems.length}
          description={`Dari ${formatNumber(data.inventaris.length)} item tercatat`}
          icon={Package}
          tone="amber"
        />
        <MetricCard
          title="Pengajuan Terbuka"
          value={openRequests.length}
          description={`${newRequests} baru · ${reviewRequests} dalam pemeriksaan`}
          icon={ClipboardList}
          tone="violet"
        />
      </section>

      {/* Trend and category */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <article className="dashboard-card rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 xl:col-span-2 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Analitik Aktivitas</p>
              <h3 className="mt-1 font-display text-base font-bold text-slate-900">Tren Pengajuan</h3>
              <p className="mt-1 text-xs text-slate-500">Jumlah pengajuan selama enam bulan terakhir</p>
            </div>
            <div className="rounded-xl bg-blue-50 px-3 py-2 text-right">
              <p className="text-xl font-bold text-blue-700 tabular-nums">{formatNumber(trendTotal)}</p>
              <p className="text-[10px] font-medium text-slate-500">Total periode grafik</p>
            </div>
          </div>
          <div className="mt-5">
            <TrendChart points={monthlyTrend} />
          </div>
          {trendTotal === 0 && (
            <p className="mt-1 text-center text-[11px] text-slate-400">
              Belum ada pengajuan pada periode grafik ini.
            </p>
          )}
        </article>

        <article className="dashboard-card rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40 sm:p-6">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-700">Komposisi Hunian</p>
          <h3 className="mt-1 font-display text-base font-bold text-slate-900">Kategori Mess</h3>
          <p className="mt-1 text-xs text-slate-500">Distribusi unit aktif berdasarkan kategori</p>
          <div className="mt-5 space-y-4">
            {categoryStats.map((item) => {
              const percentage = activeUnits.length > 0
                ? Math.round((item.count / activeUnits.length) * 100)
                : 0;
              return (
                <div key={item.name}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700">{item.name}</span>
                    <span className="font-mono-tabular text-slate-500">
                      {formatNumber(item.count)} · {percentage}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${percentage}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
            <span className="text-slate-500">Total unit aktif</span>
            <span className="font-bold text-slate-900">{formatNumber(activeUnits.length)} unit</span>
          </div>
        </article>
      </section>

      {/* Region, unit status and request status */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <article className="dashboard-card rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-blue-600" />
            <h3 className="font-display text-sm font-bold text-slate-900">Distribusi Wilayah</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Wilayah dengan jumlah unit aktif terbanyak</p>
          {regionStats.length === 0 ? (
            <p className="mt-5 rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
              Data wilayah belum tersedia.
            </p>
          ) : (
            <div className="mt-5 space-y-4">
              {regionStats.map((region) => (
                <div key={region.code}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-slate-700">{region.name}</span>
                    <span className="font-mono-tabular text-slate-500">{region.count} unit</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-400"
                      style={{ width: `${Math.round((region.count / Math.max(...regionStats.map((item) => item.count), 1)) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="dashboard-card rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-600" />
            <h3 className="font-display text-sm font-bold text-slate-900">Status Unit</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Kondisi operasional unit hunian</p>
          <div className="mt-5 space-y-3">
            {[
              { label: 'Tersedia', count: availableUnits.length, color: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50' },
              { label: 'Terisi', count: occupiedUnits.length, color: 'bg-blue-500', text: 'text-blue-700', bg: 'bg-blue-50' },
              { label: 'Perbaikan', count: maintenanceUnits.length, color: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50' },
            ].map((item) => (
              <div key={item.label} className={`flex items-center justify-between rounded-xl ${item.bg} px-3 py-3`}>
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${item.color}`} />
                  <span className={`text-xs font-semibold ${item.text}`}>{item.label}</span>
                </div>
                <span className={`text-sm font-bold tabular-nums ${item.text}`}>{formatNumber(item.count)}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="dashboard-card rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-blue-600" />
            <h3 className="font-display text-sm font-bold text-slate-900">Status Pengajuan</h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">Ringkasan seluruh status pengajuan</p>
          <div className="mt-5 space-y-3">
            {requestStatus.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                  <span className="truncate text-slate-600">{item.label}</span>
                </div>
                <span className="font-mono-tabular font-bold text-slate-800">{formatNumber(item.count)}</span>
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* Recent requests */}
      <section className="dashboard-card overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <Clock3 className="h-4 w-4 text-blue-600" />
              <h3 className="font-display text-sm font-bold text-slate-900">Aktivitas Pengajuan Terbaru</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">Lima pengajuan terakhir yang tercatat pada sistem</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('monitoring')}
            className="inline-flex min-h-[38px] items-center gap-1 self-start rounded-lg px-3 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-50 sm:self-auto"
          >
            Lihat monitoring
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {recentRequests.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-400">
              <ClipboardList className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-700">Belum ada aktivitas pengajuan</p>
            <p className="mt-1 text-xs text-slate-500">Data pengajuan terbaru akan tampil di bagian ini.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentRequests.map((request) => {
              const statusTone =
                request.Status === 'Selesai' || request.Status === 'Disetujui'
                  ? 'bg-emerald-50 text-emerald-700'
                  : request.Status === 'Ditolak'
                    ? 'bg-rose-50 text-rose-700'
                    : request.Status === 'Baru'
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-amber-50 text-amber-700';

              return (
                <div
                  key={request.Pengajuan_ID}
                  className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                      <Package className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {request.Nama_Pengaju || 'Pengaju'} · Rumah {request.Nomor_Rumah || '-'}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-slate-500">
                        {request.Wilayah} · {request.Jenis_Pengajuan} · {request.Pengajuan_ID}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {formatDate(request.Tanggal_Pengajuan || request.Server_Received_At)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${statusTone}`}>
                      {request.Status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Footer insight */}
      <div className="flex flex-col gap-2 rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-blue-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-700" />
          <span className="font-semibold">Ringkasan berdasarkan data sistem yang tersedia.</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-medium text-blue-700">
          <span>{formatNumber(data.wilayah.length)} wilayah</span>
          <span>{formatNumber(data.units.length)} unit tercatat</span>
          <span>{formatNumber(data.inventaris.length)} inventaris</span>
        </div>
      </div>
    </div>
  );
}
