<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { ActionMenu, Badge, Button, Dialog, Field, Input, PageHeader, Select, Table, TableCell, TableRow, toast } from '$lib/ui';
  import { relativeTime } from '$lib/types';

  type Account = {
    id: string;
    name: string;
    email: string;
    role: 'admin' | 'member';
    disabled: boolean;
    must_change_password: boolean;
    created_at: string;
    google_linked: boolean;
    has_password: boolean;
  };
  let { data }: { data: { meId: string; accounts: Account[] } } = $props();

  // Satu helper untuk semua mutasi: pesan galat dari API (SvelteKit `message`) ditampilkan apa adanya.
  async function call(url: string, method: string, body?: unknown) {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new Error(payload?.message ?? 'Permintaan gagal.');
    }
  }
  const fail = (cause: unknown) => toast((cause as Error).message);
  let busy = $state(false);

  // Buat akun. Tanpa kata sandi, orangnya hanya bisa masuk lewat Google dengan email yang sama.
  let createOpen = $state(false);
  let draft = $state({ name: '', email: '', password: '', role: 'member' as 'admin' | 'member' });
  let createError = $state('');

  function openCreate() {
    draft = { name: '', email: '', password: '', role: 'member' };
    createError = '';
    createOpen = true;
  }

  async function submitCreate(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    createError = '';
    try {
      await call('/api/users', 'POST', { ...draft, password: draft.password || undefined });
      createOpen = false;
      toast('Akun dibuat');
      await invalidateAll();
    } catch (cause) {
      createError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  async function toggleRole(account: Account) {
    const role = account.role === 'admin' ? 'member' : 'admin';
    try {
      await call(`/api/users/${account.id}`, 'PATCH', { role });
      toast(role === 'admin' ? 'Dijadikan admin' : 'Role admin dicabut');
      await invalidateAll();
    } catch (cause) {
      fail(cause);
    }
  }

  async function toggleDisabled(account: Account) {
    try {
      await call(`/api/users/${account.id}`, 'PATCH', { disabled: !account.disabled });
      toast(account.disabled ? 'Akun diaktifkan' : 'Akun dinonaktifkan');
      await invalidateAll();
    } catch (cause) {
      fail(cause);
    }
  }

  let resetTarget = $state<Account | null>(null);
  let resetOpen = $state(false);
  let resetPassword = $state('');
  let resetError = $state('');

  function openReset(account: Account) {
    resetTarget = account;
    resetPassword = '';
    resetError = '';
    resetOpen = true;
  }

  async function submitReset(event: SubmitEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    busy = true;
    resetError = '';
    try {
      await call(`/api/users/${resetTarget.id}`, 'PATCH', { password: resetPassword });
      resetOpen = false;
      toast('Kata sandi diatur');
      await invalidateAll();
    } catch (cause) {
      resetError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  function actions(account: Account) {
    const self = account.id === data.meId;
    return [
      { label: account.has_password ? 'Reset kata sandi' : 'Atur kata sandi', icon: 'key' as const, onclick: () => openReset(account) },
      { label: account.role === 'admin' ? 'Cabut admin' : 'Jadikan admin', icon: 'users' as const, onclick: () => toggleRole(account), disabled: self },
      { label: account.disabled ? 'Aktifkan akun' : 'Nonaktifkan akun', icon: 'x' as const, danger: !account.disabled, onclick: () => toggleDisabled(account), disabled: self }
    ];
  }
</script>

<svelte:head><title>Pengguna · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader title="Pengguna" description="Kelola akun: buat, nonaktifkan, reset kata sandi, dan ubah role. Bucket dan isi team dikelola owner team masing-masing.">
    {#snippet actions()}
      <Button onclick={openCreate}>Buat akun</Button>
    {/snippet}
  </PageHeader>

  <Table columns={[{ label: 'Akun' }, { label: 'Role' }, { label: 'Masuk lewat' }, { label: 'Dibuat' }, { label: '', align: 'right' }]}>
    {#each data.accounts as account (account.id)}
      <TableRow>
        <TableCell>
          <div class="font-sans text-xs text-zinc-100 truncate">
            {account.name}{#if account.id === data.meId}<span class="text-zinc-500"> (kamu)</span>{/if}
          </div>
          <div class="font-sans text-[11px] text-zinc-500 truncate">{account.email}</div>
        </TableCell>
        <TableCell>
          <div class="flex gap-1">
            <Badge tone={account.role === 'admin' ? 'orange' : 'neutral'}>{account.role === 'admin' ? 'Admin' : 'Member'}</Badge>
            {#if account.disabled}<Badge tone="rose">Nonaktif</Badge>{/if}
          </div>
        </TableCell>
        <TableCell muted>
          {[account.has_password ? 'Kata sandi' : '', account.google_linked ? 'Google' : ''].filter(Boolean).join(' · ') || 'Belum ada'}
        </TableCell>
        <TableCell muted>{relativeTime(account.created_at)}</TableCell>
        <TableCell align="right">
          <ActionMenu label={`Aksi untuk ${account.name}`} items={actions(account)} />
        </TableCell>
      </TableRow>
    {:else}
      <TableRow><TableCell colspan={5} muted>Belum ada akun.</TableCell></TableRow>
    {/each}
  </Table>
</div>

<Dialog bind:open={createOpen} title="Buat akun">
  <form onsubmit={submitCreate} class="space-y-4">
    <Field label="Nama" for="u-name">
      <Input id="u-name" bind:value={draft.name} required maxlength={100} autocomplete="off" />
    </Field>
    <Field label="Email" for="u-email">
      <Input id="u-email" type="email" bind:value={draft.email} required autocomplete="off" />
    </Field>
    <Field label="Kata sandi" for="u-pass" hint="Opsional, minimal 8 karakter. Kosongkan agar orangnya masuk lewat Google.">
      <Input id="u-pass" type="password" bind:value={draft.password} minlength={8} autocomplete="new-password" />
    </Field>
    <Field label="Role" for="u-role">
      <Select
        id="u-role"
        bind:value={draft.role}
        options={[
          { value: 'member', label: 'Member' },
          { value: 'admin', label: 'Admin (kelola akun)' }
        ]}
      />
    </Field>
    {#if createError}<p class="text-[11px] text-rose-400" role="alert">{createError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (createOpen = false)}>Batal</Button>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Buat akun'}</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={resetOpen} title={`Kata sandi${resetTarget ? ` · ${resetTarget.name}` : ''}`}>
  <form onsubmit={submitReset} class="space-y-4">
    <Field label="Kata sandi baru" for="r-pass" hint="Minimal 8 karakter. Sesi aktif orang ini akan berakhir.">
      <Input id="r-pass" type="password" bind:value={resetPassword} required minlength={8} autocomplete="new-password" />
    </Field>
    {#if resetError}<p class="text-[11px] text-rose-400" role="alert">{resetError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (resetOpen = false)}>Batal</Button>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </div>
  </form>
</Dialog>
