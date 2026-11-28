<script lang="ts">
  export let tone: 'info' | 'danger' = 'info';
</script>

<div class="notice {tone}" role={tone === 'danger' ? 'alert' : 'status'}>
  <slot />
  {#if $$slots.dismiss}
    <span class="dismiss"><slot name="dismiss" /></span>
  {/if}
</div>

<style>
  .notice {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 16px;
    border-radius: var(--r-control);
    border: 1px solid var(--line);
    background: var(--surface);
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .notice.info {
    border-color: var(--sage-line);
    background: var(--sage);
    color: var(--sage-deep);
  }

  .notice.danger {
    border-color: var(--danger-line);
    background: var(--accent-soft);
    color: var(--accent-deep);
  }

  .dismiss {
    margin-left: auto;
    flex: none;
  }

  .dismiss :global(button) {
    padding: 0;
    border: 0;
    background: none;
    font-size: 12px;
    font-weight: 800;
    color: inherit;
    text-decoration: underline;
  }
</style>
