<script lang="ts">
  import Icon from '$lib/Icon.svelte';
  import Dialog from '$lib/Dialog.svelte';

  export let open = false;
  export let busy = false;
  export let error = '';
  export let onSubmit: (values: { name: string; accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string; jurisdiction: string }) => void = () => {};

  let name = '';
  let accountId = '';
  let bucket = '';
  let accessKeyId = '';
  let secretAccessKey = '';
  let jurisdiction = '';
  let showSecret = false;
  let nameInput: HTMLInputElement;

  $: if (open) queueMicrotask(() => nameInput?.focus());
  $: if (!open) {
    name = '';
    accountId = '';
    bucket = '';
    accessKeyId = '';
    secretAccessKey = '';
    jurisdiction = '';
    showSecret = false;
  }

  $: valid = Boolean(name.trim() && accountId.trim() && bucket.trim() && accessKeyId.trim() && secretAccessKey.trim());

  function submit() {
    if (!valid || busy) return;
    onSubmit({ name, accountId, bucket, accessKeyId, secretAccessKey, jurisdiction });
  }
</script>

<Dialog {open} onClose={() => (open = false)} title="Hubungkan bucket" subtitle="Masukkan kredensial R2. Kunci disimpan terenkripsi dan tidak pernah dikirim balik ke browser.">
  {#if error}
    <p class="error" role="alert">{error}</p>
  {/if}
  <label>
    <span>NAMA KONEKSI</span>
    <input bind:this={nameInput} bind:value={name} placeholder="Foto & kenangan" autocomplete="off" required />
  </label>
  <label>
    <span>ACCOUNT ID</span>
    <input bind:value={accountId} placeholder="0123456789abcdef" autocomplete="off" spellcheck="false" required />
  </label>
  <label>
    <span>NAMA BUCKET</span>
    <input bind:value={bucket} placeholder="foto-kenangan" autocomplete="off" spellcheck="false" required />
  </label>
  <label>
    <span>ACCESS KEY ID</span>
    <input bind:value={accessKeyId} placeholder="AKIA…" autocomplete="off" spellcheck="false" required />
  </label>
  <label>
    <span>SECRET ACCESS KEY</span>
    <div class="secret">
      <input type={showSecret ? 'text' : 'password'} bind:value={secretAccessKey} placeholder="••••••••••••" autocomplete="off" spellcheck="false" required />
      <button type="button" class="reveal" on:click={() => (showSecret = !showSecret)}>{showSecret ? 'Sembunyikan' : 'Tampilkan'}</button>
    </div>
  </label>
  <fieldset>
    <legend>JURISDIKSI</legend>
    <div class="segmented">
      <button type="button" class:active={jurisdiction === ''} on:click={() => (jurisdiction = '')}>Default</button>
      <button type="button" class:active={jurisdiction === 'eu'} on:click={() => (jurisdiction = 'eu')}>Uni Eropa</button>
      <button type="button" class:active={jurisdiction === 'fedramp'} on:click={() => (jurisdiction = 'fedramp')}>FedRAMP</button>
    </div>
  </fieldset>
  <p class="note"><Icon name="lock" size={13} /> Kredensial dienkripsi AES-256-GCM dengan kunci server sebelum disimpan ke D1.</p>

  <div slot="footer">
    <button class="ghost" type="button" on:click={() => (open = false)} disabled={busy}>Batal</button>
    <button class="primary" type="button" on:click={submit} disabled={busy || !valid}>{busy ? 'Menghubungkan…' : 'Hubungkan'}</button>
  </div>
</Dialog>

<style>
  :global(dialog) :global(.body) {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }






  label > span,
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
    background: var(--canvas);
    font-size: 13px;
    color: var(--ink);
  }

  input::placeholder {
    color: var(--ink-3);
  }

  input:focus-visible {
    outline-offset: 1px;
  }

  .secret {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-right: 6px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--canvas);
  }

  .secret input {
    border: 0;
    background: none;
  }

  .secret input:focus-visible {
    outline: none;
  }

  .reveal {
    flex: none;
    min-height: 34px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    border: 0;
    background: none;
    font-size: 12px;
    font-weight: 800;
    color: var(--accent-deep);
  }

  .reveal:hover {
    text-decoration: underline;
  }

  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }

  .segmented {
    display: flex;
    gap: 4px;
    padding: 4px;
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

  .note {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .error {
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
  }

  .ghost,
  .primary {
    border-radius: var(--r-control);
  }

  .ghost {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink-2);
  }

  .ghost:hover:not(:disabled) {
    background: var(--sunken);
  }

  .primary {
    border: 0;
    background: var(--accent);
    color: var(--accent-ink);
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  @media (max-width: 520px) {
    .segmented button {
      font-size: 12px;
    }
  }
</style>
