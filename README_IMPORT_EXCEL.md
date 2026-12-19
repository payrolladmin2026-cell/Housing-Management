# Patch Import / Export Excel — Management Mess Housing

## File yang diubah

- `server.ts`
- `src/App.tsx`
- `src/components/HouseManagementView.tsx`
- `src/lib/api.ts`
- `src/types/housing.ts`

Library `xlsx` sudah tercantum pada `package.json` proyek sumber, jadi patch ini tidak menambahkan dependensi baru.

## Fitur

Pada menu **Manajemen Rumah** tersedia:

1. **Template Excel** — mengunduh workbook berisi snapshot data yang ada dan sheet Petunjuk.
2. **Import Excel** — membaca workbook, menjalankan validasi server (*dry run*), menampilkan ringkasan Data Baru/Diperbarui dan kesalahan, lalu meminta konfirmasi sebelum penyimpanan.
3. **Export Excel** — mengunduh data yang dapat diakses akun yang sedang login.

Workbook menggunakan tiga sheet dengan nama dan kolom baku:

- `Master Unit`
- `Penghuni`
- `Inventaris`

## Aturan penting Import

- Import bersifat **merge / tambah dan perbarui**, bukan replace.
- Baris yang dihapus dari Excel tidak menghapus atau menonaktifkan record di aplikasi.
- Sel kosong pada record lama tidak mengosongkan nilai database yang sudah tersimpan.
- Record lama dicocokkan memakai ID stabil (`Master_Unit_ID`, `Penghuni_ID`, `Inventory_ID`). Nomor rumah/wilayah atau kunci alami yang tersedia dipakai sebagai pencocokan cadangan.
- Baris baru dengan kolom ID kosong akan dibuatkan ID oleh server.
- `Penghuni` dan `Inventaris` dapat mengacu ke rumah melalui `Master_Unit_ID`. Untuk rumah baru yang ID-nya belum tersedia di workbook, isi `Wilayah` dan `Nomor_Rumah` persis seperti di sheet `Master Unit`.
- Wilayah baru harus dibuat melalui aplikasi terlebih dahulu.
- QR ID/token dan URL QR tidak diimpor/ditimpa. QR aktif rumah lama dipertahankan. Rumah baru mendapat QR otomatis dari server.
- Foto dokumentasi inventaris, ID kamar, posisi denah kamar, status kamar, dan riwayat sistem tidak diimpor. Data tersebut dipertahankan; kamar baru dapat ditambahkan otomatis jika jumlah kamar bertambah, dan kamar lama tidak dihapus.
- Jika status unit diimpor sebagai `Nonaktif`, QR aktif unit tersebut ikut dinonaktifkan secara soft-delete; record QR tetap disimpan.

## Cara memasang

1. Buat backup folder proyek Anda terlebih dahulu.
2. Ekstrak `SIM_MESS_SOURCE_WITH_EXCEL.zip` ke folder root proyek `D:\management-mess-housing`.
3. Izinkan Windows menimpa file yang sama. File lain yang tidak ada di ZIP tidak dihapus.
4. Jalankan `npm run dev` seperti biasa.
5. Buka menu **Manajemen Rumah**, kemudian coba **Template Excel** terlebih dahulu.

Gunakan workbook dari tombol Template Excel sebagai format utama. Jangan mengubah nama sheet atau nama kolom. Pertahankan ID pada data lama.
