<script lang="ts">
  import { BrandMark } from '$lib/ui';

  let { signedIn }: { signedIn: boolean } = $props();

  // Transparan di puncak halaman, kaca saat digulir.
  let scrolled = $state(false);
</script>

<svelte:window onscroll={() => (scrolled = window.scrollY > 8)} />

<nav
  class="fixed top-0 inset-x-0 z-40 h-16 transition-all duration-300 border-b
    {scrolled ? 'bg-zinc-950/80 backdrop-blur-md border-zinc-800/80' : 'bg-transparent border-transparent'}"
  aria-label="Navigasi halaman utama"
>
  <div class="max-w-6xl mx-auto h-full px-5 sm:px-8 flex items-center justify-between">
    <a href="#top" class="flex items-center gap-2.5">
      <BrandMark size="md" />
      <span class="font-semibold text-sm tracking-tight text-zinc-100">R2 Hub</span>
      <span
        class="hidden sm:inline-block text-[10px] font-mono text-zinc-500 border border-zinc-800 px-1.5 py-0.5 rounded"
      >
        v2.4
      </span>
    </a>

    <div class="hidden md:flex items-center gap-7 text-xs font-medium text-zinc-400">
      <a href="#architecture" class="hover:text-zinc-100 transition">Architecture</a>
      <a href="#routing" class="hover:text-zinc-100 transition">Pool Routing</a>
      <a href="#sdk" class="hover:text-zinc-100 transition">1-API SDK</a>
    </div>

    <div class="flex items-center gap-2.5">
      <a
        href={signedIn ? '/overview' : '/login'}
        class="px-3.5 py-1.5 rounded-md bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs transition"
      >
        {signedIn ? 'Open Console' : 'Login'}
      </a>
    </div>
  </div>
</nav>
