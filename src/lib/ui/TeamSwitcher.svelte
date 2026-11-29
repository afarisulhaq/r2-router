<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import Field from './Field.svelte';
  import Icon from './Icon.svelte';
  import Input from './Input.svelte';
  import { motionMs } from './motion';
  import { toast } from './toast.svelte';
  import { initials } from '$lib/types';

  type Team = { id: string; name: string; personal: boolean; mine: boolean; members: number };

  let {
    teamOptions,
    activeId,
    onNavigate
  }: { teamOptions: Team[]; activeId: string | null; onNavigate?: () => void } = $props();

  const active = $derived(teamOptions.find((item) => item.id === activeId) ?? teamOptions[0]);
  const mine = $derived(teamOptions.filter((item) => item.mine));
  const others = $derived(teamOptions.filter((item) => !item.mine));

  let open = $state(false);
  let root = $state<HTMLDivElement>();
  let switching = $state(false);

  async function choose(id: string) {
    if (id === active?.id) {
      open = false;
      return;
    }
    switching = true;
    try {
      const response = await fetch('/api/active-team', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id })
      });
      if (!response.ok) throw new Error('Gagal berpindah team.');
      open = false;
      onNavigate?.();
      await invalidateAll();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      switching = false;
    }
  }

  // Setiap pengguna dapat membuat team baru. Pembuatnya menjadi owner, lalu langsung berpindah ke sana.
  let createOpen = $state(false);
  let createName = $state('');
  let createError = $state('');
  let creating = $state(false);

  async function create(event: SubmitEvent) {
    event.preventDefault();
    creating = true;
    createError = '';
    try {
      const made = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: createName })
      });
      if (!made.ok) {
        const payload = (await made.json().catch(() => null)) as { message?: string } | null;
        throw new Error(payload?.message ?? 'Gagal membuat team.');
      }
      const { id } = (await made.json()) as { id: string };
      await fetch('/api/active-team', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id })
      });
      createName = '';
      createOpen = false;
      toast('Team dibuat');
      await invalidateAll();
    } catch (cause) {
      createError = (cause as Error).message;
    } finally {
      creating = false;
    }
  }
</script>

<svelte:window
  onclick={(event) => open && !root?.contains(event.target as Node) && (open = false)}
  onkeydown={(event) => event.key === 'Escape' && (open = false)}
/>

{#snippet group(title: string, items: Team[])}
  {#if items.length}
    <div class="px-3 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">{title}</div>
    {#each items as item (item.id)}
      <button
        type="button"
        role="menuitemradio"
        aria-checked={item.id === active?.id}
        disabled={switching}
        onclick={() => choose(item.id)}
        class="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-zinc-800 transition disabled:opacity-60"
      >
        <span class="w-5 h-5 shrink-0 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[9px] font-mono font-semibold text-zinc-300">
          {initials(item.name)}
        </span>
        <span class="flex-1 min-w-0">
          <span class="block text-xs text-zinc-200 truncate">{item.name}</span>
          <span class="block text-[10px] text-zinc-500">{item.personal ? 'Pribadi · ' : ''}{item.members} member</span>
        </span>
        {#if item.id === active?.id}<Icon name="check" class="w-3.5 h-3.5 text-orange-400 shrink-0" strokeWidth={2} />{/if}
      </button>
    {/each}
  {/if}
{/snippet}

<div class="relative" bind:this={root}>
  <button
    type="button"
    onclick={() => (open = !open)}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label="Pilih team"
    class="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition text-left focus:outline-none focus-visible:border-orange-500/60"
  >
    <span class="w-6 h-6 shrink-0 rounded-md bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-[10px] font-mono font-semibold text-orange-400">
      {initials(active?.name ?? 'WS')}
    </span>
    <span class="flex-1 min-w-0">
      <span class="block text-[10px] font-mono uppercase tracking-wider text-zinc-500 leading-none">Team</span>
      <span class="block text-xs font-semibold text-zinc-100 truncate mt-1">{active?.name ?? 'Tanpa team'}</span>
    </span>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 shrink-0 text-zinc-500" aria-hidden="true">
      <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />
    </svg>
  </button>

  {#if open}
    <div
      role="menu"
      transition:scale={{ duration: motionMs(160), start: 0.96, easing: cubicOut }}
      class="origin-top absolute left-0 right-0 mt-1.5 rounded-lg bg-zinc-900 border border-zinc-800 shadow-2xl shadow-black/90 py-1 z-50 max-h-80 overflow-y-auto"
    >
      {@render group('Team saya', mine)}
      {@render group('Team lain', others)}
      <div class="mt-1 pt-1 border-t border-zinc-800/80">
        <button
          type="button"
          role="menuitem"
          onclick={() => {
            open = false;
            createError = '';
            createOpen = true;
          }}
          class="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 flex items-center gap-2 transition"
        >
          <Icon name="plus" class="w-3.5 h-3.5" strokeWidth={2} />
          <span>Buat team</span>
        </button>
      </div>
    </div>
  {/if}
</div>

<Dialog bind:open={createOpen} title="Buat team">
  <form onsubmit={create} class="space-y-4">
    <Field label="Nama team" for="ws-name" hint="Kamu menjadi owner pertama. Atur akses bucket dan undang member setelah team dibuat.">
      <Input id="ws-name" bind:value={createName} required maxlength={100} autocomplete="off" />
    </Field>
    {#if createError}<p class="text-[11px] text-rose-400" role="alert">{createError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (createOpen = false)}>Batal</Button>
      <Button type="submit" disabled={creating}>{creating ? 'Menyimpan…' : 'Buat team'}</Button>
    </div>
  </form>
</Dialog>
