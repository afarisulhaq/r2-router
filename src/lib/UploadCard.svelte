<script lang="ts">
  import Icon from '$lib/Icon.svelte';

  export let name = '';
  export let percent = 0;
  export let meta = '';
  export let cancelling = false;
  export let canCancel = true;
  export let onCancel: () => void = () => {};
</script>

<div class="transfer" role="status" aria-live="polite">
  <div class="top">
    <span class="tile" aria-hidden="true"><Icon name="upload" size={15} /></span>
    <div class="words">
      <strong>{name}</strong>
      <small>{meta}</small>
    </div>
    <span class="percent">{percent}%</span>
    {#if canCancel}
      <button class="cancel" on:click={onCancel} disabled={cancelling}>{cancelling ? 'Membatalkan…' : 'Batalkan'}</button>
    {/if}
  </div>
  <div class="track" role="progressbar" aria-label="Progres unggah {name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
    <div class="fill" style="--share: {Math.min(100, Math.max(0, percent))}%"></div>
  </div>
</div>

<style>
  .transfer {
    margin: 14px 16px;
    padding: 14px;
    border-radius: var(--r-control);
    background: var(--sage);
    color: var(--sage-ink);
  }

  .top {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .tile {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-sm);
    background: var(--sage-chip);
    color: var(--sage-ink);
    flex: none;
  }

  .words {
    min-width: 0;
    flex: 1;
  }

  .words strong {
    display: block;
    font-size: 13px;
    font-weight: 800;
    color: var(--sage-deep);
    overflow-wrap: anywhere;
  }

  .words small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--sage-ink);
  }

  .percent {
    font-size: 17px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--sage-ink);
  }

  .cancel {
    min-height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: var(--sage-chip);
    color: var(--sage-ink);
    font-size: 12px;
    font-weight: 800;
    white-space: nowrap;
  }

  .cancel:hover:not(:disabled) {
    background: var(--sage-chip-hover);
  }

  .track {
    height: 6px;
    margin-top: 12px;
    border-radius: var(--r-pill);
    background: var(--sage-track);
    overflow: hidden;
  }

  .fill {
    width: var(--share);
    height: 100%;
    border-radius: var(--r-pill);
    background: var(--sage-fill);
    transition: width 0.2s ease;
  }

  @media (max-width: 600px) {
    .percent {
      font-size: 15px;
    }
  }
</style>
