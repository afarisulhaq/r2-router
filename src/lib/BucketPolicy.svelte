<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '$lib/Icon.svelte';
  import { api } from '$lib/types';

  export let connectionId: string;
  export let bucket: string;

  type Policy = {
    configured: boolean;
    revision?: string;
    managed?: { enabled: boolean; prefix: string; days: number | null } | null;
    external?: { id: string; enabled: boolean; prefix: string }[];
  };

  let kind = 'lifecycle';
  let policy: Policy | null = null;
  let enabled = false;
  let prefix = '';
  let days: number | undefined = 30;
  let confirmation = '';
  let busy = false;
  let message = '';
  let failure = false;

  async function fetchPolicy(update = false) {
    busy = true;
    failure = false;
    message = '';
    try {
      const response = await api(`/api/connections/${encodeURIComponent(connectionId)}/policy?kind=${kind}`, update ? {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, prefix, days, confirmation, revision: policy?.revision })
      } : {});
      policy = await response.json() as Policy;
      enabled = policy.managed?.enabled ?? false;
      prefix = policy.managed?.prefix ?? '';
      days = policy.managed?.days ?? 30;
      confirmation = '';
      if (update) message = 'Aturan tersimpan di Cloudflare.';
    } catch (cause) {
      message = cause instanceof Error ? cause.message : 'Aturan tidak dapat dimuat.';
      failure = true;
    } finally {
      busy = false;
    }
  }

  onMount(() => fetchPolicy());
</script>

<section class="panel" aria-label="Lifecycle dan retensi">
  <div class="panel-head">
    <span class="panel-icon" aria-hidden="true"><Icon name="lock" size={18} /></span>
    <span class="panel-label">
      <span class="panel-title">Lifecycle dan retensi</span>
      <span class="panel-meta">Atur kapan objek dihapus atau dikunci.</span>
    </span>
  </div>
  <div class="panel-body">
    <div class="actions">
      <label>
        <span>Jenis aturan</span>
        <select bind:value={kind} disabled={busy} on:change={() => { policy = null; fetchPolicy(); }}>
          <option value="lifecycle">Hapus otomatis</option>
          <option value="lock">Kunci retensi</option>
        </select>
      </label>
      <button type="button" on:click={() => fetchPolicy()} disabled={busy}>Muat ulang aturan</button>
    </div>
    {#if busy}<p role="status">Menghubungi Cloudflare…</p>{/if}
    {#if message}<p role={failure ? 'alert' : 'status'}>{message}</p>{/if}
    {#if policy?.configured === false}
      <p>Token pengelolaan aturan R2 belum dikonfigurasi.</p>
    {:else if policy?.configured}
      <form on:submit|preventDefault={() => fetchPolicy(true)}>
        <p>
          {kind === 'lifecycle'
            ? 'Cloudflare akan menghapus objek yang mencapai usia aturan. Objek lama yang cocok juga dapat terhapus.'
            : 'Cloudflare akan memblokir penimpaan dan penghapusan objek yang memenuhi aturan retensi.'}
        </p>
        <label class="enabled"><input type="checkbox" bind:checked={enabled} disabled={busy} /> Aktifkan aturan yang dikelola R2 Hub</label>
        <div class="fields">
          <label><span>Awalan objek (kosong untuk seluruh bucket)</span><input bind:value={prefix} maxlength="1024" disabled={busy} /></label>
          <label><span>{kind === 'lifecycle' ? 'Hapus setelah (hari)' : 'Lindungi selama (hari)'}</span><input type="number" bind:value={days} min="1" max="36500" step="1" required disabled={busy} /></label>
        </div>
        <label>
          <span>Ketik {bucket} untuk mengonfirmasi</span>
          <input bind:value={confirmation} required autocomplete="off" disabled={busy} />
        </label>
        <button type="submit" disabled={busy || confirmation !== bucket}>Simpan aturan</button>
      </form>
      {#if policy.external?.length}
        <div class="external">
          <h4>Aturan yang dikelola di Cloudflare ({policy.external.length})</h4>
          <ul>
            {#each policy.external as rule (rule.id)}
              <li>{rule.id} · {rule.prefix || 'Seluruh bucket'} · {rule.enabled ? 'Aktif' : 'Nonaktif'}</li>
            {/each}
          </ul>
        </div>
      {/if}
    {/if}
  </div>
</section>

<style>
  p {
    margin-block: 8px;
    color: var(--ink-2);
  }

  .actions, .enabled {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
    margin-block: 10px;
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: 10px;
  }

  form {
    display: grid;
    justify-items: start;
    gap: 10px;
  }

  label:not(.enabled) {
    display: grid;
    gap: 4px;
    width: 100%;
    max-width: 360px;
    font-size: 12px;
  }

  .fields, .fields label {
    width: 100%;
  }

  .actions label {
    width: auto;
  }

  input:not([type='checkbox']), select, button {
    min-height: 36px;
    padding-inline: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--canvas);
    color: var(--ink);
  }

  input {
    min-width: 0;
    accent-color: var(--accent);
  }

  button[type='submit'] {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .external {
    margin-block-start: 16px;
    padding: 12px 14px;
    border: 1px solid var(--line-soft);
    border-radius: var(--r-control);
    background: var(--canvas);
  }

  .external h4 {
    font-size: 12px;
    font-weight: 800;
    color: var(--ink);
  }

  ul {
    margin: 6px 0 0;
    padding: 0;
    list-style: none;
  }

  li {
    margin-block-start: 6px;
    overflow-wrap: anywhere;
    font-size: 12px;
  }
</style>
