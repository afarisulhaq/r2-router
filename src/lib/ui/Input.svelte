<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';

  let { value = $bindable(''), class: klass = '', ...rest }: HTMLInputAttributes = $props();
</script>

<input
  {value}
  oninput={(event) => (value = event.currentTarget.value)}
  class="w-full bg-zinc-900/70 border border-zinc-800 focus:border-orange-500/60 rounded-md px-3 py-2 text-xs font-mono text-zinc-100 outline-none transition focus:ring-2 focus:ring-orange-500/15 placeholder:text-zinc-600 disabled:opacity-50 {klass}"
  {...rest}
/>
