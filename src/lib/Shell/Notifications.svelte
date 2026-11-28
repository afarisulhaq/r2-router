<script lang="ts">
  import Dialog from '$lib/Dialog.svelte';
  import Icon from '$lib/Icon.svelte';
  import { api, formatDateTime } from '$lib/types';

  type Entry = { id: string; kind: 'capacity' | 'failure'; bucket: string; createdAt: string; readAt: string | null };

  let opened = false;
  let busy = false;
  let error = '';
  let entries: Entry[] = [];

  async function load(markRead = false) {
    busy = true;
    error = '';
    try {
      if (markRead) await api('/api/notifications', { method: 'PATCH' });
      const data = await (await api('/api/notifications')).json() as { entries: Entry[] };
      entries = data.entries;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Notifikasi gagal dimuat.';
    } finally {
      busy = false;
    }
  }
</script>

<button class="trigger" type="button" aria-label="Notifikasi" title="Notifikasi" on:click={() => { opened = true; load(); }}>
  <Icon name="bell" size={16} />
</button>

<Dialog bind:open={opened} title="Notifikasi" onClose={() => (opened = false)}>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if busy && !entries.length}
    <p role="status">Memuat notifikasi…</p>
  {:else if !entries.length && !error}
    <p>Belum ada notifikasi.</p>
  {:else if entries.length}
    <ul>
      {#each entries as entry (entry.id)}
        <li class:unread={!entry.readAt}>
          <strong>{entry.bucket} · {entry.kind === 'capacity' ? 'Ambang kapasitas tercapai' : 'Perubahan objek gagal'}</strong>
          <p>{formatDateTime(entry.createdAt)}{entry.readAt ? '' : ' · Belum dibaca'}</p>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="actions">
    <button type="button" on:click={() => load()} disabled={busy}>Muat ulang</button>
    {#if entries.some(entry => !entry.readAt)}
      <button type="button" on:click={() => load(true)} disabled={busy}>Tandai sudah dibaca</button>
    {/if}
  </div>
</Dialog>

<style>
  button {
    min-height: 34px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: var(--surface);
    color: var(--ink-2);
  }

  button:hover:not(:disabled) {
    color: var(--ink);
    background: var(--sunken);
  }

  .trigger {
    display: grid;
    place-items: center;
    width: 34px;
    flex: none;
  }

  ul {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 8px;
  }

  li {
    padding: 8px 10px;
    overflow-wrap: anywhere;
  }

  .unread {
    border-radius: var(--r-sm);
    background: var(--sunken);
  }

  p {
    color: var(--ink-2);
    font-size: 12px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-block-start: 12px;
  }

  .actions button {
    padding-inline: 10px;
  }
</style>
