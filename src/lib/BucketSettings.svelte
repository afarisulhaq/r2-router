<script lang="ts">
  import { formatDateTime, type Connection } from '$lib/types';

  export let connection: Connection | null = null;
  export let canManage = false;
  export let busy = false;
  export let maxFileMb = 50;
  export let capacityGb = 0;

  export let onSaveLimits: (limits: { maxFileMb: number; capacityGb: number }) => void = () => {};
  export let onRefreshMetrics: () => void = () => {};
  export let onRemove: () => void = () => {};

  let maxFile = String(maxFileMb || 50);
  let capacity = String(capacityGb || 0);
  let confirmRemove = false;

  $: dirty = Number(maxFile) !== Number(maxFileMb || 50) || Number(capacity) !== Number(capacityGb || 0);
</script>

<div class="settings">
  {#if canManage}
    <section class="panel" aria-label="Batasan bucket">
      <h3>Batasan upload</h3>
      <p class="hint">Dipakai sebagai penjaga di aplikasi ini, bukan kuota R2. Kredensial akun tetap bisa menembus batas ini lewat tool S3.</p>
      <div class="fields">
        <label>
          <span>Ukuran file maksimum (MB)</span>
          <input type="number" min="1" step="1" bind:value={maxFile} />
        </label>
        <label>
          <span>Ambang peringatan kapasitas (GB)</span>
          <input type="number" min="0" step="1" bind:value={capacity} />
        </label>
      </div>
      <div class="actions">
        <button class="primary" on:click={() => onSaveLimits({ maxFileMb: Number(maxFile), capacityGb: Number(capacity) })} disabled={busy || !dirty}>Simpan batasan</button>
        <button class="ghost" on:click={() => { maxFile = String(maxFileMb || 50); capacity = String(capacityGb || 0); }} disabled={busy || !dirty}>Batalkan</button>
      </div>
    </section>
  {/if}

  <section class="panel" aria-label="Detail koneksi">
    <h3>Detail koneksi</h3>
    <dl class="facts">
      <div><dt>Nama koneksi</dt><dd>{connection?.name || '—'}</dd></div>
      <div><dt>Nama bucket</dt><dd class="mono">{connection?.bucket || '—'}</dd></div>
      <div><dt>Account ID</dt><dd class="mono">{connection?.account_id || '—'}</dd></div>
      <div><dt>Jurisdiksi</dt><dd>{connection?.jurisdiction || 'default'}</dd></div>
      <div><dt>Dihubungkan</dt><dd>{formatDateTime(connection?.created_at)}</dd></div>
      <div><dt>Kredensial</dt><dd>Terenkripsi AES-256-GCM</dd></div>
    </dl>
    <button class="ghost" on:click={onRefreshMetrics} disabled={busy}>Segarkan metrik</button>
  </section>

  {#if canManage}
    <section class="panel danger" aria-label="Zona berbahaya">
      <h3>Hapus koneksi</h3>
      <p class="hint">
        Menghapus koneksi hanya mencabut akses dari aplikasi ini. Objek di bucket R2 tidak ikut terhapus, dan kredensial akan dihapus dari D1.
      </p>
      {#if confirmRemove}
        <div class="actions">
          <button class="danger-button" on:click={onRemove} disabled={busy}>Ya, hapus koneksi</button>
          <button class="ghost" on:click={() => (confirmRemove = false)} disabled={busy}>Batal</button>
        </div>
      {:else}
        <button class="ghost danger-ghost" on:click={() => (confirmRemove = true)} disabled={busy}>Hapus koneksi bucket</button>
      {/if}
    </section>
  {/if}
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .panel {
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .panel.danger {
    border-color: var(--danger-line);
    background: var(--accent-wash);
  }

  h3 {
    font-size: 15px;
    font-weight: 800;
    color: var(--ink);
  }

  .hint {
    max-width: 62ch;
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 14px;
    margin-top: 16px;
  }

  label span {
    display: block;
    margin-bottom: 6px;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-3);
  }

  input {
    width: 100%;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--canvas);
    font-size: 13px;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  input:focus-visible {
    outline-offset: 1px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 16px;
  }

  .primary,
  .ghost,
  .danger-button {
    min-height: 38px;
    padding: 0 16px;
    border-radius: var(--r-control);
    font-size: 13px;
    font-weight: 800;
  }

  .primary {
    border: 0;
    background: var(--accent);
    color: var(--accent-ink);
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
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

  .danger-ghost {
    margin-top: 14px;
    border-color: var(--danger-line);
    color: var(--accent-deep);
  }

  .danger-button {
    border: 0;
    background: var(--accent-deep);
    color: var(--accent-ink);
  }

  .danger-button:hover:not(:disabled) {
    background: var(--accent-deeper);
  }

  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 14px 24px;
    margin: 16px 0 18px;
  }

  .facts dt {
    font-size: 12px;
    color: var(--ink-3);
  }

  .facts dd {
    margin: 3px 0 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .facts .mono {
    font-family: var(--mono);
    font-weight: 400;
  }
</style>
