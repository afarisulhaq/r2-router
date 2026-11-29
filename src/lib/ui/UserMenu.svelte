<script lang="ts">
  import { initials } from '$lib/types';
  import Icon from './Icon.svelte';
  import { scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { motionMs } from './motion';

  let {
    name,
    email,
    onSignOut,
    onSettings,
    signingOut = false
  }: {
    name?: string;
    email?: string;
    onSignOut: () => void;
    onSettings?: () => void;
    signingOut?: boolean;
  } = $props();

  let open = $state(false);
  let root = $state<HTMLDivElement>();

  const label = $derived(initials(name || email || 'OP'));
</script>

<svelte:window
  onclick={(event) => open && !root?.contains(event.target as Node) && (open = false)}
  onkeydown={(event) => event.key === 'Escape' && (open = false)}
/>

<div class="relative" bind:this={root}>
  <button
    type="button"
    onclick={() => (open = !open)}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label="Menu pengguna"
    title="Menu pengguna"
    class="flex items-center p-0.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 transition focus:outline-none focus-visible:border-orange-500/60"
  >
    <span
      class="w-7 h-7 rounded-full bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400 text-[11px] font-mono font-semibold"
    >
      {label}
    </span>
  </button>

  {#if open}
    <div
      role="menu"
      transition:scale={{ duration: motionMs(160), start: 0.94, easing: cubicOut }}
      class="origin-top-right absolute right-0 mt-2 w-52 rounded-lg bg-zinc-900 border border-zinc-800 shadow-2xl shadow-black/90 py-1 z-50"
    >
      <div class="px-3 py-2 border-b border-zinc-800/80">
        {#if name}<div class="text-xs font-semibold text-zinc-100 truncate">{name}</div>{/if}
        {#if email}
          <div class="text-[11px] font-mono text-zinc-500 truncate mt-0.5">{email}</div>
        {/if}
      </div>
      {#if onSettings}
        <button
          type="button"
          role="menuitem"
          onclick={() => {
            open = false;
            onSettings();
          }}
          class="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 flex items-center gap-2 transition"
        >
          <Icon name="settings" class="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      {/if}
      <div class="pt-1 border-t border-zinc-800/80 mt-1">
        <button
          type="button"
          role="menuitem"
          onclick={onSignOut}
          disabled={signingOut}
          class="w-full px-3 py-1.5 text-left text-xs text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 transition disabled:opacity-50"
        >
          <Icon name="logout" class="w-3.5 h-3.5" />
          <span>{signingOut ? 'Keluar…' : 'Sign Out'}</span>
        </button>
      </div>
    </div>
  {/if}
</div>
