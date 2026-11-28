<script lang="ts">
  import { page } from '$app/stores';
  import Icon from '$lib/Icon.svelte';
  import Notifications from '$lib/Shell/Notifications.svelte';
  import type { Connection, User } from '$lib/types';

  export let connections: Connection[] = [];
  export let selectedId: string | null = null;
  export let user: User | null = null;
  export let busy = false;

  $: path = $page.url.pathname;
  $: teamHere = path.startsWith('/team');
  $: bucketsHere = path === '/' && !selectedId;

  export let onHome: () => void = () => {};
  export let onOpen: (connection: Connection) => void = () => {};
  export let onConnect: () => void = () => {};
  export let onLogout: () => void = () => {};

  const tones = ['rose', 'sage', 'mint', 'amber'];
  const toneOf = (index: number) => tones[index % tones.length];
</script>

<aside class="sidebar" aria-label="Navigasi ruang kerja">
  <div class="head">
    <div class="brand-row">
      <button class="brand" on:click={onHome} disabled={busy} aria-label="R2 Hub — semua bucket">
        <span class="brand-mark" aria-hidden="true">r2</span>
        <span class="wordmark">R2 Hub</span>
      </button>
      <Notifications />
    </div>
    <div class="workspace">
      <span class="workspace-avatar" aria-hidden="true">R</span>
      <div class="workspace-words">
        <strong>Ruang kerjaku</strong>
        <small>Cloudflare R2</small>
      </div>
    </div>

    <nav class="nav" aria-label="Navigasi utama">
      <button class="nav-item" class:active={bucketsHere} aria-label="Semua bucket" on:click={onHome} disabled={busy} aria-current={bucketsHere ? 'page' : undefined}>
        <Icon name="grid" size={15} />
        <span>Semua bucket</span>
        <b>{connections.length}</b>
      </button>
      {#if user?.admin}
        <a class="nav-item" class:active={path === '/pools'} aria-label="Storage Pool" href="/pools" aria-current={path === '/pools' ? 'page' : undefined}>
          <Icon name="bucket" size={15} />
          <span>Storage Pool</span>
        </a>
        <a class="nav-item" class:active={teamHere} aria-label="Anggota tim" href="/team" aria-current={teamHere ? 'page' : undefined}>
          <Icon name="user" size={15} />
          <span>Anggota tim</span>
        </a>
      {/if}
    </nav>
  </div>

  <div class="bucket-list">
    <p class="list-label">KELOLA</p>
    <nav aria-label="Pintasan bucket">
      {#each connections as connection, index (connection.id)}
        <button
          class="bucket-item"
          class:active={selectedId === connection.id}
          on:click={() => onOpen(connection)}
          disabled={busy}
          aria-current={selectedId === connection.id ? 'page' : undefined}
        >
          <span class="dot tone-{toneOf(index)}" aria-hidden="true"></span>
          <span class="bucket-name">{connection.name}</span>
        </button>
      {:else}
        <p class="list-empty">Bucket yang dihubungkan akan muncul di sini.</p>
      {/each}
    </nav>
  </div>

  <div class="foot">
    <div class="divider" aria-hidden="true"></div>
    {#if user?.admin}
      <button class="connect" on:click={onConnect} disabled={busy}>
        <span aria-hidden="true">+</span>
        <span>Hubungkan bucket</span>
      </button>
    {/if}
    <div class="user-row">
      <span class="user-avatar" aria-hidden="true">{(user?.name || 'H').slice(0, 1).toUpperCase()}</span>
      <div class="user-words">
        <strong>{user?.name || 'Anggota'}</strong>
        <small>{user?.admin ? 'Admin workspace' : 'Anggota workspace'}</small>
      </div>
      {#if !user?.admin}
        <a class="foot-link" href="/account" aria-current={path === '/account' ? 'page' : undefined} aria-label="Pengaturan akun" title="Pengaturan akun"><Icon name="lock" size={16} /></a>
      {/if}
      <button class="foot-link" on:click={onLogout} disabled={busy} aria-label="Keluar dari akun" title="Keluar">Keluar</button>
    </div>
  </div>
</aside>

<style>
  .sidebar {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    width: 248px;
    height: 100dvh;
    flex: none;
    background: var(--sidebar);
  }

  .head {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 12px;
  }

  .brand-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 36px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--r-control);
    background: none;
    text-align: left;
  }

  .brand-mark {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-input);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 13px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  .wordmark {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .workspace {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 7px;
    border-radius: var(--r-control);
    background: var(--sunken);
  }

  .workspace-avatar {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-chip);
    background: var(--sage);
    color: var(--sage-ink);
    font-size: 13px;
    font-weight: 800;
  }

  .workspace-words strong,
  .workspace-words small,
  .user-words strong,
  .user-words small {
    display: block;
    line-height: 16px;
  }

  .workspace-words strong {
    font-size: 13px;
    font-weight: 800;
    color: var(--ink);
  }

  .workspace-words small {
    font-size: 12px;
    color: var(--ink-3);
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .nav-item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 9px;
    min-height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-control);
    background: none;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 700;
    text-decoration: none;
    text-align: left;
  }

  .nav-item:hover:not(:disabled) {
    background: var(--sidebar-hover);
  }

  .nav-item.active {
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-weight: 800;
  }

  .nav-item b {
    margin-left: auto;
    min-width: 20px;
    padding: 1px 5px;
    border-radius: var(--r-sm);
    background: var(--sunken);
    color: var(--ink-3);
    font-size: 11px;
    font-weight: 700;
    text-align: center;
  }

  .nav-item.active b {
    background: var(--surface);
    color: var(--accent-deep);
  }

  .bucket-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 14px 8px;
    scrollbar-width: thin;
    scrollbar-color: var(--scroll-thumb) transparent;
  }

  .list-label {
    margin-bottom: 12px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--ink-2);
  }

  .bucket-item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 9px;
    min-height: 34px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-2);
    font-size: 13px;
    font-weight: 600;
    text-align: left;
  }

  .bucket-item:hover:not(:disabled) {
    background: var(--sidebar-hover);
  }

  .bucket-item.active {
    background: var(--accent-soft);
    border-color: var(--accent-soft-line);
    color: var(--accent-deep);
    font-weight: 800;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--tone-dot, var(--ink-3));
  }

  .bucket-item.active .dot {
    background: var(--accent-deep);
  }

  .tone-rose {
    --tone-dot: var(--rose-ink);
  }
  .tone-sage {
    --tone-dot: var(--sage-ink);
  }
  .tone-mint {
    --tone-dot: var(--mint-ink);
  }
  .tone-amber {
    --tone-dot: var(--amber-ink);
  }

  .bucket-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .list-empty {
    padding: 4px 8px 12px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .foot {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0 14px 14px;
  }

  .divider {
    height: 1px;
    background: var(--line-firm);
  }

  .connect {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 38px;
    border: 0;
    border-radius: var(--r-input);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 13px;
    font-weight: 800;
  }

  .connect:hover:not(:disabled) {
    background: var(--accent-soft-hover);
  }

  .user-row {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .user-avatar {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--r-sm);
    background: var(--line);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 800;
  }

  .user-words {
    min-width: 0;
    flex: 1;
  }

  .user-words strong {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .user-words small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .foot-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 34px;
    min-width: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
  }

  .foot-link:hover:not(:disabled) {
    background: var(--sunken);
    color: var(--ink);
  }

  @media (max-width: 900px) {
    .sidebar {
      position: static;
      width: 100%;
      height: auto;
      flex-direction: row;
      align-items: center;
      gap: 12px;
      padding: 14px 12px;
      border-bottom: 1px solid var(--line);
      overflow-x: auto;
    }

    .head {
      flex-direction: row;
      align-items: center;
      gap: 12px;
      padding: 0;
    }

    .workspace,
    .bucket-list,
    .divider,
    .connect,
    .user-words,
    .user-avatar {
      display: none;
    }

    .nav {
      flex-direction: row;
      margin: 0;
    }

    .nav-item {
      min-height: 36px;
    }

    .nav-item span {
      display: none;
    }

    .nav-item b {
      margin: 0;
      min-width: 18px;
    }

    .brand {
      display: none;
    }

    .foot {
      flex-direction: row;
      align-items: center;
      gap: 8px;
      padding: 0;
      margin-left: auto;
    }

    .user-row {
      gap: 0;
      padding: 0;
    }
  }
</style>
