<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import { canPreviewText } from '$lib/preview';
  import { fileExtension, formatSize, type ObjectItem } from '$lib/types';

  export let folders: string[] = [];
  export let items: ObjectItem[] = [];
  export let prefix = '';
  export let search = '';
  export let namePrefix = '';
  export let onPrefixSearch: (value: string) => void = () => {};
  export let busy = false;
  export let loadError = '';
  export let canWrite = false;
  export let uploadBusy = false;
  export let mutationBusy = false;
  export let page = 1;
  export let hasNext = false;
  export let canPrev = false;
  export let crumbs: { name: string; path: string }[] = [];

  export let onOpenFolder: (path: string) => void = () => {};
  export let onCrumb: (path: string) => void = () => {};
  export let onRoot: () => void = () => {};
  export let onBack: () => void = () => {};
  export let onRefresh: () => void = () => {};
  export let onPrev: () => void = () => {};
  export let onNext: () => void = () => {};
  export let onUpload: () => void = () => {};
  export let onRemoveConnection: () => void = () => {};
  export let onCopyObject: (item: ObjectItem) => void = () => {};
  export let onDeleteSelected: (items: ObjectItem[]) => void = () => {};
  export let onPreview: (item: ObjectItem) => void = () => {};
  export let onShare: (item: ObjectItem) => void = () => {};
  export let onDelete: (item: ObjectItem) => void = () => {};
  export let downloadHref: (item: ObjectItem) => string = () => '#';

  let prefixDraft = '';
  let formatFilter = '';
  let minimumSize = '';
  let modifiedSince = '';
  $: prefixDraft = namePrefix;

  let selectedKeys = new Set<string>();
  $: if (items) selectedKeys = new Set();
  $: selectedItems = shownItems.filter(item => selectedKeys.has(item.key));

  function selectFile(key: string, selected: boolean) {
    if (selected) selectedKeys.add(key);
    else selectedKeys.delete(key);
    selectedKeys = new Set(selectedKeys);
  }

  function selectAll(selected: boolean) {
    selectedKeys = selected ? new Set(shownItems.map(item => item.key)) : new Set();
  }

  let openMenu: string | null = null;
  let menuTrigger: HTMLButtonElement | null = null;

  $: searchTerm = search.trim().toLowerCase();
  $: shownFolders = folders.filter(folder => folder.slice(prefix.length).toLowerCase().includes(searchTerm));
  $: formats = [...new Set(items.map(item => fileExtension(item.key)))].sort();
  $: hasFilters = Boolean(formatFilter || minimumSize || modifiedSince);
  $: shownItems = items.filter(item =>
    item.key.slice(prefix.length).toLowerCase().includes(searchTerm) &&
    (!formatFilter || fileExtension(item.key) === formatFilter) &&
    (!minimumSize || Number(item.size) >= Number(minimumSize) * 1024) &&
    (!modifiedSince || Date.parse(item.modified) >= Date.parse(modifiedSince))
  );
  $: count = shownFolders.length + shownItems.length;

  function clearFilters() {
    formatFilter = '';
    minimumSize = '';
    modifiedSince = '';
  }

  function closeMenu(restoreFocus = false) {
    if (openMenu && restoreFocus) menuTrigger?.focus();
    openMenu = null;
  }

  function toggleMenu(key: string, trigger: HTMLButtonElement) {
    menuTrigger = trigger;
    openMenu = openMenu === key ? null : key;
  }

  function positionMenu(menu: HTMLElement) {
    const trigger = menuTrigger;
    if (!trigger) return;
    menu.showPopover?.();
    const gap = 4;
    const inset = 8;

    function update() {
      if (!trigger) return;
      const anchor = trigger.getBoundingClientRect();
      const height = menu.offsetHeight;
      const width = menu.offsetWidth;
      const below = anchor.bottom + gap;
      const above = anchor.top - height - gap;
      const top = below + height <= window.innerHeight - inset ? below : above;
      menu.style.top = `${Math.max(inset, Math.min(top, window.innerHeight - height - inset))}px`;
      menu.style.left = `${Math.max(inset, Math.min(anchor.right - width, window.innerWidth - width - inset))}px`;
    }

    function repositionOnScroll(event: Event) {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      if (!trigger) return;
      const anchor = trigger.getBoundingClientRect();
      if (anchor.bottom < 0 || anchor.top > window.innerHeight) closeMenu();
      else update();
    }

    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', repositionOnScroll, true);
    return {
      destroy() {
        window.removeEventListener('resize', update);
        window.removeEventListener('scroll', repositionOnScroll, true);
      }
    };
  }
</script>

<svelte:window on:click={() => closeMenu()} on:keydown={event => event.key === 'Escape' && closeMenu(true)} />

<section class="explorer" aria-label="Isi bucket">
  <div class="toolbar">
    <nav class="path" aria-label="Breadcrumb folder">
      <button class="crumb-root" on:click={onRoot} disabled={busy} aria-label="Buka akar bucket" aria-current={prefix ? undefined : 'page'} title="Akar bucket">
        <Icon name="folder" size={16} />
        <span>Semua file</span>
      </button>
      {#each crumbs as crumb (crumb.path)}
        <span class="sep" aria-hidden="true">/</span>
        <button class="crumb" aria-current={crumb.path === prefix ? 'page' : undefined} on:click={() => onCrumb(crumb.path)} disabled={busy}>{crumb.name}</button>
      {/each}
    </nav>

    <label class="search">
      <Icon name="search" size={15} />
      <span class="sr-only">Cari di halaman ini</span>
      <input type="search" placeholder="Cari di halaman ini" bind:value={search} />
    </label>

    <div class="actions">
      {#if prefix}
        <button class="ghost" on:click={onBack} disabled={busy} aria-label="Folder sebelumnya" title="Folder sebelumnya"><Icon name="back" size={16} /></button>
      {/if}
      <button class="ghost" on:click={onRefresh} disabled={busy} aria-label="Muat ulang daftar" title="Muat ulang"><Icon name="refresh" size={16} /></button>
      {#if canWrite}
        <button class="primary" aria-label="Unggah file" on:click={onUpload} disabled={busy || uploadBusy}>
          <Icon name="upload" size={15} />
          <span>Unggah file</span>
        </button>
      {/if}
    </div>
  </div>

  {#if canWrite && selectedItems.length}
    <div class="bulk-actions">
      <span>{selectedItems.length} file dipilih</span>
      <button class="ghost" type="button" on:click={() => onDeleteSelected(selectedItems)} disabled={busy || mutationBusy}>Hapus file terpilih</button>
      <button class="ghost" type="button" on:click={() => selectAll(false)} disabled={busy}>Batalkan pilihan</button>
    </div>
  {/if}

  {#if busy && !items.length && !folders.length}
    <div class="state">
      <span class="state-mark" aria-hidden="true"><Icon name="refresh" size={24} /></span>
      <h3>Menjelajah bucket…</h3>
      <p>Daftar file sedang dimuat.</p>
    </div>
  {:else if loadError}
    <div class="state">
      <div class="state-message" role="alert">
        <h3>Daftar file gagal dimuat</h3>
        <p>{loadError}</p>
      </div>
      <button class="ghost retry" on:click={onRefresh}>Coba lagi</button>
    </div>
  {:else if !count && !searchTerm && !namePrefix && !hasFilters}
    <div class="state">
      <span class="state-mark" aria-hidden="true"><Icon name="folder" size={24} /></span>
      <h3>{searchTerm || namePrefix || hasFilters ? 'Tidak ada yang cocok' : 'Folder ini masih kosong'}</h3>
      <p>{searchTerm || namePrefix || hasFilters ? 'Coba kata kunci lain, atau hapus pencarian.' : canWrite ? 'Unggah file pertama untuk memulai.' : 'Belum ada file yang bisa ditampilkan di sini.'}</p>
    </div>
  {:else}
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">
              <div class="file-select">
                {#if canWrite && shownItems.length}
                  <input type="checkbox" aria-label="Pilih semua file di halaman" checked={selectedItems.length === shownItems.length}
                    on:change={event => selectAll(event.currentTarget.checked)} disabled={busy} />
                {/if}
                Nama file
              </div>
            </th>
            <th scope="col">Ukuran</th>
            <th scope="col">Diubah</th>
            <th scope="col"><span class="sr-only">Aksi</span></th>
          </tr>
          <tr class="filter-row">
            <td>
              <div class="filter-name">
                <form class="field grow" class:active={namePrefix} on:submit|preventDefault={() => onPrefixSearch(prefixDraft)}>
                  <Icon name="search" size={14} />
                  <input type="search" bind:value={prefixDraft} maxlength="1024" aria-label="Awalan nama di folder ini"
                    title="Cari berdasarkan awalan nama. Mencakup semua halaman folder dan membedakan huruf besar dan kecil."
                    placeholder="Awalan nama, tekan Enter" />
                </form>
                <label class="field" class:active={formatFilter}>
                  <span class="sr-only">Format</span>
                  <select bind:value={formatFilter} aria-label="Format file">
                    <option value="">Semua format</option>
                    {#if formatFilter && !formats.includes(formatFilter)}
                      <option value={formatFilter}>{formatFilter}</option>
                    {/if}
                    {#each formats as format (format)}
                      <option value={format}>{format}</option>
                    {/each}
                  </select>
                </label>
              </div>
              {#if namePrefix}
                <button class="prefix-chip" type="button" disabled={busy} on:click={() => onPrefixSearch('')} title="Hapus awalan">
                  Awalan “{namePrefix}” <span aria-hidden="true">×</span>
                </button>
              {/if}
            </td>
            <td>
              <label class="field" class:active={minimumSize}>
                <span class="sr-only">Ukuran minimum (KiB)</span>
                <input type="number" min="0" step="1" placeholder="≥ KiB" aria-label="Ukuran minimum (KiB)"
                  on:input={event => (minimumSize = event.currentTarget.value)} value={minimumSize} />
              </label>
            </td>
            <td>
              <label class="field" class:active={modifiedSince}>
                <span class="sr-only">Diubah sejak (UTC)</span>
                <input type="date" bind:value={modifiedSince} aria-label="Diubah sejak (UTC)" />
              </label>
            </td>
            <td class="row-actions">
              {#if hasFilters}
                <button class="ghost small" type="button" on:click={clearFilters} aria-label="Hapus filter" title="Hapus filter"><Icon name="close" size={15} /></button>
              {/if}
            </td>
          </tr>
        </thead>
        <tbody>
          {#if !count}
            <tr class="empty-row">
              <td colspan="4">
                <strong>Tidak ada yang cocok</strong>
                <span>Coba kata kunci atau filter lain.</span>
                {#if hasFilters}<button class="ghost" type="button" on:click={clearFilters}>Hapus filter</button>{/if}
              </td>
            </tr>
          {/if}
          {#each shownFolders as folder (folder)}
            <tr class="folder-row">
              <td>
                <button class="name-cell" on:click={() => onOpenFolder(folder)} disabled={busy}>
                  <span class="tile tone-folder" aria-hidden="true">DIR</span>
                  <span class="name">{folder.slice(prefix.length)}</span>
                </button>
              </td>
              <td class="muted">Folder</td>
              <td class="muted">—</td>
              <td class="row-actions">
                <button class="ghost small" on:click={() => onOpenFolder(folder)} disabled={busy} aria-label="Buka folder {folder}" title="Buka folder"><Icon name="chevron" size={15} /></button>
              </td>
            </tr>
          {/each}
          {#each shownItems as item (item.key)}
            <tr>
              <td>
                <div class="name-cell static">
                  {#if canWrite}
                    <input type="checkbox" aria-label="Pilih {item.key}" checked={selectedKeys.has(item.key)}
                      on:change={event => selectFile(item.key, event.currentTarget.checked)} disabled={busy} />
                  {/if}
                  <span class="tile" aria-hidden="true">{fileExtension(item.key)}</span>
                  <span class="name">{item.key.slice(prefix.length) || item.key}</span>
                </div>
              </td>
              <td class="muted numeric">{formatSize(Number(item.size))}</td>
              <td class="muted numeric">
                {item.modified ? new Date(item.modified).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
              </td>
              <td class="row-actions">
                <div class="menu-wrap">
                  <button class="ghost small" on:click|stopPropagation={event => toggleMenu(item.key, event.currentTarget)} aria-expanded={openMenu === item.key} aria-label="Aksi untuk {item.key}" title="Aksi">
                    <span aria-hidden="true">···</span>
                  </button>
                  {#if openMenu === item.key}
                    <ul class="menu" popover="manual" use:positionMenu>
                      {#if canPreviewText(item.key, item.size)}
                        <li><button on:click={() => { closeMenu(true); onPreview(item); }}>Pratinjau teks</button></li>
                      {/if}
                      <li><a href={downloadHref(item)}>Unduh</a></li>
                      <li><button on:click={() => { onShare(item); closeMenu(true); }}>Bagikan tautan 15 menit</button></li>
                      {#if canWrite}
                        <li><button disabled={mutationBusy} on:click={() => { closeMenu(true); onCopyObject(item); }}>Salin file</button></li>
                        <li><button class="danger" disabled={mutationBusy} on:click={() => { onDelete(item); closeMenu(true); }}>Hapus objek</button></li>
                      {/if}
                    </ul>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <div class="footer">
    {#if canWrite}
      <button class="link-danger" on:click={onRemoveConnection} disabled={busy}>Hapus koneksi bucket</button>
    {:else}
      <span></span>
    {/if}
    <span class="count">{#if !loadError}{count} item ditampilkan · {shownItems.length} file, {shownFolders.length} folder{/if}</span>
    <span class="pager">
      <span>Halaman {page}</span>
      <button class="ghost small" on:click={onPrev} disabled={busy || !canPrev} aria-label="Halaman sebelumnya" title="Halaman sebelumnya"><Icon name="back" size={15} /></button>
      <button class="ghost small" on:click={onNext} disabled={busy || !hasNext} aria-label="Halaman berikutnya" title="Halaman berikutnya"><Icon name="chevron" size={15} /></button>
    </span>
  </div>
</section>

<style>
  .explorer {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
    overflow: hidden;
  }

  .toolbar {
    display: flex;
    padding-block: 10px;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    padding-inline: 18px;
    border-bottom: 1px solid var(--line-soft);
  }

  .path {
    display: flex;
    flex-wrap: wrap;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 13px;
  }

  .crumb-root,
  .crumb {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }

  .crumb {
    min-width: 0;
    max-width: 100%;
    display: inline-flex;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
  }

  .path [aria-current="page"] {
    color: var(--ink);
    font-weight: 800;
  }

  .crumb:hover,
  .crumb-root:hover {
    background: var(--sunken);
    color: var(--ink);
  }

  .sep {
    color: var(--ink-3);
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 200px;
    max-width: 100%;
    min-height: 34px;
    margin-left: auto;
    padding: 0 11px;
    border-radius: var(--r-chip);
    background: var(--canvas);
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

  .filter-row td {
    padding: 8px 18px 10px;
    border-top: 0;
    background: var(--canvas);
    vertical-align: top;
    font-size: 12px;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
  }

  .filter-name {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 34px;
    margin: 0;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-chip);
    background: var(--surface);
    color: var(--ink-3);
    transition: border-color 0.15s, background 0.15s;
  }

  .field.grow {
    flex: 1 1 11rem;
  }

  .field:focus-within {
    border-color: var(--accent);
  }

  .field.active {
    border-color: var(--accent);
    background: var(--accent-wash);
    color: var(--accent-deep);
  }

  .field input,
  .field select {
    width: 100%;
    min-width: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: 12px;
    outline: none;
  }

  .field select {
    cursor: pointer;
  }

  .prefix-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    margin-top: 8px;
    padding: 4px 10px;
    border: 1px solid var(--accent-soft-line);
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
    overflow-wrap: anywhere;
    text-align: left;
  }

  .prefix-chip:hover:not(:disabled) {
    background: var(--accent-soft-hover);
  }

  .empty-row td {
    padding: 40px 18px;
    text-align: center;
    color: var(--ink-3);
  }

  .empty-row td > * {
    display: block;
    margin-inline: auto;
  }

  .empty-row strong {
    margin-bottom: 4px;
    font-size: 15px;
    color: var(--ink);
  }

  .empty-row .ghost {
    display: inline-flex;
    margin-top: 10px;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 34px;
    height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 700;
  }

  .ghost:hover:not(:disabled) {
    background: var(--sunken);
    color: var(--ink);
  }

  .ghost.small {
    min-width: 34px;
    height: 34px;
    padding: 0;
  }

  .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 34px;
    margin-left: 6px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 800;
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .bulk-actions, .file-select {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .bulk-actions {
    padding: 8px 18px;
    border-bottom: 1px solid var(--line-soft);
  }

  input[type='checkbox'] {
    flex: none;
    accent-color: var(--accent);
  }

  .table-scroll {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }

  thead th {
    padding: 12px 18px;
    background: var(--canvas);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    color: var(--ink-3);
  }

  thead th:nth-child(1) {
    width: auto;
  }
  thead th:nth-child(2) {
    width: 130px;
  }
  thead th:nth-child(3) {
    width: 170px;
  }
  thead th:nth-child(4) {
    width: 70px;
    text-align: right;
  }

  tbody td {
    padding: 12px 18px;
    border-top: 1px solid var(--line-soft);
    font-size: 13px;
    vertical-align: middle;
  }

  tbody tr:hover {
    background: var(--canvas);
  }

  .name-cell {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    text-align: left;
    color: var(--ink);
  }

  .name {
    font-size: 13px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .tile {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: var(--r-sm);
    background: var(--sunken);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0;
    flex: none;
  }

  .tone-folder {
    background: var(--amber);
    color: var(--amber-ink);
  }

  .muted {
    font-size: 12px;
    color: var(--ink-2);
  }

  .numeric {
    font-variant-numeric: tabular-nums;
  }

  .row-actions {
    text-align: right;
  }

  .menu-wrap {
    display: inline-block;
  }

  .menu {
    position: fixed;
    inset: auto;
    z-index: 10;
    width: min(210px, calc(100vw - 16px));
    max-height: calc(100dvh - 16px);
    overflow-y: auto;
    margin: 0;
    padding: 6px;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--surface);
    box-shadow: var(--shadow);
    text-align: left;
  }

  .menu a,
  .menu button {
    display: block;
    width: 100%;
    padding: 8px 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-2);
    text-align: left;
    text-decoration: none;
  }

  .menu a:hover,
  .menu button:hover {
    background: var(--sunken);
    color: var(--ink);
  }

  .menu button.danger {
    color: var(--accent-deep);
  }

  .state {
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 52px 24px;
    text-align: center;
  }

  .state-mark {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    margin-bottom: 8px;
    border-radius: var(--r-panel);
    background: var(--sunken);
    color: var(--ink-3);
  }

  .state h3 {
    font-size: 17px;
    font-weight: 800;
    color: var(--ink);
  }

  .state p {
    max-width: 42ch;
    font-size: 13px;
    color: var(--ink-3);
  }

  .state-message {
    display: grid;
    gap: 6px;
    overflow-wrap: anywhere;
  }

  .retry {
    margin-top: 6px;
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    padding: 0 18px;
    border-top: 1px solid var(--line-soft);
    font-size: 12px;
    color: var(--ink-3);
  }

  .link-danger {
    padding: 0;
    border: 0;
    background: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--accent-deep);
  }

  .link-danger:hover:not(:disabled) {
    text-decoration: underline;
  }

  .count {
    margin-left: auto;
  }

  .pager {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-2);
  }

  @media (max-width: 900px) {
    .toolbar {
      flex-wrap: wrap;
      padding: 12px 14px;
      gap: 8px;
    }

    .path {
      flex-basis: 100%;
    }

    .search {
      width: auto;
      min-width: 0;
      flex: 1;
      margin-left: 0;
    }

    .primary span {
      display: none;
    }

    .primary {
      padding: 0 10px;
    }

    thead th:nth-child(2) {
      width: 70px;
    }

    thead th:nth-child(4) {
      width: 58px;
    }

    thead th:nth-child(3),
    tbody td:nth-child(3) {
      display: none;
    }

    .filter-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 10px 14px;
      background: var(--canvas);
    }

    .filter-row td {
      display: block;
      flex: 1 1 130px;
      min-width: 0;
      padding: 0;
    }

    .filter-row td:first-child {
      flex-basis: 100%;
    }

    .filter-row td:last-child {
      flex: none;
    }

    thead th,
    tbody td {
      padding-inline: 14px;
    }

    .footer {
      flex-wrap: wrap;
      padding: 12px 14px;
      gap: 8px;
    }

    .count {
      margin-left: 0;
      width: 100%;
    }
  }
</style>
