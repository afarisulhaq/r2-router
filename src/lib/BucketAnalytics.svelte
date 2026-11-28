<script lang="ts">
  import { onDestroy } from 'svelte';
  import BarPanel from '$lib/BucketOverview/BarPanel.svelte';
  import type { AnalyticsPoint, BucketAnalytics } from '$lib/analytics';
  import { api, formatDateTime } from '$lib/types';

  export let connectionId: string;

  let days = '7';
  let request: AbortController | undefined;
  let state: BucketAnalytics | null = null;

  const notes = {
    unconfigured: 'Token Analytics belum dikonfigurasi. Minta admin menyiapkannya.',
    unauthorized: 'Cloudflare menolak token Analytics. Minta admin memeriksa masa berlaku dan izin akun.',
    unavailable: 'Data Cloudflare Analytics belum bisa dimuat. Coba lagi.'
  };

  onDestroy(() => request?.abort());

  async function load(id: string, range: string) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    state = null;
    try {
      const response = await api(`/api/connections/${encodeURIComponent(id)}/analytics?days=${range}`, { signal: controller.signal });
      const data = await response.json() as BucketAnalytics;
      if (!controller.signal.aborted) state = data;
    } catch {
      if (!controller.signal.aborted) state = { status: 'unavailable' };
    }
  }

  function bars(points: AnalyticsPoint[]) {
    return points.map(({ label, value }) => ({ label, bytes: value }));
  }
</script>

<section aria-label="Cloudflare Analytics">
  <header>
    <div>
      <h3>Cloudflare Analytics</h3>
      <p>Operasi, ukuran objek, serta data unggah dan unduh dari Cloudflare.</p>
    </div>
    <label>
      <span>Rentang</span>
      <select bind:value={days} on:change={() => load(connectionId, days)}>
        <option value="1">24 jam</option>
        <option value="7">7 hari</option>
        <option value="30">30 hari</option>
      </select>
    </label>
    <button type="button" on:click={() => load(connectionId, days)} disabled={Boolean(request && !state)}>
      {state ? 'Muat ulang' : request ? 'Memuat…' : 'Tampilkan'}
    </button>
  </header>
  {#if state?.status === 'ready'}
    <p class="range">{formatDateTime(state.from)} – {formatDateTime(state.to)}. Grafik harian mengikuti UTC.</p>
    <div class="charts">
      <BarPanel title="Operasi R2" subtitle="Hingga 10 jenis operasi dengan jumlah permintaan terbanyak." bars={bars(state.operations.slice(0, 10))} formatValue={value => value.toLocaleString('id-ID')} emptyMessage="Belum ada data operasi pada rentang ini." />
      <BarPanel title="Ukuran objek" subtitle="Sampel ukuran terakhir yang tersedia untuk setiap hari." bars={bars(state.storage)} emptyMessage="Belum ada sampel ukuran pada rentang ini." />
      <BarPanel title="Bandwidth unduh" subtitle="Cloudflare hanya mencatat transfer mulai 100 KiB." bars={bars(state.downloads)} emptyMessage="Belum ada data unduhan pada rentang ini." />
      <BarPanel title="Bandwidth unggah" subtitle="Cloudflare hanya mencatat transfer mulai 100 KiB." bars={bars(state.uploads)} emptyMessage="Belum ada data unggahan pada rentang ini." />
    </div>
  {:else if state}
    <p class="range" role="status">{notes[state.status]}</p>
  {:else if request}
    <p class="range" role="status">Memuat data Cloudflare Analytics…</p>
  {/if}
</section>

<style>
  section {
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 10px;
  }

  header div {
    flex: 1 1 15rem;
  }

  h3 {
    font-size: 17px;
  }

  p, label {
    color: var(--ink-2);
  }

  label {
    display: grid;
    gap: 4px;
    font-size: 12px;
  }

  select, button {
    min-height: 36px;
    padding-inline: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--canvas);
    color: var(--ink);
  }

  .range {
    margin-block-start: 14px;
  }

  .charts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
    gap: 12px;
    margin-block-start: 14px;
  }
</style>
