<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import BarPanel from '$lib/BucketOverview/BarPanel.svelte';
  import { formatDateTime, formatSize, type ActivityEntry, type Metrics, type PendingUpload } from '$lib/types';

  export let metrics: Metrics | null = null;
  export let activity: ActivityEntry[] = [];
  export let uploads: PendingUpload[] = [];
  export let loading = false;
  export let scanning = false;
  export let canWrite = false;
  export let capacityWarningBytes = 0;

  export let onScan: () => void = () => {};
  export let onStopScan: () => void = () => {};
  export let onReload: () => void = () => {};
  export let onResume: (upload: PendingUpload) => void = () => {};
  export let onAbort: (upload: PendingUpload) => void = () => {};

  const activityLabel: Record<string, string> = {
    'object.uploaded': 'File diunggah',
    'object.copied': 'File disalin',
    'object.deleted': 'File dihapus',
    'limits.updated': 'Limit diperbarui',
    'key.created': 'Kunci akses dibuat',
    'key.revoked': 'Kunci akses dicabut'
  };

  function usagePercent(): number {
    if (!capacityWarningBytes || !metrics?.storage_bytes) return 0;
    return Math.min(100, Math.round((metrics.storage_bytes / capacityWarningBytes) * 100));
  }
</script>

<section class="dashboard" aria-label="Ringkasan bucket">
  <div class="stat-row">
    <div class="stat">
      <span class="label">Total objek</span>
      <p class="value">{metrics?.updated_at ? metrics.object_count.toLocaleString('id-ID') : '—'}</p>
      <p class="note">{metrics?.updated_at ? 'objek terbaca pada pemindaian terakhir' : 'Belum ada pemindaian'}</p>
    </div>
    <div class="stat">
      <span class="label">Ukuran total</span>
      <p class="value">{metrics?.updated_at ? formatSize(metrics.storage_bytes) : '—'}</p>
      <p class="note">Dijumlahkan dari setiap objek</p>
    </div>
    <div class="stat">
      <span class="label">Upload tertunda</span>
      <p class="value">{loading ? '—' : uploads.length >= 30 ? '30+' : uploads.length}</p>
      <p class="note">Sesi upload aplikasi dan gateway</p>
    </div>
    <div class="stat">
      <span class="label">Pemindaian terakhir</span>
      <p class="value small">{metrics?.updated_at ? formatDateTime(metrics.updated_at) : 'Belum pernah'}</p>
      <p class="note">{scanning ? `${metrics?.scan_count.toLocaleString('id-ID') || 0} objek dibaca sejauh ini` : 'Angka bisa berubah sampai pemindaian berikutnya'}</p>
    </div>
  </div>

  {#if capacityWarningBytes}
    <div class="capacity">
      <div class="capacity-head">
        <strong>Ambang peringatan {formatSize(capacityWarningBytes)}</strong>
        <span>{usagePercent()}% terpakai</span>
      </div>
      <div class="track" role="progressbar" aria-label="Penggunaan terhadap ambang peringatan" aria-valuemin="0" aria-valuemax="100" aria-valuenow={usagePercent()}>
        <div class="fill" class:over={(metrics?.storage_bytes || 0) >= capacityWarningBytes} style="--share: {usagePercent()}%"></div>
      </div>
      <p>
        {(metrics?.storage_bytes || 0) >= capacityWarningBytes
          ? 'Penggunaan sudah melewati ambang peringatan. Ambang ini tidak membatasi kapasitas R2.'
          : 'Penggunaan masih di bawah ambang peringatan.'}
      </p>
    </div>
  {/if}

  <div class="scan">
    <div class="scan-words">
      <h3>{scanning ? 'Pemindaian berjalan' : 'Pindai ulang data bucket'}</h3>
      <p>
        Pemindaian membaca daftar objek halaman demi halaman (maksimal 1.000 objek per permintaan) dan menambah operasi list R2. Hasilnya bukan snapshot atomik.
      </p>
    </div>
    <div class="scan-actions">
      <button class="ghost" on:click={onReload} disabled={loading}>
        <Icon name="refresh" size={15} />
        <span>Muat ulang</span>
      </button>
      {#if scanning}
        <button class="secondary" on:click={onStopScan}>Jeda</button>
      {:else}
        <button class="primary" on:click={onScan} disabled={loading}>{metrics?.scanning ? 'Lanjutkan pemindaian' : 'Pindai bucket'}</button>
      {/if}
    </div>
  </div>

  {#if metrics?.updated_at}
    <div class="chart-row">
      <BarPanel
        title="Penyimpanan objek"
        subtitle="Ukuran total objek yang terbaca dari daftar R2"
        bars={[{ label: 'Data tersimpan', bytes: metrics.storage_bytes }]}
      />
    </div>
  {/if}

  <div class="section-head">
    <h3>Upload belum selesai</h3>
    <span>Dari aplikasi ini dan gateway S3</span>
  </div>
  {#each uploads as upload (upload.id)}
    <div class="row">
      <div class="row-words">
        <strong>{upload.object_key}</strong>
        <small>{upload.source === 'gateway' ? 'S3 multipart' : formatSize(upload.size_bytes)} · {formatDateTime(upload.created_at)}</small>
      </div>
      {#if canWrite}
        {#if upload.source !== 'gateway'}
          <button class="ghost small" on:click={() => onResume(upload)} aria-label="Lanjutkan upload {upload.object_key}" title="Lanjutkan dengan file yang sama">
            <Icon name="upload" size={15} />
          </button>
        {/if}
        <button class="ghost small danger" on:click={() => onAbort(upload)} aria-label="Batalkan upload {upload.object_key}" title="Batalkan dan bersihkan">
          <Icon name="close" size={15} />
        </button>
      {/if}
    </div>
  {:else}
    <p class="empty">Tidak ada sesi upload yang tertunda.</p>
  {/each}

  <div class="section-head">
    <h3>Aktivitas aplikasi</h3>
    <span>30 kejadian terakhir</span>
  </div>
  {#each activity as entry, index (index)}
    <div class="row">
      <div class="row-words">
        <strong>{activityLabel[entry.action] || entry.action}</strong>
        <small>{entry.object_key || '—'}</small>
      </div>
      <time datetime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
    </div>
  {:else}
    <p class="empty">Aktivitas akan tercatat setelah bucket dipakai lewat aplikasi ini.</p>
  {/each}
</section>

<style>
  .dashboard {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .stat-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 16px;
  }

  .stat {
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .label {
    font-size: 12px;
    color: var(--ink-3);
  }

  .value {
    margin-top: 8px;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .value.small {
    font-size: 15px;
    letter-spacing: -0.01em;
    padding: 6px 0;
  }

  .note {
    margin-top: 6px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .capacity {
    padding: 16px 18px;
    border-radius: var(--r-panel);
    background: var(--sage);
    color: var(--sage-deep);
  }

  .capacity-head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
  }

  .capacity-head span {
    font-variant-numeric: tabular-nums;
    color: var(--sage-ink);
  }

  .capacity .track {
    height: 8px;
    margin: 12px 0 8px;
    border-radius: var(--r-pill);
    background: var(--sage-track);
    overflow: hidden;
  }

  .capacity .fill {
    width: var(--share);
    height: 100%;
    border-radius: var(--r-pill);
    background: var(--sage-fill);
  }

  .capacity .fill.over {
    background: var(--accent);
  }

  .capacity p {
    font-size: 12px;
    color: var(--sage-ink);
  }

  .scan {
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 16px 18px;
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .scan-words {
    min-width: 0;
    flex: 1;
  }

  .scan-words h3 {
    font-size: 14px;
    font-weight: 800;
    color: var(--ink);
  }

  .scan-words p {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  .scan-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
  }

  .ghost,
  .secondary,
  .primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 14px;
    border-radius: var(--r-control);
    font-size: 13px;
    font-weight: 800;
    white-space: nowrap;
  }

  .ghost {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink-2);
  }

  .ghost:hover:not(:disabled) {
    background: var(--sunken);
    color: var(--ink);
  }

  .ghost.small {
    min-width: 34px;
    min-height: 34px;
    padding: 0;
    justify-content: center;
  }

  .ghost.danger {
    color: var(--accent-deep);
  }

  .secondary {
    border: 0;
    background: var(--sunken);
    color: var(--ink-2);
  }

  .primary {
    border: 0;
    background: var(--accent);
    color: var(--accent-ink);
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .chart-row {
    display: grid;
    grid-template-columns: 1fr;
    gap: 20px;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin: 6px 0 -6px;
  }

  .section-head h3 {
    font-size: 14px;
    font-weight: 800;
    color: var(--ink);
  }

  .section-head span {
    font-size: 12px;
    color: var(--ink-3);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 0;
    border-top: 1px solid var(--line-soft);
  }

  .row-words {
    min-width: 0;
    flex: 1;
  }

  .row-words strong {
    display: block;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .row-words small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .row time {
    flex: none;
    font-size: 12px;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .empty {
    padding: 16px;
    border-radius: var(--r-control);
    background: var(--sunken);
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 900px) {
    .scan {
      flex-direction: column;
      align-items: flex-start;
      gap: 14px;
    }
  }
</style>
