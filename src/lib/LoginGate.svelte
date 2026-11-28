<script lang="ts">
  import Icon from '$lib/Icon.svelte';

  export let onSuccess: () => void = () => {};

  let email = '';
  let password = '';
  let showPassword = false;
  let busy = false;
  let error = '';

  async function submit() {
    if (busy) return;
    if (!password) {
      error = 'Kata sandi wajib diisi.';
      return;
    }
    busy = true;
    error = '';
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim() || 'admin', password })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(payload.message || `Masuk gagal (${response.status}).`);
      }
      onSuccess();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Masuk · R2 Hub</title></svelte:head>

<div class="gate">
  <header class="strip">
    <span class="brand-mark" aria-hidden="true">r2</span>
    <span class="wordmark">R2 Hub</span>
  </header>

  <main class="center">
    <section class="card" aria-labelledby="login-title">
      <h1 id="login-title">Masuk ke ruang kerja</h1>
      <p class="lede">Kelola bucket R2, file, dan kunci akses dari satu tempat.</p>

      <form on:submit|preventDefault={submit}>
        <label>
          <span>EMAIL ATAU ADMIN</span>
          <input bind:value={email} placeholder="admin" autocomplete="username" spellcheck="false" />
        </label>

        <label>
          <span>KATA SANDI</span>
          <div class="secret">
            <input type={showPassword ? 'text' : 'password'} bind:value={password} placeholder="••••••••" autocomplete="current-password" required />
            <button type="button" class="reveal" on:click={() => (showPassword = !showPassword)} aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}>
              {showPassword ? 'Sembunyikan' : 'Tampilkan'}
            </button>
          </div>
        </label>

        {#if error}
          <p class="error" role="alert">{error}</p>
        {/if}

        <button class="primary" type="submit" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
      </form>

      <p class="note"><Icon name="lock" size={13} /> Sesi berakhir otomatis setelah 8 jam. <a href="/account">Punya akun tim?</a></p>
    </section>
  </main>

  <footer class="strip foot">
    <span>Cloudflare R2 · D1</span>
    <span>Data bucket tetap di akun Cloudflare kamu</span>
  </footer>
</div>

<style>
  .gate {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    background: var(--canvas);
  }

  .strip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 20px 28px;
  }

  .brand-mark {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: var(--r-input);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 15px;
    font-weight: 800;
  }

  .wordmark {
    font-size: 17px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .center {
    display: grid;
    place-items: center;
    flex: 1;
    padding: 24px;
  }

  .card {
    width: min(440px, 100%);
    padding: 28px;
    border: 1px solid var(--line);
    border-radius: var(--r-dialog);
    background: var(--surface);
    box-shadow: var(--shadow);
  }

  h1 {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--ink);
  }

  .lede {
    margin-top: 6px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 22px;
  }

  label > span {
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
    padding-right: 8px;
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

  .primary {
    min-height: 44px;
    border: 0;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 14px;
    font-weight: 800;
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .error {
    padding: 10px 12px;
    border-radius: var(--r-input);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
  }

  .note {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .note a {
    display: inline-flex;
    align-items: center;
    min-height: 34px;
    padding-inline: 6px;
    margin-inline: -6px;
    border-radius: var(--r-sm);
    font-weight: 700;
    color: var(--accent-deep);
  }

  .note a:hover {
    background: var(--accent-soft);
  }

  .foot {
    justify-content: space-between;
    border-top: 1px solid var(--line-soft);
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 560px) {
    .card {
      padding: 22px;
    }

    .foot {
      flex-direction: column;
      gap: 4px;
    }
  }
</style>
