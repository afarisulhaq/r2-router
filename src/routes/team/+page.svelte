<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import Icon from '$lib/Icon.svelte';
  import Dialog from '$lib/Dialog.svelte';
  import Notice from '$lib/Shell/Notice.svelte';
  import { serverUser } from '$lib/user';
  import TeamOperations from '$lib/TeamOperations.svelte';
  import AppShell from '$lib/Shell/AppShell.svelte';
  import Topbar from '$lib/Shell/Topbar.svelte';
  import { loadConnections, loadSession } from '$lib/session';
  import type { PageData } from './$types';
  import { api, initials, type Connection, type User } from '$lib/types';

  type Member = { id: string; name: string; email: string; disabled: number; must_change_password: number };
  type Grant = { user_id: string; connection_id: string; permission: string };

  export let data: PageData;

  let user: User | null | undefined = undefined;
  $: user = serverUser(data);
  let connections: Connection[] = [];
  let members: Member[] = [];
  let grants: Grant[] = [];

  $: buckets = connections.map(connection => ({ id: connection.id, name: connection.name }));
  let loading = true;
  let busy = false;
  let message = '';
  let tone: 'info' | 'danger' = 'info';

  let name = '';
  let email = '';
  let password = '';
  let activeMember: Member | null = null;
  let access: Record<string, string> = {};
  let resetPassword = '';

  let memberOpen = false;
  let accessOpen = false;
  let resetOpen = false;

  function notify(text: string, kind: 'info' | 'danger' = 'info') {
    message = text;
    tone = kind;
  }

  async function refresh() {
    const payload = (await (await api('/api/users')).json()) as { users: Member[]; access: Grant[] };
    members = payload.users;
    grants = payload.access;
    connections = await loadConnections(fetch);
  }

  onMount(async () => {
    const session = await loadSession(fetch);
    user = session.user;
    try {
      await refresh();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      loading = false;
    }
  });

  async function createMember() {
    busy = true;
    message = '';
    try {
      await api('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, password })
      });
      name = email = password = '';
      memberOpen = false;
      await refresh();
      notify('Anggota dibuat. Atur izin bucket, lalu sampaikan kredensial sementara secara pribadi.');
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      busy = false;
    }
  }

  function openAccess(member: Member) {
    activeMember = member;
    access = Object.fromEntries(buckets.map(connection => [connection.id, grants.find(grant => grant.user_id === member.id && grant.connection_id === connection.id)?.permission || '']));
    message = '';
    accessOpen = true;
  }

  async function saveAccess() {
    if (!activeMember) return;
    busy = true;
    try {
      await api(`/api/users/${activeMember.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ access: Object.entries(access).filter(([, permission]) => permission).map(([connectionId, permission]) => ({ connectionId, permission })) })
      });
      await refresh();
      accessOpen = false;
      notify('Izin bucket diperbarui.');
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      busy = false;
    }
  }

  async function toggleMember(member: Member) {
    if (!confirm(`${member.disabled ? 'Aktifkan' : 'Nonaktifkan'} akun ${member.name}? Sesi lama akan dicabut.`)) return;
    busy = true;
    try {
      await api(`/api/users/${member.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disabled: !member.disabled })
      });
      await refresh();
      notify(member.disabled ? `${member.name} diaktifkan kembali.` : `${member.name} dinonaktifkan.`);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      busy = false;
    }
  }

  function openReset(member: Member) {
    activeMember = member;
    resetPassword = '';
    message = '';
    resetOpen = true;
  }

  async function logout() {
    busy = true;
    try {
      await api('/api/session', { method: 'DELETE' });
    } finally {
      location.assign('/');
    }
  }

  function openBucket(connection: Connection) {
    goto(`/?bucket=${connection.id}`);
  }

  async function resetMemberPassword() {
    if (!activeMember) return;
    busy = true;
    try {
      await api(`/api/users/${activeMember.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: resetPassword })
      });
      resetPassword = '';
      resetOpen = false;
      await refresh();
      notify('Sandi sementara diperbarui dan sesi lama dicabut. Sampaikan sandi secara pribadi.');
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      busy = false;
    }
  }
</script>

{#snippet mainContent()}
  <Topbar crumbs={[{ label: 'Ruang kerja', onClick: () => goto('/') }, { label: 'Anggota tim' }]} meta={user?.email || ''} />
  <main>
  <header class="page-header">
    <div>
      <h1>Ruang untuk tim</h1>
      <p class="sub">Atur anggota dan akses bucket dalam workspace ini.</p>
    </div>
    <button class="primary" on:click={() => { message = ''; memberOpen = true; }} disabled={busy}>
      <span aria-hidden="true">+</span>
      <span>Buat anggota</span>
    </button>
  </header>

  {#if message && !memberOpen && !accessOpen && !resetOpen}
    <Notice {tone}>{message}<button slot="dismiss" on:click={() => (message = '')}>Tutup</button></Notice>
  {/if}

  <section class="stats" aria-label="Ringkasan tim">
    <div class="stat">
      <span class="stat-label">Anggota</span>
      <strong>{members.length + 1}</strong>
      <small>{members.filter(member => !member.disabled).length + 1} aktif</small>
    </div>
    <div class="stat">
      <span class="stat-label">Bucket</span>
      <strong>{buckets.length}</strong>
      <small>Terhubung di workspace</small>
    </div>
    <div class="stat">
      <span class="stat-label">Izin diberikan</span>
      <strong>{grants.length}</strong>
      <small>Pasangan anggota × bucket</small>
    </div>
    <div class="stat">
      <span class="stat-label">Perlu tindakan</span>
      <strong>{members.filter(member => member.disabled || member.must_change_password).length}</strong>
      <small>Nonaktif atau sandi sementara</small>
    </div>
  </section>

  <section class="member-list" aria-label="Anggota workspace">
    <div class="list-head">
      <h2>Anggota</h2>
      <p>Admin tidak bisa dihapus; password-nya dikelola Worker secret.</p>
    </div>

    <div class="member-row admin">
      <span class="avatar" aria-hidden="true"><Icon name="lock" size={17} /></span>
      <div class="member-info">
        <strong>Admin workspace</strong>
        <small>Dikelola lewat Worker secret, bukan lewat undangan.</small>
      </div>
      <span class="chip sage">Admin</span>
    </div>

    {#each members as member (member.id)}
      <div class="member-row" class:off={member.disabled}>
        <span class="avatar" aria-hidden="true">{initials(member.name)}</span>
        <div class="member-info">
          <strong>{member.name}</strong>
          <small>{member.email}</small>
        </div>
        <span class="chip" class:off={member.disabled} class:sage={!member.disabled && !member.must_change_password}>
          {member.disabled ? 'Nonaktif' : member.must_change_password ? 'Sandi sementara' : 'Aktif'}
        </span>
        <span class="count" title="Bucket yang bisa diakses">{grants.filter(grant => grant.user_id === member.id).length} bucket</span>
        <div class="actions">
          <button class="icon" disabled={busy} on:click={() => openAccess(member)} aria-label="Atur izin bucket {member.name}" title="Atur izin bucket"><Icon name="bucket" size={16} /></button>
          <button class="icon" disabled={busy} on:click={() => openReset(member)} aria-label="Reset sandi {member.name}" title="Reset kata sandi"><Icon name="refresh" size={16} /></button>
          <button class="icon" disabled={busy} on:click={() => toggleMember(member)} aria-label={member.disabled ? `Aktifkan akun ${member.name}` : `Nonaktifkan akun ${member.name}`} title={member.disabled ? 'Aktifkan akun' : 'Nonaktifkan akun'}>
            <Icon name={member.disabled ? 'check' : 'close'} size={16} />
          </button>
        </div>
      </div>
    {/each}

    {#if loading}
      <p class="empty">Memuat anggota…</p>
    {:else if members.length === 0}
      <p class="empty">Belum ada anggota. Buat akun, lalu berikan akses ke bucket yang diperlukan.</p>
    {/if}
  </section>

  <section class="matrix" aria-label="Matriks akses">
    <div class="list-head">
      <h2>Akses bucket</h2>
      <p>Ringkasan siapa bisa membuka bucket apa. Ubah lewat tombol bucket pada tiap anggota.</p>
    </div>
    {#if buckets.length === 0}
      <p class="empty">Belum ada bucket terhubung.</p>
    {:else}
      <div class="matrix-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Anggota</th>
              {#each buckets as bucket (bucket.id)}
                <th scope="col">{bucket.name}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Admin</th>
              {#each buckets as bucket (bucket.id)}
                <td><span class="mark full">Penuh</span></td>
              {/each}
            </tr>
            {#each members as member (member.id)}
              <tr class:off={member.disabled}>
                <th scope="row">{member.name}</th>
                {#each buckets as bucket (bucket.id)}
                  {@const grant = grants.find(item => item.user_id === member.id && item.connection_id === bucket.id)}
                  <td>
                    {#if grant}
                      <span class="mark" class:full={grant.permission === 'write'}>{grant.permission === 'write' ? 'Tulis' : 'Baca'}</span>
                    {:else}
                      <span class="mark none" aria-label="Tanpa akses">—</span>
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>

  <TeamOperations {members} />

  <p class="footnote">Izin baca mencakup daftar dan unduh file. Izin tulis menambahkan upload dan hapus objek. Pengaturan koneksi dan batasan tetap dikelola admin.</p>
  </main>
{/snippet}

<svelte:head><title>Anggota tim · R2 Hub</title></svelte:head>

<AppShell
  {user}
  {connections}
  busy={busy}
  onHome={() => goto('/')}
  onOpen={openBucket}
  onConnect={() => goto('/?connect=1')}
  onLogin={() => location.reload()}
  onLogout={logout}
  main={mainContent}
/>

<Dialog bind:open={memberOpen} title="Kenalan dengan anggota baru" subtitle="Akun hanya dapat mengakses bucket yang kamu izinkan." onClose={() => (memberOpen = false)}>
  {#if message && tone === 'danger'}
    <Notice tone="danger">{message}</Notice>
  {/if}
  <form class="fields" on:submit|preventDefault={createMember}>
    <label>
      <span>NAMA</span>
      <input bind:value={name} name="name" required maxlength="100" />
    </label>
    <label>
      <span>EMAIL</span>
      <input bind:value={email} name="email" type="email" autocomplete="off" required />
    </label>
    <label>
      <span>KATA SANDI SEMENTARA</span>
      <input bind:value={password} name="password" type="password" autocomplete="new-password" required minlength="16" maxlength="1024" />
      <small>Minimal 16 karakter. Anggota wajib menggantinya saat pertama masuk.</small>
    </label>
    <button class="primary" disabled={busy}>{busy ? 'Membuat…' : 'Buat anggota'}</button>
  </form>
</Dialog>

<Dialog bind:open={accessOpen} title={`Bucket untuk ${activeMember?.name || 'anggota'}`} subtitle="Pilih izin setiap bucket. Perubahan berlaku pada permintaan berikutnya." onClose={() => (accessOpen = false)}>
  {#if message && tone === 'danger'}
    <Notice tone="danger">{message}</Notice>
  {/if}
  <form class="fields" on:submit|preventDefault={saveAccess}>
    {#each buckets as connection (connection.id)}
      <label class="permission-field">
        <span>{connection.name}</span>
        <select bind:value={access[connection.id]}>
          <option value="">Tanpa akses</option>
          <option value="read">Hanya baca</option>
          <option value="write">Baca & tulis</option>
        </select>
      </label>
    {:else}
      <p class="hint">Belum ada bucket. Hubungkan bucket dulu dari halaman utama.</p>
    {/each}
    <button class="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan izin'}</button>
  </form>
</Dialog>

<Dialog bind:open={resetOpen} title={`Sandi baru untuk ${activeMember?.name || 'anggota'}`} subtitle="Sesi login lama akan dicabut. Anggota wajib mengganti sandi sementara ini saat masuk." onClose={() => (resetOpen = false)}>
  {#if message && tone === 'danger'}
    <Notice tone="danger">{message}</Notice>
  {/if}
  <form class="fields" on:submit|preventDefault={resetMemberPassword}>
    <label>
      <span>KATA SANDI SEMENTARA</span>
      <input type="password" name="resetPassword" autocomplete="new-password" bind:value={resetPassword} minlength="16" maxlength="1024" required />
    </label>
    <button class="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan sandi sementara'}</button>
  </form>
</Dialog>

<style>
  main {
    padding-block: 30px 32px;
    padding-inline: var(--workspace-gutter);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-header {
    display: flex;
    align-items: center;
    gap: 20px;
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

  .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    margin-left: auto;
    padding: 0 16px;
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

  .member-list {
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
    overflow: hidden;
  }

  .member-row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 16px 20px;
    border-bottom: 1px solid var(--line-soft);
  }

  .member-row:last-child {
    border-bottom: 0;
  }

  .member-row.admin {
    background: var(--sunken);
  }

  .member-row.off {
    opacity: 0.62;
  }

  .avatar {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex: none;
    border-radius: var(--r-control);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 800;
  }

  .member-row.admin .avatar {
    background: var(--sage);
    color: var(--sage-ink);
  }

  .member-info {
    min-width: 0;
    flex: 1;
  }

  .member-info strong {
    display: block;
    font-size: 13px;
    font-weight: 800;
    color: var(--ink);
  }

  .member-info small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .chip {
    flex: none;
    padding: 4px 9px;
    border-radius: var(--r-chip);
    background: var(--sunken);
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .chip.sage {
    background: var(--sage);
    color: var(--sage-ink);
  }

  .chip.off {
    background: var(--line-soft);
    color: var(--ink-3);
  }

  .count {
    flex: none;
    min-width: 66px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
    text-align: right;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }

  .list-head {
    padding: 16px 20px 14px;
    border-bottom: 1px solid var(--line-soft);
  }

  .list-head h2 {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  .list-head p {
    margin-top: 3px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: var(--r-card);
    background: var(--surface);
  }

  .stat-label {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-3);
  }

  .stat strong {
    font-size: 26px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.2;
    color: var(--ink);
  }

  .stat small {
    font-size: 12px;
    color: var(--ink-3);
  }

  .matrix {
    border: 1px solid var(--line);
    border-radius: var(--r-panel);
    background: var(--surface);
    overflow: hidden;
  }

  .matrix-scroll {
    overflow-x: auto;
  }

  .matrix table {
    width: 100%;
    border-collapse: collapse;
  }

  .matrix th,
  .matrix td {
    padding: 12px 16px;
    border-bottom: 1px solid var(--line-soft);
    font-size: 13px;
    text-align: left;
    white-space: nowrap;
  }

  .matrix tbody tr:last-child > * {
    border-bottom: 0;
  }

  .matrix thead th {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-3);
    background: var(--sunken);
  }

  .matrix tbody th {
    font-weight: 700;
    color: var(--ink);
  }

  .matrix tr.off {
    opacity: 0.62;
  }

  .mark {
    display: inline-flex;
    align-items: center;
    padding: 3px 8px;
    border-radius: var(--r-chip);
    background: var(--sunken);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 700;
  }

  .mark.full {
    background: var(--sage);
    color: var(--sage-ink);
  }

  .mark.none {
    background: none;
    color: var(--ink-3);
    padding: 3px 0;
  }

  .icon {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex: none;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink-2);
  }

  .icon:hover:not(:disabled) {
    background: var(--sunken);
    color: var(--ink);
  }

  .empty {
    padding: 28px 20px;
    font-size: 13px;
    color: var(--ink-3);
  }

  .footnote {
    max-width: 70ch;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .fields label > span {
    display: block;
    margin-bottom: 6px;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: var(--ink-3);
  }

  .fields small {
    display: block;
    margin-top: 6px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .fields input,
  .fields select {
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    background: var(--canvas);
    font-size: 13px;
    color: var(--ink);
  }

  .permission-field {
    display: grid;
    grid-template-columns: 1fr 160px;
    align-items: center;
    gap: 12px;
  }

  .permission-field > span {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0;
    text-transform: none;
    color: var(--ink);
  }

  .hint {
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 1100px) {
    .stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 900px) {
    main {
      padding-block: 20px;
    }
  }

  @media (max-width: 700px) {
    .stats {
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .stat {
      padding: 12px 14px;
    }

    .stat strong {
      font-size: 22px;
    }

    .count {
      display: none;
    }

    .list-head {
      padding: 14px 16px 12px;
    }

    .page-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 14px;
    }

    .primary {
      margin-left: 0;
      width: 100%;
      justify-content: center;
    }

    .member-row {
      flex-wrap: wrap;
    }

    .member-info {
      flex-basis: 60%;
    }

    .permission-field {
      grid-template-columns: 1fr;
      gap: 6px;
    }
  }
</style>
