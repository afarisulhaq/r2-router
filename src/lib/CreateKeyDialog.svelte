<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import Dialog from '$lib/Dialog.svelte';

  export let open = false;
  export let busy = false;
  export let error = '';
  export let endpoint = '';
  export let secret: { name: string; accessKeyId: string; secretAccessKey: string; endpoint: string } | null = null;

  export let onClose: () => void = () => {};
  export let onSubmit: (values: { name: string; permission: 'read' | 'write' }) => void = () => {};
  export let onCopy: (text: string, field: string) => void = () => {};
  export let copied: string | null = null;

  let name = '';
  let permission: 'read' | 'write' = 'read';
  let nameInput: HTMLInputElement;

  $: if (!open) {
    name = '';
    permission = 'read';
  }

</script>

<Dialog {open} onClose={onClose} title={secret ? 'Simpan secret ini' : 'Buat kunci akses'} subtitle={secret ? `Secret kunci ${secret.name} hanya tampil sekali. Simpan sekarang, aplikasi tidak bisa menampilkannya lagi.` : 'Kunci ini dipakai tool S3 atau pipeline. Secret hanya tampil sekali setelah dibuat.'}>
  {#if secret}
    <div class="secret-body">
      <p class="field-label">ACCESS KEY ID</p>
      <div class="secret-row">
        <code>{secret.accessKeyId}</code>
        <button type="button" class="copy" on:click={() => onCopy(secret.accessKeyId, 'access')}>{copied === 'access' ? 'Tersalin' : 'Salin'}</button>
      </div>
      <p class="field-label">SECRET ACCESS KEY</p>
      <div class="secret-row">
        <code>{secret.secretAccessKey}</code>
        <button type="button" class="copy" on:click={() => onCopy(secret.secretAccessKey, 'secret')}>{copied === 'secret' ? 'Tersalin' : 'Salin'}</button>
      </div>
      <p class="warn"><Icon name="info" size={14} /> Pakai bersama endpoint <code class="inline">{secret.endpoint}</code> dari tab S3.</p>
    </div>
  {:else}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <label>
      <span>NAMA KUNCI</span>
      <input bind:this={nameInput} bind:value={name} placeholder="ci-situs-statis" autocomplete="off" required />
    </label>
    <fieldset>
      <legend>IZIN</legend>
      <div class="segmented">
        <button type="button" class:active={permission === 'read'} on:click={() => (permission = 'read')}>Hanya baca</button>
        <button type="button" class:active={permission === 'write'} on:click={() => (permission = 'write')}>Baca & tulis</button>
      </div>
    </fieldset>
    <div class="hint">
      <Icon name="info" size={14} />
      <span>Endpoint: <code>{endpoint}</code></span>
    </div>
  {/if}

  <div slot="footer">
    {#if secret}
      <button class="primary" on:click={onClose}>Sudah saya simpan</button>
    {:else}
      <button class="ghost" on:click={onClose} disabled={busy}>Batal</button>
      <button class="primary" on:click={() => onSubmit({ name, permission })} disabled={busy || !name.trim()}>{busy ? 'Membuat…' : 'Buat kunci'}</button>
    {/if}
  </div>
</Dialog>

<style>
  :global(dialog) :global(.body) {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .secret-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  label > span,
  .field-label,
  legend {
    display: block;
    margin-bottom: 6px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }

  input {
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--sunken);
    font-size: 13px;
    color: var(--ink);
  }

  input:focus-visible {
    border-color: var(--accent);
    background: var(--surface);
  }

  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }

  .segmented {
    display: flex;
    gap: 3px;
    padding: 3px;
    border-radius: var(--r-control);
    background: var(--sunken);
  }

  .segmented button {
    flex: 1;
    min-height: 34px;
    border: 0;
    border-radius: var(--r-chip);
    background: none;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink-2);
  }

  .segmented button.active {
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow-sm);
  }

  .hint {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--sunken);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .hint code {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink);
  }

  .error {
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
  }

  .field-label + .secret-row {
    margin-top: -6px;
  }

  .secret-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--code-bg);
  }

  .secret-row code {
    flex: 1;
    min-width: 0;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--code-ink);
    overflow-wrap: anywhere;
  }

  .copy {
    flex: none;
    min-height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--r-sm);
    background: var(--code-chip);
    color: var(--code-ink);
    font-size: 12px;
    font-weight: 800;
  }

  .copy:hover {
    background: var(--code-chip-hover);
  }

  .warn {
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--amber);
    color: var(--amber-ink);
    font-size: 12px;
    line-height: 1.5;
    font-weight: 700;
  }

  .warn .inline {
    font-family: var(--mono);
    font-size: 11px;
  }

  .ghost,
  .primary {
    border: 0;
  }

  .ghost {
    background: var(--sunken);
    color: var(--ink-2);
  }

  .primary {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }
</style>
