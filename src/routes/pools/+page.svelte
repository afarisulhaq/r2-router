<script lang="ts">
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import Dialog from '$lib/Dialog.svelte';
  import PoolAccess from '$lib/PoolAccess.svelte';
  import Icon from '$lib/Icon.svelte';
  import AppShell from '$lib/Shell/AppShell.svelte';
  import Topbar from '$lib/Shell/Topbar.svelte';
  import { loadConnections } from '$lib/session';
  import type { Connection } from '$lib/types';
  import type { ActionData, PageData } from './$types';

  export let data: PageData;
  export let form: ActionData;

  const methods = [
    { id: 'priority', name: 'Prioritas', description: 'Isi bucket sesuai urutan pilihan.' },
    { id: 'round-robin', name: 'Merata', description: 'Gilir tujuan setiap upload.' },
    { id: 'free-space', name: 'Kapasitas tersisa', description: 'Pilih bucket dengan ruang tersisa terbesar.' }
  ];
  let open = false;
  let busy = false;
  let connections: Connection[] = [];
  let name = '';
  let method = 'priority';
  let search = '';
  let selected: string[] = [];

  $: visibleBuckets = data.available.filter(bucket =>
    [bucket.name, bucket.bucket, bucket.account_id].some(value => value.toLowerCase().includes(search.trim().toLowerCase()))
  );
  $: connectionById = new Map(data.connections.map(connection => [connection.id, connection]));

  function toggle(id: string) {
    selected = selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id];
  }

  function close() {
    open = false;
  }

  onMount(async () => {
    connections = await loadConnections(fetch);
  });

  async function logout() {
    const response = await fetch('/api/session', { method: 'DELETE' });
    if (response.ok) await goto('/', { invalidateAll: true });
  }
</script>

<svelte:head><title>Storage Pool · R2 Hub</title></svelte:head>

<AppShell
  user={data.user}
  {connections}
  onHome={() => goto('/')}
  onOpen={connection => goto(`/?bucket=${connection.id}`)}
  onConnect={() => goto('/?connect=1')}
  onLogout={logout}
>
  <Topbar crumbs={[{ label: 'Ruang kerja', onClick: () => goto('/') }, { label: 'Storage Pool' }]} meta={data.user?.email || ''} />
  <main>
    <header class="page-heading">
      <div>
        <h1>Storage Pool</h1>
        <p>Kelompokkan bucket R2 dari satu atau beberapa akun.</p>
      </div>
      <button class="primary" type="button" on:click={() => (open = true)}>
        <Icon name="plus" size={16} /> Buat pool
      </button>
    </header>

    {#if form?.message && !open}<p class="feedback" role="status">{form.message}</p>{/if}

    {#if data.pools.length}
      <ul class="pools" aria-label="Daftar storage pool">
        {#each data.pools as pool (pool.id)}
          {@const members = data.members.filter(member => member.pool_id === pool.id)}
          <li class="pool">
            <div class="pool-heading">
              <span class="tile"><Icon name="bucket" /></span>
              <div>
                <h2>{pool.name}</h2>
                <p>{methods.find(item => item.id === pool.method)?.name} · {members.length} bucket</p>
              </div>
              <div class="pool-action"><PoolAccess id={pool.id} name={pool.name} /></div>
            </div>
            <ol class="pool-members">
              {#each members as member (member.connection_id)}
                {@const connection = connectionById.get(member.connection_id)}
                <li>
                  <strong>{connection?.name}</strong>
                  <span>{connection?.bucket} · {connection?.account_id.slice(0, 8)}</span>
                </li>
              {/each}
            </ol>
          </li>
        {/each}
      </ul>
    {:else}
      <section class="empty">
        <span class="tile"><Icon name="bucket" size={24} /></span>
        <h2>Belum ada pool</h2>
        {#if data.available.length < 2}
          <p>Hubungkan minimal dua bucket fisik dari halaman Semua bucket.</p>
          <a href="/">Ke Semua bucket</a>
        {:else}
          <p>Buat pool pertama untuk mengatur bucket anggota dan metode penempatan.</p>
        {/if}
      </section>
    {/if}
  </main>
</AppShell>

<Dialog bind:open title="Buat pool" subtitle="Pilih bucket anggota dan cara menempatkan upload baru." width="640px" onClose={close}>
  <form id="create-pool" method="POST" use:enhance={() => {
    busy = true;
    return async ({ result, update }) => {
      try {
        await update();
        if (result.type === 'success') {
          name = '';
          method = 'priority';
          search = '';
          selected = [];
          close();
        }
      } finally {
        busy = false;
      }
    };
  }}>
    <label class="field">Nama bucket virtual
      <input name="name" bind:value={name} required minlength="3" maxlength="63" placeholder="Contoh: arsip-proyek" />
    </label>

    <label class="field">Metode penempatan
      <select name="method" bind:value={method}>
        {#each methods as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
      </select>
      <small>{methods.find(item => item.id === method)?.description}</small>
    </label>

    <fieldset>
      <legend>Bucket anggota</legend>
      <p aria-live="polite">{selected.length} dipilih · minimal 2</p>
      {#if data.available.length}
        <label class="field">Cari bucket
          <input type="search" bind:value={search} placeholder="Nama bucket atau ID akun" />
        </label>
        {#each visibleBuckets as bucket (bucket.id)}
          {@const position = selected.indexOf(bucket.id)}
          <label class="option" class:chosen={position >= 0}>
            <input type="checkbox" checked={position >= 0} on:change={() => toggle(bucket.id)} />
            <span><strong>{bucket.name}</strong><small>{bucket.bucket} · {bucket.account_id.slice(0, 8)}</small></span>
            {#if method === 'priority' && position >= 0}
              <span class="order" aria-label={`Prioritas ${position + 1}`}>{position + 1}</span>
            {/if}
          </label>
        {:else}
          <p>Tidak ada bucket yang cocok dengan pencarian.</p>
        {/each}
        {#if method === 'priority'}<small>Urutan prioritas mengikuti urutan kamu mencentang bucket.</small>{/if}
      {:else}
        <p>Belum ada bucket yang terhubung.</p>
      {/if}
    </fieldset>

    {#each selected as id (id)}<input type="hidden" name="member" value={id} />{/each}
    {#if form?.message && open}<p role="status">{form.message}</p>{/if}
  </form>

  <svelte:fragment slot="footer">
    <button class="secondary" type="button" on:click={close}>Batal</button>
    <button class="primary" type="submit" form="create-pool" disabled={busy || selected.length < 2}>
      {busy ? 'Menyimpan…' : 'Simpan pool'}
    </button>
  </svelte:fragment>
</Dialog>

<style>
  main { display: flex; flex-direction: column; gap: var(--gap); padding-block: 30px 32px; padding-inline: var(--workspace-gutter); }
  .page-heading, .pool-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; }
  .page-heading { gap: var(--gap); }
  h1, h2, p { margin: 0; }
  h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.2; color: var(--ink); }
  h2 { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.3; overflow-wrap: anywhere; }
  p, small { color: var(--ink-2); overflow-wrap: anywhere; }
  .page-heading p { margin-block-start: 6px; font-size: 13px; color: var(--ink-3); }
  .pool-heading p { margin-block-start: 2px; font-size: 13px; }
  .page-heading .primary { margin-inline-start: auto; min-block-size: 40px; font-size: 13px; white-space: nowrap; }
  .primary, .secondary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-block-size: 44px; padding: 0 16px; border: 1px solid transparent; border-radius: var(--r-control); font-weight: 800; }
  .primary { background: var(--accent); color: var(--accent-ink); }
  .secondary { background: var(--surface); border-color: var(--line); }
  .tile { display: grid; place-items: center; inline-size: 44px; block-size: 44px; border-radius: var(--r-control); background: var(--accent-soft); color: var(--accent-deep); flex: none; }
  .empty, .pool { padding: var(--pad-panel); border: 1px solid var(--line); border-radius: var(--r-panel); background: var(--surface); }
  .empty { display: grid; justify-items: center; gap: 10px; padding-block: 42px; text-align: center; }
  .empty a { display: inline-flex; align-items: center; min-block-size: 34px; padding-inline: 8px; border-radius: var(--r-sm); color: var(--accent-deep); font-weight: 800; }
  .empty a:hover { background: var(--accent-soft); }
  .pools, .pool-members { margin: 0; }
  .pools { display: grid; gap: var(--gap); padding: 0; list-style: none; }
  .pool-action { margin-inline-start: auto; }
  .pool-members { margin-block-start: 14px; padding: 12px 0 0 24px; border-block-start: 1px solid var(--line); }
  .pool-members li { padding-block: 3px; overflow-wrap: anywhere; }
  .pool-members span { color: var(--ink-2); }
  .feedback { padding: 10px 14px; border: 1px solid var(--sage-line); border-radius: var(--r-control); background: var(--sage); color: var(--sage-deep); font-size: 13px; font-weight: 700; }
  form, fieldset, .field { display: grid; gap: 10px; }
  form { gap: 16px; }
  .field { gap: 5px; font-weight: 800; }
  small { display: block; font-weight: 600; }
  .field input, select { min-block-size: 44px; min-inline-size: 0; width: 100%; padding-inline: 10px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--canvas); }
  fieldset { min-inline-size: 0; margin: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--r-sm); }
  legend { padding-inline: 4px; font-weight: 800; }
  .option { display: flex; align-items: center; gap: 10px; min-block-size: 48px; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--r-sm); overflow-wrap: anywhere; cursor: pointer; }
  .option > span { min-inline-size: 0; }
  .option input { inline-size: 18px; block-size: 18px; flex: none; accent-color: var(--accent); }
  .chosen { background: var(--accent-soft); border-color: var(--accent); }
  .order { margin-inline-start: auto; font-weight: 800; color: var(--accent-deep); }
  @media (max-width: 540px) { .pool-action { margin-inline-start: 0; } }
</style>
