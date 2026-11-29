<script lang="ts">
  import { copyText } from './clipboard';

  // Baris kode/endpoint: latar zinc-950, mono, tombol salin di kanan.
  import Icon from './Icon.svelte';

  let { value, label, class: klass = '' }: { value: string; label?: string; class?: string } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    if (!(await copyText(value, label ?? 'Nilai'))) return;
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1600);
  }
</script>

<div class={klass}>
  {#if label}<div class="block text-[11px] font-mono text-zinc-400 mb-1.5">{label}</div>{/if}
  <div
    class="flex items-center justify-between gap-3 bg-zinc-950 border border-zinc-800 rounded-md px-3 py-2 text-xs font-mono text-zinc-200"
  >
    <span class="truncate select-all">{value}</span>
    <button
      type="button"
      onclick={copy}
      class="text-[11px] shrink-0 inline-flex items-center gap-1 transition-colors
        {copied ? 'text-emerald-400' : 'text-orange-400 hover:underline'}"
    >
      {#if copied}<Icon name="check" class="w-3 h-3 animate-copy-pop" strokeWidth={2.4} />{/if}
      {copied ? 'Copied' : 'Copy'}
    </button>
  </div>
</div>
