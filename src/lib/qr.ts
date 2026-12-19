import type { KategoriMess } from '../types/housing';

export interface CategoryColorInfo {
  label: KategoriMess;
  badgeText: string;
  hex: string;
  textClass: string;
  borderClass: string;
  surfaceClass: string;
}

const CATEGORY_MAP: Record<KategoriMess, CategoryColorInfo> = {
  'Mess Couple': {
    label: 'Mess Couple',
    badgeText: 'Couple',
    hex: '#2563EB',
    textClass: 'text-blue-700',
    borderClass: 'border-blue-200',
    surfaceClass: 'bg-blue-50',
  },
  'Mess Single': {
    label: 'Mess Single',
    badgeText: 'Single',
    hex: '#059669',
    textClass: 'text-emerald-700',
    borderClass: 'border-emerald-200',
    surfaceClass: 'bg-emerald-50',
  },
  'Mess MM': {
    label: 'Mess MM',
    badgeText: 'Mess MM',
    hex: '#4F46E5',
    textClass: 'text-indigo-700',
    borderClass: 'border-indigo-200',
    surfaceClass: 'bg-indigo-50',
  },
  GH: {
    label: 'GH',
    badgeText: 'Guest House',
    hex: '#D97706',
    textClass: 'text-amber-700',
    borderClass: 'border-amber-200',
    surfaceClass: 'bg-amber-50',
  },
};

export function getCategoryColorInfo(kategori: KategoriMess): CategoryColorInfo {
  return CATEGORY_MAP[kategori] || CATEGORY_MAP['Mess Single'];
}

export function buildQrAccessUrl(baseOrigin: string, qrId: string, rawToken: string): string {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    qr: qrId,
    t: rawToken,
  });
  return `${cleanOrigin}/?${params.toString()}`;
}

export function parseQrUrlParams(urlOrQuery: string): { qrId: string; token: string } | null {
  try {
    let search = urlOrQuery.trim();
    if (search.startsWith('http://') || search.startsWith('https://')) {
      const parsed = new URL(search);
      search = parsed.search;
    } else if (search.includes('?')) {
      search = search.slice(search.indexOf('?'));
    } else if (!search.startsWith('?')) {
      search = `?${search}`;
    }

    const params = new URLSearchParams(search);
    const qrId = (params.get('qr') || params.get('qrId') || '').trim();
    const token = (params.get('t') || params.get('token') || '').trim();
    if (!qrId || !token) return null;
    return { qrId, token };
  } catch {
    return null;
  }
}

export function validateQrHouseMatch(params: {
  expectedUnitId: string;
  expectedNomorRumah: string;
  submittedUnitId: string;
  submittedNomorRumah: string;
}): boolean {
  const expId = (params.expectedUnitId || '').trim();
  const subId = (params.submittedUnitId || '').trim();
  const expHouse = (params.expectedNomorRumah || '').trim().toUpperCase();
  const subHouse = (params.submittedNomorRumah || '').trim().toUpperCase();
  if (!expId || !subId || !expHouse || !subHouse) return false;
  return expId === subId && expHouse === subHouse;
}
