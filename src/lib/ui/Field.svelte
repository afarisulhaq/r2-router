<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    hint,
    error,
    for: id,
    children
  }: { label: string; hint?: string; error?: string; for?: string; children: Snippet } = $props();
</script>

<div>
  <label for={id} class="block text-[11px] font-mono text-zinc-400 mb-1.5">{label}</label>
  {@render children()}
  {#if error}
    <p class="text-[11px] text-rose-400 mt-1" role="alert">{error}</p>
  {:else if hint}
    <p class="text-[11px] text-zinc-500 mt-1">{hint}</p>
  {/if}
</div>
