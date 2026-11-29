<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    tone = 'neutral',
    children,
    class: klass = ''
  }: {
    tone?: 'neutral' | 'orange' | 'emerald' | 'amber' | 'rose';
    children: Snippet;
    class?: string;
  } = $props();

  const tones = {
    neutral: 'bg-zinc-950 border-zinc-800 text-zinc-400',
    orange: 'bg-orange-500/10 border-orange-500/20 text-orange-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    amber: 'bg-amber-400/10 border-amber-400/20 text-amber-400',
    rose: 'bg-rose-500/10 border-rose-500/20 text-rose-400'
  } as const;
</script>

<span
  class="inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums transition-colors duration-200 {tones[tone]} {klass}"
>
  {@render children()}
</span>
