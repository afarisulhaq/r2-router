<script lang="ts">
  import { scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Icon from './Icon.svelte';
  import type { IconName } from './Icon.svelte';
  import { motionMs } from './motion';

  // Menu aksi per baris (⋯). Panel memakai popover top-layer seperti Select, jadi tidak terpotong
  // container tabel yang overflow-x-auto.
  type Item = { label: string; onclick: () => void; icon?: IconName; danger?: boolean; disabled?: boolean };

  let { items, label = 'Aksi' }: { items: Item[]; label?: string } = $props();

  let open = $state(false);
  let trigger = $state<HTMLButtonElement>();
  let panel = $state<HTMLDivElement>();
  let pos = $state({ top: 0, right: 0, up: false });

  function show() {
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const height = items.length * 32 + 8;
    const up = rect.bottom + height + 8 > window.innerHeight && rect.top > height + 8;
    pos = { top: up ? rect.top - height - 4 : rect.bottom + 4, right: window.innerWidth - rect.right, up };
    open = true;
  }

  function hide(refocus = false) {
    open = false;
    if (refocus) trigger?.focus();
  }

  function pick(item: Item) {
    if (item.disabled) return;
    hide();
    item.onclick();
  }

  function popover(node: HTMLElement) {
    node.showPopover();
  }
</script>

<svelte:window
  onpointerdown={(event) => {
    if (!open) return;
    const target = event.target as Node;
    if (!trigger?.contains(target) && !panel?.contains(target)) hide();
  }}
  onkeydown={(event) => open && event.key === 'Escape' && (event.stopPropagation(), hide(true))}
  onresize={() => open && hide()}
  onscrollcapture={(event) => open && !panel?.contains(event.target as Node) && hide()}
/>

<button
  bind:this={trigger}
  type="button"
  title={label}
  aria-label={label}
  aria-haspopup="menu"
  aria-expanded={open}
  onclick={() => (open ? hide() : show())}
  class="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-transparent hover:border-zinc-800 transition active:scale-90 focus-visible:outline-none focus-visible:border-orange-500/60"
>
  <Icon name="more" strokeWidth={2.4} class="w-4 h-4" />
</button>

{#if open}
  <div
    bind:this={panel}
    use:popover
    popover="manual"
    role="menu"
    transition:scale={{ duration: motionMs(130), start: 0.96, easing: cubicOut }}
    style:top="{pos.top}px"
    style:right="{pos.right}px"
    class="fixed inset-auto m-0 min-w-44 rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-xs shadow-2xl shadow-black/80 {pos.up ? 'origin-bottom-right' : 'origin-top-right'}"
  >
    {#each items as item (item.label)}
      <button
        type="button"
        role="menuitem"
        disabled={item.disabled}
        onclick={() => pick(item)}
        class="flex w-full items-center gap-2.5 text-left rounded-md px-2.5 py-1.5 transition-colors duration-100 disabled:opacity-40 disabled:pointer-events-none
          {item.danger ? 'text-rose-400 hover:bg-rose-500/10' : 'text-zinc-200 hover:bg-zinc-800 hover:text-zinc-50'}"
      >
        {#if item.icon}
          <Icon name={item.icon} class="h-3.5 w-3.5 shrink-0" />
        {/if}
        <span>{item.label}</span>
      </button>
    {/each}
  </div>
{/if}
