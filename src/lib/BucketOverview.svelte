<script lang="ts">
  import UsageReport from '$lib/UsageReport.svelte';
  import Icon from '$lib/Icon.svelte';
  import { formatSize, initials, jurisdictionLabel, permissionLabel, tone, type Connection, type User } from '$lib/types';

  export let connections: Connection[] = [];
  export let user: User | null = null;
  export let search = '';
  export let stats: Record<string, { objects: number; bytes: number; updated_at: string | null }> = {};
  export let busy = false;
  let sort: 'name' | 'recent' = 'recent';
  let sortOpen = false;

  $: accounts = new Set(connections.map(connection => connection.account_id)).size;
  $: filtered = connections
    .filter(connection => `${connection.name} ${connection.bucket} ${connection.account_id}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'id') : String(b.created_at || '').localeCompare(String(a.created_at || ''))));

  export let onOpen: (connection: Connection) => void = () => {};
  export let onConnect: () => void = () => {};
</script>

<header class="page-header">
  <div class="title-block">
    <h1>Bucket kamu</h1>
    <p class="sub">
      {#if connections.length}
        {connections.length} bucket dari {accounts} akun. Pilih satu untuk melihat file di dalamnya.
      {:else}
        Belum ada bucket yang terhubung ke ruang kerja ini.
      {/if}
    </p>
  </div>
  {#if user?.admin}
    <button class="primary-button" on:click={onConnect} disabled={busy}>
      <span aria-hidden="true">+</span>
      <span>Hubungkan bucket</span>
    </button>
  {/if}
</header>

{#if connections.length}
  <UsageReport {connections} {stats} />
{/if}

<div class="toolbar">
  <label class="search">
    <Icon name="search" size={16} />
    <span class="sr-only">Cari bucket atau nama akun</span>
    <input type="search" placeholder="Cari bucket atau nama akun" bind:value={search} />
  </label>

  <div class="sort">
    <button class="sort-button" on:click={() => (sortOpen = !sortOpen)} aria-expanded={sortOpen} aria-haspopup="listbox">
      Urut: {sort === 'recent' ? 'terbaru' : 'nama'}
      <Icon name="chevron" size={13} />
    </button>
    {#if sortOpen}
      <ul class="sort-menu" role="listbox" aria-label="Urutkan bucket">
        <li><button role="option" aria-selected={sort === 'recent'} on:click={() => { sort = 'recent'; sortOpen = false; }}>terbaru</button></li>
        <li><button role="option" aria-selected={sort === 'name'} on:click={() => { sort = 'name'; sortOpen = false; }}>nama</button></li>
      </ul>
    {/if}
  </div>
</div>

{#if filtered.length}
  <div class="bucket-grid">
    {#each filtered as connection (connection.id)}
      {@const index = connections.findIndex(item => item.id === connection.id)}
      {@const entry = stats[connection.id]}
      <button class="card tone-{tone(index)}" on:click={() => onOpen(connection)} disabled={busy} aria-label="Buka bucket {connection.name}">
        <div class="card-top">
          <span class="stamp" aria-hidden="true">{initials(connection.name)}</span>
          <span class="permission" class:readonly={connection.permission !== 'write'}>{permissionLabel(connection)}</span>
        </div>
        <h2 class="card-name">{connection.name}</h2>
        <p class="card-slug">{connection.bucket}</p>
        {#if entry?.updated_at}
          <p class="card-stat">{entry.objects.toLocaleString('id-ID')} objek · {formatSize(entry.bytes)}</p>
        {:else}
          <p class="card-stat muted">Belum dipindai</p>
        {/if}
        <div class="card-divider" aria-hidden="true"></div>
        <div class="card-foot">
          <span>Cloudflare R2</span>
          <span>{jurisdictionLabel(connection)}</span>
        </div>
      </button>
    {/each}
  </div>
{:else if connections.length}
  <div class="empty">
    <span class="empty-mark" aria-hidden="true"><Icon name="search" size={26} /></span>
    <h2>Bucket belum ketemu</h2>
    <p>Coba nama koneksi, nama bucket, atau account ID yang lain.</p>
  </div>
{:else}
  <div class="empty">
    <span class="empty-mark" aria-hidden="true"><Icon name={user?.admin ? 'bucket' : 'lock'} size={26} /></span>
    <h2>{user?.admin ? 'Ruang untuk bucket pertama' : 'Belum ada akses bucket'}</h2>
    <p>{user?.admin ? 'Hubungkan akun Cloudflare R2 untuk mulai mengelola file di sini.' : 'Minta admin memberikan izin bucket untuk akunmu.'}</p>
    {#if user?.admin}
      <button class="primary-button" on:click={onConnect} disabled={busy}>Hubungkan bucket</button>
    {/if}
  </div>
{/if}

{#if user?.admin}
  <button class="add-strip" on:click={onConnect} disabled={busy}>
    <span class="strip-plus" aria-hidden="true">+</span>
    <span><strong>Hubungkan bucket lain</strong><small>Tambahkan akun R2 kedua atau bucket yang belum masuk</small></span>
  </button>
{/if}

<p class="note">Kredensial koneksi dienkripsi sebelum disimpan. Bucket tetap milik akun R2 kamu.</p>

<style>
  .page-header {
    display: flex;
    align-items: center;
    gap: 24px;
    margin-bottom: 30px;
  }

  .title-block {
    min-width: 0;
    flex: 1;
  }

  h1 {
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.2;
    color: var(--ink);
  }

  .sub {
    margin-top: 8px;
    font-size: 14px;
    color: var(--ink-2);
  }

  .primary-button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 800;
    white-space: nowrap;
  }

  .primary-button:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 22px;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 320px;
    max-width: 100%;
    min-height: 38px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--surface);
    color: var(--ink-3);
  }

  .search input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: none;
    font-size: 12px;
    color: var(--ink);
    outline: none;
  }

  .search input::placeholder {
    color: var(--ink-3);
  }

  .sort {
    position: relative;
    margin-left: auto;
  }

  .sort-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 4px;
    border: 0;
    background: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-2);
  }

  .sort-button :global(svg) {
    transform: rotate(90deg);
  }

  .sort-menu {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 5;
    min-width: 140px;
    margin: 0;
    padding: 6px;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--surface);
    box-shadow: var(--shadow);
  }

  .sort-menu button {
    width: 100%;
    padding: 8px 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    text-align: left;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-2);
  }

  .sort-menu button[aria-selected='true'] {
    background: var(--sunken);
    color: var(--ink);
  }

  .sort-menu button:hover {
    background: var(--sunken);
  }

  .bucket-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: var(--gap);
  }

  .card {
    display: flex;
    flex-direction: column;
    padding: var(--pad-card);
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface);
    text-align: left;
    transition: border-color 0.16s ease, transform 0.16s ease;
  }

  .card:hover:not(:disabled) {
    border-color: var(--tone-ink);
    transform: translateY(-2px);
  }

  .card-top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .stamp {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--r-control);
    background: var(--tone);
    color: var(--tone-ink);
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .permission {
    margin-left: auto;
    padding: 5px 9px;
    border-radius: var(--r-sm);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
  }

  .permission.readonly {
    background: var(--sunken);
    color: var(--ink-2);
  }

  .card-name {
    margin-top: 16px;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .card-slug {
    margin-top: 4px;
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .card-stat {
    margin-top: 10px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--ink-2);
  }

  .card-stat.muted {
    color: var(--ink-3);
  }

  .card-divider {
    height: 1px;
    margin-top: 16px;
    background: var(--line-soft);
  }

  .card-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 12px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .tone-rose {
    --tone: var(--rose);
    --tone-ink: var(--rose-ink);
  }
  .tone-sage {
    --tone: var(--sage);
    --tone-ink: var(--sage-ink);
  }
  .tone-mint {
    --tone: var(--mint);
    --tone-ink: var(--mint-ink);
  }
  .tone-amber {
    --tone: var(--amber);
    --tone-ink: var(--amber-ink);
  }

  .empty {
    display: grid;
    justify-items: center;
    gap: 8px;
    padding: 56px 24px;
    border: 1px dashed var(--line);
    border-radius: var(--r-card);
    text-align: center;
  }

  .empty-mark {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    margin-bottom: 6px;
    border-radius: var(--r-panel);
    background: var(--sunken);
    color: var(--ink-3);
  }

  .empty h2 {
    font-size: 17px;
    font-weight: 800;
    color: var(--ink);
  }

  .empty p {
    max-width: 44ch;
    font-size: 13px;
    color: var(--ink-3);
  }

  .empty .primary-button {
    margin-top: 12px;
  }

  .add-strip {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    margin-top: 20px;
    padding: 14px 20px;
    border: 1px dashed var(--line);
    border-radius: var(--r-card);
    background: none;
    text-align: left;
  }

  .add-strip:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-wash);
  }

  .strip-plus {
    font-size: 20px;
    font-weight: 700;
    line-height: 1;
    color: var(--accent);
  }

  .add-strip strong {
    font-size: 13px;
    font-weight: 800;
    color: var(--ink);
  }

  .add-strip small {
    margin-left: 10px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .note {
    margin-top: 18px;
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 700px) {
    .page-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 16px;
    }

    .primary-button {
      width: 100%;
      justify-content: center;
    }

    .search {
      width: 100%;
    }

    .bucket-grid {
      grid-template-columns: 1fr;
    }

    .add-strip small {
      display: block;
      margin: 2px 0 0;
    }
  }
</style>
