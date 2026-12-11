import { makeMockData, persistMockData } from './mockData.js'

const API_URL = (import.meta.env.VITE_GAS_API_URL || '').trim()
export const isMockMode = !API_URL

let mockData = null
const delay = (ms = 220) => new Promise((resolve) => setTimeout(resolve, ms))
const makeId = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

export async function getAllData() {
  if (isMockMode) {
    await delay(480)
    mockData = makeMockData()
    const copy = structuredClone(mockData)
    if (!localStorage.getItem('haven_admin_token')) copy.Penghuni = copy.Penghuni.map((person) => ({ ...person, nik: person.nik ? `••••••••••••${String(person.nik).slice(-4)}` : '' }))
    return copy
  }
  const token = localStorage.getItem('haven_admin_token') || ''
  const request = async (authToken) => {
    const response = await fetch(`${API_URL}?action=getAllData${authToken ? `&authToken=${encodeURIComponent(authToken)}` : ''}&t=${Date.now()}`, { method: 'GET', cache: 'no-store' })
    if (!response.ok) throw new Error(`Gagal mengambil data (${response.status}).`)
    return response.json()
  }
  let result = await request(token)
  if (!result.success && token && /sesi admin/i.test(result.message || '')) {
    localStorage.removeItem('haven_admin_token')
    result = await request('')
  }
  if (!result.success) throw new Error(result.message || 'API tidak dapat mengambil data.')
  return result.data
}

function updateMock(action, payload) {
  if (!mockData) mockData = makeMockData()
  const data = mockData
  const upsert = (sheet, row, key = 'id') => {
    const index = data[sheet].findIndex((item) => item[key] === row[key])
    if (index >= 0) data[sheet][index] = { ...data[sheet][index], ...row }
    else data[sheet].push(row)
  }
  const remove = (sheet, id) => { data[sheet] = data[sheet].filter((row) => row.id !== id) }
  switch (action) {
    case 'login':
      if (String(payload.id || '').toUpperCase() === 'ADMIN' && payload.password === 'admin123') return { user: { id: 'ADMIN', name: 'Administrator', role: 'Admin' }, token: 'mock-admin-session' }
      throw new Error('ID atau password admin tidak sesuai. Mode demo: ADMIN / admin123.')
    case 'saveWilayah': upsert('Wilayah', { ...payload, id: payload.id || makeId('W') }); break
    case 'deleteWilayah': {
      const childBuildings = data.Bangunan_3D.filter((row) => row.wilayahId === payload.id).map((row) => row.id)
      const doors = data.Pintu_Unit.filter((row) => childBuildings.includes(row.buildingId)).map((row) => row.id)
      data.Pintu_Unit = data.Pintu_Unit.filter((row) => !doors.includes(row.id))
      data.Penghuni = data.Penghuni.filter((row) => !doors.includes(row.doorId))
      data.Inventaris = data.Inventaris.filter((row) => !doors.includes(row.doorId))
      data.Tiket_Kerusakan = data.Tiket_Kerusakan.filter((row) => !doors.includes(row.doorId))
      data.Bangunan_3D = data.Bangunan_3D.filter((row) => row.wilayahId !== payload.id)
      remove('Wilayah', payload.id); break
    }
    case 'saveBangunanLayout':
      (payload.buildings || []).forEach((row) => upsert('Bangunan_3D', row))
      (payload.doors || []).forEach((row) => upsert('Pintu_Unit', row))
      break
    case 'deleteBangunan': {
      const doorIds = data.Pintu_Unit.filter((row) => row.buildingId === payload.id).map((row) => row.id)
      data.Pintu_Unit = data.Pintu_Unit.filter((row) => row.buildingId !== payload.id)
      data.Penghuni = data.Penghuni.filter((row) => !doorIds.includes(row.doorId))
      data.Inventaris = data.Inventaris.filter((row) => !doorIds.includes(row.doorId))
      data.Tiket_Kerusakan = data.Tiket_Kerusakan.filter((row) => !doorIds.includes(row.doorId))
      remove('Bangunan_3D', payload.id); break
    }
    case 'savePenghuni': upsert('Penghuni', { ...payload, id: payload.id || makeId('P'), active: payload.active !== false }); break
    case 'deletePenghuni': remove('Penghuni', payload.id); break
    case 'saveInventaris': upsert('Inventaris', { ...payload, id: payload.id || makeId('I'), history: payload.history || [] }); break
    case 'deleteInventaris': remove('Inventaris', payload.id); break
    case 'submitTiket': {
      const row = { ...payload, photoUrl: payload.photoBase64 || '', id: makeId('TKT'), status: 'Baru Dilaporkan', createdAt: new Date().toISOString() }
      delete row.photoBase64; delete row.photoName
      data.Tiket_Kerusakan.push(row)
      break
    }
    case 'updateTiketStatus': {
      const row = data.Tiket_Kerusakan.find((item) => item.id === payload.id)
      if (!row) throw new Error('Tiket tidak ditemukan.')
      Object.assign(row, payload, { updatedAt: new Date().toISOString() })
      if (payload.status === 'Selesai' && payload.inventoryId && payload.newCondition) {
        const inventory = data.Inventaris.find((item) => item.id === payload.inventoryId)
        if (inventory) {
          inventory.condition = payload.newCondition
          inventory.history = [...(inventory.history || []), `Kondisi diperbarui menjadi ${payload.newCondition} · ${new Date().toLocaleDateString('id-ID')}`]
        }
      }
      break
    }
    default: throw new Error(`Aksi Mock belum tersedia: ${action}`)
  }
  persistMockData(data)
  return { success: true }
}

export async function postAction(action, payload = {}) {
  let result
  if (isMockMode) {
    await delay(260)
    result = updateMock(action, payload)
  } else {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload, authToken: action === 'login' ? '' : (localStorage.getItem('haven_admin_token') || '') }),
    })
    if (!response.ok) throw new Error(`Permintaan gagal (${response.status}).`)
    const body = await response.json()
    if (!body.success) throw new Error(body.message || 'Aksi gagal diproses.')
    result = body.data ?? body
  }
  if (action === 'login' && result?.token) localStorage.setItem('haven_admin_token', result.token)
  return result
}

export function clearAuthSession() { localStorage.removeItem('haven_admin_token') }
export function newId(prefix = 'ID') { return makeId(prefix) }
