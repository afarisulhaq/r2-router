<script lang="ts">
  import type { Snippet } from 'svelte';

  // Beberapa metrik dalam SATU bingkai berpembagi, bukan kartu terpisah.
  let { children, class: klass = '' }: { children: Snippet; class?: string } = $props();
</script>

<div
  class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-lg border border-zinc-800/90 bg-zinc-900/25 divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80 {klass}"
>
  {@render children()}
</div>
