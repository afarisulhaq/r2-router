<script lang="ts">
  import ProgressBar from './ProgressBar.svelte';
  import type { Tone } from './tone';

  // Ringkasan kuota gabungan di dasar sidebar.
  let {
    used,
    cap,
    segments
  }: { used: string; cap: string; segments: { value: number; tone: Tone }[] } = $props();
</script>

<div class="p-3 rounded-lg bg-zinc-900/50 border border-zinc-800/80 space-y-2 mt-4">
  <div class="flex items-center justify-between text-[11px]">
    <span class="text-zinc-400">Pooled Quota</span>
    <span class="text-zinc-200 font-mono tabular-nums">{used} / {cap}</span>
  </div>
  <ProgressBar {segments} label="Kuota gabungan terpakai" />
  <div class="flex items-center justify-between text-[10px] text-zinc-500 font-mono">
    <span>Free Tier</span>
    <span class="text-emerald-400">$0.00 Egress</span>
  </div>
</div>
