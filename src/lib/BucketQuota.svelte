<script lang="ts">
  import { onMount } from 'svelte';
  import { api, formatDateTime, formatSize } from '$lib/types';

  export let connectionId: string;
  export let admin = false;

  type Quota = {
    byteLimit: number;
    objectLimit: number;
    dailyLimit: number;
    bytes: number | null;
    objects: number | null;
    uploadedToday: number;
    reconciledAt: string | null;
    scanning: number;
    ready: number;
  };

  let data: Quota | null = null;
  let storage: number | undefined = 0;
  let objects: number | undefined = 0;
  let daily: number | undefined = 0;
  let busy = false;
  let message = '';
  let failure = false;

  const mebibyte = 1024 ** 2;
  $: enabled = Boolean(data?.byteLimit || data?.objectLimit || data?.dailyLimit);
  $: changed = Boolean(data && (storage !== data.byteLimit / mebibyte || objects !== data.objectLimit || daily !== data.dailyLimit));

  async function request(method = 'GET', body?: object) {
    const response = await api(`/api/connections/${encodeURIComponent(connectionId)}/quota`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    data = await response.json() as Quota;
    return data;
  }

  async function run(action: () => Promise<void>) {
    busy = true;
    message = '';
    failure = false;
    try {
      await action();
    } catch (cause) {
      message = cause instanceof Error ? cause.message : 'Kuota gagal dimuat.';
      failure = true;
    } finally {
      busy = false;
    }
  }

  function fillForm(quota: Quota) {
    storage = quota.byteLimit / mebibyte;
    objects = quota.objectLimit;
    daily = quota.dailyLimit;
  }

  onMount(() => { run(async () => fillForm(await request())); });

  function save() {
    return run(async () => {
      fillForm(await request('PATCH', { byteLimit: Math.round((storage ?? 0) * mebibyte), objectLimit: objects, dailyLimit: daily }));
      message = 'Kuota disimpan.';
    });
  }

  function reconcile() {
    return run(async () => {
      for (let page = 0; page < 20; page += 1) {
        if (!(await request('POST')).scanning) {
          message = 'Inventaris kuota diperbarui.';
          return;
        }
      }
      message = 'Pemindaian dijeda. Lanjutkan untuk membaca halaman berikutnya.';
    });
  }

  function stop() {
    return run(async () => {
      await request('DELETE');
      message = 'Rekonsiliasi dibatalkan.';
    });
  }
</script>

<section class="panel" aria-label="Kuota bucket">
  <h3>Kuota bucket</h3>
  <p>Kuota membatasi unggahan dari dashboard dan gateway. Penulisan langsung ke R2 bisa melewati kuota. Rekonsiliasi membaca ulang inventaris dan menjeda perubahan objek melalui aplikasi.</p>

  {#if data}
    {#if enabled}
      {#if data.scanning}
        <p class="state">Rekonsiliasi sedang berjalan.</p>
      {:else if !data.ready}
        <p class="state">Perubahan objek dijeda sampai admin menjalankan rekonsiliasi.</p>
      {:else}
        <dl>
          <div><dt>Kapasitas</dt><dd>{formatSize(data.bytes ?? 0)} / {data.byteLimit ? formatSize(data.byteLimit) : 'Tanpa batas'}</dd></div>
          <div><dt>Objek</dt><dd>{(data.objects ?? 0).toLocaleString('id-ID')} / {data.objectLimit ? data.objectLimit.toLocaleString('id-ID') : 'Tanpa batas'}</dd></div>
          <div><dt>Unggahan hari ini (UTC)</dt><dd>{data.uploadedToday.toLocaleString('id-ID')} / {data.dailyLimit ? data.dailyLimit.toLocaleString('id-ID') : 'Tanpa batas'}</dd></div>
        </dl>
        <p>Rekonsiliasi terakhir {formatDateTime(data.reconciledAt)}</p>
      {/if}
    {:else}
      <p class="state">Kuota bucket belum aktif.</p>
    {/if}
    {#if admin}
      <form on:submit|preventDefault={save}>
        <div class="fields">
          <label><span>Kapasitas (MiB)</span><input type="number" min="0" step="any" required bind:value={storage} /></label>
          <label><span>Jumlah objek</span><input type="number" min="0" step="1" required bind:value={objects} /></label>
          <label><span>Unggahan berhasil per hari</span><input type="number" min="0" step="1" required bind:value={daily} /></label>
        </div>
        <p>Isi 0 untuk tanpa batas.</p>
        <div class="actions">
          <button class="primary" type="submit" disabled={busy || !changed}>Simpan kuota</button>
          {#if enabled}
            <button type="button" on:click={reconcile} disabled={busy}>{data.scanning ? 'Lanjutkan rekonsiliasi' : 'Rekonsiliasi inventaris'}</button>
          {/if}
          {#if data.scanning}
            <button type="button" on:click={stop} disabled={busy}>Batalkan rekonsiliasi</button>
          {/if}
        </div>
      </form>
    {/if}
  {:else if !failure}
    <p role="status">Memuat kuota…</p>
  {:else}
    <button type="button" on:click={() => run(async () => fillForm(await request()))}>Coba lagi</button>
  {/if}
  {#if message}<p class="state" role={failure ? 'alert' : 'status'}>{message}</p>{/if}
</section>

<style>
  .panel {
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  h3 {
    font-size: 15px;
    font-weight: 800;
  }

  p, dt {
    color: var(--ink-2);
    font-size: 12px;
    margin-block-start: 4px;
  }

  dl, .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 185px), 1fr));
    gap: 14px;
    margin-block-start: 12px;
  }

  dd, label span, .state {
    font-weight: 800;
  }

  .state {
    margin-block-start: 12px;
  }

  label {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  input, button {
    min-height: 36px;
    padding-inline: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--canvas);
    color: var(--ink);
  }

  input {
    width: 100%;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-block-start: 12px;
  }

  .primary {
    background: var(--accent);
    color: var(--accent-ink);
  }
</style>
