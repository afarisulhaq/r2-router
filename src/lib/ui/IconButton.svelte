<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  // Tombol ikon wajib berlabel: label dipakai untuk aria-label dan title.
  let {
    label,
    children,
    class: klass = '',
    ...rest
  }: { label: string; children: Snippet } & HTMLButtonAttributes = $props();
</script>

<button
  type="button"
  title={label}
  aria-label={label}
  class="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-transparent hover:border-zinc-800 transition active:scale-90 {klass}"
  {...rest}
>
  {@render children()}
</button>
