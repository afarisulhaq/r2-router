<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import { formatSize, type Connection } from '$lib/types';

  type Measurement = { objects: number; bytes: number; updated_at: string | null };

  export let connections: Connection[];
  export let stats: Record<string, Measurement>;

  // Satu bucket fisik bisa punya beberapa koneksi; hitung sekali dari pemindaian terbaru.
  $: latest = (() => {
    const buckets = new Map<string, Measurement | undefined>();
    for (const { id, account_id, jurisdiction, bucket } of connections) {
      const key = JSON.stringify([account_id.toLowerCase(), jurisdiction, bucket]);
      const next = stats[id];
      const previous = buckets.get(key);
      if (!buckets.has(key) || (next?.updated_at ?? '') > (previous?.updated_at ?? '')) buckets.set(key, next);
    }
    return [...buckets.values()];
  })();
  $: measured = latest.filter(item => item?.updated_at);
  $: bytes = measured.reduce((total, item) => total + (item?.bytes ?? 0), 0);
  $: objects = measured.reduce((total, item) => total + (item?.objects ?? 0), 0);
</script>

<div class="usage" aria-label="Penggunaan workspace">
  <span class="icon" aria-hidden="true"><Icon name="cloud" size={16} /></span>
  {#if measured.length}
    <span><strong>{formatSize(bytes)}</strong> terpakai</span>
    <span class="dot" aria-hidden="true">·</span>
    <span><strong>{objects.toLocaleString('id-ID')}</strong> objek</span>
    <span class="dot" aria-hidden="true">·</span>
    <span><strong>{latest.length}</strong> bucket</span>
  {:else}
    <span>Belum ada bucket yang dipindai.</span>
  {/if}
</div>

<style>
  .usage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-block-end: 18px;
    padding: 12px 18px;
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
    font-size: 13px;
    color: var(--ink-2);
  }

  .icon {
    display: grid;
    place-items: center;
    inline-size: 30px;
    block-size: 30px;
    border-radius: var(--r-sm);
    background: var(--accent-soft);
    color: var(--accent-deep);
  }

  strong {
    color: var(--ink);
    font-weight: 800;
  }

  .dot {
    color: var(--ink-3);
  }
</style>
