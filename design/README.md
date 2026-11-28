# R2 Hub — rancangan ulang (FigCraft)

Sumber: `r2-hub-redesign.figcraft` (buka di FigCraft), ekspor PNG 2x di folder ini.

## Layar

| File | Isi |
| --- | --- |
| `01-semua-bucket.png` | Ikhtisar 6 bucket, kartu dengan stempel inisial + chip izin |
| `02-file-explorer.png` | Isi bucket: progress multipart, tabel file, paginasi |
| `03-ringkasan.png` | Statistik: 4 kartu angka + bar jenis file & folder terbesar |
| `04-gateway-s3.png` | Endpoint S3, daftar kunci akses, contoh perintah terminal |
| `05-masuk.png` | Login satu kata sandi (sesuai model akses sekarang) |
| `06-dialog-hubungkan.png` | Dialog kredensial + segmented jurisdiksi |
| `07-ponsel.png` | 390px: kartu bucket, strip "hubungkan", nav bawah |
| `sidebar-redesign.png` | Sidebar 248×1024 versi akhir (dipakai langsung di `Sidebar.svelte`) |

## Token

Palet kertas hangat, menggantikan krem-oranye lama dengan kontras yang lebih aman:

- kanvas `#FAF6EF`, sidebar `#F1E9DF`, permukaan `#FFFDF9`, cekung `#F7F0E5`
- garis `#E7DBCB`, garis halus `#F1E8DA`, garis tegas `#E2D5C4`
- tinta `#2E2A26` / `#6B5B4D` / `#7A6B59`
- aksen `#A24E3C`, aksen dalam `#873E2E`, aksen lembut `#F6DED2` dengan garis `#EFC9B9`, teks di aksen `#FFF8F2`
- pastel bucket: sage `#E4EBCF`/`#55682F`, mint `#D9E7E2`/`#3F7069`, rose `#EFD9DD`/`#8B5261`, amber `#F5E3C4`/`#7A5A1C`

Tipografi Nunito: ExtraBold 28 untuk H1 (letter-spacing −3%), Bold 17 untuk nama kartu, SemiBold 13 untuk label, Regular 12–13 untuk meta. Angka besar 26 ExtraBold.

Bentuk: radius 18 untuk kartu besar & dialog, 16 untuk panel, 10–12 untuk input/tombol/chip, 7–8 untuk chip kecil. Bayangan hanya satu resep: `dropShadow offset [0,8] radius 22 warna #2E2A2610`.

## Perubahan dari versi sekarang

1. Sidebar 248px dengan daftar bucket bertitik warna dan badge jumlah — menggantikan daftar datar 266px tanpa hierarki.
2. Tiga tab per bucket (File / Ringkasan / S3 / Pengaturan) menggantikan satu halaman 541 baris yang mencampur semuanya.
3. Kartu bucket menampilkan izin (`Baca & tulis` vs `Hanya baca`) dan jurisdiksi, informasi yang sekarang tersembunyi di halaman akun.
4. Progress multipart ditampilkan sebagai kartu hijau di atas tabel, lengkap dengan bagian ke-n dari m (sesuai 8–16 MiB per bagian di README).
5. Halaman S3 memberi endpoint, kunci, dan contoh perintah dalam satu layar.
6. Versi ponsel memakai kartu bertumpuk, bukan tabel yang di-scroll horizontal.

## Catatan teknis untuk implementasi

- Semua frame memakai auto-layout (horizontal/vertikal) — jarak konsisten, tidak ada absolute positioning.
- Tabel file dibangun dari baris ber-auto-layout; kolom nama memakai `fill`, kolom ukuran/tanggal tetap.
- Chip izin aman untuk kontras: `#873E2E` di `#F6DED2` (≈7:1), `#7A6B59` di `#FFFDF9` (≈5,6:1).
- Dialog memakai scrim `#2E2A2652` di atas layar file explorer yang sama, jadi terasa satu produk.
