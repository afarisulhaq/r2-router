<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';

  // Dialog memakai <dialog> asli: focus trap, Esc, dan inert pada latar sudah ditangani browser.
  let {
    open = $bindable(false),
    title,
    children,
    class: klass = ''
  }: { open?: boolean; title: string; children: Snippet; class?: string } = $props();

  let el = $state<HTMLDialogElement>();

  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });
</script>

<dialog
  bind:this={el}
  aria-label={title}
  onclose={() => (open = false)}
  onclick={(event) => event.target === el && (open = false)}
  class="m-auto w-full max-w-lg rounded-xl bg-zinc-950 text-zinc-100 border border-zinc-800 shadow-2xl p-0 overflow-hidden backdrop:bg-black/30 backdrop:backdrop-blur-[3px] {klass}"
>
  <div class="px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between">
    <div class="flex items-center gap-2">
      <span class="w-2 h-2 rounded-full bg-orange-400"></span>
      <h3 class="text-sm font-semibold text-zinc-100">{title}</h3>
    </div>
    <IconButton label="Tutup" onclick={() => (open = false)} class="p-1">
      <Icon name="x" strokeWidth={2} />
    </IconButton>
  </div>
  <div class="p-5 space-y-4">
    {@render children()}
  </div>
</dialog>
