<script lang="ts">
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();
</script>

<tr class="hover:bg-zinc-900/40 transition-colors duration-150">
  {@render children()}
</tr>
