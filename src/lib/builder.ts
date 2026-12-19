import type {
  BuilderObjectType,
  KategoriMess,
  MasterUnit,
  MapLayoutObject,
  RoomMaster,
} from '../types/housing';

export interface BuildingDimensions {
  width: number;
  depth: number;
  height: number;
  accentHex: string;
  roofHex: string;
}

export function snapToGrid(value: number, gridSize = 2, enabled = true): number {
  if (!enabled || gridSize <= 0) return Number(value.toFixed(2));
  return Math.round(value / gridSize) * gridSize;
}

export function getBuildingDimensions(
  kategori: KategoriMess,
  jumlahKamar: number,
): BuildingDimensions {
  const rooms = Math.max(1, Math.min(12, Math.floor(jumlahKamar || 1)));
  switch (kategori) {
    case 'Mess Couple':
      return {
        width: 4.5 + Math.min(rooms, 4) * 1.1,
        depth: 5.5,
        height: 3.4,
        accentHex: '#2563EB', // blue
        roofHex: '#1E40AF',
      };
    case 'Mess Single':
      return {
        width: 3.8 + Math.min(rooms, 4) * 0.9,
        depth: 4.4,
        height: 3.1,
        accentHex: '#059669', // emerald
        roofHex: '#065F46',
      };
    case 'Mess MM':
      return {
        width: 5.8 + Math.min(rooms, 6) * 1.1,
        depth: 6.8,
        height: 4.2,
        accentHex: '#4F46E5', // indigo
        roofHex: '#3730A3',
      };
    case 'GH':
      return {
        width: 6.2 + Math.min(rooms, 6) * 1.0,
        depth: 7.2,
        height: 4.0,
        accentHex: '#D97706', // amber
        roofHex: '#92400E',
      };
  }
}

export function getEnvironmentDimensions(type: Exclude<BuilderObjectType, 'Unit'>): {
  width: number;
  depth: number;
  height: number;
} {
  switch (type) {
    case 'Jalan Kompleks':
      return { width: 10, depth: 4, height: 0.12 };
    case 'Pos Keamanan':
      return { width: 3.2, depth: 3.2, height: 3.0 };
    case 'Taman':
      return { width: 8, depth: 8, height: 0.2 };
    case 'Pohon':
      return { width: 1.8, depth: 1.8, height: 4.6 };
    case 'Kantor Wilayah':
      return { width: 9, depth: 6.5, height: 4.5 };
  }
}

export function detectLayoutConflict(
  currentVersion: number,
  expectedVersion: number,
): boolean {
  return currentVersion !== expectedVersion;
}

export function generateDefaultRoomsForUnit(unit: Pick<
  MasterUnit,
  'Master_Unit_ID' | 'Wilayah' | 'Nomor_Rumah' | 'Jumlah_Kamar' | 'Kategori_Mess'
>): RoomMaster[] {
  const count = Math.max(1, Math.min(12, Math.floor(unit.Jumlah_Kamar || 1)));
  const capPerRoom = unit.Kategori_Mess === 'Mess Couple' ? 2 : 1;
  const cols = Math.ceil(Math.sqrt(count));
  const rooms: RoomMaster[] = [];

  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    rooms.push({
      Room_ID: `RM-${unit.Wilayah}-${unit.Nomor_Rumah}-${i + 1}`,
      Master_Unit_ID: unit.Master_Unit_ID,
      Wilayah: unit.Wilayah,
      Nomor_Rumah: unit.Nomor_Rumah,
      Nama_Kamar: `Kamar ${i + 1}`,
      Kapasitas: capPerRoom,
      Posisi_Denah: `${col},${row}`,
      Status_Kamar: 'Tersedia',
    });
  }

  return rooms;
}

export function rotateY90Degrees(currentRad: number): number {
  const step = Math.PI / 2;
  const next = currentRad + step;
  const normalized = ((next % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Number(normalized.toFixed(4));
}

export function extractUnitIdsInLayout(objects: MapLayoutObject[]): string[] {
  return objects
    .filter((obj) => obj.Object_Type === 'Unit' && obj.Master_Unit_ID)
    .map((obj) => obj.Master_Unit_ID);
}
