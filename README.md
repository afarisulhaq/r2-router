# R2 Hub

Aplikasi SvelteKit untuk Cloudflare Workers dengan Cloudflare D1 atau Neon PostgreSQL. Satu deployment menyediakan satu workspace tim, dengan beberapa koneksi R2, anggota, dan izin per bucket.

[Menjalankan lokal](#menjalankan-lokal) · [Deploy ke Cloudflare Workers](#deploy-ke-cloudflare-workers)

## Menjalankan lokal

Jalankan perintah dari root repo. Gunakan Bun 1.4.5 atau lebih baru dan Node.js 22.12 atau lebih baru untuk Wrangler.

```sh
bun install --frozen-lockfile
cp -n .env.example .env
```

Isi `.env` dengan nilai lokal sesuai [daftar secret Worker](#3-siapkan-secret-worker). Untuk memakai D1 lokal, pastikan `DATABASE_URL` tidak diatur atau tetap dikomentari di `.env`. Wrangler menyimpan data lokal di `.wrangler/state`. Jika state lokal berasal dari versi lama, pastikan semua migration lama sudah selesai lalu jalankan `bun run db:adopt:d1` satu kali sebelum `bun run db:migrate:d1`.

```sh
bun run db:migrate:d1
bun run build
bun run preview
```

Masuk dengan akun admin hasil seed (email dan sandi awal ada di `scripts/seed.ts`; jalankan `bun run db:seed:dev:d1` atau `bun run db:seed:dev:neon`, lalu segera ganti sandinya). Migrasi mempertahankan koneksi yang sudah ada; admin tetap dapat mengakses semuanya. Anggota baru tidak mendapat akses bucket sampai admin menetapkannya.

## Workspace tim

- Admin mengelola koneksi, limit, anggota, reset sandi, dan izin.
- Buka **Anggota tim** untuk membuat akun. Sampaikan kata sandi awal secara pribadi; aplikasi tidak mengirim email.
- Anggota dapat mengganti kata sandi kapan saja melalui **Pengaturan akun**.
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
- `src/lib/Shell/AppShell.svelte` membungkus **semua** halaman ber-sidebar: bucket, Member, dan Akun. Sidebar, Topbar, dan Notice ada di folder yang sama.
- `/team` dan `/account` memakai sidebar yang sama, jadi berpindah halaman tidak melepas navigasi. `/?bucket=<id>` membuka bucket langsung, `/?connect=1` langsung membuka dialog hubungkan.
- Sesi dibaca dari server (`src/routes/+layout.server.ts` + `+page.server.ts`, lewat helper `src/lib/user.ts`), dan `ssr = true` supaya sidebar sudah terisi saat HTML pertama datang. Tanpa itu SvelteKit memakai ulang data halaman yang di-cache saat pindah dari `/team` ke `/?bucket=<id>`, sehingga `data.user` kosong dan app sempat merender gerbang login.
- `src/lib/Bucket*.svelte` berisi keempat tab; `src/routes/+page.svelte` hanya mengurus state dan pemanggilan API.
- `src/routes/login` tidak ada sebagai rute terpisah: gerbang login ada di `src/lib/LoginGate.svelte` dan muncul saat `/api/session` mengembalikan `authenticated: false`.
- [Panduan desain](DESIGN.md) memuat token dan aturan antarmuka.

Di bawah 900px sidebar berubah menjadi header ringkas, kolom tanggal tabel disembunyikan, dan form dialog memakai satu kolom.

## Ringkasan dan limit bucket

Tab **Ringkasan** memindai halaman daftar objek R2 untuk menghitung jumlah objek dan ukuran data. Tiap request membaca sampai 1.000 objek; UI memproses paling banyak 20 halaman per putaran (tombol **Pindai bucket** ditekan lagi untuk melanjutkan) dan bisa dijeda. Pemindaian menambah operasi list R2. Angka merupakan hasil pembacaan selama pemindaian, bukan snapshot atomik saat bucket terus berubah.

Tab **Pengaturan** menyediakan:
- **Ukuran file maksimum**: ditegakkan pada upload aplikasi, single PUT gateway, dan penyelesaian multipart.
- **Ambang peringatan kapasitas**: memberi peringatan berdasarkan pemindaian terakhir; bukan hard quota penyimpanan.
- Nilai `0` menonaktifkan limit atau peringatan tambahan tersebut.

Penulisan langsung melalui kredensial R2 di luar aplikasi tidak tunduk pada limit aplikasi. Kuota aplikasi dapat membatasi byte, jumlah objek, dan unggahan berhasil per hari (UTC) per bucket fisik. Kuota berlaku ketika objek disimpan lewat dashboard atau gateway, termasuk finalisasi multipart dan salinan, serta menolak perubahan baru selama rekonsiliasi. Bagian multipart belum selesai tidak dihitung sebagai objek. Penulisan langsung ke R2, lifecycle, dan akses eksternal bisa mengubah inventaris. Jalankan rekonsiliasi setelah perubahan eksternal. Ketika hasil penulisan R2 tidak dapat dipastikan, perubahan berikutnya dijeda sampai inventaris diperbarui. Gunakan satu koneksi untuk setiap bucket yang memiliki kuota.

Laporan penggunaan workspace menggabungkan pemindaian terakhir per bucket fisik dan dapat diekspor sebagai CSV. Estimasi biaya hanya mencakup penyimpanan jika ukuran tetap selama satu bulan. Kelas penyimpanan dipilih sebagai asumsi dan tarif resmi ditautkan di UI. [Tarif Cloudflare R2](https://developers.cloudflare.com/r2/pricing/)

Tab Ringkasan dapat menampilkan operasi, ukuran objek, serta bandwidth dari Cloudflare GraphQL Analytics untuk 24 jam, 7 hari, atau 30 hari. Siapkan binding opsional `CLOUDFLARE_ANALYTICS_TOKEN` dengan izin Account Analytics Read pada akun yang diperlukan. Untuk pengembangan, masukkan token di `.env`. Sampling ukuran ditampilkan sebagai sampel harian terakhir pada UTC. Dataset bandwidth Cloudflare mengecualikan transfer di bawah 100 KiB. [Dokumentasi Analytics R2](https://developers.cloudflare.com/r2/platform/metrics-analytics/)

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

### 1. Siapkan akun dan CLI

Gunakan akun Cloudflare yang memiliki akses ke Workers dan database tujuan. Aktifkan R2 di akun pemilik bucket jika belum aktif. R2 Hub membuat bucket fisik di tiap account lewat token API Cloudflare. Bucket yang sudah ada tetap bisa dihubungkan lewat API `POST /api/connections` dengan kredensial S3 masing-masing bucket.

```sh
bun install --frozen-lockfile
bunx wrangler login
bunx wrangler whoami
```

Periksa akun tujuan di keluaran `whoami`. Nama Worker bawaan adalah `r2-hub`, sesuai `name` di konfigurasi Wrangler. Jika akun itu sudah punya Worker dengan nama tersebut, konfirmasi bahwa Worker tersebut memang tujuan deploy, atau ubah `name` sebelum lanjut.

### 2. Siapkan database produksi

Untuk instalasi baru, pilih **D1** agar database dan Worker dikelola di Cloudflare, atau **Neon** jika workspace memakai Postgres. Jika memindahkan data yang sudah ada dari D1, ikuti [prosedur migrasi ke Neon](#memindahkan-data-d1-ke-neon) sebelum deploy.

#### Opsi A — Cloudflare D1

```sh
bunx wrangler d1 create r2-hub
```

Jika database sudah ada, gunakan `bunx wrangler d1 list` untuk menemukan ID-nya. Binding D1 berada di `wrangler.jsonc`. Ganti `REPLACE_WITH_DATABASE_ID` dengan UUID database tujuan; pertahankan binding `DB` dan `migrations_dir` yang mengarah ke `drizzle/migrations/sqlite`.

Untuk database D1 baru yang masih kosong, langsung terapkan migration Drizzle:

```sh
bunx wrangler d1 migrations apply DB --remote
bunx wrangler d1 migrations list DB --remote
```

Untuk database D1 lama, selesaikan seluruh migrasi versi lama terlebih dahulu (termasuk perubahan terakhir index `storage_pools_team`) sebelum deploy cutover ini. Setelah schema cocok, jalankan `bun run db:adopt:d1:remote`, lalu perintah `migrations apply` di atas. Script adopsi hanya memvalidasi schema dan menandai baseline Drizzle; tidak mengubah tabel atau data. Jangan jalankan adopsi pada database baru yang kosong.

Pastikan tidak ada migration Drizzle tertunda. Jalankan `migrations apply` lagi sebelum deploy versi yang menambah migration. Wrangler hanya menjadi executor/ledger D1; seluruh file migration dihasilkan dan dikelola Drizzle. [Dokumentasi migrasi D1](https://developers.cloudflare.com/d1/reference/migrations/)

#### Opsi B — Neon

Buat database Postgres kosong di Neon. Dari panel **Connect**, salin connection string untuk database dan role tujuan. Atur `DATABASE_URL` di environment secara privat. Terapkan schema awal melalui Drizzle Kit. Untuk database Neon lama, pastikan seluruh migration dan perpindahan data dari versi sebelumnya sudah selesai, lalu adopsi baseline Drizzle.

```sh
bun run db:migrate:neon
```

Untuk database Neon yang sudah berisi data dari instalasi sebelumnya, jalankan `bun run db:adopt:neon` lalu `bun run db:migrate:neon`. Adopsi memeriksa tabel, kolom, dan index sebelum mencatat baseline. Jangan gunakan perintah adopsi untuk database kosong.

Deployment Neon memakai `wrangler.neon.jsonc`, yaitu konfigurasi Worker yang sama tanpa binding D1. File `wrangler.jsonc` tetap menjadi konfigurasi D1 dan tidak perlu diedit saat berpindah backend. Tambahkan `DATABASE_URL` sebagai Worker secret. Semua migration selanjutnya dibuat dengan `bun run db:generate:neon` dan diterapkan dengan `bun run db:migrate:neon`.

### 3. Siapkan secret Worker

Simpan nilai produksi dalam berkas JSON di luar repo, misalnya `$HOME/r2-hub-secrets.json`. Jalankan `umask 077` sebelum membuat berkas agar hanya pemilik yang dapat membacanya. Untuk menghasilkan `SESSION_SECRET` dan `ENCRYPTION_KEY`, jalankan `openssl rand -hex 32` dua kali dan gunakan hasil yang berbeda.

| Nama | Nilai |
| --- | --- |
| `SESSION_SECRET` | Nilai acak minimal 32 karakter untuk menandatangani sesi. |
| `ENCRYPTION_KEY` | Nilai acak minimal 32 karakter untuk mengenkripsi kredensial R2 dan key gateway. Pertahankan nilai yang sama pada redeploy agar data lama tetap bisa dibuka. |
| `DATABASE_URL` | Connection string Postgres dari Neon. Tambahkan hanya jika deployment memakai Neon. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Opsional. Mengaktifkan tombol "Continue with Google" di halaman login. Lihat bagian Login Google di bawah. |

Isi contoh JSON berikut dengan nilai produksi. Untuk Neon, tambahkan entri `DATABASE_URL` ke objek yang sama.

```json
{
  "SESSION_SECRET": "GANTI_DENGAN_HASIL_ACAK_PERTAMA",
  "ENCRYPTION_KEY": "GANTI_DENGAN_HASIL_ACAK_KEDUA"
}
```

Wrangler mengunggah secret saat deploy. `.env` dipakai untuk konfigurasi lokal. Secret production tetap dikelola sebagai Worker secrets dan tidak berasal dari berkas lokal ini. [Dokumentasi secret Worker](https://developers.cloudflare.com/workers/configuration/secrets/)

### Role dan login Google

Setiap pengguna di tabel `users` punya role `admin` atau `member`. Role `admin` (super admin) hanya mengurus akun lewat halaman **Pengguna**: membuat akun, mengubah role, mereset kata sandi, dan menonaktifkan akun. Role ini **tidak memberi akses ke bucket mana pun**; bucket hanya bisa dibuka lewat tim pemiliknya. Admin tidak bisa menonaktifkan atau mencabut role dirinya sendiri.

### Team dan izin bucket

Dropdown team ada di atas sidebar; halaman **Member** selalu menampilkan team yang sedang dipilih. Pilihan disimpan di cookie `r2_team` dan hanya mengatur tampilan halaman Member. Izin bucket tetap dihitung dari semua team pengguna.

Setiap bucket dimiliki satu **team** (`connections.team_id`). Akses bucket hanya diturunkan dari tim pemiliknya (tabel `teams`, `team_members`, `team_member_access`; sebelumnya `bucket_access` dan `team_bucket_access`).

- Setiap akun baru otomatis punya satu **team pribadi** (bernama "<nama>'s team", bisa diganti namanya) dan menjadi owner-nya. Tim pribadi tidak bisa dihapus dan pemiliknya tidak bisa dikeluarkan. Setiap pengguna boleh membuat team tambahan dan otomatis menjadi owner-nya.
- **Owner** tim punya akses penuh ke semua bucket tim: menambah, menghapus, dan mengubah batas bucket, kuota, aturan lifecycle/retensi, serta melihat dan mencabut semua kunci S3 bucket itu. **Member** hanya mendapat izin `read` atau `write` per bucket yang diberikan owner (dialog "Atur akses bucket" di halaman Member), dan hanya melihat serta mencabut kunci S3 miliknya sendiri.
- Owner mengundang orang lain lewat email dari halaman Member. Email yang sudah punya akun langsung ditambahkan; email baru dibuatkan akun tanpa kata sandi (masuk lewat Google dengan email yang sama). Owner juga dapat menjadikan anggota lain owner, mengeluarkan anggota, dan mengganti nama tim. Tim harus selalu punya minimal satu owner. Mengeluarkan atau mempromosikan anggota menghapus baris izin lamanya. Tim yang masih memiliki bucket tidak bisa dihapus (409).
- Bucket yang sama tidak pernah digabung izinnya antar tim, karena tiap bucket milik tepat satu tim. Mengeluarkan seseorang dari tim langsung mencabut aksesnya, termasuk untuk gateway S3 dan notifikasi.
- Baseline Drizzle merepresentasikan schema akhir dan model akses tim saat ini. Perpindahan data dari model akses lama harus sudah diselesaikan oleh seluruh migration pada versi sebelumnya sebelum baseline diadopsi. Bucket lama dipindahkan ke tim pribadi admin tertua; orang yang dulu punya akses menjadi member dengan izin yang sama (izin tertinggi menang), dan admin lain menjadi member dengan izin `write` agar tidak kehilangan akses. Jika tidak ada admin, bucket belum punya pemilik.

Login Google bersifat opsional dan hanya untuk email yang **sudah terdaftar**; tidak ada pendaftaran otomatis. Cara mengaktifkan:

1. Di Google Cloud Console, buat OAuth client bertipe *Web application*.
2. Tambahkan Authorized redirect URI: `https://DOMAIN-ANDA/api/auth/google/callback` (untuk lokal: `http://localhost:5173/api/auth/google/callback`).
3. Simpan `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` sebagai Worker secret (atau di `.env` untuk lokal).
4. Admin atau owner team mengundang orangnya lewat email dari halaman Member dengan email yang sama dengan akun Google. Kata sandi boleh dikosongkan untuk akun yang hanya masuk lewat Google.

Saat login Google pertama, akun tertaut ke ID Google (`sub`) dan login berikutnya memakai ID itu. Email Google harus terverifikasi, dan akun yang dinonaktifkan atau sudah tertaut ke akun Google lain ditolak. Akun hanya-Google dapat membuat kata sandi sendiri dari Settings → Account.

### 4. Build dan deploy

```sh
bun run check
bun run build
bunx wrangler deploy --dry-run
bun run deploy --secrets-file "$HOME/r2-hub-secrets.json"
```

`--dry-run` memeriksa paket Worker secara lokal. `bun run deploy` membangun ulang paket dan memublikasikannya. Buka URL yang dicetak Wrangler, atau lihat URL Worker di **Workers & Pages**. Pada deploy berikutnya, `bun run deploy` memakai secret yang sudah terpasang. Jika mengganti backend, Worker memilih Neon selama `DATABASE_URL` tersedia. Siapkan binding `DB` dan migrasi D1 sebelum menghapus secret `DATABASE_URL` untuk kembali ke D1.

### 5. Masuk dan tambah account R2

1. Buka URL Worker dan masuk dengan akun admin hasil seed.
2. Di Cloudflare, buat **API Token** dengan izin **Workers R2 Storage: Edit** untuk akun yang akan ditambahkan, lalu salin `Account ID` dan token-nya. [Panduan token API](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)
3. Di R2 Hub, buka R2 Account Pool → Add Account. Isi nama koneksi (opsional), Account ID, dan API token. R2 Hub menampilkan bucket yang sudah ada di seluruh jurisdiction yang didukung; pilih bucket untuk dihubungkan atau pilih Buat bucket baru. Jika belum ada bucket, R2 Hub langsung membuat bucket r2hub-xxxxxxxxxx memakai jurisdiction yang dipilih. Token tidak disimpan; hanya kredensial turunannya yang disimpan terenkripsi. Jurisdiction bucket yang sudah dibuat tidak bisa diubah.
4. Untuk memakai Storage Pool, tambahkan minimal dua account, selesaikan pemindaian inventaris di **Storage Pool → Kelola S3**, lalu buat key pool.

### Deploy otomatis dari Git

Untuk deploy setiap kali `main` berubah, hubungkan repo GitHub atau GitLab di **Workers & Pages → Worker → Settings → Builds**. Workers Builds hanya menyediakan perintah **Build** dan **Deploy**; migrasi database dijalankan berurutan di dalam perintah Deploy, bukan melalui kolom terpisah.

Untuk deployment yang memakai **Neon**, atur konfigurasi berikut:

| Pengaturan Cloudflare | Nilai |
| --- | --- |
| Production branch | `main` |
| Build command | `bun run build` |
| Deploy command | `bun run db:migrate:neon && npx wrangler deploy --config wrangler.neon.jsonc --keep-vars` |

Workers Builds memasang dependency berdasarkan `packageManager` di `package.json` (repo ini mengunci Bun ke `bun@1.4.5`). Build menjalankan `svelte-kit sync` sebelum Vite agar konfigurasi TypeScript SvelteKit tersedia pada build bersih. Perintah Deploy memilih `wrangler.neon.jsonc` sehingga binding D1 tidak ikut divalidasi atau dipublikasikan. Opsi `--keep-vars` mempertahankan Worker variables yang dikelola dari dashboard. Karena perintah memakai `&&`, `wrangler deploy` hanya dijalankan jika migrasi Neon berhasil. Jika migrasi gagal, proses deployment ikut gagal dan versi Worker baru tidak dipublikasikan.

**Konfigurasi `DATABASE_URL` wajib di dua tempat yang berbeda:**

1. **Build variables and secrets** di **Settings → Builds**: tambahkan `DATABASE_URL` sebagai secret. Nilai ini dipakai oleh `drizzle-kit migrate` saat perintah Deploy berjalan. Build secret hanya tersedia selama proses build/deploy dan tidak otomatis menjadi environment variable Worker.
2. **Runtime Variables & Secrets** di pengaturan Worker: tambahkan `DATABASE_URL` sebagai Worker secret agar aplikasi dapat terhubung ke Neon saat menerima request. Tambahkan juga `SESSION_SECRET` dan `ENCRYPTION_KEY` sesuai tabel secret di atas.

Jangan menaruh connection string di `wrangler.jsonc`, repository, atau log build. Gunakan connection string Neon dengan role yang memiliki izin menjalankan migration. Pastikan konfigurasi **Preview** tidak menjalankan `db:migrate:neon` terhadap database produksi; gunakan `bunx wrangler preview` atau database Neon khusus preview. Dengan begitu, push dari branch selain `main` tidak mengubah schema database produksi.

Untuk deployment D1, gunakan konfigurasi default `wrangler.jsonc` dan jangan gunakan perintah migrasi Neon. Terapkan migration D1 remote melalui `bunx wrangler d1 migrations apply DB --remote` sesuai prosedur D1 pada bagian sebelumnya sebelum menjalankan `bunx wrangler deploy`. Konfigurasi default menetapkan `workers_dev: false` dan `preview_urls: false` agar sesuai dengan Worker produksi yang tidak memakai URL preview.

Pastikan nama Worker sama dengan `name` di `wrangler.jsonc`. [Konfigurasi Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Build image dan versi Bun](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

Tombol **Deploy to Cloudflare** memerlukan URL repo publik. Jika template memakai Neon, perintah Deploy template juga harus menjalankan migration Neon sebelum `wrangler deploy`. [Panduan tombol Deploy to Cloudflare](https://developers.cloudflare.com/workers/platform/deploy-buttons/)

### Memindahkan data D1 ke Neon

Gunakan database Neon kosong dan biarkan skrip impor membuat skemanya. Atur `DATABASE_URL` ke target Neon. Dengan konfigurasi masih menunjuk ke D1 sumber, terapkan semua migrasi D1, hentikan perubahan data, dan selesaikan sesi multipart, pemindaian, rekonsiliasi kuota, serta pengiriman webhook sebelum mengambil snapshot. Pastikan `sqlite3` terpasang dan simpan berkas snapshot di direktori privat di luar repo. [Dokumentasi ekspor D1](https://developers.cloudflare.com/workers/wrangler/commands/d1/#d1-export)

```sh
snapshot_dir="$(mktemp -d)"
bunx wrangler d1 export DB --remote --compatibility sqlite3_cli_only --output "$snapshot_dir/snapshot.sql"
sqlite3 -bail "$snapshot_dir/snapshot.sqlite" < "$snapshot_dir/snapshot.sql"
bun scripts/migrate-d1-to-neon.ts "$snapshot_dir/snapshot.sqlite"
bun scripts/migrate-d1-to-neon.ts "$snapshot_dir/snapshot.sqlite" --apply
```

Mode bawaan menampilkan hitungan tabel. `--apply` memakai `DATABASE_URL`, mengimpor dalam satu transaksi, dan memeriksa jumlah baris. Pertahankan `ENCRYPTION_KEY` agar kredensial lama tetap terbaca dan `SESSION_SECRET` jika sesi lama perlu tetap berlaku. Siapkan konfigurasi Neon dan deploy mengikuti langkah di atas. Pertahankan jeda penulisan sampai verifikasi selesai dan simpan D1 serta snapshot untuk pemulihan.

### Token opsional

- `CLOUDFLARE_ANALYTICS_TOKEN` menampilkan metrik R2. Beri izin **Account Analytics Read** pada akun yang relevan.
- `CLOUDFLARE_R2_POLICY_TOKEN` mengelola lifecycle dan retensi untuk akun R2 yang diberi izin. R2 Hub mengelola satu aturan hapus berdasarkan usia dan satu aturan kunci retensi berdasarkan usia. Editor memeriksa ulang versi sebelum menyimpan serta mempertahankan aturan lain. Hindari mengedit aturan yang sama dari dashboard Cloudflare saat menyimpan dari sini. [Lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) · [Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)
- `R2_WEBHOOK_URL` dan `R2_WEBHOOK_SECRET` mengaktifkan pengiriman antrean webhook (hanya super admin). Gunakan URL HTTPS dan secret minimal 32 karakter. Penerima memverifikasi HMAC-SHA256 atas `X-R2-Timestamp`, titik, dan body mentah, lalu membandingkan dengan `X-R2-Signature`. Gunakan `X-R2-Event-Id` untuk deduplikasi karena pengiriman dapat diulang.
- Setiap pengguna mengatur sendiri notifikasi dalam aplikasinya (kapasitas dan kegagalan) lewat `PUT /api/notifications/recipients`, dan hanya menerima serta melihat notifikasi bucket yang dapat diakses lewat tim pemiliknya. Pengiriman webhook dan audit administrasi bersifat lintas tim, jadi hanya super admin yang dapat membukanya.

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
- Rotasi `ENCRYPTION_KEY` dikerjakan pada snapshot SQLite dengan `bun scripts/rotate-encryption-key.ts snapshot.sqlite`. Mode bawaan hanya memeriksa apakah semua nilai dapat didekripsi. Jalankan dengan `--apply` pada salinan snapshot untuk mengenkripsi ulang kredensial R2 dan key gateway dalam satu transaksi. Berikan kunci lewat variabel lingkungan `R2_ROTATION_OLD_KEY` dan `R2_ROTATION_NEW_KEY`. Simpan snapshot asli dan uji pemulihan dengan kunci baru sebelum menjadwalkan pergantian lingkungan aktif.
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

Gunakan `bun scripts/plan-pool-migration.ts inventaris.json` untuk menguji penempatan berdasarkan kapasitas, ketersediaan, dan SHA-256. Penempatan ini dijalankan offline. Lihat [desain storage pool](design/storage-pool.md).
