<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import {
    ActionMenu, Button, Dialog, Field, Icon, IconButton, Input, PageHeader, ProgressBar, Select, copyText, nodeTone, toast
  } from '$lib/ui';
  import { formatSize } from '$lib/types';

  type Connection = {
    id: string; name: string; accountId: string; bucket: string; jurisdiction: string;
    maxFileBytes: number; capacityWarningBytes: number; usedBytes: number; objects: number; scanned: boolean;
  };
  let { data }: { data: { connections: Connection[] } } = $props();
  const percent = (used: number, cap: number) => (cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0);

  type DiscoveredBucket = { name: string; jurisdiction: string; location: string | null; creationDate: string | null; connected: boolean };
  const empty = { name: '', accountId: '', apiToken: '', jurisdiction: '' };
  let open = $state(false);
  let form = $state({ ...empty });
  let bucketOptions = $state<DiscoveredBucket[]>([]);
  let selectedBucket = $state('');
  let createNewBucket = $state(false);
  let step = $state<'credentials' | 'buckets'>('credentials');
  let error = $state('');
  let pending = $state(false);

  let editTarget = $state<Connection | null>(null);
  let editForm = $state({ name: '', maxFileBytes: 0, capacityWarningBytes: 0 });
  let editOpen = $state(false);
  let editError = $state('');
  let deleteTarget = $state<Connection | null>(null);
  let deleteOpen = $state(false);
  let physical = $state(false);
  let confirmation = $state('');
  let deleteError = $state('');
  let deleteProgress = $state('');
  let copiedBucket = $state('');

  let accounts = $derived.by(() => {
    const grouped = new Map<string, { accountId: string; usedBytes: number; objects: number; scanned: boolean; connections: Connection[] }>();
    for (const connection of data.connections) {
      const account = grouped.get(connection.accountId) ?? { accountId: connection.accountId, usedBytes: 0, objects: 0, scanned: true, connections: [] };
      account.usedBytes += connection.usedBytes;
      account.objects += connection.objects;
      account.scanned &&= connection.scanned;
      account.connections.push(connection);
      grouped.set(connection.accountId, account);
    }
    return [...grouped.values()];
  });

  function resetConnect() {
    form = { ...empty }; bucketOptions = []; selectedBucket = ''; createNewBucket = false;
    step = 'credentials'; error = ''; open = false;
  }

  async function connectBucket(bucket?: DiscoveredBucket) {
    pending = true; error = '';
    try {
      const response = await fetch('/api/connections', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim() || undefined,
          accountId: form.accountId.trim(), apiToken: form.apiToken,
          ...(bucket ? { bucket: bucket.name, jurisdiction: bucket.jurisdiction } : { jurisdiction: form.jurisdiction })
        })
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? 'Gagal menghubungkan bucket.');
      resetConnect(); toast('Bucket R2 terhubung'); await invalidateAll();
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Gagal menghubungkan bucket.'; }
    finally { pending = false; }
  }

  async function discoverBuckets(event: SubmitEvent) {
    event.preventDefault();
    form.accountId = form.accountId.trim();
    if (!/^[a-fA-F0-9]{32}$/.test(form.accountId)) {
      error = 'Account ID harus tepat 32 karakter heksadesimal (0–9 dan a–f).';
      return;
    }
    pending = true; error = '';
    try {
      const response = await fetch('/api/connections', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'discover', accountId: form.accountId.trim(), apiToken: form.apiToken })
      });
      const payload = await response.json().catch(() => null) as { buckets?: DiscoveredBucket[]; message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? 'Gagal mengambil daftar bucket Cloudflare.');
      bucketOptions = Array.isArray(payload?.buckets) ? payload.buckets : [];
      if (!bucketOptions.length) {
        await connectBucket();
        return;
      }
      selectedBucket = bucketOptions.find(bucket => !bucket.connected)?.name ?? '';
      createNewBucket = false; step = 'buckets';
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Gagal mengambil daftar bucket Cloudflare.'; }
    finally { pending = false; }
  }

  async function confirmBucketChoice(event: SubmitEvent) {
    event.preventDefault();
    if (createNewBucket) { await connectBucket(); return; }
    const selected = bucketOptions.find(bucket => bucket.name === selectedBucket && !bucket.connected);
    if (!selected) { error = 'Pilih bucket yang belum terhubung atau buat bucket baru.'; return; }
    await connectBucket(selected);
  }

  function openEdit(connection: Connection) {
    editTarget = connection; editError = '';
    editForm = {
      name: connection.name,
      maxFileBytes: connection.maxFileBytes,
      capacityWarningBytes: connection.capacityWarningBytes
    };
    editOpen = true;
  }

  async function saveEdit(event: SubmitEvent) {
    event.preventDefault(); if (!editTarget) return;
    pending = true; editError = '';
    try {
      const response = await fetch(`/api/connections/${editTarget.id}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: editForm.name,
          maxFileBytes: editForm.maxFileBytes,
          capacityWarningBytes: editForm.capacityWarningBytes
        })
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? 'Gagal menyimpan perubahan.');
      editOpen = false; editTarget = null; toast('Koneksi R2 diperbarui'); await invalidateAll();
    } catch (cause) { editError = cause instanceof Error ? cause.message : 'Gagal menyimpan perubahan.'; }
    finally { pending = false; }
  }

  function openDelete(connection: Connection, deletePhysical: boolean) {
    deleteTarget = connection; physical = deletePhysical; confirmation = ''; deleteError = ''; deleteProgress = '';
    deleteOpen = true;
  }

  async function confirmDelete(event: SubmitEvent) {
    event.preventDefault(); if (!deleteTarget) return;
    pending = true; deleteError = '';
    try {
      const response = await fetch(`/api/connections/${deleteTarget.id}`, {
        method: 'DELETE', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ physical, ...(physical ? { confirmation } : {}) })
      });
      const payload = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? 'Gagal menghapus koneksi.');
      deleteOpen = false; deleteTarget = null;
      toast(physical ? 'Bucket fisik dan koneksi dihapus' : 'Koneksi dihapus dari R2 Hub');
      await invalidateAll();
    } catch (cause) { deleteError = cause instanceof Error ? cause.message : 'Gagal menghapus koneksi.'; }
    finally { pending = false; deleteProgress = ''; }
  }

  async function copyBucketName(bucket: string) {
    if (await copyText(bucket, 'Nama bucket')) {
      copiedBucket = bucket;
      setTimeout(() => {
        if (copiedBucket === bucket) copiedBucket = '';
      }, 1600);
    }
  }
</script>

<svelte:head><title>R2 Account Pool · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader title="Connected R2 Accounts" description="Kelola koneksi bucket fisik Cloudflare R2 yang digunakan oleh team ini.">
    {#snippet actions()}
      <Button onclick={() => (open = true)}><Icon name="plus" class="w-3.5 h-3.5" strokeWidth={2} /> Add Account</Button>
    {/snippet}
  </PageHeader>

  {#if accounts.length}
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {#each accounts as account (account.accountId)}
        <div class="p-4 rounded-lg bg-zinc-900/30 border border-zinc-800/90 space-y-3 min-w-0">
          <div class="space-y-2">
            {#each account.connections as connection (connection.id)}
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs text-zinc-200 truncate">{connection.name}</div>
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="text-[10px] font-mono text-zinc-500 truncate">{connection.bucket}</span>
                    <IconButton label="Salin nama bucket" onclick={() => copyBucketName(connection.bucket)} class="shrink-0 p-1">
                      <Icon name="copy" class="w-3 h-3" />
                    </IconButton>
                  </div>
                </div>
                <ActionMenu label="Aksi {connection.name}" items={[
                  { label: 'Edit koneksi', icon: 'edit', onclick: () => openEdit(connection) },
                  { label: 'Hapus koneksi saja', icon: 'x', danger: true, onclick: () => openDelete(connection, false) },
                  { label: 'Hapus bucket fisik', icon: 'trash', danger: true, onclick: () => openDelete(connection, true) }
                ]} />
              </div>
            {/each}
          </div>
          <div class="border-t border-zinc-800/80 pt-3">
            <div class="flex justify-between text-[11px] font-mono mb-1 tabular-nums">
              <span class="text-zinc-400">Free Storage</span>
              <span class="text-zinc-200">{formatSize(account.usedBytes)} / {formatSize(10 * 1024 ** 3)}</span>
            </div>
            <ProgressBar label="Penggunaan akun R2" segments={[{ value: percent(account.usedBytes, 10 * 1024 ** 3), tone: nodeTone(0) }]} />
            <div class="flex justify-between text-[10px] text-zinc-500 mt-1.5">
              <span>{account.objects.toLocaleString('id-ID')} objects</span>
              <span>{account.scanned ? 'Scanned' : 'Belum dipindai'}</span>
            </div>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="flex min-h-36 items-center justify-center rounded-lg border border-zinc-800/90 bg-zinc-900/20 px-4 py-8 text-center text-xs text-zinc-500">Belum ada akun R2 terhubung.</div>
  {/if}
</div>

<Dialog bind:open title="Hubungkan Akun R2">
  {#if step === 'credentials'}
    <form onsubmit={discoverBuckets} class="space-y-4">
      <Field label="Nama koneksi" for="acc-name" hint="Nama yang ditampilkan di R2 Hub.">
        <Input id="acc-name" bind:value={form.name} maxlength={100} placeholder="Akun 1" autocomplete="off" />
      </Field>
      <Field label="Cloudflare Account ID" for="acc-id" hint="32 karakter heksadesimal.">
        <Input id="acc-id" bind:value={form.accountId} required maxlength={64} spellcheck="false" autocapitalize="off" inputmode="text" placeholder="1efbaae482d0b0169880c6760b4bb4c6" autocomplete="off" />
      </Field>
      <Field label="Cloudflare API Token" for="acc-token" hint="Perlu izin Workers R2 Storage: Read untuk melihat bucket; Write untuk membuat bucket.">
        <Input id="acc-token" type="password" bind:value={form.apiToken} required placeholder="Masukkan Cloudflare API Token" autocomplete="new-password" />
      </Field>
      <Field label="Jurisdiction bucket baru" for="acc-jur" hint="Hanya digunakan jika membuat bucket baru.">
        <Select
          id="acc-jur"
          bind:value={form.jurisdiction}
          placeholder="Pilih jurisdiction"
          options={[
            { value: '', label: 'Default' },
            { value: 'eu', label: 'EU' },
            { value: 'us', label: 'US' },
            { value: 'fedramp', label: 'FedRAMP' },
            { value: 'fedramp-high', label: 'FedRAMP High' }
          ]}
        />
      </Field>
      {#if error}<p class="text-[11px] text-rose-400" role="alert">{error}</p>{/if}
      <div class="pt-2 flex justify-end gap-2"><Button variant="secondary" onclick={resetConnect}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? 'Memeriksa bucket…' : 'Lanjutkan'}</Button></div>
    </form>
  {:else}
    <form onsubmit={confirmBucketChoice} class="space-y-4">
      <p class="text-xs text-zinc-400">Bucket yang tersedia di akun Cloudflare ini. Pilih bucket yang ingin dihubungkan, atau buat bucket baru.</p>
      <div class="max-h-64 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
        {#each bucketOptions as bucket (bucket.name + bucket.jurisdiction)}
          <label class="flex items-center gap-3 px-3 py-2.5 {bucket.connected ? 'opacity-50' : 'cursor-pointer hover:bg-zinc-800/40'}">
            <input type="radio" name="bucket-choice" value={bucket.name} bind:group={selectedBucket} disabled={bucket.connected} onchange={() => (createNewBucket = false)} class="accent-orange-500" />
            <span class="min-w-0 flex-1">
              <span class="block text-xs text-zinc-200 truncate">{bucket.name}</span>
              <span class="block text-[10px] text-zinc-500">{bucket.jurisdiction || 'Default'}{bucket.location ? ' · ' + bucket.location.toUpperCase() : ''}</span>
            </span>
            {#if bucket.connected}<span class="text-[10px] text-emerald-400">Sudah terhubung</span>{/if}
          </label>
        {/each}
      </div>
      <label class="flex items-center gap-2 rounded-lg border border-zinc-800 px-3 py-3 cursor-pointer">
        <input type="radio" name="bucket-choice" checked={createNewBucket} onchange={() => (createNewBucket = true)} class="accent-orange-500" />
        <span class="text-xs text-zinc-200">Buat bucket baru <span class="text-zinc-500">(r2hub-…)</span></span>
      </label>
      {#if error}<p class="text-[11px] text-rose-400" role="alert">{error}</p>{/if}
      <div class="pt-2 flex justify-between gap-2">
        <Button variant="secondary" onclick={() => { step = 'credentials'; error = ''; }}>Kembali</Button>
        <Button type="submit" disabled={pending || (!createNewBucket && !bucketOptions.some(bucket => bucket.name === selectedBucket && !bucket.connected))}>{pending ? 'Menghubungkan…' : createNewBucket ? 'Buat & hubungkan' : 'Hubungkan bucket'}</Button>
      </div>
    </form>
  {/if}
</Dialog>

<Dialog bind:open={editOpen} title="Edit koneksi R2">
  <form onsubmit={saveEdit} class="space-y-4">
    <Field label="Nama koneksi" for="edit-name"><Input id="edit-name" bind:value={editForm.name} maxlength={100} placeholder="Nama koneksi" required /></Field>
    <Field label="Maksimum ukuran file (byte)" for="edit-max-file" hint="0 berarti tanpa batas."><Input id="edit-max-file" type="number" min="0" step="1" bind:value={editForm.maxFileBytes} placeholder="0" required /></Field>
    <Field label="Peringatan kapasitas (byte)" for="edit-capacity-warning" hint="0 untuk menonaktifkan peringatan."><Input id="edit-capacity-warning" type="number" min="0" step="1" bind:value={editForm.capacityWarningBytes} placeholder="0" required /></Field>
    {#if editError}<p class="text-[11px] text-rose-400" role="alert">{editError}</p>{/if}
    <div class="flex justify-end gap-2"><Button variant="secondary" onclick={() => (editOpen = false)}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan perubahan'}</Button></div>
  </form>
</Dialog>

<Dialog bind:open={deleteOpen} title={physical ? 'Hapus bucket fisik' : 'Hapus koneksi R2'}>
  <form onsubmit={confirmDelete} class="space-y-4">
    {#if deleteTarget}
      {#if physical}
        <div class="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 space-y-2">
          <div class="flex items-center gap-2 text-xs font-semibold text-rose-300"><Icon name="trash" class="w-4 h-4" /> Penghapusan permanen</div>
          <p class="text-xs text-zinc-300">Seluruh objek di bucket fisik <span class="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/60 px-1.5 py-0.5 align-middle"><strong class="font-mono text-zinc-100">{deleteTarget.bucket}</strong><IconButton label={copiedBucket === deleteTarget.bucket ? 'Nama bucket disalin' : 'Salin nama bucket'} onclick={() => copyBucketName(deleteTarget!.bucket)} class="inline-flex p-0.5">
            {#if copiedBucket === deleteTarget.bucket}
              <Icon name="check" class="w-3.5 h-3.5 text-emerald-400 animate-copy-pop" />
            {:else}
              <Icon name="copy" class="w-3.5 h-3.5" />
            {/if}
          </IconButton></span> akan dihapus terlebih dahulu, lalu bucket dan konfigurasi koneksinya dihapus. Tindakan ini tidak dapat dibatalkan.</p>
        </div>
        <Field label="Ketik nama bucket untuk konfirmasi" for="delete-confirm">
          <div class="flex items-center gap-2">
            <Input id="delete-confirm" bind:value={confirmation} autocomplete="off" placeholder={deleteTarget.bucket} required />
          </div>
        </Field>
      {:else}
        <p class="text-xs text-zinc-300">Koneksi <strong>{deleteTarget.name}</strong> akan dihapus dari R2 Hub. Bucket fisik <strong>{deleteTarget.bucket}</strong> dan seluruh objeknya tetap ada di Cloudflare.</p>
      {/if}
    {/if}
        {#if deleteError}<p class="text-[11px] text-rose-400" role="alert">{deleteError}</p>{/if}
    <div class="flex justify-end gap-2"><Button variant="secondary" onclick={() => (deleteOpen = false)} disabled={pending}>Batal</Button><Button type="submit" color="danger" disabled={pending || (physical && confirmation !== deleteTarget?.bucket)}>{pending ? 'Memproses…' : physical ? 'Hapus permanen' : 'Hapus koneksi'}</Button></div>
  </form>
</Dialog>
