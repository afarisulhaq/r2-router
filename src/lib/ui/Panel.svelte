<script lang="ts">
  import type { Snippet } from 'svelte';
  import { textTone, type Tone } from './tone';

  let {
    title,
    meta,
    metaTone = 'zinc',
    divided = true,
    class: klass = '',
    actions,
    children
  }: {
    title: string;
    meta?: string;
    metaTone?: Tone;
    divided?: boolean;
    class?: string;
    actions?: Snippet;
    children: Snippet;
  } = $props();
</script>

<section class="rounded-lg border border-zinc-800/90 bg-zinc-900/20 flex flex-col {klass}">
  <header
    class="px-4 py-2.5 border-b border-zinc-800/80 flex items-center justify-between gap-3"
  >
    <h2 class="text-[11px] font-mono uppercase tracking-wider text-zinc-400">{title}</h2>
    <div class="flex items-center gap-3">
      {#if meta}<span class="text-[11px] font-mono {textTone[metaTone]}">{meta}</span>{/if}
      {@render actions?.()}
    </div>
  </header>
  <div class={divided ? 'divide-y divide-zinc-800/70' : ''}>
    {@render children()}
  </div>
</section>
