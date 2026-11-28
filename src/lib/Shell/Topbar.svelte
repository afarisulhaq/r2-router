<script lang="ts">
  import Icon from '$lib/Icon.svelte';

  export let crumbs: { label: string; href?: string; onClick?: () => void }[] = [];
  export let meta = '';
</script>

<div class="topbar">
  <nav class="crumbs" aria-label="Breadcrumb">
    {#each crumbs as crumb, index}
      {#if index > 0}
        <span class="sep" aria-hidden="true">›</span>
      {/if}
      {#if crumb.href}
        <a href={crumb.href}>{crumb.label}</a>
      {:else if crumb.onClick}
        <button on:click={crumb.onClick}>{crumb.label}</button>
      {:else}
        <strong aria-current="page">{crumb.label}</strong>
      {/if}
    {/each}
    {#if crumbs.length === 0}
      <Icon name="cloud" size={16} />
      <strong>Ruang kerja</strong>
    {/if}
  </nav>
  {#if meta}<p class="meta">{meta}</p>{/if}
</div>

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 64px;
    padding-inline: var(--workspace-gutter);
    border-bottom: 1px solid var(--line-soft);
  }

  .crumbs {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .crumbs a,
  .crumbs button {
    display: inline-flex;
    align-items: center;
    min-height: 34px;
    margin-inline: -6px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    font: inherit;
    color: var(--ink-3);
    text-decoration: none;
  }

  .crumbs button:hover,
  .crumbs a:hover {
    background: var(--sunken);
    color: var(--ink);
  }

  .crumbs strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
    color: var(--ink-2);
  }

  .sep {
    color: var(--ink-3);
  }

  .meta {
    margin-left: auto;
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  @media (max-width: 900px) {
    .topbar {
      min-height: 52px;
    }

    .meta {
      display: none;
    }
  }
</style>
