<script lang="ts">
  import type { Snippet } from 'svelte';

  // Bingkai hairline. Untuk beberapa metrik berdampingan gunakan satu bingkai berpembagi, bukan banyak Card.
  let { children, class: klass = '' }: { children: Snippet; class?: string } = $props();
</script>

<div class="p-4 rounded-lg border border-zinc-800/90 bg-zinc-900/25 transition-colors duration-200 hover:border-zinc-700/90 {klass}">
  {@render children()}
</div>
