<script lang="ts">
  import { formatSize } from '$lib/types';

  export let title: string;
  export let subtitle = '';
  export let formatValue = formatSize;
  export let emptyMessage = 'Belum ada data untuk grafik ini; jalankan pemindaian bucket.';
  export let bars: { label: string; bytes: number }[] = [];
  $: max = Math.max(1, ...bars.map(bar => bar.bytes));
</script>

<section class="panel" aria-label={title}>
  <h3>{title}</h3>
  {#if subtitle}<p class="subtitle">{subtitle}</p>{/if}
  {#if bars.length}
    <div class="bars">
      {#each bars as bar, index (bar.label)}
        <div class="bar">
          <div class="bar-top">
            <span class="bar-label">{bar.label}</span>
            <span class="bar-value">{formatValue(bar.bytes)}</span>
          </div>
          <div class="track">
            <div class="fill tone-{index % 4}" style="--share: {(bar.bytes / max) * 100}%"></div>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <p class="empty">{emptyMessage}</p>
  {/if}
</section>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  h3 {
    font-size: 15px;
    font-weight: 800;
    color: var(--ink);
  }

  .subtitle {
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .bars {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 18px;
  }

  .bar-top {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 7px;
  }

  .bar-label {
    font-size: 12px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .bar-value {
    margin-left: auto;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .track {
    height: 8px;
    border-radius: var(--r-pill);
    background: var(--sunken);
    overflow: hidden;
  }

  .fill {
    width: var(--share);
    height: 100%;
    border-radius: var(--r-pill);
    background: var(--accent);
  }

  .tone-1 {
    background: var(--sage-fill);
  }
  .tone-2 {
    background: var(--mint-ink);
  }
  .tone-3 {
    background: var(--rose-ink);
  }

  .empty {
    margin-top: 18px;
    padding: 16px;
    border-radius: var(--r-control);
    background: var(--sunken);
    font-size: 12px;
    color: var(--ink-3);
  }
</style>
