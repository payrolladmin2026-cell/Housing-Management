# HAVEN — Manajemen Perumahan & Mess Karyawan 3D

Aplikasi React + Vite untuk menampilkan site hunian karyawan dalam peta isometrik 3D, melihat detail tiap pintu, mengelola penghuni/inventaris, menempatkan objek dengan Builder, membuat QR pintu, dan mengelola tiket kerusakan. Backend disediakan sebagai Google Apps Script yang menyimpan data ke Google Spreadsheet dan foto tiket ke Google Drive.

## 1. Persyaratan

- Node.js **20.19+** (atau 22.12+).
- VS Code dan npm.
- Akun Google yang dapat membuat Spreadsheet, Apps Script, dan folder Drive.
- Browser modern. Scene 3D membutuhkan WebGL; pada HP, gunakan browser yang mendukung WebGL.

## 2. Jalankan frontend di VS Code

1. Ekstrak ZIP ke folder kerja, lalu buka folder `mess-3d-manager` di VS Code.
2. Buka Terminal → New Terminal.
3. Jalankan:

```bash
npm install
npm run dev
```

4. Buka URL yang ditampilkan Vite, biasanya `http://localhost:5173`.
5. Tanpa konfigurasi API, aplikasi otomatis menggunakan **Mock Mode**. Data demo disimpan di `localStorage` browser.

### Login demo

- ID: `ADMIN`
- Password: `admin123`

Login demo hanya aktif ketika `VITE_GAS_API_URL` belum diisi. Jangan gunakan kredensial demo untuk deployment produksi.

## 3. Siapkan Google Spreadsheet & Apps Script

1. Buat Google Spreadsheet baru, misalnya `Haven - Data Perumahan Karyawan`.
2. Dari Spreadsheet, pilih **Extensions → Apps Script**.
3. Buka file `gas/Code.gs` dari paket ini, salin seluruh isinya ke `Code.gs` pada editor Apps Script.
4. Simpan proyek Apps Script.
5. Pada dropdown fungsi, pilih `setupSheets`, lalu klik **Run** dan berikan izin akses Spreadsheet.
6. Setelah sheet dibuat, ubah konfigurasi pada fungsi `setupInitialAdmin()`:

```javascript
const ADMIN_ID = 'ADMIN';
const ADMIN_NAME = 'Administrator';
const ADMIN_PASSWORD = 'GANTI_DENGAN_PASSWORD_KUAT';
```

Gunakan password unik minimal 10 karakter. Jalankan `setupInitialAdmin()` **satu kali** dan berikan izin akses bila diminta. Password disimpan sebagai hash SHA-256 dengan salt pada sheet `Admin`, bukan disimpan sebagai teks biasa.

7. Setelah admin berhasil dibuat, ubah kembali konstanta `ADMIN_PASSWORD` pada source menjadi placeholder (atau hapus fungsi setup setelah setup selesai), lalu simpan. Jangan bagikan source Apps Script yang masih memuat password setup.
8. Pilih fungsi `authorizeDrive()` lalu **Run** satu kali dan berikan izin Google Drive. Ini menyiapkan izin upload foto sebelum endpoint digunakan.
9. (Opsional) Isi `CONFIG.DRIVE_FOLDER_ID` bila ingin foto kerusakan masuk ke folder Drive tertentu. Bila kosong, script membuat folder `Haven - Foto Kerusakan` otomatis.

### Struktur sheet yang dibuat otomatis

| Sheet | Fungsi |
|---|---|
| `Wilayah` | Site, nama, kode, dan deskripsi wilayah |
| `Bangunan_3D` | Tipe objek, posisi X/Z, rotasi, ukuran, dan label |
| `Pintu_Unit` | Kode pintu, kapasitas, tipe, dan relasi ke bangunan |
| `Penghuni` | Data penghuni dan status check-in |
| `Inventaris` | Barang per pintu, kelayakan, dan riwayat |
| `Tiket_Kerusakan` | Laporan, status, foto, catatan Purchasing, PR, dan ETA |
| `Admin` | ID admin, role, salt, hash password, dan status aktif |

Jalankan `setupSheets()` lagi jika ingin memastikan sheet/header tersedia. Fungsi ini tidak menghapus baris data yang sudah ada.

## 4. Deploy Google Apps Script sebagai Web App

1. Di editor Apps Script klik **Deploy → New deployment**.
2. Pilih type **Web app**.
3. **Execute as:** Me.
4. **Who has access:** Anyone (atau kebijakan akses organisasi yang sesuai).
5. Klik Deploy, selesaikan authorization, lalu salin URL Web App yang berakhiran `/exec`.
6. Di root folder frontend, salin `.env.example` menjadi `.env` dan isi:

```env
VITE_GAS_API_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
```

7. Restart Vite (`Ctrl+C`, lalu `npm run dev`). Untuk production, jalankan `npm run build` dan deploy folder `dist` ke hosting HTTPS.
8. Setiap perubahan pada Apps Script yang sudah live perlu **Deploy → Manage deployments → Edit → New version → Deploy** agar versi Web App diperbarui.

> Catatan jaringan: frontend mengirim POST sebagai `text/plain;charset=utf-8` berisi JSON untuk menghindari preflight CORS. Apps Script ContentService akan mengirim respons JSON melalui URL Web App. Uji URL dari browser dan uji login/mutasi dari hosting frontend yang sebenarnya sebelum dipakai operasional.

## 5. Format komunikasi API

### GET

```text
GET VITE_GAS_API_URL?action=getAllData
```

Mengambil semua sheet operasional sekaligus. Bila ada token admin aktif, tambahkan `authToken` pada query untuk mendapatkan NIK lengkap. Mode publik hanya menerima NIK yang dimasking (12 karakter disamarkan, 4 digit terakhir terlihat).

### POST

Request body:

```json
{
  "action": "saveWilayah",
  "payload": { "id": "W-01", "site": "Site A", "name": "Wilayah K10", "code": "K10" },
  "authToken": "token-sesi-admin"
}
```

Header: `Content-Type: text/plain;charset=utf-8`.

Aksi yang didukung:

- `login`
- `saveWilayah`, `deleteWilayah`
- `saveBangunanLayout`, `deleteBangunan`
- `savePenghuni`, `deletePenghuni`
- `saveInventaris`, `deleteInventaris`
- `submitTiket`
- `updateTiketStatus`

Semua aksi mutasi selain `login` membutuhkan token admin yang dibuat oleh Apps Script dan berlaku maksimum 6 jam (CacheService). Data peta dan halaman scan QR tetap dapat dibaca publik.

## 6. Panduan penggunaan aplikasi

### Mode publik

- Pengunjung langsung melihat peta 3D dan dapat berpindah wilayah.
- Klik marker / pintu untuk membuka detail unit.
- Tab detail: Penghuni, Inventaris, QR Pintu, dan Riwayat Kerusakan.
- Scan QR pintu membuka form laporan kerusakan tanpa login.

### Mode Admin

- Klik **Login Admin**.
- **Mode Builder:** pilih jenis objek di toolbar, lalu klik lahan grid untuk menempatkan objek. Pilih objek pada peta untuk menggeser posisi X/Z. Tombol putar akan memutar 90°. Klik **Simpan Tata Letak** untuk menyimpan seluruh bangunan dan pintu pada wilayah aktif.
- **Kelola Wilayah:** tambah, edit, dan hapus Site/Wilayah. Kode wilayah tidak di-hardcode.
- **Detail Pintu:** check-in/check-out penghuni dan kelola inventaris tiap pintu.
- **Tiket Kerusakan:** ubah tahapan status; isi No. PR, ETA, dan catatan Purchasing. Saat status dipindah ke `Selesai`, kondisi inventaris terkait bisa diperbarui.
- **Cetak QR Massal:** tersedia dari footer peta untuk seluruh pintu wilayah aktif.

### Jenis kapasitas Couple

Rumah Couple dibuat sebagai satu objek bangunan dengan dua `Pintu_Unit` terpisah. Kapasitas disimpan per pintu, sedangkan ringkasan kapasitas gabungan dijumlahkan pada detail pintu Couple. Kapasitas dapat diedit langsung di sheet `Pintu_Unit`.

### Status marker 3D

- Hijau: pintu/bangunan masih memiliki slot.
- Slate: penuh.
- Oranye: terdapat tiket aktif yang belum selesai atau ditolak.

## 7. Catatan keamanan dan produksi

- **NIK tidak ditampilkan utuh ke akses publik.** Endpoint publik memasking NIK; admin yang memiliki sesi valid menerima NIK lengkap. Ini sengaja diterapkan karena NIK merupakan data pribadi.
- Foto kerusakan disimpan di Google Drive dengan izin default Drive (tidak otomatis dibagikan kepada siapa pun yang memiliki link). Pastikan admin/purchasing yang perlu melihat foto telah diberi akses folder Drive oleh pemiliknya. Jangan aktifkan sharing publik tanpa persetujuan kebijakan perusahaan.
- Web App yang dapat diakses `Anyone` membuat endpoint GET data wilayah/peta terbuka. Evaluasi kebijakan privasi organisasi sebelum mempublikasikan nama karyawan, posisi, departemen, atau tanggal masuk. Untuk penggunaan internal, batasi akses memakai kebijakan Google Workspace atau tambahkan lapisan autentikasi publik.
- Spreadsheet bukan database transaksi besar. Untuk penggunaan operasional skala luas, tambahkan audit log, pembatasan rate, validasi NIK, backup terjadwal, dan mekanisme optimistic locking.
- Admin awal pada paket ini adalah satu akun awal. Tambahkan pengelolaan admin/role di sheet `Admin` atau buat modul manajemen akun sebelum digunakan multi-admin.
- Mock Mode dan API memiliki tujuan uji coba. Sebelum operasional, uji khusus upload foto, izin Drive, akses URL GAS dari domain hosting, dan cetak kartu QR.

## 8. Troubleshooting

**Aplikasi masih Mock Mode** — Pastikan `.env` berada di root proyek, variabel bernama persis `VITE_GAS_API_URL`, URL berakhiran `/exec`, lalu restart Vite.

**Sesi admin kedaluwarsa** — Login kembali. Token server memiliki masa simpan maksimum 6 jam.

**Sheet tidak ditemukan** — Jalankan `setupSheets()` dari Apps Script.

**Foto tidak bisa dibuka** — Admin perlu izin akses folder/file di Google Drive. File tidak dibuka otomatis ke publik.

**Scene 3D tidak tampil di HP** — Perbarui browser dan pastikan WebGL aktif. Tutup tab berat lain bila perangkat kekurangan memori.
