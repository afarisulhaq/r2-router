<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    align,
    strong = false,
    muted = false,
    colspan,
    children
  }: { align?: 'right' | 'center'; strong?: boolean; muted?: boolean; colspan?: number; children: Snippet } = $props();
</script>

<td
  {colspan}
  class="py-3 px-4 {align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : ''}
    {strong ? 'text-zinc-100 font-semibold' : muted ? 'text-zinc-400' : 'text-zinc-300'}"
>
  {@render children()}
</td>
