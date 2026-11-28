# R2 Hub: rencana pengembangan

Dokumen ini memisahkan fitur yang sudah tersedia di kode dari fitur yang sudah diuji terhadap R2 nyata. Prioritas dapat berubah setelah kebutuhan penggunaan dipastikan.

## Status saat ini

- [x] Fondasi SvelteKit dengan adapter Cloudflare Workers dan konfigurasi D1.
- [x] Login admin melalui Worker secret serta akun anggota tim dengan password hash, sesi berbasis cookie, dan penggantian sandi sementara.
- [x] Tambah koneksi ke satu bucket R2, termasuk validasi akses sebelum disimpan.
- [x] Penyimpanan kredensial R2 terenkripsi di D1 dengan kunci dari Worker secret.
- [x] Antarmuka untuk memilih beberapa koneksi dan menjelajah prefix objek.
- [x] Operasi dasar di kode: daftar objek, upload satu file, download, hapus objek, dan hapus koneksi.
- [x] Build dan pemeriksaan Svelte berhasil; migrasi D1 lokal berhasil.
- [x] Pengguna melaporkan tahap koneksi bucket berhasil.
- [ ] Uji dan catat hasil upload, download, hapus, navigasi folder, pagination, dan beberapa akun terhadap R2 nyata.
- [ ] Deploy dan verifikasi pada Worker dan D1 remote.

## Tahap 1: file manager yang andal

- [x] Perbarui sidebar dengan pintasan bucket, koleksi kartu bucket dan pencarian, form koneksi dalam modal native, serta tombol aksi berikon dengan label aksesibel. Diperiksa pada browser desktop dan mobile menggunakan fixture visual tanpa operasi tulis ke R2.
- [ ] Uji alur file lengkap terhadap bucket R2 uji dan catat batasan yang ditemukan. Alur browser dan SDK sudah diuji lokal dengan upstream simulasi.
- [x] Bedakan kegagalan memuat daftar file dari folder kosong dan sediakan tombol coba lagi. Diuji di Chromium dengan respons R2 simulasi.
- [x] Tambahkan pesan pemulihan untuk kegagalan daftar, unduh, upload satu file, dan hapus objek, termasuk masalah koneksi atau izin R2 tanpa meneruskan detail upstream.
- [x] Perjelas pesan jaringan, kegagalan bagian, pelanjutan dengan file yang sama, dan hasil pembatalan multipart. Uji pembatalan sebelum dan sesudah inisiasi.
- [x] Tambahkan navigasi halaman sebelumnya/berikutnya dan muat ulang daftar objek; perlu uji terhadap bucket R2 nyata.
- [x] Tambahkan breadcrumb folder, ukuran, tanggal perubahan, dan format file.
- [x] Cegah penimpaan objek saat upload satu file dengan syarat atomik `If-None-Match`; perlu uji terhadap bucket R2 nyata.
- [x] Tampilkan progres per bagian, status gagal, dan hasil transfer multipart di antarmuka; belum diuji di browser terhadap R2 nyata.
- [x] Implementasikan multipart upload berurutan, pembatalan dan pembersihan best effort, serta pencegahan penimpaan saat penyelesaian. Uji server memakai R2 simulasi.
- [ ] Uji multipart dari browser sampai objek selesai, pembatalan, jaringan terputus, batas request Worker, dan pemulihan upload tertinggal terhadap R2 nyata. Uji Worker lokal ke R2 nyata berhasil untuk dua bagian, penyelesaian, ukuran unduhan, dan pembersihan file uji. Masalah body kosong pada request Blob berhasil direproduksi dan diperbaiki; uji alur browser penuh masih diperlukan.
- [x] Tambahkan retry bagian hingga tiga kali, sesi upload di D1, pemeriksaan SHA-256 saat resume, serta pembatalan sesi aplikasi/gateway yang tertinggal. Diuji dengan backend simulasi; smoke test remote masih diperlukan.
- [ ] Periksa aksesibilitas, keyboard, dan layar kecil dengan data dan kondisi error nyata.

Selesai ketika alur tersebut lulus uji pada file kecil dan besar, termasuk kegagalan jaringan dan pembatalan. Detail implementasi multipart perlu diverifikasi sebelum pekerjaan dimulai.

## Tahap 2: akses dan operasional

- [x] Tambahkan pembatasan login berbasis IP di D1 dan pemeriksaan password dengan salt. Cloudflare Access tetap opsional sebagai lapisan tambahan.
- [x] Implementasikan satu workspace tim per deployment, akun anggota, serta izin baca/tulis per bucket di API. Banyak organisasi terpisah belum didukung.
- [x] Pertahankan koneksi lama untuk admin; anggota baru mulai tanpa akses bucket.
- [x] Dokumentasikan backup dan pencabutan sesi. Sediakan rotasi enkripsi offline dengan dry run dan transaksi atomik pada salinan snapshot SQLite.
- [x] Uji isolasi bucket, izin baca, pencabutan sesi dan akun, CSRF, serta throttling pada fixture lokal.
- [x] Siapkan langkah deploy dan daftar pemeriksaan pascadeploy di README. Eksekusi remote ditunda.

## Tahap 3: dashboard dan limit per bucket

- [x] Halaman ringkasan per bucket: ukuran data, jumlah objek, waktu pembacaan terakhir, sesi upload, aktivitas aplikasi, dan error pemindaian. Status kesehatan kontinu belum tersedia.
- [x] Grafik operasi, storage, dan bandwidth Cloudflare GraphQL Analytics dengan rentang 24 jam, 7 hari, dan 30 hari. Query dan grafik diuji dengan respons Cloudflare simulasi.
- [x] Baca token Analytics terpisah dari binding server dan tampilkan status saat token belum tersedia atau ditolak oleh Cloudflare.
- [x] Tambahkan ukuran file maksimum yang ditegakkan server pada dashboard dan gateway, serta ambang peringatan kapasitas yang hanya bisa diubah admin.
- [x] Terapkan hard quota byte, jumlah objek, dan jumlah unggahan berhasil per hari UTC untuk dashboard dan gateway. Copy masuk hitungan unggahan.
- [x] Bedakan peringatan kapasitas dari limit ukuran file. Tampilkan sumber dan waktu pembacaan tanpa menjanjikan enforcement native R2.
- [x] Reservasi D1 memeriksa penggunaan dan perubahan yang sedang berjalan. Gunakan inventaris berhalaman untuk rekonsiliasi. Unggahan multipart dihitung saat penyelesaian, dan penimpaan diblokir. Hasil upstream yang tidak pasti mengharuskan rekonsiliasi.
- [x] Dokumentasikan bahwa jalur langsung dan lifecycle R2 dapat mengubah inventaris di luar kuota aplikasi. Rekonsiliasi dapat mendeteksi selisih sesudahnya.
- [x] Tambahkan riwayat perubahan limit dan notifikasi dalam aplikasi dengan penerima yang dipilih admin. Ambang kapasitas diperiksa saat pemindaian selesai.
- [x] Uji reservasi bersamaan, kebutuhan rekonsiliasi awal, kuota habis, hasil upstream tidak pasti, dan penghapusan objek yang tidak tercatat dengan fixture lokal. Uji perubahan eksternal pada R2 nyata ditunda.

Selesai ketika pengguna bisa melihat sumber dan waktu metrik, serta memahami jalur yang dicakup limit. Untuk hard limit lintas jalur, semua penulisan harus melalui jalur terkontrol atau tersedia mekanisme enforcement upstream yang terbukti.

## Tahap 4: endpoint S3 virtual

- [x] Petakan virtual bucket berdasarkan ID koneksi ke satu bucket R2 fisik.
- [x] Buat dan cabut key gateway per bucket, pemilik, serta izin baca/tulis; secret ditampilkan sekali dan disimpan terenkripsi.
- [x] Implementasikan AWS Signature Version 4 melalui Authorization header dan operasi objek dasar. Uji waktu, payload hash, dan pencabutan key.
- [x] Uji interoperabilitas memakai AWS S3 SDK pada backend simulasi; batas kompatibilitas tercantum di UI dan README.
- [ ] Lakukan smoke test AWS CLI dan SDK terhadap Worker remote/R2 nyata, termasuk pagination dan metadata tambahan.
- [x] Implementasikan create/upload/list/complete/abort multipart dengan bagian maksimal 16 MiB dan pemeriksaan limit ukuran file saat commit. Diuji dengan AWS SDK dan upstream simulasi.
- [x] Pisahkan secret gateway dari kredensial R2 upstream.
- [x] Terapkan izin anggota, bucket, dan limit ukuran file yang sama pada dashboard dan gateway. Hard quota kapasitas tetap belum tersedia.

Selesai ketika client S3 yang disebutkan berhasil menggunakan operasi yang didokumentasikan. Tidak mengklaim kompatibilitas penuh S3.

## Tahap 5: storage pool, jika diperlukan

- [x] Tentukan kebijakan awal pooling dan lokasi objek untuk perencanaan migrasi offline. Target offline dikeluarkan dari penempatan baru.
- [x] Rancang model indeks lokasi, konsistensi, dan pemulihan, serta terapkan perencana migrasi offline. Lihat `design/storage-pool.md`.
- [ ] Uji salinan migrasi dan rekonsiliasi menggunakan bucket uji nyata sebelum memasang pool aktif. Perencana, penyalinan lokal, dan rekonsiliasi inventaris sudah diuji, termasuk kapasitas, checksum, file hilang, dan perubahan sumber sebelum pengalihan lokasi.
- [ ] Putuskan model organisasi terpisah, pool aktif, replikasi, dan failover sebelum mengubah rute baca/tulis atau memindahkan data. Desain awal tidak mengaktifkan perilaku ini.

## Ide tambahan

- [x] Pencarian awalan nama di semua halaman folder, dengan pagination terpisah dari folder lain.
- [x] Filter format, ukuran minimum, dan tanggal perubahan pada halaman aktif.
- [x] Pratinjau teks UTF-8 hingga 64 KiB dengan isi file dirender sebagai teks biasa.
- [x] Hapus massal per halaman, salin tanpa timpa di dalam bucket, dan antrean unggah berurutan dengan ringkasan hasil.
- [x] Tampilkan agregat lintas bucket dan akun Cloudflare yang dapat diakses dalam satu workspace. Jumlahkan hasil pemindaian terbaru per bucket fisik sekali.
- [x] Ekspor laporan penggunaan CSV dan tampilkan estimasi penyimpanan bulanan untuk kelas yang dipilih, dengan sumber tarif Cloudflare dan asumsi yang terlihat.
- [x] Sediakan satu aturan lifecycle dan satu aturan retensi yang dikelola R2 Hub per bucket melalui token konfigurasi terpisah. Lokal menguji kontrak API dan penjagaan revisi dengan fixture.
- [x] Berbagi tautan unduh R2 selama 15 menit dengan pemberitahuan akses bearer; API menerima masa berlaku 1–60 menit. Pencabutan individual belum tersedia.
- [x] Dokumentasikan AWS CLI dan SDK gateway. Tambahkan antrean webhook HTTPS bertanda tangan HMAC, dengan pengiriman manual oleh admin dan percobaan ulang.
- [x] Catat aktivitas upload, hapus, dan perubahan limit, serta sediakan penerbitan/pencabutan key gateway.
- [x] Notifikasi kegagalan perubahan objek serta audit untuk anggota, izin, koneksi, limit, aturan, kunci, dan konfigurasi penerima.
- [x] Dukungan anggota tim dan izin per bucket.

## Keputusan terbuka

1. **Diputuskan:** aplikasi akan digunakan oleh banyak pengguna; model akun, organisasi, dan izin masih perlu dirancang.
2. **Diputuskan:** prioritaskan file manager dan upload besar.
3. Apakah Worker deployment ditujukan untuk penggunaan tim tertutup atau publik?

## Urutan dan dependensi

1. Stabilkan file manager dan multipart upload, termasuk uji R2 nyata.
2. Bangun identitas, organisasi, peran, dan isolasi pengguna sebelum akses bersama.
3. Tambah dashboard metrik dan limit aplikasi, termasuk reservasi serta rekonsiliasi.
4. Bangun S3 gateway di atas autentikasi dan limit yang sama; fondasi desain S3 boleh dipersiapkan sejak awal.
5. Evaluasi storage pool setelah mapping satu bucket dan pemulihan terbukti.

## Sumber teknis

- [Metrik R2 dan GraphQL Analytics](https://developers.cloudflare.com/r2/platform/metrics-analytics/)
- [Autentikasi token R2](https://developers.cloudflare.com/r2/api/tokens/)
- [Operasi kondisional S3 R2](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
- [Multipart melalui Workers](https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/)
- [Batasan dan troubleshooting R2](https://developers.cloudflare.com/r2/platform/troubleshooting/)

## Verifikasi batch workspace tim dan gateway

- [x] `npm run check`: tidak ada error atau warning Svelte.
- [x] `npm test`: rangkaian lokal mencakup multipart, transfer, akun dan izin, S3 SDK, quota, kebijakan, webhook, dan perencana pool.
- [x] `npm run build`: adapter Cloudflare berhasil menghasilkan bundle Worker.
- [x] Smoke test runtime Worker lokal dengan database dan akun dummy: login admin/anggota, PBKDF2, ganti sandi pertama, pemberian bucket, dan penolakan tulis dari akun baca.
- [x] Uji navigasi keyboard dan dialog, retry daftar, pencarian, kuota, notifikasi, serta multipart dua bagian dari browser dengan upstream simulasi.
- [x] Periksa halaman File, Ringkasan, Pengaturan, S3, dan Tim di browser QA. Tampilan anggota diperiksa sampai lebar 320px tanpa overflow horizontal.
- [x] Lebar dan tepi konten Anggota tim sama dengan koleksi bucket pada viewport 320, 390, 768, 1024, dan 1440 px.
- [x] Tombol tambah bucket pada header hanya muncul di halaman koleksi, bukan di isi bucket.
- [x] Seluruh migrasi tambahan diterapkan pada D1 lokal tanpa menghapus koneksi lama.
- [ ] Smoke test lengkap pada deployment remote dan bucket R2 nyata untuk fitur baru.
