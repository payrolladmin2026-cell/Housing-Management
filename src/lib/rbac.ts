import type { AppMenuKey, StaffUser, UserRole } from '../types/housing';

export interface RolePermissions {
  canViewDashboard: boolean;
  canViewHouses: boolean;
  canManageHouses: boolean;
  canEditBuilderMap: boolean;
  canSaveLayout: boolean;
  canViewMonitoring: boolean;
  canUpdateMonitoringStatus: boolean;
  canDownloadReports: boolean;
  canManageApiSettings: boolean;
  canManageSystemSettings: boolean;
  canManageUsers: boolean;
}

const ROLE_MATRIX: Record<UserRole, RolePermissions> = {
  KTU: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true, // scoped to wilayah
    canEditBuilderMap: false,
    canSaveLayout: false,
    canViewMonitoring: true, // scoped to wilayah
    canUpdateMonitoringStatus: true, // scoped to wilayah
    canDownloadReports: true, // scoped to wilayah
    canManageApiSettings: false,
    canManageSystemSettings: false,
    canManageUsers: false,
  },
  PA: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: false,
    canManageSystemSettings: false,
    canManageUsers: false,
  },
  HROps: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: false,
    canManageSystemSettings: true,
    canManageUsers: false,
  },
  Admin: {
    canViewDashboard: true,
    canViewHouses: true,
    canManageHouses: true,
    canEditBuilderMap: true,
    canSaveLayout: true,
    canViewMonitoring: true,
    canUpdateMonitoringStatus: true,
    canDownloadReports: true,
    canManageApiSettings: true,
    canManageSystemSettings: true,
    canManageUsers: true,
  },
};

export function getRolePermissions(role: UserRole): RolePermissions {
  return ROLE_MATRIX[role];
}

export function canAccessMenu(role: UserRole, menu: AppMenuKey): boolean {
  const perms = getRolePermissions(role);
  switch (menu) {
    case 'dashboard':
      return perms.canViewDashboard;
    case 'manajemen-rumah':
      return perms.canViewHouses;
    case 'builder-map':
      return true; // View mode is accessible; edit is controlled by canEditBuilderMap
    case 'monitoring':
      return perms.canViewMonitoring;
    case 'laporan':
      return perms.canDownloadReports;
    case 'pengaturan':
      return perms.canManageSystemSettings || perms.canManageApiSettings || perms.canManageUsers;
  }
}

export function parseAllowedWilayah(wilayahField: string): string[] | 'ALL' {
  const trimmed = (wilayahField || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') {
    return 'ALL';
  }
  return trimmed
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
}

export function canAccessWilayah(user: Pick<StaffUser, 'Role' | 'Wilayah'>, targetWilayah: string): boolean {
  if (user.Role === 'Admin') return true;
  const allowed = parseAllowedWilayah(user.Wilayah);
  if (allowed === 'ALL') return true;
  return allowed.includes((targetWilayah || '').trim().toUpperCase());
}

export function filterByWilayahScope<T extends { Wilayah?: string; Kode_Wilayah?: string }>(
  user: Pick<StaffUser, 'Role' | 'Wilayah'>,
  rows: T[],
): T[] {
  if (user.Role === 'Admin') return rows;
  const allowed = parseAllowedWilayah(user.Wilayah);
  if (allowed === 'ALL') return rows;
  return rows.filter((row) => {
    const code = (row.Wilayah || row.Kode_Wilayah || '').trim().toUpperCase();
    return allowed.includes(code);
  });
}
