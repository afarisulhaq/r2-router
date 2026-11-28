<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '$lib/Icon.svelte';
  import { api, formatDateTime } from '$lib/types';

  export let members: { id: string; name: string; disabled: number }[] = [];

  type Recipient = { userId: string; capacity: boolean; failure: boolean };
  type AuditEntry = { id: string; createdAt: string; actor: string; action: string; subject: string; detail: string | null };

  let recipients: Record<string, Recipient> = {};
  let recipientsLoaded = false;
  let recipientsBusy = false;
  let recipientMessage = '';
  let recipientError = false;
  let auditEntries: AuditEntry[] = [];
  let nextAudit: string | null = null;
  let auditLoaded = false;
  let auditBusy = false;
  let auditError = '';
  let webhook: { configured: boolean; pending: number } | null = null;
  let webhookBusy = false;
  let webhookMessage = '';
  let webhookError = false;

  async function loadWebhook(deliver = false) {
    webhookBusy = true;
    webhookMessage = '';
    webhookError = false;
    try {
      if (deliver) {
        const delivery = await (await api('/api/notifications/webhook', { method: 'POST' })).json() as { sent: number; retry: number };
        webhookMessage = `${delivery.sent} terkirim, ${delivery.retry} dijadwalkan ulang.`;
      }
      webhook = await (await api('/api/notifications/webhook')).json();
    } catch (cause) {
      webhookMessage = cause instanceof Error ? cause.message : 'Status webhook tidak dapat dimuat.';
      webhookError = true;
    } finally {
      webhookBusy = false;
    }
  }

  const actions: Record<string, string> = {
    'member.created': 'Anggota dibuat',
    'member.disabled': 'Anggota dinonaktifkan',
    'member.enabled': 'Anggota diaktifkan',
    'member.password_reset': 'Kata sandi anggota direset',
    'member.access_updated': 'Izin bucket diperbarui',
    'connection.created': 'Bucket dihubungkan',
    'connection.deleted': 'Koneksi bucket dihapus',
    'connection.limits_updated': 'Batas dan ambang diperbarui',
    'connection.policy_updated': 'Aturan lifecycle atau retensi diperbarui',
    'connection.quota_updated': 'Kuota diperbarui',
    'key.created': 'Key gateway dibuat',
    'key.revoked': 'Key gateway dicabut',
    'notifications.recipients_updated': 'Penerima notifikasi diperbarui'
  };

  $: choices = [{ id: 'admin', name: 'Admin workspace' }, ...members.filter(member => !member.disabled)];

  async function loadRecipients() {
    recipientsBusy = true;
    recipientMessage = '';
    recipientError = false;
    try {
      const data = await (await api('/api/notifications/recipients')).json() as { recipients: Recipient[] };
      recipients = Object.fromEntries(data.recipients.map(row => [row.userId, { ...row, capacity: Boolean(row.capacity), failure: Boolean(row.failure) }]));
      recipientsLoaded = true;
    } catch (cause) {
      recipientMessage = cause instanceof Error ? cause.message : 'Penerima tidak dapat dimuat.';
      recipientError = true;
    } finally {
      recipientsBusy = false;
    }
  }

  function changeRecipient(userId: string, kind: 'capacity' | 'failure', enabled: boolean) {
    const previous = recipients[userId] ?? { userId, capacity: false, failure: false };
    recipients = { ...recipients, [userId]: { ...previous, [kind]: enabled } };
  }

  async function saveRecipients() {
    recipientsBusy = true;
    recipientMessage = '';
    recipientError = false;
    try {
      const active = new Set(choices.map(({ id }) => id));
      await api('/api/notifications/recipients', { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipients: Object.values(recipients).filter(row => active.has(row.userId)) }) });
      recipientMessage = 'Penerima notifikasi disimpan.';
    } catch (cause) {
      recipientMessage = cause instanceof Error ? cause.message : 'Penerima tidak dapat disimpan.';
      recipientError = true;
    } finally {
      recipientsBusy = false;
    }
  }

  async function loadAudit(cursor: string | null = null) {
    auditBusy = true;
    auditError = '';
    try {
      const data = await (await api('/api/audit' + (cursor ? '?' + new URLSearchParams({ before: cursor }) : ''))).json() as { entries: AuditEntry[]; next: string | null };
      auditEntries = cursor ? [...auditEntries, ...data.entries] : data.entries;
      nextAudit = data.next;
      auditLoaded = true;
    } catch (cause) {
      auditError = cause instanceof Error ? cause.message : 'Riwayat tidak dapat dimuat.';
    } finally {
      auditBusy = false;
    }
  }

  type Tab = 'recipients' | 'audit' | 'webhook';
  const tabs: { id: Tab; label: string; meta: string }[] = [
    { id: 'recipients', label: 'Penerima notifikasi', meta: 'Pilih siapa yang menerima peringatan bucket.' },
    { id: 'audit', label: 'Riwayat administrasi', meta: 'Tinjau perubahan anggota dan akses.' },
    { id: 'webhook', label: 'Webhook bucket', meta: 'Lihat status pengiriman peristiwa bucket.' }
  ];
  let tab: Tab = 'recipients';
  $: current = tabs.find(item => item.id === tab) ?? tabs[0];

  function selectTab(next: Tab) {
    tab = next;
    if (next === 'recipients' && !recipientsLoaded && !recipientsBusy) loadRecipients();
    if (next === 'audit' && !auditLoaded && !auditBusy) loadAudit();
    if (next === 'webhook' && !webhook && !webhookBusy) loadWebhook();
  }

  onMount(() => selectTab('recipients'));
</script>

<section class="panel" aria-label="Operasi tim">
  <div class="panel-head">
    <span class="panel-icon" aria-hidden="true"><Icon name="bell" size={18} /></span>
    <span class="panel-label">
      <span class="panel-title">Notifikasi dan riwayat</span>
      <span class="panel-meta">{current.meta}</span>
    </span>
  </div>

  <div class="panel-tabs" role="tablist" aria-label="Operasi tim">
    {#each tabs as item (item.id)}
      <button type="button" class="panel-tab" role="tab" id="ops-tab-{item.id}" aria-selected={tab === item.id}
        aria-controls="ops-panel-{item.id}" on:click={() => selectTab(item.id)}>{item.label}</button>
    {/each}
  </div>

  <div class="panel-body" role="tabpanel" id="ops-panel-{tab}" aria-labelledby="ops-tab-{tab}">
    {#if tab === 'recipients'}
      <p>Anggota menerima notifikasi dalam aplikasi untuk bucket yang masih bisa mereka akses.</p>
      {#if recipientsLoaded}
        <form on:submit|preventDefault={saveRecipients}>
          {#each choices as choice (choice.id)}
            <fieldset>
              <legend>{choice.name}</legend>
              <label><input type="checkbox" checked={recipients[choice.id]?.capacity || false} on:change={event => changeRecipient(choice.id, 'capacity', event.currentTarget.checked)} /> Ambang kapasitas</label>
              <label><input type="checkbox" checked={recipients[choice.id]?.failure || false} on:change={event => changeRecipient(choice.id, 'failure', event.currentTarget.checked)} /> Kegagalan perubahan objek</label>
            </fieldset>
          {/each}
          <button type="submit" class="solid" disabled={recipientsBusy}>Simpan penerima</button>
        </form>
      {:else if recipientsBusy}
        <p role="status">Memuat penerima…</p>
      {:else}
        <button type="button" on:click={loadRecipients}>Muat penerima</button>
      {/if}
      {#if recipientMessage}<p role={recipientError ? 'alert' : 'status'}>{recipientMessage}</p>{/if}
    {:else if tab === 'audit'}
      {#if auditError}<p role="alert">{auditError}</p>{/if}
      {#if auditBusy && !auditLoaded}
        <p role="status">Memuat riwayat…</p>
      {:else if auditLoaded && !auditEntries.length}
        <p>Belum ada perubahan yang tercatat.</p>
      {:else if auditEntries.length}
        <ol>
          {#each auditEntries as entry (entry.id)}
            <li>
              <strong>{actions[entry.action] ?? entry.action}</strong>
              <p>{entry.subject} · {entry.actor} · {formatDateTime(entry.createdAt)}</p>
              {#if entry.detail}<pre>{entry.detail}</pre>{/if}
            </li>
          {/each}
        </ol>
      {/if}
      <div class="buttons">
        <button type="button" on:click={() => loadAudit()} disabled={auditBusy}>Muat ulang riwayat</button>
        {#if nextAudit}<button type="button" on:click={() => loadAudit(nextAudit)} disabled={auditBusy}>Tampilkan lagi</button>{/if}
      </div>
    {:else}
      {#if webhook}
        <p>{webhook.pending} peristiwa kapasitas atau kegagalan menunggu pengiriman. Antrean menyimpan peristiwa hingga 30 hari.</p>
        {#if !webhook.configured}<p>Alamat HTTPS dan secret webhook belum dikonfigurasi.</p>{/if}
      {:else if webhookBusy}
        <p role="status">Memuat status webhook…</p>
      {/if}
      {#if webhookMessage}<p role={webhookError ? 'alert' : 'status'}>{webhookMessage}</p>{/if}
      <div class="buttons">
        <button type="button" on:click={() => loadWebhook()} disabled={webhookBusy}>Periksa antrean</button>
        {#if webhook?.configured}
          <button type="button" on:click={() => loadWebhook(true)} disabled={webhookBusy || !webhook.pending}>Kirim antrean webhook</button>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  p {
    margin-block: 5px;
    font-size: 12px;
    color: var(--ink-2);
  }

  form, ol {
    display: grid;
    justify-items: start;
    gap: 10px;
    margin-block: 12px;
  }

  ol {
    padding: 0;
    list-style: none;
  }

  fieldset, li {
    width: 100%;
    min-width: 0;
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    overflow-wrap: anywhere;
  }

  label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    margin-inline-end: 12px;
  }

  legend {
    font-weight: 700;
  }

  pre {
    max-height: 160px;
    margin-block-start: 6px;
    padding: 8px 10px;
    border-radius: var(--r-sm);
    background: var(--sunken);
    font-size: 11px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .solid {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-block-start: 8px;
  }

  button {
    min-height: 36px;
    padding-inline: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--canvas);
    color: var(--ink);
  }
</style>
