# R2 Hub

Aplikasi SvelteKit untuk Cloudflare Workers dengan Neon atau D1 selama transisi. Satu deployment menyediakan satu workspace tim, dengan beberapa koneksi R2, anggota, dan izin per bucket.

## Menjalankan lokal

Gunakan Bun 1.4.5 atau lebih baru.

```sh
bun install
cp .dev.vars.example .dev.vars
```

Isi `.dev.vars` dengan `APP_PASSWORD` (minimal 16 karakter), `SESSION_SECRET`, dan `ENCRYPTION_KEY` (dua secret acak berbeda, minimal 32 karakter).

```sh
bunx wrangler d1 migrations apply r2-hub --local
bun run build
bun run preview
```

Masuk dengan identitas **admin** dan nilai `APP_PASSWORD`. Migrasi mempertahankan koneksi yang sudah ada; admin tetap dapat mengakses semuanya. Anggota baru tidak mendapat akses bucket sampai admin menetapkannya.

## Workspace tim

- Admin mengelola koneksi, limit, anggota, reset sandi, dan izin.
- Buka **Anggota tim** untuk membuat akun. Sampaikan sandi sementara secara pribadi; aplikasi tidak mengirim email.
- Anggota wajib mengganti sandi sementara pada login pertama.
- Berikan **Hanya baca** untuk daftar, download, ringkasan, dan akses baca. **Baca & tulis** menambahkan upload, kelola sesi multipart, serta hapus objek.
- Menonaktifkan akun atau mereset sandinya mencabut sesi login lama. Menonaktifkan akun juga memblokir key S3 miliknya; mencabut key S3 dilakukan dari tab S3.
- Password anggota di-hash menggunakan PBKDF2 dengan salt acak. Login memiliki pembatasan percobaan berbasis IP di D1.
- Ini belum merupakan layanan dengan banyak organisasi terpisah atau registrasi publik.

## File manager dan upload

- Breadcrumb folder, pagination, pencarian awalan lintas halaman, dan filter metadata pada halaman aktif. Pratinjau mendukung format teks UTF-8 hingga 64 KiB.
- Pilih beberapa file untuk menghapusnya dengan satu konfirmasi. Salinan dalam bucket memakai syarat R2 agar tujuan yang sudah ada tidak tertimpa. Pilih beberapa file untuk mengantrekannya secara berurutan.
- File besar dikirim secara multipart dengan bagian 8–16 MiB dan maksimal 10.000 bagian.
- Bagian yang gagal karena gangguan sementara dicoba ulang hingga tiga kali.
- Sesi tercatat di D1. Buka tab **Ringkasan**, lalu pilih ikon lanjutkan dan pilih file yang sama.
- Bagian yang sudah diterima diperiksa kembali dengan SHA-256 sebelum dilewati saat melanjutkan.
- Pembatalan mencoba membersihkan multipart upload. Sesi aplikasi dan gateway yang tertunda dapat dibatalkan dari Ringkasan.
- Jangan mengulang penyelesaian secara membabi buta saat respons tidak sampai: periksa apakah objek sudah terbentuk.
- Nama objek yang sudah ada tidak ditimpa. Objek dengan segmen path `.` atau `..` tidak didukung.
- Tautan berbagi mengarah langsung ke R2, berlaku 15 menit, dan dapat digunakan siapa saja yang memilikinya. Tautan tidak dapat dicabut satu per satu sebelum kedaluwarsa.

## Antarmuka

Halaman utama adalah daftar bucket; satu bucket dibuka sebagai halaman penuh dengan empat tab: **File**, **Ringkasan**, **S3**, dan **Pengaturan**. Sidebar 248px menyimpan navigasi, pintasan bucket (titik warna mengikuti urutan koneksi), tombol hubungkan, dan akun.

- `src/app.css` memuat token desain (warna, radius, bayangan) — jangan menulis nilai warna mentah di komponen.
- `src/lib/Shell/AppShell.svelte` membungkus **semua** halaman ber-sidebar: bucket, Anggota tim, dan Akun. Sidebar, Topbar, dan Notice ada di folder yang sama.
- `/team` dan `/account` memakai sidebar yang sama, jadi berpindah halaman tidak melepas navigasi. `/?bucket=<id>` membuka bucket langsung, `/?connect=1` langsung membuka dialog hubungkan.
- Sesi dibaca dari server (`src/routes/+layout.server.ts` + `+page.server.ts`, lewat helper `src/lib/user.ts`), dan `ssr = true` supaya sidebar sudah terisi saat HTML pertama datang. Tanpa itu SvelteKit memakai ulang data halaman yang di-cache saat pindah dari `/team` ke `/?bucket=<id>`, sehingga `data.user` kosong dan app sempat merender gerbang login.
- `src/lib/Bucket*.svelte` berisi keempat tab; `src/routes/+page.svelte` hanya mengurus state dan pemanggilan API.
- `src/routes/login` tidak ada sebagai rute terpisah: gerbang login ada di `src/lib/LoginGate.svelte` dan muncul saat `/api/session` mengembalikan `authenticated: false`.
- `DESIGN.md` memuat token dan aturan; `design/` menyimpan sumber FigCraft, ekspor PNG, dan catatan rancangan.

Di bawah 900px sidebar berubah menjadi header ringkas, kolom tanggal tabel disembunyikan, dan form dialog memakai satu kolom.

## Ringkasan dan limit bucket

Tab **Ringkasan** memindai halaman daftar objek R2 untuk menghitung jumlah objek dan ukuran data. Tiap request membaca sampai 1.000 objek; UI memproses paling banyak 20 halaman per putaran (tombol **Pindai bucket** ditekan lagi untuk melanjutkan) dan bisa dijeda. Pemindaian menambah operasi list R2. Angka merupakan hasil pembacaan selama pemindaian, bukan snapshot atomik saat bucket terus berubah.

Tab **Pengaturan** menyediakan:
- **Ukuran file maksimum**: ditegakkan pada upload aplikasi, single PUT gateway, dan penyelesaian multipart.
- **Ambang peringatan kapasitas**: memberi peringatan berdasarkan pemindaian terakhir; bukan hard quota penyimpanan.
- Nilai `0` menonaktifkan limit atau peringatan tambahan tersebut.

Penulisan langsung melalui kredensial R2 di luar aplikasi tidak tunduk pada limit aplikasi. Kuota aplikasi dapat membatasi byte, jumlah objek, dan unggahan berhasil per hari (UTC) per bucket fisik. Kuota berlaku ketika objek disimpan lewat dashboard atau gateway, termasuk finalisasi multipart dan salinan, serta menolak perubahan baru selama rekonsiliasi. Bagian multipart belum selesai tidak dihitung sebagai objek. Penulisan langsung ke R2, lifecycle, dan akses eksternal bisa mengubah inventaris. Jalankan rekonsiliasi setelah perubahan eksternal. Ketika hasil penulisan R2 tidak dapat dipastikan, perubahan berikutnya dijeda sampai inventaris diperbarui. Gunakan satu koneksi untuk setiap bucket yang memiliki kuota.

Laporan penggunaan workspace menggabungkan pemindaian terakhir per bucket fisik dan dapat diekspor sebagai CSV. Estimasi biaya hanya mencakup penyimpanan jika ukuran tetap selama satu bulan. Kelas penyimpanan dipilih sebagai asumsi dan tarif resmi ditautkan di UI. [Tarif Cloudflare R2](https://developers.cloudflare.com/r2/pricing/)

Tab Ringkasan dapat menampilkan operasi, ukuran objek, serta bandwidth dari Cloudflare GraphQL Analytics untuk 24 jam, 7 hari, atau 30 hari. Siapkan binding opsional `CLOUDFLARE_ANALYTICS_TOKEN` dengan izin Account Analytics Read pada akun yang diperlukan. Untuk pengembangan, masukkan token di `.dev.vars`. Sampling ukuran ditampilkan sebagai sampel harian terakhir pada UTC. Dataset bandwidth Cloudflare mengecualikan transfer di bawah 100 KiB. [Dokumentasi Analytics R2](https://developers.cloudflare.com/r2/platform/metrics-analytics/)

## Gateway S3

Buka tab **S3** pada bucket dan buat key baca atau baca-tulis. Secret gateway ditampilkan sekali dan disimpan terenkripsi; kredensial R2 upstream tidak diberikan kepada client.

- Endpoint: origin deployment diikuti `/s3`.
- Virtual bucket: ID koneksi yang ditampilkan di UI, bukan nama bucket R2 fisik.
- Region: `auto`; gunakan **path-style**.
- Mendukung ListBuckets (bucket yang dicakup key), ListObjectsV2, HeadBucket, HeadObject, GetObject, PutObject, CopyObject dalam bucket yang sama, DeleteObject, DeleteObjects hingga 1000 key, CreateMultipartUpload, UploadPart, ListParts, CompleteMultipartUpload, dan AbortMultipartUpload.
- Maksimum 16 MiB per PUT atau bagian multipart. Konfigurasikan client multipart dengan part size 8 MiB. File yang lebih besar harus menggunakan multipart.
- Verifikasi memakai AWS Signature V4 melalui Authorization header, dengan toleransi waktu 15 menit.
- Mendukung payload hash biasa dan UNSIGNED-PAYLOAD. Chunked/trailer signing, SigV4A, presigned gateway, versioning, ACL, bucket administration, dan ListMultipartUploads belum tersedia. Permukaan API mengikuti operasi R2 yang didukung dan izin gateway, bukan seluruh API AWS S3.
- Gunakan `requestChecksumCalculation: 'WHEN_REQUIRED'` dan `responseChecksumValidation: 'WHEN_REQUIRED'` pada AWS SDK JavaScript. Gateway tidak mengimplementasikan semua checksum tambahan S3.
- Key yang dicabut langsung ditolak pada request berikutnya. Izin anggota juga diperiksa pada setiap request.
- Perilaku **tanpa penimpaan** juga berlaku melalui gateway; ini berbeda dari default PutObject pada AWS S3.

### Storage Pool

Buka **Storage Pool → Kelola S3** untuk menggabungkan bucket lintas akun. Pindai semua bucket anggota sebelum mengunggah atau menghapus objek dari pool. File dengan key unik masuk ke daftar pool. Jika key ada di beberapa bucket, pilih sumbernya secara manual. Pemindaian menambah objek lama yang belum terdaftar. Lokasi yang sudah dipilih tetap dipertahankan.

- **Prioritas:** pilih bucket sesuai urutan anggota dan batas file, byte, objek, serta upload harian yang diketahui.
- **Merata:** gilir tujuan upload di antara bucket anggota.
- **Kapasitas tersisa:** bandingkan sisa kuota byte dari inventaris kuota yang telah direkonsiliasi. Atur kuota byte pada setiap anggota yang akan dipakai metode ini.
- Bucket virtual adalah nama pool. Buat key baca atau baca-tulis dari panel pool. Key dan izin pool terpisah dari key tiap koneksi.
- Pool mendukung ListObjectsV2, HeadBucket, GetBucketLocation, GetObject, HeadObject, PutObject, DeleteObject, dan upload multipart. CopyObject dan DeleteObjects tersedia pada gateway koneksi individual.
- Hindari penulisan langsung atau melalui gateway individual ke bucket yang menjadi anggota pool. Perubahan dari luar pool tidak otomatis memperbarui indeks.

Contoh AWS SDK JavaScript:

```js
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';

const client = new S3Client({
  endpoint: process.env.R2H_ENDPOINT,
  region: 'auto',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.R2H_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2H_SECRET_ACCESS_KEY
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED'
});

const result = await client.send(new ListObjectsV2Command({
  Bucket: process.env.R2H_BUCKET
}));
```

## Deploy ke Cloudflare Workers

Build Worker sudah lolos pemeriksaan lokal. Sebelum dipakai untuk data produksi, siapkan database dan secret Worker, lalu jalankan verifikasi pascadeploy dengan bucket uji. Storage Pool lintas akun diuji otomatis dengan dua akun simulasi. Uji dua akun R2 nyata dan impor data aktif ke Neon masih perlu dijalankan.

```sh
bun install --frozen-lockfile
bunx wrangler login
```

### Pilih database

**D1.** Isi `database_id` pada `wrangler.jsonc` dengan ID D1 yang akan dipakai. Jika membuat database baru, jalankan `bunx wrangler d1 create r2-hub` terlebih dahulu. Terapkan migrasi sebelum deploy, termasuk saat memperbarui Worker yang sudah memakai D1. [Dokumentasi migrasi D1](https://developers.cloudflare.com/d1/reference/migrations/)

```sh
bunx wrangler d1 migrations apply r2-hub --remote
```

**Neon kosong.** Siapkan Postgres kosong dan masukkan connection string dari Neon ke variabel lingkungan `DATABASE_URL`. Terapkan seluruh skema Postgres dalam urutan nama file. Jalur ini untuk instalasi baru dengan `psql` tersedia.

```sh
cat migrations/neon/*.sql | psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f -
```

**Pindah dari D1 ke Neon.** Gunakan database Neon kosong dan biarkan skrip impor membuat skemanya. Sebelum mengambil snapshot final, hentikan operasi tulis, selesaikan sesi multipart dan pemindaian yang masih berjalan, lalu pastikan migrasi D1 sudah diterapkan. Jalankan perintah di direktori tepercaya dengan `sqlite3` terpasang dan gunakan nama snapshot baru. [Dokumentasi ekspor D1](https://developers.cloudflare.com/d1/wrangler-commands/#d1-export)

```sh
bunx wrangler d1 export r2-hub --remote --output snapshot.sql
sqlite3 -bail snapshot.sqlite < snapshot.sql
bun scripts/migrate-d1-to-neon.mjs snapshot.sqlite
bun scripts/migrate-d1-to-neon.mjs snapshot.sqlite --apply
```

Mode tanpa `--apply` menampilkan hitungan tabel. Mode `--apply` memakai `DATABASE_URL`, mengimpor dalam satu transaksi, dan memeriksa jumlah baris. Pertahankan `ENCRYPTION_KEY` untuk membuka kredensial lama dan `SESSION_SECRET` jika sesi lama perlu tetap berlaku. Simpan D1 dan snapshot sampai verifikasi selesai. Jeda penulisan selama cutover agar kedua database tidak menyimpang.

### Pasang secret dan deploy

Sediakan berkas JSON secret di luar repo dengan `APP_PASSWORD` (minimal 16 karakter), `SESSION_SECRET`, dan `ENCRYPTION_KEY` (dua nilai acak berbeda, masing-masing minimal 32 karakter). Untuk Neon, tambahkan `DATABASE_URL` pada berkas secret. Worker memakai Neon ketika secret itu tersedia. Jika Worker hanya memakai Neon, hapus entri `d1_databases` dari konfigurasi deploy agar Wrangler tidak mencoba mengikat ID placeholder. Untuk kembali ke D1 dari Worker yang sudah memakai Neon, hapus secret `DATABASE_URL` dari Worker dan pastikan binding D1 terpasang.

```sh
bun run build
bunx wrangler deploy --dry-run
bun run deploy --secrets-file /path/ke/worker-secrets.json
```

Gunakan kredensial R2 dengan izin terbatas ke bucket yang akan dihubungkan. Untuk mengaktifkan pool, hubungkan minimal dua bucket fisik, selesaikan pemindaian inventaris di **Storage Pool → Kelola S3**, lalu buat key pool.

### Token opsional

- `CLOUDFLARE_R2_POLICY_TOKEN` mengelola lifecycle dan retensi untuk akun R2 yang diberi izin. R2 Hub mengelola satu aturan hapus berdasarkan usia dan satu aturan kunci retensi berdasarkan usia. Editor memeriksa ulang versi sebelum menyimpan serta mempertahankan aturan lain. Hindari mengedit aturan yang sama dari dashboard Cloudflare saat menyimpan dari sini. [Lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) · [Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
- `R2_WEBHOOK_URL` dan `R2_WEBHOOK_SECRET` mengaktifkan pengiriman antrean dari halaman Anggota tim. Gunakan URL HTTPS dan secret minimal 32 karakter. Penerima memverifikasi HMAC-SHA256 atas `X-R2-Timestamp`, titik, dan body mentah, lalu membandingkan dengan `X-R2-Signature`. Gunakan `X-R2-Event-Id` untuk deduplikasi karena pengiriman dapat diulang.
- Notifikasi dalam aplikasi dapat dikonfigurasi oleh admin. Penerima anggota hanya melihat notifikasi bucket yang dapat mereka akses. Audit administrasi hanya bisa dibuka admin.

### Verifikasi pascadeploy

Gunakan Worker, akun anggota, dan bucket yang disiapkan untuk pengujian. Catat hasil per skenario, termasuk tanggal, lingkungan, dan pesan gagal yang sudah disunting dari kredensial.

- Masuk sebagai admin, buat akun anggota uji, lalu verifikasi penggantian sandi awal. Coba akses baca dan baca-tulis pada bucket yang berbeda, termasuk setelah izin dicabut.
- Melalui dashboard, uji navigasi folder, pagination, upload file kecil, unduh dan cocokkan isinya, tautan sementara, dan hapus hanya objek uji. Pindai ringkasan dan cocokkan jumlah objek serta ukuran yang dilaporkan.
- Untuk multipart di browser, uji penyelesaian, pembatalan, serta pemutusan jaringan dan pelanjutan dengan file yang sama. Cocokkan ukuran dan isi objek selesai, lalu periksa tab Ringkasan untuk sesi tertinggal.
- Uji AWS CLI dan SDK pada gateway dengan key khusus pengujian. Periksa daftar objek dan pagination, unduh, upload multipart, lalu cabut key dan pastikan permintaan berikutnya ditolak.
- Buat pool dari dua akun R2 uji. Periksa file lama dan pilih sumber jika ada konflik key. Unggah dua objek dengan metode Merata, cek lokasi fisiknya, lalu unduh dan hapus lewat nama bucket virtual.

## Operasional

- Simpan backup database aktif dan `ENCRYPTION_KEY` untuk pemulihan kredensial terenkripsi.
- Mengganti `SESSION_SECRET` mencabut sesi browser. Cabut key gateway secara terpisah.
- Rotasi `ENCRYPTION_KEY` dikerjakan pada snapshot SQLite dengan `bun scripts/rotate-encryption-key.mjs snapshot.sqlite`. Mode bawaan hanya memeriksa apakah semua nilai dapat didekripsi. Jalankan dengan `--apply` pada salinan snapshot untuk mengenkripsi ulang kredensial R2 dan key gateway dalam satu transaksi. Berikan kunci lewat variabel lingkungan `R2_ROTATION_OLD_KEY` dan `R2_ROTATION_NEW_KEY`. Simpan snapshot asli dan uji pemulihan dengan kunci baru sebelum menjadwalkan pergantian lingkungan aktif.
- Pantau sesi multipart tertinggal dan aturan lifecycle R2, terutama bila koneksi terputus saat inisiasi sebelum client menerima upload ID.
- Pengiriman webhook dan rekonsiliasi inventaris dijalankan admin. Pemindahan fisik antar bucket dan replikasi masih dalam roadmap.

## Verifikasi

```sh
bun run check
bun run test
R2_TEST_POSTGRES=1 bun run test
bun run build
```

Tes berjalan dengan SQLite dan Postgres tertanam (PGlite); mencakup multipart dan resume client, checksum, limit, akun dan ACL bucket, pencabutan sesi, throttling login, CSRF, pemindaian terpagina, impor D1 ke schema Postgres, serta operasi S3 lewat AWS SDK dengan backend simulasi untuk dua akun yang mengisolasi bucket bernama sama. Ini bukan koneksi live ke Neon atau pengujian terhadap seluruh layanan AWS.

## Perencanaan storage pool

Gunakan `bun scripts/plan-pool-migration.mjs inventaris.json` untuk menguji penempatan berdasarkan kapasitas, ketersediaan, dan SHA-256. Penempatan ini dijalankan offline. Lihat [desain storage pool](design/storage-pool.md).
