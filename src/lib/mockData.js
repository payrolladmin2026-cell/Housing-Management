const now = new Date().toISOString()

export const seedData = {
  Wilayah: [
    { id: 'W-K10', site: 'Site A', name: 'Wilayah K10', code: 'K10', description: 'Area hunian utama', sort: 1, createdAt: now },
    { id: 'W-K13', site: 'Site A', name: 'Wilayah K13', code: 'K13', description: 'Area mess karyawan', sort: 2, createdAt: now },
    { id: 'W-BKL', site: 'Site B', name: 'Kompleks Bengkel', code: 'BKL', description: 'Hunian area bengkel', sort: 3, createdAt: now },
  ],
  Bangunan_3D: [
    { id: 'B-K10-01', wilayahId: 'W-K10', type: 'couple', label: 'Couple 01', x: -4, z: -2, rotation: 0, width: 2.7, depth: 2.15 },
    { id: 'B-K10-02', wilayahId: 'W-K10', type: 'single', label: 'Single 02', x: 0, z: -2, rotation: 0, width: 1.8, depth: 2 },
    { id: 'B-K10-03', wilayahId: 'W-K10', type: 'executive', label: 'MM / GM 03', x: 4, z: -2, rotation: 0, width: 2.5, depth: 2.35 },
    { id: 'B-K10-04', wilayahId: 'W-K10', type: 'couple', label: 'Couple 04', x: -4, z: 2, rotation: 0, width: 2.7, depth: 2.15 },
    { id: 'B-K10-05', wilayahId: 'W-K10', type: 'single', label: 'Single 05', x: 0, z: 2, rotation: 0, width: 1.8, depth: 2 },
    { id: 'B-K10-06', wilayahId: 'W-K10', type: 'guard', label: 'Pos Satpam', x: 5.1, z: 4.5, rotation: 0, width: 1.5, depth: 1.5 },
    { id: 'B-K10-07', wilayahId: 'W-K10', type: 'office', label: 'Kantor Wilayah', x: -5.1, z: 4.5, rotation: 0, width: 2.1, depth: 1.7 },
    { id: 'B-K10-08', wilayahId: 'W-K10', type: 'tree', label: 'Pohon', x: 2.8, z: 4, rotation: 0 },
    { id: 'B-K10-09', wilayahId: 'W-K10', type: 'tree', label: 'Pohon', x: 3.8, z: 4.9, rotation: 0 },
    { id: 'B-K10-10', wilayahId: 'W-K10', type: 'road', label: 'Jalan', x: 0, z: 0.1, rotation: 0, width: 12, depth: 1.25 },
  ],
  Pintu_Unit: [
    { id: 'D-K10-01-L', buildingId: 'B-K10-01', doorCode: 'D1', side: 'left', capacity: 2, type: 'couple' },
    { id: 'D-K10-01-R', buildingId: 'B-K10-01', doorCode: 'D2', side: 'right', capacity: 2, type: 'couple' },
    { id: 'D-K10-02', buildingId: 'B-K10-02', doorCode: 'S02', side: 'center', capacity: 2, type: 'single' },
    { id: 'D-K10-03', buildingId: 'B-K10-03', doorCode: 'MM03', side: 'center', capacity: 2, type: 'executive' },
    { id: 'D-K10-04-L', buildingId: 'B-K10-04', doorCode: 'D1', side: 'left', capacity: 3, type: 'couple' },
    { id: 'D-K10-04-R', buildingId: 'B-K10-04', doorCode: 'D2', side: 'right', capacity: 2, type: 'couple' },
    { id: 'D-K10-05', buildingId: 'B-K10-05', doorCode: 'S05', side: 'center', capacity: 2, type: 'single' },
  ],
  Penghuni: [
    { id: 'P-001', doorId: 'D-K10-01-L', name: 'Andi Saputra', nik: '6201011201900001', position: 'Mandor Proses', department: 'PROSES 1', familyStatus: 'Sharing', checkIn: '2026-10-12', active: true },
    { id: 'P-002', doorId: 'D-K10-01-L', name: 'Rudi Hartono', nik: '6201011801880002', position: 'Operator', department: 'PROSES 1', familyStatus: 'Lajang', checkIn: '2026-11-01', active: true },
    { id: 'P-003', doorId: 'D-K10-01-R', name: 'Fajar Pratama', nik: '6201010301920003', position: 'Asisten', department: 'BENGKEL', familyStatus: 'Sharing', checkIn: '2026-09-23', active: true },
    { id: 'P-004', doorId: 'D-K10-02', name: 'Dimas Kurniawan', nik: '6201010701950004', position: 'Staff Administrasi', department: 'KANTOR', familyStatus: 'Lajang', checkIn: '2026-08-02', active: true },
    { id: 'P-005', doorId: 'D-K10-03', name: 'Budi Santoso', nik: '6201011501800005', position: 'Mill Manager', department: 'MILL', familyStatus: 'Keluarga', checkIn: '2026-06-12', active: true },
    { id: 'P-006', doorId: 'D-K10-04-L', name: 'Yusuf Maulana', nik: '6201012001910006', position: 'Teknisi', department: 'BENGKEL', familyStatus: 'Lajang', checkIn: '2026-10-18', active: true },
  ],
  Inventaris: [
    { id: 'I-001', doorId: 'D-K10-01-L', name: 'AC Split', brand: 'Daikin 1 PK', receivedAt: '2024-02-12', condition: 'Baik', notes: 'Filter dibersihkan terakhir Oktober 2026', history: ['Diterima 12 Feb 2024'] },
    { id: 'I-002', doorId: 'D-K10-01-L', name: 'Kasur', brand: 'Spring Bed 120 cm', receivedAt: '2023-05-08', condition: 'Perlu Servis', notes: 'Per', history: ['Diterima 8 Mei 2023'] },
    { id: 'I-003', doorId: 'D-K10-01-R', name: 'Lemari', brand: 'Olympic 2 pintu', receivedAt: '2023-08-15', condition: 'Baik', notes: '', history: ['Diterima 15 Agu 2023'] },
    { id: 'I-004', doorId: 'D-K10-02', name: 'Meja kerja', brand: 'Meja kayu 120 cm', receivedAt: '2024-01-10', condition: 'Sangat Baik', notes: '', history: ['Diterima 10 Jan 2024'] },
    { id: 'I-005', doorId: 'D-K10-03', name: 'Water heater', brand: 'Ariston 15 L', receivedAt: '2025-03-18', condition: 'Rusak', notes: 'Tidak menyala', history: ['Diterima 18 Mar 2025'] },
  ],
  Tiket_Kerusakan: [
    { id: 'T-2026-014', doorId: 'D-K10-01-L', inventoryId: 'I-002', itemName: 'Kasur', reporterName: 'Andi Saputra', reporterNik: '6201011201900001', description: 'Bagian tengah kasur sudah turun dan tidak rata.', photoUrl: '', status: 'Proses Purchasing / Pengadaan', prNumber: 'PR-2026-088', eta: '2026-12-17', purchasingNote: 'Menunggu konfirmasi vendor.', createdAt: '2026-12-08T08:30:00.000Z' },
    { id: 'T-2026-012', doorId: 'D-K10-03', inventoryId: 'I-005', itemName: 'Water heater', reporterName: 'Budi Santoso', reporterNik: '6201011501800005', description: 'Unit tidak menyala saat digunakan.', photoUrl: '', status: 'Baru Dilaporkan', prNumber: '', eta: '', purchasingNote: '', createdAt: '2026-12-09T02:20:00.000Z' },
  ],
}

export function makeMockData() {
  const saved = localStorage.getItem('haven_mock_data_v1')
  if (saved) {
    try { return JSON.parse(saved) } catch { /* Reset corrupted mock storage below. */ }
  }
  localStorage.setItem('haven_mock_data_v1', JSON.stringify(seedData))
  return structuredClone(seedData)
}

export function persistMockData(data) {
  localStorage.setItem('haven_mock_data_v1', JSON.stringify(data))
}
