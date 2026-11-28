# Storage pool

R2 Hub menyediakan pool aktif dengan satu nama bucket virtual, key S3 terpisah, dan indeks lokasi objek lintas koneksi. Perencana offline membantu memeriksa rencana penyalinan fisik antar bucket.

## Penempatan dan inventaris

Satu key logis memiliki satu lokasi utama. Indeks lokasi yang diusulkan menyimpan ID pool, key logis, ID koneksi, ukuran, checksum, versi objek upstream, dan status. Penempatan memilih bucket yang tersedia dan memenuhi batas byte serta objek. Batas operasional setiap bucket tetap berlaku. Jika lokasi utama tidak tersedia, baca gagal sementara sampai lokasi tersebut pulih atau operator memindahkan indeks setelah memverifikasi salinan.

Inventaris sumber dan target harus berasal dari pemindaian yang waktunya tercatat. Hentikan penulisan langsung ke bucket sumber sebelum mengambil inventaris dan selama pemindahan. Jika inventaris menemukan beberapa versi dengan key sama dan isi berbeda, pilih versi secara manual sebelum menerbitkan rencana. Key tujuan yang sudah ada dipertahankan bila ukuran dan checksum sama. Konflik yang berbeda isi harus diselesaikan tanpa menimpa.

## Menjalankan simulasi

Jalankan `node scripts/plan-pool-migration.mjs inventaris.json`. Skrip membaca `sources` dan `targets` sebagai daftar bucket. Masing-masing berisi `id` dan daftar `objects` dengan `key`, `size` dalam byte, serta `sha256` dalam heksadesimal. Setiap target juga memerlukan `available` dan menerima `maxBytes` serta `maxObjects`. Nilai batas 0 berarti tanpa batas.

Hasil JSON berisi salinan yang direncanakan, objek tujuan yang perlu diverifikasi ulang, konflik, dan estimasi penggunaan per target. Kode keluar 2 menandakan ada objek yang tertahan. Kode keluar 1 menandakan inventaris tidak valid. `npm run test:pool` memeriksa alokasi, kapasitas, target yang tidak tersedia, dan konflik dengan data lokal.

## Uji penyalinan dengan fixture lokal

Simpan hasil perencana sebagai `rencana.json`, lalu jalankan `node scripts/apply-local-pool-plan.mjs rencana.json direktori-fixture`. Buat satu subdirektori per ID bucket. Nama file fixture adalah SHA-256 heksadesimal dari key UTF-8, sedangkan `sha256` di inventaris adalah checksum isi file. Skrip memakai direktori fixture yang dikendalikan operator dan mengharapkan sistem file lokal yang mendukung hard link.

Skrip memverifikasi ukuran dan checksum sebelum menempatkan salinan. Tujuan yang sudah ada harus cocok dengan inventaris. Salinan sebelumnya yang sudah cocok akan diverifikasi lagi jika perintah diulang. Sumber tetap tersedia; skrip tidak mengalihkan indeks atau menghubungi R2.

## Rekonsiliasi sebelum pengalihan

Jalankan `node scripts/reconcile-pool-plan.mjs rencana.json inventaris-terbaru.json` setelah melakukan pemindaian ulang sumber dan tujuan. Inventaris terbaru memakai format masukan perencana yang sama. Rekonsiliasi mengeluarkan daftar lokasi hanya jika sumber masih cocok, tujuan tersedia dan memuat salinan dengan checksum yang sama, serta kapasitas target masih terpenuhi. Jika ada konflik, objek hilang, atau key baru di sumber, hasil berisi daftar masalah dan kode keluar 2. Perintah ini tidak menerbitkan indeks ke aplikasi.

## Pemindahan dan pemulihan

1. Verifikasi ulang kondisi sumber dan tujuan terhadap rencana dan hentikan perubahan untuk key yang akan dipindahkan.
2. Salin ke lokasi tujuan dengan syarat key tujuan belum ada. Periksa isi hasil dengan ukuran dan SHA-256.
3. Setelah setiap objek terverifikasi, terbitkan perubahan indeks dengan transaksi yang memeriksa versi lokasi sebelumnya. Objek sumber tetap tersedia selama masa pemulihan.
4. Jika pemindahan terhenti, ulangi verifikasi objek tujuan yang sudah ada dan lanjutkan dari daftar yang belum berstatus terverifikasi. Jika indeks sudah dialihkan dan perlu dipulihkan, periksa bahwa sumber masih identik sebelum mengembalikan indeks.
5. Jika akses eksternal tetap diizinkan, lakukan pemindaian kedua sebelum mengalihkan lokasi. Catat perubahan tak terduga dan hentikan pemindahan untuk key yang hasilnya berbeda.

Migrasi nyata memerlukan bucket uji dan prosedur verifikasi di atas. Pool aktif dan replikasi memerlukan keputusan tentang isolasi organisasi, kebijakan konflik, target pemulihan, dan biaya penyimpanan salinan.
