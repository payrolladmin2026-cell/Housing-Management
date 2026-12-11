import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowRight, Building2, Camera, Check, CheckCircle2, ChevronDown, ChevronRight,
  CircleHelp, ClipboardList, DoorClosed, HardHat, Home, ImagePlus, Layers3, LayoutDashboard,
  LockKeyhole, LogIn, LogOut, Map, MapPin, Package, Pencil, Plus, Printer, QrCode,
  RefreshCw, RotateCw, Save, Search, ShieldCheck, SlidersHorizontal, Ticket, Trash2,
  Trees, Users, Wrench, X, House, Construction,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import Scene3D from './components/Scene3D.jsx'
import { clearAuthSession, getAllData, isMockMode, newId, postAction } from './lib/api.js'

const TICKET_STATUSES = ['Baru Dilaporkan', 'Di Review', 'Proses Purchasing / Pengadaan', 'Sedang Diperbaiki / Dipasang', 'Selesai', 'Ditolak / Tidak Valid']
const CONDITIONS = ['Sangat Baik', 'Baik', 'Perlu Servis', 'Rusak']
const BUILDING_TOOLS = [
  { type: 'couple', label: 'Couple', icon: House },
  { type: 'single', label: 'Single Staff', icon: Home },
  { type: 'executive', label: 'Single MM / GM', icon: Building2 },
  { type: 'road', label: 'Jalan / Gang', icon: Map },
  { type: 'tree', label: 'Pohon / Taman', icon: Trees },
  { type: 'guard', label: 'Pos Satpam', icon: ShieldCheck },
  { type: 'office', label: 'Kantor Wilayah', icon: Building2 },
]
const DEFAULT_DATA = { Wilayah: [], Bangunan_3D: [], Pintu_Unit: [], Penghuni: [], Inventaris: [], Tiket_Kerusakan: [] }

const formatDate = (value) => value ? new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const safeArray = (value) => Array.isArray(value) ? value : []
const getStatusClass = (status) => ({
  'Baru Dilaporkan': 'status-new', 'Di Review': 'status-review', 'Proses Purchasing / Pengadaan': 'status-purchasing',
  'Sedang Diperbaiki / Dipasang': 'status-repair', 'Selesai': 'status-done', 'Ditolak / Tidak Valid': 'status-rejected',
}[status] || 'status-neutral')
const resolveDoorLocation = (door, data) => {
  const building = data.Bangunan_3D.find((item) => item.id === door?.buildingId)
  const region = data.Wilayah.find((item) => item.id === building?.wilayahId)
  return { building, region, label: `${region?.site || 'Site'} · ${region?.name || 'Wilayah'} · ${building?.label || 'Bangunan'} · Pintu ${door?.doorCode || ''}` }
}

function Modal({ title, subtitle, onClose, children, wide = false }) {
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
    <section className={`modal-card ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
      <header className="modal-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-btn" onClick={onClose} aria-label="Tutup"><X size={19} /></button></header>
      <div className="modal-body">{children}</div>
    </section>
  </div>
}

function StatCard({ icon: Icon, label, value, hint, tone = 'mint' }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19} /></div><div className="stat-copy"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div></div>
}

function LoginModal({ onClose, onLogin, busy, error }) {
  const [id, setId] = useState('')
  const [password, setPassword] = useState('')
  return <Modal title="Login Admin" subtitle="Masuk untuk mengelola denah dan data hunian." onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onLogin(id, password) }}>
      <label>ID Admin<input value={id} onChange={(e) => setId(e.target.value)} placeholder="Masukkan ID admin" autoComplete="username" required /></label>
      <label>Password<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Masukkan password" autoComplete="current-password" required /></label>
      {isMockMode && <div className="demo-hint"><LockKeyhole size={15} /><span>Mode demo: ID <b>ADMIN</b> · Password <b>admin123</b></span></div>}
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-full" disabled={busy}>{busy ? <RefreshCw className="spin" size={16} /> : <LogIn size={16} />} Masuk sebagai Admin</button>
    </form>
  </Modal>
}

function RegionModal({ region, onClose, onSave, busy }) {
  const [form, setForm] = useState(region || { site: 'Site A', name: '', code: '', description: '' })
  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }))
  return <Modal title={region ? 'Edit Wilayah' : 'Tambah Wilayah'} subtitle="Wilayah baru akan langsung muncul pada daftar navigasi." onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onSave(form) }}>
      <label>Nama Site<input value={form.site || ''} onChange={(e) => update('site', e.target.value)} placeholder="Contoh: Site A" required /></label>
      <label>Nama Wilayah<input value={form.name || ''} onChange={(e) => update('name', e.target.value)} placeholder="Contoh: Wilayah K15" required /></label>
      <label>Kode Wilayah<input value={form.code || ''} onChange={(e) => update('code', e.target.value.toUpperCase())} placeholder="Contoh: K15" required /></label>
      <label>Deskripsi<textarea rows="3" value={form.description || ''} onChange={(e) => update('description', e.target.value)} placeholder="Keterangan singkat wilayah" /></label>
      <button className="btn btn-primary btn-full" disabled={busy}><Save size={16} /> Simpan Wilayah</button>
    </form>
  </Modal>
}

function ResidentForm({ door, resident, onClose, onSave, busy }) {
  const [form, setForm] = useState(resident || { name: '', nik: '', position: '', department: '', familyStatus: 'Lajang', checkIn: new Date().toISOString().slice(0, 10) })
  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }))
  return <Modal title={resident ? 'Edit Penghuni' : 'Check-in Penghuni'} subtitle={`Pintu ${door.doorCode} · data penghuni disimpan per pintu`} onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onSave({ ...form, doorId: door.id, active: true }) }}>
      <label>Nama Karyawan<input value={form.name} onChange={(e) => update('name', e.target.value)} required /></label>
      <label>NIK<input value={form.nik} onChange={(e) => update('nik', e.target.value)} inputMode="numeric" required /></label>
      <div className="form-grid"><label>Jabatan<input value={form.position} onChange={(e) => update('position', e.target.value)} required /></label><label>Departemen<input value={form.department} onChange={(e) => update('department', e.target.value)} required /></label></div>
      <div className="form-grid"><label>Status<select value={form.familyStatus} onChange={(e) => update('familyStatus', e.target.value)}><option>Lajang</option><option>Sharing</option><option>Keluarga</option></select></label><label>Tanggal Masuk<input type="date" value={form.checkIn} onChange={(e) => update('checkIn', e.target.value)} /></label></div>
      <button className="btn btn-primary btn-full" disabled={busy}><Check size={16} /> Simpan Penghuni</button>
    </form>
  </Modal>
}

function DoorEditModal({ door, onClose, onSave, busy }) {
  const [form, setForm] = useState({ ...door })
  return <Modal title="Edit Data Pintu" subtitle="Kode pintu dan kapasitas dapat disesuaikan dengan kondisi lapangan." onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onSave(form) }}>
      <label>Kode / Nomor Pintu<input value={form.doorCode || ''} onChange={(e) => setForm((old) => ({ ...old, doorCode: e.target.value.toUpperCase() }))} placeholder="Contoh: D1, D2, S05" required /></label>
      <div className="form-grid"><label>Kapasitas Penghuni<input type="number" min="1" max="10" value={form.capacity ?? 2} onChange={(e) => setForm((old) => ({ ...old, capacity: Number(e.target.value) }))} required /></label><label>Sisi Pintu<select value={form.side || 'center'} onChange={(e) => setForm((old) => ({ ...old, side: e.target.value }))}><option value="left">Kiri</option><option value="right">Kanan</option><option value="center">Tengah</option></select></label></div>
      <button className="btn btn-primary btn-full" disabled={busy}><Save size={16} /> Simpan Data Pintu</button>
    </form>
  </Modal>
}

function InventoryForm({ door, item, doors, onClose, onSave, busy }) {
  const [form, setForm] = useState(item || { name: '', brand: '', receivedAt: new Date().toISOString().slice(0, 10), condition: 'Baik', notes: '', history: [] })
  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }))
  return <Modal title={item ? 'Edit Inventaris' : 'Tambah Inventaris'} subtitle={`Daftar barang Pintu ${door.doorCode}`} onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onSave({ ...form, doorId: form.doorId || door.id }) }}>
      <label>Nama Barang<input value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="Contoh: AC Split" required /></label>
      <label>Merk / Spesifikasi<input value={form.brand} onChange={(e) => update('brand', e.target.value)} placeholder="Contoh: Daikin 1 PK" /></label>
      <div className="form-grid"><label>Tanggal Masuk<input type="date" value={form.receivedAt} onChange={(e) => update('receivedAt', e.target.value)} /></label><label>Kelayakan<select value={form.condition} onChange={(e) => update('condition', e.target.value)}>{CONDITIONS.map((value) => <option key={value}>{value}</option>)}</select></label></div>
      <label>Lokasi / Pintu Barang<select value={form.doorId || door.id} onChange={(e) => update('doorId', e.target.value)}>{doors.map((unit) => <option key={unit.id} value={unit.id}>{unit.doorCode}</option>)}</select></label>
      <label>Catatan<textarea rows="3" value={form.notes || ''} onChange={(e) => update('notes', e.target.value)} /></label>
      <button className="btn btn-primary btn-full" disabled={busy}><Save size={16} /> Simpan Barang</button>
    </form>
  </Modal>
}

function DoorDetail({ door, data, isAdmin, onClose, onCheckin, onCheckout, onEditResident, onEditDoor, onAddInventory, onEditInventory, onDeleteInventory, onPrint }) {
  const [tab, setTab] = useState('residents')
  const { building, region, label } = resolveDoorLocation(door, data)
  const residents = data.Penghuni.filter((p) => p.doorId === door.id && p.active !== false)
  const inventory = data.Inventaris.filter((item) => item.doorId === door.id)
  const tickets = data.Tiket_Kerusakan.filter((item) => item.doorId === door.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const capacity = Number(door.capacity || 0)
  const buildingDoors = data.Pintu_Unit.filter((item) => item.buildingId === door.buildingId)
  const isCouple = buildingDoors.length > 1
  const combinedResidents = data.Penghuni.filter((p) => buildingDoors.some((d) => d.id === p.doorId) && p.active !== false).length
  const combinedCapacity = buildingDoors.reduce((sum, d) => sum + Number(d.capacity || 0), 0)
  const baseUrl = `${window.location.origin}${window.location.pathname}?scan=${encodeURIComponent(door.id)}`
  const conditionTone = (condition) => condition === 'Sangat Baik' || condition === 'Baik' ? 'condition-good' : condition === 'Perlu Servis' ? 'condition-warn' : 'condition-bad'
  return <div className="detail-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <section className="detail-sheet">
      <div className="sheet-grabber" /><header className="detail-header"><div><div className="eyebrow">DETAIL UNIT HUNIAN</div><h2>{building?.label || 'Unit Hunian'} <span className="door-code-pill">{door.doorCode}</span></h2><p><MapPin size={13} /> {label}</p></div><div className="detail-head-actions">{isAdmin && <button className="btn btn-outline btn-small" onClick={() => onEditDoor(door)}><Pencil size={13} /> Edit Pintu</button>}<button className="icon-btn" onClick={onClose}><X size={19} /></button></div></header>
      <div className="detail-tabs">
        <button className={tab === 'residents' ? 'active' : ''} onClick={() => setTab('residents')}><Users size={15} /> Penghuni</button>
        <button className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}><Package size={15} /> Inventaris</button>
        <button className={tab === 'qr' ? 'active' : ''} onClick={() => setTab('qr')}><QrCode size={15} /> QR Pintu</button>
        <button className={tab === 'tickets' ? 'active' : ''} onClick={() => setTab('tickets')}><Wrench size={15} /> Kerusakan</button>
      </div>
      <div className="detail-content">
        {tab === 'residents' && <>
          <div className="capacity-card"><div><span>Kapasitas pintu</span><strong>{residents.length}<small> / {capacity} orang</small></strong><div className="capacity-track"><i style={{ width: `${Math.min(100, capacity ? residents.length / capacity * 100 : 0)}%` }} /></div></div><div className="capacity-side"><span>Sisa slot</span><strong>{Math.max(0, capacity - residents.length)}</strong></div></div>
          {isCouple && <div className="couple-summary"><div><span>Kapasitas gabungan Couple</span><b>{combinedResidents} / {combinedCapacity} orang</b></div><small>Jumlah penghuni semua pintu dalam {building?.label || 'bangunan'}.</small></div>}
          <div className="section-heading"><div><h3>Daftar Penghuni</h3><p>Data aktif yang menempati pintu ini.</p></div>{isAdmin && <button className="btn btn-small btn-primary" onClick={() => onCheckin(door)} disabled={residents.length >= capacity}><Plus size={14} /> {residents.length >= capacity ? 'Kapasitas Penuh' : 'Check-in'}</button>}</div>
          {residents.length ? <div className="resident-list">{residents.map((person) => <article className="resident-row" key={person.id}><div className="avatar-initial">{person.name?.split(' ').map((v) => v[0]).slice(0, 2).join('')}</div><div className="resident-info"><b>{person.name}</b><span>{person.position} · {person.department}</span><small>NIK {person.nik} · {person.familyStatus} · Masuk {formatDate(person.checkIn)}</small></div>{isAdmin && <div className="row-actions"><button className="icon-btn subtle" title="Edit penghuni" onClick={() => onEditResident(door, person)}><Pencil size={14} /></button><button className="icon-btn subtle" title="Check-out" onClick={() => onCheckout(person)}><LogOut size={15} /></button></div>}</article>)}</div> : <div className="empty-state compact"><Users size={24} /><b>Belum ada penghuni</b><span>Unit ini masih kosong.</span></div>}
        </>}
        {tab === 'inventory' && <>
          <div className="section-heading"><div><h3>Inventaris Pintu</h3><p>{inventory.length} barang terdata pada unit ini.</p></div>{isAdmin && <button className="btn btn-small btn-primary" onClick={() => onAddInventory(door)}><Plus size={14} /> Tambah Barang</button>}</div>
          {inventory.length ? <div className="inventory-list">{inventory.map((item) => <article className="inventory-row" key={item.id}><div className="inventory-symbol"><Package size={19} /></div><div className="inventory-main"><b>{item.name}</b><span>{item.brand || 'Spesifikasi belum diisi'}</span><small>Masuk {formatDate(item.receivedAt)}</small><em className={`condition-tag ${conditionTone(item.condition)}`}>{item.condition}</em>{item.history?.length > 0 && <details className="history-details"><summary>Riwayat mutasi / perpindahan ({item.history.length})</summary>{item.history.map((line, index) => <p key={index}>{line}</p>)}</details>}</div>{isAdmin && <div className="row-actions"><button className="icon-btn subtle" onClick={() => onEditInventory(door, item)} title="Edit"><Pencil size={15} /></button><button className="icon-btn subtle danger" onClick={() => onDeleteInventory(item)} title="Hapus"><Trash2 size={15} /></button></div>}</article>)}</div> : <div className="empty-state compact"><Package size={24} /><b>Inventaris belum dicatat</b><span>Barang untuk pintu ini akan tampil di sini.</span></div>}
        </>}
        {tab === 'qr' && <div className="qr-panel"><div className="qr-card-preview"><div className="qr-card-title"><span>HAVEN · EMPLOYEE HOUSING</span><b>{region?.site || 'Site'} / {region?.code || '—'}</b></div><div className="qr-code-wrap"><QRCodeSVG value={baseUrl} size={176} level="H" includeMargin /></div><h3>{building?.label || 'Bangunan'}</h3><strong>PINTU {door.doorCode}</strong><small>{region?.name || 'Wilayah'}</small><div className="qr-card-footer">SCAN UNTUK LAPOR KERUSAKAN</div></div><p>QR Code ini unik untuk pintu yang dipilih. Karyawan dapat memindainya untuk mengirim laporan kerusakan tanpa login.</p><button className="btn btn-primary btn-full" onClick={() => onPrint(door)}><Printer size={16} /> Cetak Kartu QR Pintu</button></div>}
        {tab === 'tickets' && <>
          <div className="section-heading"><div><h3>Riwayat Kerusakan</h3><p>Tiket yang pernah dilaporkan untuk pintu ini.</p></div><span className="count-pill">{tickets.length} tiket</span></div>
          {tickets.length ? <div className="ticket-list">{tickets.map((ticket) => <article className="ticket-row" key={ticket.id}><div className="ticket-top"><b>{ticket.itemName || 'Kerusakan bangunan'}</b><span className={`status-pill ${getStatusClass(ticket.status)}`}>{ticket.status}</span></div><p>{ticket.description}</p>{ticket.photoUrl && <a href={ticket.photoUrl} target="_blank" rel="noreferrer" className="ticket-photo-link"><ImagePlus size={14} /> Lihat foto laporan</a>}<small>{ticket.id} · {formatDate(ticket.createdAt)} · {ticket.reporterName}</small>{ticket.purchasingNote && <div className="purchasing-note"><b>Catatan Purchasing</b><span>{ticket.purchasingNote}</span>{ticket.prNumber && <small>No. PR {ticket.prNumber} · ETA {formatDate(ticket.eta)}</small>}</div>}</article>)}</div> : <div className="empty-state compact"><Wrench size={24} /><b>Belum ada laporan kerusakan</b><span>Riwayat tiket pintu akan muncul di sini.</span></div>}
        </>}
      </div>
      <footer className="detail-footer"><div className="legend-dot" style={{ background: '#45B98D' }} /> <span>Slot tersedia</span><div className="legend-dot" style={{ background: '#718096' }} /><span>Penuh</span><div className="legend-dot" style={{ background: '#F2A93B' }} /><span>Maintenance</span></footer>
    </section>
  </div>
}

function TicketManagement({ data, onUpdateTicket }) {
  const [filter, setFilter] = useState('Semua')
  const [search, setSearch] = useState('')
  const filtered = data.Tiket_Kerusakan.filter((ticket) => (filter === 'Semua' || ticket.status === filter) && `${ticket.id} ${ticket.itemName} ${ticket.reporterName} ${ticket.description}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return <div className="ticket-management">
    <div className="page-intro"><div><div className="eyebrow">OPERASIONAL & MAINTENANCE</div><h1>Manajemen Tiket Kerusakan</h1><p>Pantau laporan dari karyawan sampai pekerjaan dinyatakan selesai.</p></div><div className="intro-mark"><Wrench size={24} /></div></div>
    <div className="ticket-summary-grid">{TICKET_STATUSES.slice(0, 5).map((status, i) => <div className="ticket-summary" key={status}><span>{status}</span><b>{data.Tiket_Kerusakan.filter((t) => t.status === status).length}</b><i className={`summary-dot dot-${i}`} /></div>)}</div>
    <div className="panel-card ticket-table-card"><div className="table-toolbar"><div><h3>Daftar Tiket</h3><p>{filtered.length} laporan ditemukan</p></div><div className="table-filters"><div className="search-field"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari tiket, barang, pelapor..." /></div><select value={filter} onChange={(e) => setFilter(e.target.value)}><option>Semua</option>{TICKET_STATUSES.map((status) => <option key={status}>{status}</option>)}</select></div></div>
      {filtered.length ? <div className="ticket-table-wrap"><table className="data-table"><thead><tr><th>ID / Tanggal</th><th>Lokasi & Barang</th><th>Pelapor</th><th>Status</th><th>Purchasing</th><th>Kelola</th></tr></thead><tbody>{filtered.map((ticket) => {
        const door = data.Pintu_Unit.find((d) => d.id === ticket.doorId)
        const location = resolveDoorLocation(door, data)
        return <tr key={ticket.id}><td><b>{ticket.id}</b><small>{formatDate(ticket.createdAt)}</small></td><td><b>{ticket.itemName || 'Kerusakan umum'}</b><small>{location.label}</small>{ticket.photoUrl && <a className="inline-photo" href={ticket.photoUrl} target="_blank" rel="noreferrer"><ImagePlus size={13} /> Foto</a>}</td><td><b>{ticket.reporterName}</b><small>NIK {ticket.reporterNik}</small></td><td><span className={`status-pill ${getStatusClass(ticket.status)}`}>{ticket.status}</span></td><td><b>{ticket.prNumber || '—'}</b><small>{ticket.eta ? `ETA ${formatDate(ticket.eta)}` : ticket.purchasingNote || 'Belum ada catatan'}</small></td><td><button className="btn btn-ghost btn-small" onClick={() => onUpdateTicket(ticket)}><Pencil size={14} /> Update</button></td></tr>
      })}</tbody></table></div> : <div className="empty-state"><ClipboardList size={29} /><b>Tidak ada tiket ditemukan</b><span>Coba ubah filter atau kata pencarian.</span></div>}
    </div>
  </div>
}

function TicketUpdateModal({ ticket, data, onClose, onSave, busy }) {
  const [form, setForm] = useState({ ...ticket })
  const inventory = data.Inventaris.find((item) => item.id === ticket.inventoryId)
  return <Modal title={`Update ${ticket.id}`} subtitle={`${ticket.itemName || 'Kerusakan umum'} · ${ticket.reporterName}`} onClose={onClose}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); onSave(form) }}>
      <label>Status Penanganan<select value={form.status} onChange={(e) => setForm((old) => ({ ...old, status: e.target.value }))}>{TICKET_STATUSES.map((status) => <option key={status}>{status}</option>)}</select></label>
      <label>No. PR / Purchasing<input value={form.prNumber || ''} onChange={(e) => setForm((old) => ({ ...old, prNumber: e.target.value }))} placeholder="Contoh: PR-2026-102" /></label>
      <label>Estimasi Kedatangan<input type="date" value={form.eta || ''} onChange={(e) => setForm((old) => ({ ...old, eta: e.target.value }))} /></label>
      <label>Catatan Purchasing<textarea rows="3" value={form.purchasingNote || ''} onChange={(e) => setForm((old) => ({ ...old, purchasingNote: e.target.value }))} placeholder="Catatan proses pengadaan / perbaikan" /></label>
      {form.status === 'Selesai' && <div className="finish-condition"><CheckCircle2 size={17} /><div><b>Perbarui kelayakan barang</b><span>{inventory ? `Kondisi inventaris ${inventory.name} akan diperbarui.` : 'Pilih kondisi inventaris setelah pekerjaan selesai.'}</span><select value={form.newCondition || inventory?.condition || 'Baik'} onChange={(e) => setForm((old) => ({ ...old, newCondition: e.target.value }))}>{CONDITIONS.map((condition) => <option key={condition}>{condition}</option>)}</select></div></div>}
      <button className="btn btn-primary btn-full" disabled={busy}><Save size={16} /> Simpan Perubahan Tiket</button>
    </form>
  </Modal>
}

function ReportPage({ data, doorId, onSubmit, submitting, done, error }) {
  const door = data.Pintu_Unit.find((item) => item.id === doorId)
  const { building, region, label } = resolveDoorLocation(door, data)
  const inventory = data.Inventaris.filter((item) => item.doorId === doorId)
  const [form, setForm] = useState({ reporterName: '', reporterNik: '', inventoryId: '', itemName: '', description: '' })
  const [photo, setPhoto] = useState(null)
  const [photoName, setPhotoName] = useState('')
  const [localError, setLocalError] = useState('')
  const fileRef = useRef(null)
  const onPhoto = async (file) => {
    if (!file) return
    setLocalError('')
    if (!file.type.startsWith('image/')) return setLocalError('File harus berupa foto/gambar.')
    if (file.size > 12 * 1024 * 1024) return setLocalError('Ukuran foto maksimal 12 MB sebelum kompresi.')
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file) })
      const image = new Image()
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = dataUrl })
      const scale = Math.min(1, 1500 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale)
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      const compressed = canvas.toDataURL('image/jpeg', .76)
      setPhoto(compressed); setPhotoName(file.name)
    } catch { setLocalError('Foto gagal diproses. Silakan pilih foto lain.') }
  }
  const update = (key, value) => setForm((old) => ({ ...old, [key]: value }))
  if (!door) return <div className="report-page"><div className="report-card empty-state"><CircleHelp size={30} /><h2>QR pintu tidak dikenali</h2><p>ID pintu pada QR Code tidak ditemukan. Pastikan QR Code yang dipindai masih berlaku.</p><a className="btn btn-dark" href={window.location.pathname}>Kembali ke peta hunian</a></div></div>
  if (done) return <div className="report-page"><div className="report-card report-success"><div className="success-icon"><CheckCircle2 size={34} /></div><div className="eyebrow">LAPORAN TERKIRIM</div><h1>Terima kasih!</h1><p>Laporan kerusakan untuk <b>{door.doorCode}</b> berhasil dikirim. Tim admin akan menindaklanjuti laporan ini.</p><div className="success-location"><MapPin size={16} />{label}</div><a className="btn btn-dark btn-full" href={window.location.pathname}>Tutup halaman</a></div></div>
  return <div className="report-page">
    <div className="report-topbar"><div className="brand-mark small-mark">H</div><div><b>HAVEN</b><span>EMPLOYEE HOUSING CARE</span></div><span className="public-tag">PUBLIC FORM</span></div>
    <div className="report-layout"><div className="report-context"><div className="eyebrow">QR MAINTENANCE REPORT</div><h1>Ada yang perlu diperbaiki?</h1><p>Laporkan kerusakan fasilitas mess agar tim terkait dapat segera menindaklanjuti.</p><div className="report-location-card"><div className="location-icon"><MapPin size={18} /></div><div><span>LOKASI TERDETEKSI</span><b>{label}</b><small>{region?.site || 'Site'} · {region?.code || ''} · {building?.type === 'couple' ? 'Rumah Couple' : 'Unit Hunian'}</small></div></div><div className="report-steps"><div><span>01</span><p>Isi data pelapor dan pilih barang yang mengalami kerusakan.</p></div><div><span>02</span><p>Jelaskan kondisi kerusakan dan sertakan foto bila tersedia.</p></div><div><span>03</span><p>Laporan masuk ke tim admin untuk proses tindak lanjut.</p></div></div></div>
      <div className="report-card"><div className="form-card-heading"><div className="form-icon"><Wrench size={18} /></div><div><h2>Form Laporan Kerusakan</h2><p>Mohon isi informasi dengan benar.</p></div></div>
        <form className="form-stack" onSubmit={(e) => { e.preventDefault(); if (!form.itemName.trim()) return setLocalError('Pilih inventaris atau isi jenis kerusakan.'); onSubmit({ ...form, doorId, photoBase64: photo || '', photoName }) }}>
          <div className="form-grid"><label>Nama Pelapor<input value={form.reporterName} onChange={(e) => update('reporterName', e.target.value)} placeholder="Nama lengkap" required /></label><label>NIK Pelapor<input value={form.reporterNik} onChange={(e) => update('reporterNik', e.target.value)} placeholder="Nomor induk karyawan" required /></label></div>
          <label>Barang / Bagian yang Rusak<select value={form.inventoryId} onChange={(e) => { const item = inventory.find((i) => i.id === e.target.value); setForm((old) => ({ ...old, inventoryId: e.target.value, itemName: item?.name || (e.target.value === 'general' ? 'Kerusakan bangunan umum' : '') })) }}><option value="">Pilih barang / kerusakan...</option>{inventory.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.brand}</option>)}<option value="general">Kerusakan bangunan umum</option></select></label>
          {(!form.inventoryId || form.inventoryId === 'general') && <label>Jenis Kerusakan<input value={form.itemName} onChange={(e) => update('itemName', e.target.value)} placeholder="Contoh: Atap bocor / lampu kamar" required /></label>}
          <label>Keterangan Kerusakan<textarea value={form.description} onChange={(e) => update('description', e.target.value)} rows="4" placeholder="Ceritakan kondisi kerusakan secara jelas..." required /></label>
          <div className="upload-area" onClick={() => fileRef.current?.click()}><input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />{photo ? <><div className="upload-image-preview"><img src={photo} alt="Pratinjau foto kerusakan" /></div><div><b>{photoName}</b><span>Foto telah dikompresi · klik untuk ganti</span></div><CheckCircle2 className="upload-check" size={19} /></> : <><div className="upload-icon"><Camera size={20} /></div><div><b>Ambil foto kerusakan</b><span>Kamera HP atau pilih dari galeri · opsional</span></div><Plus size={18} /></>}</div>
          {(localError || error) && <p className="form-error">{localError || error}</p>}
          <button className="btn btn-primary btn-full report-submit" disabled={submitting}>{submitting ? <RefreshCw className="spin" size={17} /> : <ArrowRight size={17} />} {submitting ? 'Mengirim laporan...' : 'Kirim Laporan Kerusakan'}</button>
          <p className="privacy-note"><LockKeyhole size={12} /> Data pelaporan digunakan untuk keperluan pemeliharaan fasilitas.</p>
        </form>
      </div>
    </div>
    <footer className="report-footer">HAVEN HOUSING MANAGEMENT · INTERNAL FACILITY SERVICE</footer>
  </div>
}

function PrintQr({ door, data, onClose, all = false }) {
  const doors = all ? data.Pintu_Unit.filter((d) => data.Bangunan_3D.some((b) => b.id === d.buildingId && b.wilayahId === data.Wilayah.find((r) => r.id === door?.wilayahId)?.id)) : [door]
  const getLocation = (d) => resolveDoorLocation(d, data)
  return <Modal title={all ? 'Cetak QR Massal Wilayah' : 'Kartu QR Pintu'} subtitle={`${doors.length} kartu siap dicetak`} onClose={onClose} wide>
    <div className="print-toolbar"><p>Gunakan kertas A4, lalu potong setiap kartu mengikuti garis tepi.</p><button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} /> Cetak Sekarang</button></div>
    <div className="print-grid">{doors.map((d) => {
      const info = getLocation(d)
      const url = `${window.location.origin}${window.location.pathname}?scan=${encodeURIComponent(d.id)}`
      return <div className="print-card" key={d.id}><div className="print-card-brand">HAVEN <span>EMPLOYEE HOUSING</span></div><small>{info.region?.site || 'Site'} · {info.region?.name || 'Wilayah'}</small><div className="print-card-qr"><QRCodeSVG value={url} size={112} level="H" includeMargin /></div><b>{info.building?.label || 'Unit Hunian'}</b><strong>PINTU {d.doorCode}</strong><em>SCAN UNTUK LAPOR KERUSAKAN</em></div>
    })}</div>
  </Modal>
}

export default function App() {
  const [data, setData] = useState(DEFAULT_DATA)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [selectedRegionId, setSelectedRegionId] = useState('')
  const [transitionRegion, setTransitionRegion] = useState(null)
  const [view, setView] = useState('map')
  const [detailDoor, setDetailDoor] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminUser, setAdminUser] = useState(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [builder, setBuilder] = useState(false)
  const [placementType, setPlacementType] = useState('')
  const [selectedBuildingId, setSelectedBuildingId] = useState('')
  const [residentModal, setResidentModal] = useState(null)
  const [doorModal, setDoorModal] = useState(null)
  const [inventoryModal, setInventoryModal] = useState(null)
  const [regionModal, setRegionModal] = useState(undefined)
  const [ticketModal, setTicketModal] = useState(null)
  const [printModal, setPrintModal] = useState(null)
  const [reportDone, setReportDone] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reportError, setReportError] = useState('')
  const scanDoorId = new URLSearchParams(window.location.search).get('scan')

  const refreshData = useCallback(async () => {
    setLoading(true); setLoadError('')
    try {
      const result = await getAllData()
      const normalized = { ...DEFAULT_DATA }
      Object.keys(normalized).forEach((key) => { normalized[key] = safeArray(result[key] || result[camelKey(key)]) })
      setData(normalized)
      setSelectedRegionId((old) => old && normalized.Wilayah.some((r) => r.id === old) ? old : normalized.Wilayah[0]?.id || '')
    } catch (error) { setLoadError(error.message || 'Gagal memuat data.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { refreshData() }, [refreshData])
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 3300); return () => clearTimeout(timer) }, [toast])
  useEffect(() => { if (scanDoorId) { setView('report'); setBuilder(false) } }, [scanDoorId])

  const activeRegion = data.Wilayah.find((region) => region.id === selectedRegionId)
  const regionBuildings = useMemo(() => data.Bangunan_3D.filter((building) => building.wilayahId === selectedRegionId), [data.Bangunan_3D, selectedRegionId])
  const regionDoors = useMemo(() => data.Pintu_Unit.filter((door) => regionBuildings.some((building) => building.id === door.buildingId)), [data.Pintu_Unit, regionBuildings])
  const regionResidents = useMemo(() => data.Penghuni.filter((person) => regionDoors.some((door) => door.id === person.doorId) && person.active !== false), [data.Penghuni, regionDoors])
  const regionTickets = useMemo(() => data.Tiket_Kerusakan.filter((ticket) => regionDoors.some((door) => door.id === ticket.doorId)), [data.Tiket_Kerusakan, regionDoors])
  const occupiedDoors = regionDoors.filter((door) => regionResidents.some((person) => person.doorId === door.id)).length
  const availableDoors = Math.max(0, regionDoors.length - occupiedDoors)

  function camelKey(sheet) { return sheet.replace(/_([a-z])/g, (_, c) => c.toUpperCase()) }
  const showToast = (message) => setToast(message)
  const updateData = (sheet, updater) => setData((old) => ({ ...old, [sheet]: typeof updater === 'function' ? updater(old[sheet]) : updater }))
  const runAction = async (action, payload, successMessage) => {
    setBusy(true)
    try { await postAction(action, payload); await refreshData(); if (successMessage) showToast(successMessage); return true }
    catch (error) { showToast(error.message || 'Aksi gagal diproses.'); return false }
    finally { setBusy(false) }
  }

  const switchRegion = (regionId) => {
    if (!regionId || regionId === selectedRegionId) return
    const target = data.Wilayah.find((region) => region.id === regionId)
    setTransitionRegion(target)
    setBuilder(false); setPlacementType(''); setSelectedBuildingId(''); setDetailDoor(null)
    setTimeout(() => { setSelectedRegionId(regionId); setTransitionRegion(null) }, 1150)
  }

  const handleLogin = async (id, password) => {
    setBusy(true); setLoginError('')
    try {
      const result = await postAction('login', { id, password })
      setAdminUser(result.user || { id, name: 'Administrator', role: 'Admin' }); setIsAdmin(true); await refreshData(); setLoginOpen(false); showToast('Login admin berhasil.')
    } catch (error) { setLoginError(error.message || 'Login gagal.') }
    finally { setBusy(false) }
  }
  const logout = () => { clearAuthSession(); setIsAdmin(false); setAdminUser(null); setBuilder(false); setView('map'); setPlacementType(''); refreshData(); showToast('Anda telah keluar dari Mode Admin.') }

  const selectBuilding = (building) => setSelectedBuildingId(building.id)
  const moveBuilding = (id, x, z) => updateData('Bangunan_3D', (rows) => rows.map((row) => row.id === id ? { ...row, x, z } : row))
  const addBuilding = (x, z) => {
    const type = placementType
    if (!type) return
    const number = regionBuildings.filter((item) => item.type === type).length + 1
    const prefix = type === 'couple' ? 'Couple' : type === 'single' ? 'Single' : type === 'executive' ? 'MM / GM' : type === 'guard' ? 'Pos Satpam' : type === 'office' ? 'Kantor Wilayah' : type === 'tree' ? 'Pohon' : 'Jalan'
    const id = newId('B')
    const building = { id, wilayahId: selectedRegionId, type, label: ['road', 'tree'].includes(type) ? prefix : `${prefix} ${String(number).padStart(2, '0')}`, x, z, rotation: 0, ...(type === 'couple' ? { width: 2.7, depth: 2.15 } : type === 'executive' ? { width: 2.5, depth: 2.35 } : type === 'single' ? { width: 1.8, depth: 2 } : type === 'road' ? { width: 8, depth: 1.2 } : {}) }
    updateData('Bangunan_3D', (rows) => [...rows, building])
    if (['couple', 'single', 'executive'].includes(type)) {
      const doors = type === 'couple'
        ? [{ id: newId('D'), buildingId: id, doorCode: 'D1', side: 'left', capacity: 2, type }, { id: newId('D'), buildingId: id, doorCode: 'D2', side: 'right', capacity: 2, type }]
        : [{ id: newId('D'), buildingId: id, doorCode: `${type === 'executive' ? 'MM' : 'S'}${String(number).padStart(2, '0')}`, side: 'center', capacity: type === 'executive' ? 2 : 2, type }]
      updateData('Pintu_Unit', (rows) => [...rows, ...doors])
    }
    setSelectedBuildingId(id); setPlacementType('')
  }
  const rotateSelected = () => updateData('Bangunan_3D', (rows) => rows.map((row) => row.id === selectedBuildingId ? { ...row, rotation: ((Number(row.rotation || 0) + 90) % 360) } : row))
  const deleteSelected = async () => {
    if (!selectedBuildingId || !window.confirm('Hapus objek ini beserta pintu, penghuni, inventaris, dan tiket terkait?')) return
    const ok = await runAction('deleteBangunan', { id: selectedBuildingId }, 'Objek berhasil dihapus.')
    if (ok) setSelectedBuildingId('')
  }
  const saveLayout = async () => {
    const buildings = data.Bangunan_3D.filter((item) => item.wilayahId === selectedRegionId)
    const doors = data.Pintu_Unit.filter((door) => buildings.some((building) => building.id === door.buildingId))
    await runAction('saveBangunanLayout', { buildings, doors }, 'Tata letak berhasil disimpan ke Spreadsheet.')
  }

  const saveRegion = async (form) => {
    const id = form.id || newId('W')
    const ok = await runAction('saveWilayah', { ...form, id }, 'Data wilayah berhasil disimpan.')
    if (ok) { setRegionModal(undefined); setSelectedRegionId(id) }
  }
  const deleteRegion = async (region) => {
    const hasContent = data.Bangunan_3D.some((building) => building.wilayahId === region.id)
    if (!window.confirm(`Hapus ${region.name}?${hasContent ? ' Semua objek dan data unit terkait di wilayah ini juga akan dihapus.' : ''}`)) return
    await runAction('deleteWilayah', { id: region.id }, 'Wilayah berhasil dihapus.')
  }

  const saveResident = async (form) => {
    const ok = await runAction('savePenghuni', { ...form, id: form.id || newId('P') }, 'Data penghuni berhasil disimpan.')
    if (ok) { setResidentModal(null); setDetailDoor(data.Pintu_Unit.find((d) => d.id === form.doorId) || null) }
  }
  const saveDoor = async (form) => {
    const ok = await runAction('saveBangunanLayout', { buildings: [], doors: [form] }, 'Kode pintu dan kapasitas berhasil diperbarui.')
    if (ok) { setDoorModal(null); setDetailDoor(form) }
  }
  const checkoutResident = async (person) => {
    if (!window.confirm(`Check-out ${person.name} dari unit ini?`)) return
    await runAction('savePenghuni', { ...person, active: false }, `${person.name} berhasil check-out.`)
  }
  const saveInventory = async (form) => {
    const history = [...(form.history || [])]
    if (form.id) {
      const old = data.Inventaris.find((item) => item.id === form.id)
      if (old && (old.name !== form.name || old.brand !== form.brand || old.condition !== form.condition)) history.push(`Diperbarui: ${old.condition || '—'} → ${form.condition} · ${new Date().toLocaleDateString('id-ID')}`)
      if (old && old.doorId !== form.doorId) { const from = data.Pintu_Unit.find((d) => d.id === old.doorId)?.doorCode || old.doorId; const to = data.Pintu_Unit.find((d) => d.id === form.doorId)?.doorCode || form.doorId; history.push(`Mutasi barang: ${from} → ${to} · ${new Date().toLocaleDateString('id-ID')}`) }
    }
    const ok = await runAction('saveInventaris', { ...form, id: form.id || newId('I'), history }, 'Inventaris berhasil disimpan.')
    if (ok) { setInventoryModal(null); setDetailDoor(data.Pintu_Unit.find((d) => d.id === form.doorId) || null) }
  }
  const deleteInventory = async (item) => {
    if (!window.confirm(`Hapus inventaris ${item.name}?`)) return
    await runAction('deleteInventaris', { id: item.id }, 'Inventaris berhasil dihapus.')
  }
  const updateTicket = async (form) => {
    const payload = { ...form }
    if (payload.status !== 'Selesai') delete payload.newCondition
    const ok = await runAction('updateTiketStatus', payload, 'Status tiket berhasil diperbarui.')
    if (ok) setTicketModal(null)
  }
  const submitReport = async (payload) => {
    setReporting(true); setReportError('')
    try { await postAction('submitTiket', payload); setReportDone(true) }
    catch (error) { setReportError(error.message || 'Laporan gagal dikirim.') }
    finally { setReporting(false) }
  }

  const printSingle = (door) => {
    setPrintModal({ door, all: false })
  }
  const printMass = () => setPrintModal({ door: { wilayahId: selectedRegionId }, all: true })

  if (scanDoorId) return <ReportPage data={data} doorId={scanDoorId} onSubmit={submitReport} submitting={reporting} done={reportDone} error={reportError} />
  if (loading && !data.Wilayah.length) return <div className="initial-loading"><div className="brand-mark">H</div><div className="loader-ring" /><h2>Menyiapkan Haven</h2><p>Memuat peta hunian dan data fasilitas...</p></div>

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand-lockup"><div className="brand-mark">H</div><div><b>HAVEN</b><span>HOUSING MANAGEMENT</span></div></div>
      <div className="sidebar-site"><span>OPERASIONAL PERUMAHAN</span><div><div className="site-dot" /> Internal Facility System</div></div>
      <nav className="side-nav"><span className="nav-caption">MENU UTAMA</span>
        <button className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}><LayoutDashboard size={18} /> Ringkasan & Peta 3D</button>
        {isAdmin && <><button className={view === 'tickets' ? 'active' : ''} onClick={() => { setView('tickets'); setBuilder(false) }}><Ticket size={18} /> Tiket Kerusakan <span className="nav-count">{data.Tiket_Kerusakan.filter((t) => !['Selesai', 'Ditolak / Tidak Valid'].includes(t.status)).length}</span></button><button className={view === 'regions' ? 'active' : ''} onClick={() => { setView('regions'); setBuilder(false) }}><Layers3 size={18} /> Kelola Wilayah</button></>}
      </nav>
      <div className="sidebar-bottom"><div className="help-box"><div><CircleHelp size={17} /><b>Butuh bantuan?</b></div><p>Gunakan QR Code pada tiap pintu untuk melaporkan kerusakan fasilitas.</p><button onClick={() => showToast('Pilih pintu pada peta 3D, lalu buka tab QR Pintu.')}>Cara menggunakan <ArrowRight size={13} /></button></div><div className="sidebar-user"><div className="avatar-admin"><HardHat size={16} /></div><div><b>{isAdmin ? adminUser?.name || 'Administrator' : 'Pengunjung'}</b><span>{isAdmin ? 'Administrator' : 'Akses publik'}</span></div><button className="icon-btn subtle" title={isAdmin ? 'Logout' : 'Login Admin'} onClick={() => isAdmin ? logout() : setLoginOpen(true)}>{isAdmin ? <LogOut size={16} /> : <LogIn size={16} />}</button></div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="mobile-brand"><div className="brand-mark small-mark">H</div><b>HAVEN</b></div><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><b>{view === 'tickets' ? 'Tiket Kerusakan' : view === 'regions' ? 'Kelola Wilayah' : 'Peta Hunian 3D'}</b></div><div className="topbar-actions"><span className={`connection-pill ${isMockMode ? 'mock' : 'live'}`}><i />{isMockMode ? 'Mock Mode' : 'GAS Connected'}</span><button className="icon-btn" onClick={refreshData} title="Refresh data"><RefreshCw size={17} /></button>{isAdmin ? <button className="btn btn-outline btn-small top-admin" onClick={logout}><LogOut size={14} /> Logout</button> : <button className="btn btn-dark btn-small top-admin" onClick={() => setLoginOpen(true)}><LockKeyhole size={14} /> Login Admin</button>}</div></header>

      {loadError && <div className="load-error"><Activity size={17} /><div><b>Data belum dapat dimuat</b><span>{loadError}</span></div><button className="btn btn-small btn-outline" onClick={refreshData}>Coba lagi</button></div>}

      {view === 'map' && <div className="workspace-content">
        <div className="page-intro"><div><div className="eyebrow">EMPLOYEE HOUSING OVERVIEW</div><h1>Selamat datang di Haven<span>.</span></h1><p>Kelola hunian karyawan dalam satu peta interaktif.</p></div><div className="intro-right"><div className="live-indicator"><i /> DATA {isMockMode ? 'SIMULASI' : 'TERHUBUNG'}</div><span>Terakhir diperbarui: {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span></div></div>
        <div className="stats-grid"><StatCard icon={Building2} label="Total Bangunan" value={regionBuildings.filter((b) => ['couple', 'single', 'executive'].includes(b.type)).length} hint="Pada wilayah aktif" tone="blue" /><StatCard icon={DoorClosed} label="Unit Terisi" value={`${occupiedDoors} / ${regionDoors.length}`} hint="Pintu dengan penghuni aktif" tone="mint" /><StatCard icon={Users} label="Total Penghuni" value={regionResidents.length} hint="Karyawan terdaftar" tone="violet" /><StatCard icon={Wrench} label="Tiket Aktif" value={regionTickets.filter((t) => !['Selesai', 'Ditolak / Tidak Valid'].includes(t.status)).length} hint="Perlu tindak lanjut" tone="orange" /></div>
        <section className="map-panel">
          <div className="map-toolbar"><div className="map-title"><div className="map-title-icon"><Map size={18} /></div><div><h2>Peta Hunian 3D</h2><p>Eksplorasi bangunan dan unit per wilayah.</p></div></div><div className="map-controls"><div className="region-select-wrap"><MapPin size={15} /><select value={selectedRegionId} onChange={(e) => switchRegion(e.target.value)}>{data.Wilayah.map((region) => <option key={region.id} value={region.id}>{region.site} — {region.name} ({region.code})</option>)}</select><ChevronDown size={14} /></div>{isAdmin && <button className={`btn ${builder ? 'btn-builder-active' : 'btn-outline'} btn-small`} onClick={() => { setBuilder((old) => !old); setPlacementType(''); setSelectedBuildingId('') }}><Construction size={15} /> {builder ? 'Tutup Builder' : 'Mode Builder'}</button>}</div></div>
          {builder && <div className="builder-toolbar"><div className="builder-intro"><span className="builder-live-dot" /><div><b>BUILDER MODE</b><small>Pilih objek lalu klik lahan untuk menempatkan. Geser objek untuk memindahkan.</small></div></div><div className="builder-tools">{BUILDING_TOOLS.map(({ type, label, icon: Icon }) => <button key={type} className={placementType === type ? 'selected' : ''} onClick={() => setPlacementType((old) => old === type ? '' : type)}><Icon size={15} />{label}</button>)}</div><div className="builder-selected">{selectedBuildingId ? <><span>Objek dipilih</span><b>{regionBuildings.find((b) => b.id === selectedBuildingId)?.label || 'Objek'}</b><button className="icon-btn" title="Putar 90°" onClick={rotateSelected}><RotateCw size={16} /></button><button className="icon-btn danger" title="Hapus" onClick={deleteSelected}><Trash2 size={16} /></button></> : <span>{placementType ? `Klik area peta untuk menempatkan ${BUILDING_TOOLS.find((t) => t.type === placementType)?.label}` : 'Pilih objek untuk mulai membangun'}</span>}</div><div className="builder-actions"><button className="btn btn-primary btn-small" onClick={saveLayout} disabled={busy}><Save size={14} /> Simpan Tata Letak</button></div></div>}
          <div className={`scene-wrap ${builder ? 'scene-builder' : ''}`}><Scene3D buildings={regionBuildings} doors={regionDoors} occupants={regionResidents} tickets={regionTickets} onDoor={setDetailDoor} builder={builder} selectedId={selectedBuildingId} onPick={selectBuilding} onMove={moveBuilding} placementType={placementType} onPlace={addBuilding} />
            {transitionRegion && <div className="region-transition"><div className="transition-orbit"><div /><div /><div /></div><span>MEMUAT WILAYAH</span><h2>{transitionRegion.name}</h2><p>{transitionRegion.site} · {transitionRegion.code}</p><div className="transition-progress"><i /></div><small>Menyiapkan scene 3D dan data unit...</small></div>}
            <div className="map-floating-label"><i />{activeRegion?.site || 'Site'} <span>/</span> {activeRegion?.name || 'Pilih Wilayah'}</div><div className="map-floating-help"><span><b>Drag</b> untuk rotasi</span><span><b>Scroll / Pinch</b> untuk zoom</span></div>
            {!regionBuildings.length && <div className="map-empty-overlay"><Building2 size={25} /><b>Belum ada bangunan di wilayah ini</b><span>{isAdmin ? 'Aktifkan Mode Builder untuk menambahkan objek.' : 'Admin dapat menambahkan objek melalui Mode Builder.'}</span></div>}
          </div>
          <div className="map-footer"><div className="map-legend"><span><i className="legend-available" />Tersedia</span><span><i className="legend-full" />Penuh</span><span><i className="legend-maintenance" />Maintenance</span></div><div className="map-footer-right"><span><Layers3 size={14} /> {regionBuildings.length} objek</span><span><DoorClosed size={14} /> {regionDoors.length} pintu</span>{isAdmin && <button className="text-action" onClick={printMass}><Printer size={14} /> Cetak QR Massal</button>}</div></div>
        </section>
        <div className="under-map-grid"><section className="panel-card mini-panel"><div className="panel-heading"><div><h3>Distribusi Unit</h3><p>Ringkasan kapasitas wilayah aktif.</p></div><SlidersHorizontal size={16} /></div><div className="distribution-list">{[
          { label: 'Rumah Couple', count: regionBuildings.filter((b) => b.type === 'couple').length, color: 'bar-couple' },
          { label: 'Single Staff', count: regionBuildings.filter((b) => b.type === 'single').length, color: 'bar-staff' },
          { label: 'Single MM / GM', count: regionBuildings.filter((b) => b.type === 'executive').length, color: 'bar-mm' },
        ].map((item) => <div className="distribution-item" key={item.label}><div><span>{item.label}</span><b>{item.count}</b></div><div className="distribution-track"><i className={item.color} style={{ width: `${regionBuildings.filter((b) => ['couple', 'single', 'executive'].includes(b.type)).length ? item.count / regionBuildings.filter((b) => ['couple', 'single', 'executive'].includes(b.type)).length * 100 : 0}%` }} /></div></div>)}</div></section>
          <section className="panel-card mini-panel"><div className="panel-heading"><div><h3>Perlu Perhatian</h3><p>Laporan yang masih membutuhkan tindak lanjut.</p></div><button className="link-button" onClick={() => isAdmin ? setView('tickets') : showToast('Login Admin diperlukan untuk mengelola tiket.')}>Lihat semua <ArrowRight size={13} /></button></div>{regionTickets.filter((ticket) => !['Selesai', 'Ditolak / Tidak Valid'].includes(ticket.status)).slice(0, 3).map((ticket) => <div className="attention-row" key={ticket.id}><div className="attention-icon"><Wrench size={15} /></div><div><b>{ticket.itemName || 'Kerusakan umum'}</b><span>{ticket.id} · {ticket.reporterName}</span></div><span className={`status-pill ${getStatusClass(ticket.status)}`}>{ticket.status === 'Baru Dilaporkan' ? 'Baru' : ticket.status === 'Proses Purchasing / Pengadaan' ? 'Purchasing' : ticket.status === 'Di Review' ? 'Review' : 'Proses'}</span></div>)}{!regionTickets.some((ticket) => !['Selesai', 'Ditolak / Tidak Valid'].includes(ticket.status)) && <div className="no-attention"><CheckCircle2 size={18} />Tidak ada laporan aktif pada wilayah ini.</div>}</section></div>
      </div>}

      {view === 'tickets' && <TicketManagement data={data} onUpdateTicket={setTicketModal} />}
      {view === 'regions' && <div className="workspace-content"><div className="page-intro"><div><div className="eyebrow">LOCATION DIRECTORY</div><h1>Kelola Wilayah<span>.</span></h1><p>Atur lokasi site dan area hunian tanpa perlu mengubah kode aplikasi.</p></div><button className="btn btn-primary" onClick={() => setRegionModal(null)}><Plus size={16} /> Tambah Wilayah</button></div><div className="region-admin-grid">{data.Wilayah.map((region) => <article className="region-admin-card" key={region.id}><div className="region-card-top"><div className="region-card-icon"><MapPin size={20} /></div><span>{region.code}</span></div><small>{region.site}</small><h3>{region.name}</h3><p>{region.description || 'Belum ada deskripsi wilayah.'}</p><div className="region-card-stats"><span><Building2 size={14} />{data.Bangunan_3D.filter((b) => b.wilayahId === region.id).length} objek</span><span><DoorClosed size={14} />{data.Pintu_Unit.filter((d) => data.Bangunan_3D.some((b) => b.id === d.buildingId && b.wilayahId === region.id)).length} pintu</span></div><div className="region-card-actions"><button className="btn btn-outline btn-small" onClick={() => { setSelectedRegionId(region.id); setView('map') }}>Lihat Peta <ArrowRight size={14} /></button><button className="icon-btn" onClick={() => setRegionModal(region)} title="Edit"><Pencil size={16} /></button><button className="icon-btn danger" onClick={() => deleteRegion(region)} title="Hapus"><Trash2 size={16} /></button></div></article>)}{!data.Wilayah.length && <div className="empty-state"><MapPin size={28} /><b>Belum ada wilayah</b><span>Tambahkan wilayah pertama untuk membuat peta hunian.</span></div>}</div></div>}
    </main>

    {detailDoor && <DoorDetail door={detailDoor} data={data} isAdmin={isAdmin} onClose={() => setDetailDoor(null)} onCheckin={(door) => setResidentModal({ door })} onCheckout={checkoutResident} onEditResident={(door, resident) => setResidentModal({ door, resident })} onEditDoor={setDoorModal} onAddInventory={(door) => setInventoryModal({ door })} onEditInventory={(door, item) => setInventoryModal({ door, item })} onDeleteInventory={deleteInventory} onPrint={printSingle} />}
    {loginOpen && <LoginModal onClose={() => { setLoginOpen(false); setLoginError('') }} onLogin={handleLogin} busy={busy} error={loginError} />}
    {regionModal !== undefined && <RegionModal region={regionModal || undefined} onClose={() => setRegionModal(undefined)} onSave={saveRegion} busy={busy} />}
    {doorModal && <DoorEditModal door={doorModal} onClose={() => setDoorModal(null)} onSave={saveDoor} busy={busy} />}
    {residentModal && <ResidentForm door={residentModal.door} resident={residentModal.resident} onClose={() => setResidentModal(null)} onSave={saveResident} busy={busy} />}
    {inventoryModal && <InventoryForm door={inventoryModal.door} item={inventoryModal.item} doors={data.Pintu_Unit} onClose={() => setInventoryModal(null)} onSave={saveInventory} busy={busy} />}
    {ticketModal && <TicketUpdateModal ticket={ticketModal} data={data} onClose={() => setTicketModal(null)} onSave={updateTicket} busy={busy} />}
    {printModal && <PrintQr door={printModal.door} data={data} onClose={() => setPrintModal(null)} all={printModal.all} />}
    {toast && <div className="toast-message"><CheckCircle2 size={17} />{toast}</div>}
    <div className="mobile-bottom-nav"><button className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}><Map size={18} /><span>Peta</span></button>{isAdmin && <button className={view === 'tickets' ? 'active' : ''} onClick={() => setView('tickets')}><Ticket size={18} /><span>Tiket</span></button>}{isAdmin && <button className={view === 'regions' ? 'active' : ''} onClick={() => setView('regions')}><Layers3 size={18} /><span>Wilayah</span></button>}<button onClick={() => isAdmin ? logout() : setLoginOpen(true)}>{isAdmin ? <LogOut size={18} /> : <LogIn size={18} />}<span>{isAdmin ? 'Keluar' : 'Admin'}</span></button></div>
  </div>
}
