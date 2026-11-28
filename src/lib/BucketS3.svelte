<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import { formatDate, type Connection, type S3Key } from '$lib/types';

  export let connection: Connection | null = null;
  export let keys: S3Key[] = [];
  export let endpoint = '';
  export let busy = false;
  export let canManage = false;
  export let copied: string | null = null;

  export let onCopy: (text: string, field: string) => void = () => {};
  export let onCreateKey: () => void = () => {};
  export let onRevokeKey: (key: S3Key) => void = () => {};

  $: bucket = connection?.bucket || '';
  $: region = connection?.jurisdiction === 'eu' ? 'auto (EU)' : 'auto';
  $: snippet = `aws s3 ls s3://${bucket} --endpoint-url ${endpoint}`;
</script>

<div class="s3">
  <section class="endpoint" aria-label="Endpoint S3">
    <div class="endpoint-top">
      <span class="label">ENDPOINT S3</span>
      <span class="chip">Path style</span>
    </div>
    <div class="endpoint-value">
      <code>{endpoint}</code>
      <button class="copy" on:click={() => onCopy(endpoint, 'endpoint')}>{copied === 'endpoint' ? 'Tersalin' : 'Salin'}</button>
    </div>
    <dl class="endpoint-meta">
      <div><dt>Region</dt><dd>{region}</dd></div>
      <div><dt>Signature</dt><dd>v4</dd></div>
      <div><dt>Bucket</dt><dd class="mono">{bucket}</dd></div>
    </dl>
  </section>

  <section class="keys" aria-label="Kunci akses S3">
    <div class="keys-head">
      <div>
        <h3>Kunci akses</h3>
        <p>Dipakai tool S3 atau CI. Secret hanya ditampilkan sekali saat dibuat.</p>
      </div>
      {#if canManage}
        <button class="primary" on:click={onCreateKey} disabled={busy}>Buat kunci akses</button>
      {/if}
    </div>

    {#each keys as key (key.access_key_id)}
      <div class="key-row" class:revoked={key.revoked}>
        <span class="key-tile" aria-hidden="true"><Icon name="key" size={15} /></span>
        <div class="key-words">
          <strong>{key.name || 'Tanpa nama'}</strong>
          <code>{key.access_key_id}</code>
        </div>
        <span class="chip">{key.permission === 'read' ? 'Baca saja' : 'Baca & tulis'}</span>
        <span class="key-date">{key.revoked ? 'Dicabut' : `Dibuat ${formatDate(key.created_at)}`}</span>
        {#if canManage && !key.revoked}
          <button class="ghost small" on:click={() => onRevokeKey(key)} disabled={busy} aria-label="Cabut kunci {key.access_key_id}" title="Cabut kunci">
            <Icon name="trash" size={15} />
          </button>
        {/if}
      </div>
    {:else}
      <p class="empty">Belum ada kunci akses untuk bucket ini.</p>
    {/each}
  </section>

  <section class="snippet" aria-label="Contoh perintah AWS CLI">
    <div class="snippet-head">
      <span class="label">COBA DARI TERMINAL</span>
      <button class="copy ghost-copy" on:click={() => onCopy(snippet, 'snippet')}>{copied === 'snippet' ? 'Tersalin' : 'Salin'}</button>
    </div>
    <pre><code>{snippet}</code></pre>
    <p class="snippet-note">Jalankan <code class="inline">aws configure</code> dengan access key yang dibuat di atas, atau set variabel <code class="inline">AWS_ACCESS_KEY_ID</code> dan <code class="inline">AWS_SECRET_ACCESS_KEY</code> sebelum perintah ini.</p>
  </section>
</div>

<style>
  .s3 {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .label {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }

  .endpoint {
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .endpoint-top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .chip {
    padding: 4px 8px;
    border-radius: var(--r-chip);
    background: var(--sunken);
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-2);
    white-space: nowrap;
  }

  .endpoint-top .chip {
    margin-left: auto;
  }

  .endpoint-value {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 12px;
    padding: 12px 14px;
    border-radius: var(--r-control);
    background: var(--sunken);
  }

  .endpoint-value code {
    min-width: 0;
    flex: 1;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .copy {
    flex: none;
    min-height: 34px;
    padding: 0 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 800;
  }

  .copy:hover {
    background: var(--canvas);
    color: var(--ink);
  }

  .endpoint-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 32px;
    margin-top: 16px;
  }

  .endpoint-meta div {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .endpoint-meta dt {
    font-size: 12px;
    color: var(--ink-3);
  }

  .endpoint-meta dd {
    margin: 0;
    font-size: 12px;
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .endpoint-meta .mono {
    font-family: var(--mono);
    font-weight: 400;
  }

  .keys {
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .keys-head {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 8px;
  }

  .keys-head h3 {
    font-size: 15px;
    font-weight: 800;
    color: var(--ink);
  }

  .keys-head p {
    margin-top: 4px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .primary {
    flex: none;
    margin-left: auto;
    min-height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 800;
    white-space: nowrap;
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .key-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 0;
    border-top: 1px solid var(--line-soft);
  }

  .key-row.revoked {
    opacity: 0.6;
  }

  .key-tile {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-sm);
    background: var(--sunken);
    color: var(--ink-2);
    flex: none;
  }

  .key-words {
    min-width: 0;
    flex: 1;
  }

  .key-words strong {
    display: block;
    font-size: 13px;
    font-weight: 800;
    color: var(--ink);
  }

  .key-words code {
    display: block;
    margin-top: 2px;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .key-date {
    font-size: 12px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .ghost.small {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--accent-deep);
    flex: none;
  }

  .ghost.small:hover:not(:disabled) {
    background: var(--accent-soft);
  }

  .empty {
    margin-top: 8px;
    padding: 14px 16px;
    border-radius: var(--r-control);
    background: var(--sunken);
    font-size: 12px;
    color: var(--ink-3);
  }

  .snippet {
    padding: 18px 20px;
    border-radius: var(--r-panel);
    background: var(--code-bg);
    color: var(--code-ink);
  }

  .snippet-head {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 12px;
  }

  .snippet .label {
    color: var(--code-label);
  }

  .ghost-copy {
    margin-left: auto;
    border-color: var(--code-line);
    background: none;
    color: var(--code-ink);
  }

  .ghost-copy:hover {
    background: var(--code-line);
    color: var(--code-ink);
  }

  pre {
    margin: 0;
    padding: 14px;
    border-radius: var(--r-input);
    background: var(--code-bg);
    overflow-x: auto;
  }

  pre code {
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.7;
    color: var(--code-ink);
    white-space: pre;
  }

  .snippet-note {
    margin-top: 12px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--code-muted);
  }

  .snippet-note .inline {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--code-ink);
  }

  @media (max-width: 900px) {
    .keys-head {
      flex-direction: column;
      gap: 12px;
    }

    .primary {
      margin-left: 0;
      width: 100%;
    }

    .key-date,
    .key-row .chip {
      display: none;
    }
  }
</style>
