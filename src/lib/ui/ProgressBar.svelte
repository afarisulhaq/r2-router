<script lang="ts">
  import { fillTone, type Tone } from './tone';

  // Track tipis dengan segmen bertumpuk (jarak 2px), satu segmen per akun/node.
  let {
    segments,
    label = 'Penggunaan',
    class: klass = ''
  }: { segments: { value: number; tone: Tone }[]; label?: string; class?: string } = $props();

  const clamp = (n: number) => Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0));
  const total = $derived(Math.round(clamp(segments.reduce((sum, s) => sum + clamp(s.value), 0))));
</script>

<div
  class="w-full bg-zinc-800 h-1 rounded-full overflow-hidden flex gap-0.5 {klass}"
  role="progressbar"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={total}
>
  {#each segments as segment, i (i)}
    <div class="{fillTone[segment.tone]} h-full" style:width="{clamp(segment.value)}%"></div>
  {/each}
</div>
