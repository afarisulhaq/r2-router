<section id="architecture" class="border-b border-zinc-800/70">
  <div
    class="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-800/70"
  >
    <div class="p-6 sm:p-8 space-y-2.5">
      <div class="text-[11px] font-mono text-orange-400">01 / SINGLE ENDPOINT</div>
      <h3 class="text-sm font-semibold text-zinc-100">Satu Kredensial untuk Semua Akun</h3>
      <p class="text-xs text-zinc-400 leading-relaxed">
        Tidak perlu mengelola puluhan endpoint R2 berbeda di aplikasi Anda. Cukup arahkan AWS SDK,
        rclone, atau MinIO ke satu URL gateway.
      </p>
    </div>

    <div id="routing" class="p-6 sm:p-8 space-y-2.5">
      <div class="text-[11px] font-mono text-orange-400">02 / QUOTA-AWARE ROUTING</div>
      <h3 class="text-sm font-semibold text-zinc-100">Auto-Spillover Bebas Tagihan</h3>
      <p class="text-xs text-zinc-400 leading-relaxed">
        Tetapkan batas aman (misal 9.5 GB per akun). Saat mendekati batas free-tier 10 GB, penulisan
        objek baru otomatis dialihkan ke akun berikutnya.
      </p>
    </div>

    <div class="p-6 sm:p-8 space-y-2.5">
      <div class="text-[11px] font-mono text-orange-400">03 / VIRTUAL NAMESPACE</div>
      <h3 class="text-sm font-semibold text-zinc-100">Virtual Bucket & Index Terpadu</h3>
      <p class="text-xs text-zinc-400 leading-relaxed">
        Operasi <code class="font-mono text-zinc-300">ListObjectsV2</code>,
        <code class="font-mono text-zinc-300">GetObject</code>, dan
        <code class="font-mono text-zinc-300">Presigned URL</code> dipetakan transparan lintas akun
        secara real-time.
      </p>
    </div>
  </div>
</section>
