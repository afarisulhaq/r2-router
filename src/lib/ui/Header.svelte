<script lang="ts">
  import type { Snippet } from 'svelte';
  import BrandMark from './BrandMark.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';

  let { onToggle, actions }: { onToggle: () => void; actions?: Snippet } = $props();
</script>

<header
  class="h-13 border-b border-zinc-800/80 bg-zinc-950 px-3.5 sm:px-5 flex items-center justify-between gap-3 shrink-0 z-30"
>
  <div class="flex items-center gap-3 shrink-0">
    <IconButton label="Buka atau tutup sidebar" onclick={onToggle}>
      <Icon name="menu" strokeWidth={2} />
    </IconButton>

    <a href="/" class="flex items-center gap-2 group" title="Kembali ke halaman utama">
      <BrandMark size="sm" />
      <span class="font-semibold text-sm tracking-tight text-zinc-100 group-hover:text-white">
        R2 Hub
      </span>
      <span
        class="hidden sm:inline-block px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-orange-400"
      >
        1-API
      </span>
    </a>
  </div>

  <div class="flex items-center gap-2.5 min-w-0">
    {@render actions?.()}
  </div>
</header>
