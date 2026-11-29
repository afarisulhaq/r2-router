<script lang="ts">
  import type { Snippet } from 'svelte';

  // Bingkai ala jendela terminal: bilah judul mono + badan log/kode.
  let {
    title,
    actions,
    footer,
    class: klass = '',
    bodyClass = '',
    children
  }: {
    title: string;
    actions?: Snippet;
    footer?: Snippet;
    class?: string;
    bodyClass?: string;
    children: Snippet;
  } = $props();
</script>

<div class="rounded-lg bg-zinc-950 border border-zinc-800/90 flex flex-col overflow-hidden {klass}">
  <div
    class="px-3.5 py-2 border-b border-zinc-800/80 bg-zinc-900/40 flex items-center justify-between gap-3"
  >
    <span class="text-[11px] font-mono text-zinc-400 truncate">{title}</span>
    {@render actions?.()}
  </div>
  <div class="p-3.5 font-mono text-xs text-zinc-300 overflow-auto {bodyClass}">
    {@render children()}
  </div>
  {@render footer?.()}
</div>
