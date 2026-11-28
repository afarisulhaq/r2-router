<script lang="ts">
  import { onMount } from 'svelte';
  import Dialog from '$lib/Dialog.svelte';
  import { api, type ObjectItem } from '$lib/types';
  import { previewLimit, readTextPreview } from '$lib/preview';

  export let item: ObjectItem;
  export let href: string;
  export let onClose: () => void;

  let text = '';
  let loading = true;
  let error = '';

  onMount(() => {
    const request = new AbortController();
    async function load() {
      try {
        const response = await api(href, { signal: request.signal });
        text = await readTextPreview(response);
      } catch (cause) {
        if (!request.signal.aborted) error = cause instanceof Error ? cause.message : 'Pratinjau tidak dapat dimuat.';
      } finally {
        loading = false;
      }
    }
    load();
    return () => request.abort();
  });
</script>

<Dialog open title="Pratinjau file" subtitle={item.key} width="760px" {onClose}>
  {#if loading}
    <p role="status">Memuat pratinjau…</p>
  {:else if error}
    <p role="alert">{error}</p>
  {:else if text}
    <pre>{text}</pre>
  {:else}
    <p>File teks kosong.</p>
  {/if}
  <div class="actions">
    <a {href}>Unduh file</a>
    <small>Pratinjau teks hingga {previewLimit / 1024} KiB.</small>
  </div>
</Dialog>

<style>
  pre {
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: var(--sunken);
    color: var(--ink);
    font: 12px/1.6 var(--mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    margin-top: 12px;
    color: var(--ink-3);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: 34px;
    color: var(--accent-deep);
    font-weight: 800;
  }
</style>
