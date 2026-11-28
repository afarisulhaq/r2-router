<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import Icon from '$lib/Icon.svelte';
  import Notice from '$lib/Shell/Notice.svelte';
  import AppShell from '$lib/Shell/AppShell.svelte';
  import Topbar from '$lib/Shell/Topbar.svelte';
  import { loadConnections, loadSession } from '$lib/session';
  import { api, initials, type Connection, type User } from '$lib/types';
  import { serverUser } from '$lib/user';

  export let data: import('./$types').PageData;

  let user: User | null | undefined = undefined;
  $: user = serverUser(data);
  let connections: Connection[] = [];
  let busy = false;
  let message = '';

  let currentPassword = '';
  let newPassword = '';
  let confirmPassword = '';

  onMount(async () => {
    connections = await loadConnections(fetch);
    if (!user) user = (await loadSession(fetch)).user;
  });

  async function save() {
    if (newPassword !== confirmPassword) {
      message = 'Konfirmasi kata sandi berbeda.';
      return;
    }
    busy = true;
    message = '';
    try {
      const response = await fetch('/api/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (!response.ok) {
        const payload = (await response.json()) as { message?: string };
        throw new Error(payload.message || 'Kata sandi gagal disimpan.');
      }
      currentPassword = newPassword = confirmPassword = '';
      await goto('/');
    } catch (error) {
      message = (error as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

{#snippet mainContent()}
  <Topbar crumbs={[{ label: 'Ruang kerja', onClick: () => goto('/') }, { label: 'Akun' }]} meta={user?.email || ''} />
  <main>
    <header class="page-header">
      <div>
        <h1>{user?.mustChangePassword ? 'Sandi baru, ruang baru' : 'Pengaturan akun'}</h1>
        <p class="sub">{user?.name} · {user?.email}</p>
      </div>
      <span class="chip" class:sage={user?.admin}>{user?.admin ? 'Admin workspace' : 'Anggota workspace'}</span>
    </header>

    {#if message}
      <Notice tone="danger">{message}</Notice>
    {/if}

    <section class="card">
      <div class="card-head">
        <span class="symbol" aria-hidden="true"><Icon name="lock" size={18} /></span>
        <div>
          <h2>Kata sandi</h2>
          <p>Minimal 16 karakter dan berbeda dari kata sandi sebelumnya.</p>
        </div>
      </div>

      {#if user?.admin}
        <Notice tone="info">Password admin dikelola lewat APP_PASSWORD pada Worker secret, bukan di halaman ini.</Notice>
      {:else}
        {#if user?.mustChangePassword}
          <Notice tone="info">Ganti kata sandi sementara sebelum mulai menggunakan bucket.</Notice>
        {/if}

        <form on:submit|preventDefault={save}>
          <label>
            <span>KATA SANDI SAAT INI</span>
            <input type="password" name="currentPassword" autocomplete="current-password" bind:value={currentPassword} required />
          </label>
          <div class="pair">
            <label>
              <span>KATA SANDI BARU</span>
              <input type="password" name="newPassword" autocomplete="new-password" minlength="16" maxlength="1024" bind:value={newPassword} required />
            </label>
            <label>
              <span>ULANGI KATA SANDI BARU</span>
              <input type="password" name="confirmPassword" autocomplete="new-password" minlength="16" maxlength="1024" bind:value={confirmPassword} required />
            </label>
          </div>
          <button class="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kata sandi'}</button>
        </form>
      {/if}
    </section>

    <section class="card">
      <div class="card-head">
        <span class="symbol" aria-hidden="true"><Icon name="user" size={18} /></span>
        <div>
          <h2>Identitas</h2>
          <p>Dipakai di baris pengguna, aktivitas, dan daftar anggota tim.</p>
        </div>
      </div>
      <div class="ident">
        <span class="avatar" aria-hidden="true">{initials(user?.name || 'Anggota')}</span>
        <div class="ident-words">
          <strong>{user?.name}</strong>
          <small>{user?.email}</small>
        </div>
      </div>
    </section>

    <p class="footnote">Sesi berakhir otomatis setelah 8 jam. Mengganti kata sandi mencabut sesi login lain di perangkat lain.</p>
  </main>
{/snippet}

<svelte:head><title>Akun · R2 Hub</title></svelte:head>

<AppShell
  {user}
  {connections}
  {busy}
  onHome={() => goto('/')}
  onOpen={connection => goto(`/?bucket=${connection.id}`)}
  onConnect={() => goto('/?connect=1')}
  onLogin={() => location.reload()}
  onLogout={async () => {
    await api('/api/session', { method: 'DELETE' });
    location.assign('/');
  }}
  main={mainContent}
/>

<style>
  main {
    max-width: 780px;
    margin: 0 auto;
    width: 100%;
    padding: 30px 40px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-header {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .page-header > div {
    min-width: 0;
    flex: 1;
  }

  h1 {
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.2;
    color: var(--ink);
  }

  .sub {
    margin-top: 6px;
    font-size: 13px;
    color: var(--ink-3);
  }

  .chip {
    display: inline-flex;
    align-items: center;
    min-height: 26px;
    padding: 0 10px;
    border-radius: var(--r-chip);
    background: var(--sunken);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }

  .chip.sage {
    background: var(--sage);
    color: var(--sage-ink);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: var(--pad-panel);
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
  }

  .card-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .symbol {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: var(--r-control);
    background: var(--accent-soft);
    color: var(--accent-deep);
  }

  .card-head h2 {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .card-head p {
    margin-top: 3px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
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
    min-height: 42px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--canvas);
    font-size: 13px;
    color: var(--ink);
  }

  input:focus {
    border-color: var(--accent);
    background: var(--surface);
  }

  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .primary {
    align-self: flex-start;
    min-height: 40px;
    padding: 0 18px;
    border: 0;
    border-radius: var(--r-control);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 800;
  }

  .primary:hover:not(:disabled) {
    background: var(--accent-deep);
  }

  .primary:disabled {
    opacity: 0.6;
  }

  .ident {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px;
    border: 1px solid var(--line-soft);
    border-radius: var(--r-card);
    background: var(--sunken);
  }

  .avatar {
    display: grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    border-radius: var(--r-control);
    background: var(--surface);
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 800;
  }

  .ident-words {
    min-width: 0;
  }

  .ident-words strong {
    display: block;
    font-size: 14px;
    font-weight: 800;
    color: var(--ink);
  }

  .ident-words small {
    display: block;
    margin-top: 2px;
    font-size: 13px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .footnote {
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  @media (max-width: 700px) {
    main {
      padding: 20px;
    }

    .page-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
    }

    .card {
      padding: 18px;
    }

    .pair {
      grid-template-columns: 1fr;
    }

    .primary {
      width: 100%;
    }
  }
</style>
