<script lang="ts">
  import { page } from '$app/state';

  let { signedIn }: { signedIn: boolean } = $props();

  // Endpoint gateway = origin yang sedang dipakai + /s3 (localhost jika diakses dari localhost).
  const endpoint = $derived(`${page.url.origin}/s3`);
</script>

<section
  id="top"
  class="relative pt-32 pb-20 sm:pt-40 sm:pb-28 px-5 sm:px-8 border-b border-zinc-800/70 overflow-hidden"
>
  <div
    class="absolute inset-0 bg-[linear-gradient(to_right,#18181b_1px,transparent_1px),linear-gradient(to_bottom,#18181b_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_65%,transparent_100%)] opacity-45 pointer-events-none"
    aria-hidden="true"
  ></div>

  <div class="max-w-6xl mx-auto relative">
    <div class="max-w-2xl space-y-6">
      <div
        class="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-zinc-800 bg-zinc-900/70 text-[11px] font-mono text-zinc-300"
      >
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
        <span>1 Unified S3 Endpoint • N Cloudflare R2 Accounts</span>
      </div>

      <h1 class="text-3xl sm:text-5xl font-bold tracking-tight text-zinc-50 leading-[1.12]">
        Gabungkan seluruh akun Cloudflare R2 ke dalam
        <span class="text-orange-400">satu API S3.</span>
      </h1>

      <p class="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-xl">
        R2 Hub bertindak sebagai gateway kompatibel S3 berlatensi rendah yang menyatukan kuota gratis
        10 GB dari banyak akun Cloudflare R2 ke dalam satu endpoint tunggal
        <code class="font-mono text-zinc-200 text-xs bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800">
          {endpoint}
        </code>.
      </p>

      <div class="flex flex-wrap items-center gap-3 pt-1">
        <a
          href={signedIn ? '/overview' : '/login'}
          class="px-4 py-2.5 rounded-md bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold text-xs transition"
        >
          {signedIn ? 'Launch Workbench →' : 'Login →'}
        </a>
        <span class="text-[11px] font-mono text-zinc-500 pl-1">$0.00 Egress • AWS SigV4</span>
      </div>
    </div>

    <!-- Pratinjau workbench: ilustrasi, bukan data langsung. -->
    <div class="mt-14 rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden" aria-label="Ilustrasi workbench">
      <div class="h-10 px-4 border-b border-zinc-800/80 bg-zinc-900/40 flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-zinc-800 border border-zinc-700"></span>
          <span class="w-2.5 h-2.5 rounded-full bg-zinc-800 border border-zinc-700"></span>
          <span class="w-2.5 h-2.5 rounded-full bg-zinc-800 border border-zinc-700"></span>
          <span class="ml-2 text-[11px] font-mono text-zinc-500">r2hub-gateway — {page.url.host}</span>
        </div>
        <span class="hidden sm:inline text-[10px] font-mono text-emerald-400">
          3 ACCOUNTS POOLED • 30.0 GB FREE QUOTA
        </span>
      </div>

      <div
        class="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-zinc-800/80 border-b border-zinc-800/80"
      >
        <div class="p-4">
          <div class="text-[11px] font-mono text-zinc-500">UNIFIED ENDPOINT</div>
          <div class="mt-1 text-xs sm:text-sm font-mono text-zinc-100 truncate">{endpoint}</div>
        </div>
        <div class="p-4">
          <div class="text-[11px] font-mono text-zinc-500">AGGREGATED QUOTA</div>
          <div class="mt-1 text-xs sm:text-sm font-mono text-zinc-100 tabular-nums">16.8 / 30.0 GB (56%)</div>
        </div>
        <div class="p-4">
          <div class="text-[11px] font-mono text-zinc-500">EDGE ROUTING</div>
          <div class="mt-1 text-xs sm:text-sm font-mono text-emerald-400 tabular-nums">14 ms (SIN / CGK)</div>
        </div>
        <div class="p-4">
          <div class="text-[11px] font-mono text-zinc-500">SPILLOVER GUARD</div>
          <div class="mt-1 text-xs sm:text-sm font-mono text-orange-400 tabular-nums">Cap @ 9.5 GB / Node</div>
        </div>
      </div>

      <div class="p-4 sm:p-5 font-mono text-xs space-y-2 text-zinc-400 bg-canvas">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-emerald-400">200 PUT</span>
            <span class="text-zinc-200">/user-uploads/2026/video_4k.mp4</span>
          </div>
          <div class="text-[11px]">
            routed → <span class="text-orange-400">CF-Media-02</span> (least-used: 6.1 GB)
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-amber-400">307 SHIFT</span>
            <span class="text-zinc-200">/db-backups/prod_20261129.zst</span>
          </div>
          <div class="text-[11px]">
            cap reached on CF-Prod-01 → <span class="text-emerald-400">CF-Backup-03</span>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-emerald-400">200 GET</span>
            <span class="text-zinc-200">/app-assets/manifest.json</span>
          </div>
          <div class="text-[11px]">index hit → <span class="text-orange-400">CF-Prod-01</span> (6ms)</div>
        </div>
      </div>
    </div>
  </div>
</section>
