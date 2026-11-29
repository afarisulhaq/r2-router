<script lang="ts">
  import { enhance } from '$app/forms';
  import { goto, invalidateAll } from '$app/navigation';
  import type { SubmitFunction } from '@sveltejs/kit';
  import {
    ActionMenu,
    Badge,
    Button,
    Dialog,
    Field,
    Icon,
    Input,
    MultiSelect,
    PageHeader,
    Select,
    Table,
    TableCell,
    TableRow,
    toast
  } from '$lib/ui';
  import { formatSize } from '$lib/types';

  type VirtualBucket = {
    id: string;
    name: string;
    method: string;
    memberIds: string[];
    members: string[];
    bytes: number;
    objects: number;
    scanned: boolean;
    keys: number;
  };
  let {
    data
  }: { data: { owner: boolean; available: { id: string; name: string }[]; buckets: VirtualBucket[] } } = $props();

  const methods: Record<string, { label: string; tone: 'orange' | 'emerald' | 'neutral' }> = {
    priority: { label: 'Priority', tone: 'orange' },
    'round-robin': { label: 'Round Robin', tone: 'emerald' },
    'free-space': { label: 'Free Space', tone: 'neutral' }
  };
  const methodOptions = [
    { value: 'priority', label: 'Priority' },
    { value: 'round-robin', label: 'Round Robin' },
    { value: 'free-space', label: 'Free Space' }
  ];
  const number = new Intl.NumberFormat('id-ID');
  const available = $derived(Array.isArray(data.available) ? data.available : []);
  const buckets = $derived(
    (Array.isArray(data.buckets) ? data.buckets : []).map((bucket) => ({
      ...bucket,
      memberIds: Array.isArray(bucket.memberIds) ? bucket.memberIds : [],
      members: Array.isArray(bucket.members) ? bucket.members : []
    }))
  );
  const accountOptions = $derived(available.map((item) => ({ value: item.id, label: item.name })));

  // --- Buat virtual bucket (form action) ---
  let createOpen = $state(false);
  let pending = $state(false);
  let error = $state('');
  let method = $state('priority');
  // Kosong = "Semua akun" (default); memilih akun spesifik menggantikannya.
  let selected = $state<string[]>([]);

  function openCreate() {
    selected = [];
    method = 'priority';
    error = '';
    createOpen = true;
  }

  const submit: SubmitFunction = () => {
    pending = true;
    error = '';
    return async ({ result, update }) => {
      pending = false;
      if (result.type === 'failure') {
        error = (result.data as { message?: string } | undefined)?.message ?? 'Gagal menyimpan bucket.';
        return;
      }
      await update();
      if (result.type === 'success') {
        createOpen = false;
        toast('Virtual bucket dibuat');
      }
    };
  };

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

  // --- Ubah virtual bucket ---
  let editOpen = $state(false);
  let editTarget = $state<VirtualBucket | null>(null);
  let editDraft = $state({ name: '', method: 'priority' });
  let editSelected = $state<string[]>([]);
  let editError = $state('');
  let editBusy = $state(false);

  function openEdit(bucket: VirtualBucket) {
    editTarget = bucket;
    editDraft = { name: bucket.name, method: bucket.method };
    // Bila bucket memakai seluruh akun yang tersedia, tampilkan sebagai "Semua akun".
    const known = bucket.memberIds.filter((id) => available.some((item) => item.id === id));
    editSelected = known.length === available.length ? [] : known;
    editError = '';
    editOpen = true;
  }

  async function submitEdit(event: SubmitEvent) {
    event.preventDefault();
    if (!editTarget) return;
    editBusy = true;
    editError = '';
    try {
      const members = editSelected.length ? editSelected : available.map((item) => item.id);
      await call(`/api/pools/${editTarget.id}`, 'PATCH', { name: editDraft.name, method: editDraft.method, members });
      editOpen = false;
      toast('Virtual bucket diperbarui');
      await invalidateAll();
    } catch (cause) {
      editError = (cause as Error).message;
    } finally {
      editBusy = false;
    }
  }

  // --- Hapus virtual bucket ---
  let deleteOpen = $state(false);
  let deleteTarget = $state<VirtualBucket | null>(null);
  let deleteConfirm = $state('');
  let deleteError = $state('');
  let deleteBusy = $state(false);

  function openDelete(bucket: VirtualBucket) {
    deleteTarget = bucket;
    deleteConfirm = '';
    deleteError = '';
    deleteOpen = true;
  }

  async function submitDelete(event: SubmitEvent) {
    event.preventDefault();
    if (!deleteTarget || deleteConfirm !== deleteTarget.name) return;
    deleteBusy = true;
    deleteError = '';
    try {
      await call(`/api/pools/${deleteTarget.id}`, 'DELETE');
      deleteOpen = false;
      toast('Virtual bucket dihapus');
      await invalidateAll();
    } catch (cause) {
      deleteError = (cause as Error).message;
    } finally {
      deleteBusy = false;
    }
  }

  const rowActions = (bucket: VirtualBucket) => [
    { label: 'Buka folder', onclick: () => goto(`/buckets/${bucket.id}`) },
    { label: 'Kelola API key', onclick: () => goto('/keys') },
    { label: 'Ubah bucket', onclick: () => openEdit(bucket) },
    { label: 'Hapus bucket', danger: true, onclick: () => openDelete(bucket) }
  ];
</script>

<svelte:head><title>Virtual Buckets · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader
    title="Virtual Buckets"
    description="Namespace S3 yang dipetakan ke satu atau beberapa akun R2 team. Klik bucket untuk melihat isinya seperti folder."
  >
    {#snippet actions()}
      {#if data.owner}
        <Button onclick={openCreate} disabled={available.length < 1}>
          <Icon name="plus" class="w-3.5 h-3.5" strokeWidth={2} /> New Bucket
        </Button>
      {/if}
    {/snippet}
  </PageHeader>

  <Table
    columns={[
      { label: 'Virtual Bucket' },
      { label: 'Target R2' },
      { label: 'Routing Rule' },
      { label: 'Size / Objects' },
      { label: 'Action', align: 'right' }
    ]}
  >
    {#each buckets as bucket (bucket.id)}
      {@const rule = methods[bucket.method] ?? { label: bucket.method, tone: 'neutral' as const }}
      <TableRow>
        <TableCell strong>
          <a
            href="/buckets/{bucket.id}"
            class="inline-flex items-center gap-2 hover:text-orange-400 transition-colors"
          >
            <Icon name="folder" class="w-4 h-4 text-orange-400/80" />
            <span>{bucket.name}</span>
          </a>
        </TableCell>
        <TableCell>
          <div class="flex flex-wrap gap-1">
            {#each bucket.members.slice(0, 3) as member, i (i)}
              <Badge tone="emerald">{member}</Badge>
            {/each}
            {#if bucket.members.length > 3}
              <span title={bucket.members.slice(3).join(', ')}>
                <Badge tone="neutral">+{bucket.members.length - 3} akun</Badge>
              </span>
            {/if}
          </div>
        </TableCell>
        <TableCell><Badge tone={rule.tone}>{rule.label}</Badge></TableCell>
        <TableCell>
          {formatSize(bucket.bytes)} ({number.format(bucket.objects)})
          {#if !bucket.scanned}<span class="text-amber-400 text-[10px] ml-1">belum dipindai</span>{/if}
        </TableCell>
        <TableCell align="right">
          <div class="flex items-center justify-end gap-2">
            <Button size="sm" variant="secondary" href="/buckets/{bucket.id}">Buka</Button>
            {#if data.owner}
              <ActionMenu items={rowActions(bucket)} label="Aksi {bucket.name}" />
            {/if}
          </div>
        </TableCell>
      </TableRow>
    {:else}
      <TableRow>
        <TableCell muted align="center" colspan={5}>
          Belum ada virtual bucket.
          {#if data.owner}
            {available.length < 1 ? 'Hubungkan akun R2 di halaman R2 Account Pool.' : 'Klik New Bucket untuk membuatnya.'}
          {/if}
        </TableCell>
      </TableRow>
    {/each}
  </Table>
</div>

<Dialog bind:open={createOpen} title="Buat Virtual Bucket">
  <form method="POST" use:enhance={submit} class="space-y-4">
    <Field label="Nama bucket" for="vb-name" hint="3–63 huruf kecil, angka, atau tanda hubung.">
      <Input id="vb-name" name="name" required placeholder="media-cdn-prod" autocomplete="off" />
    </Field>

    <Field label="Routing rule" for="vb-method">
      <Select id="vb-method" name="method" bind:value={method} options={methodOptions} />
    </Field>

    <Field label="Akun R2 target" for="vb-accounts" hint="Default: semua akun R2 team. Pilih akun tertentu untuk membatasi.">
      <MultiSelect id="vb-accounts" name="member" bind:value={selected} options={accountOptions} />
    </Field>
    {#if method === 'priority'}
      <p class="text-[11px] text-zinc-500 -mt-2">Priority: akun dipakai berurutan sesuai urutan nama.</p>
    {/if}

    {#if error}<p class="text-[11px] text-rose-400" role="alert">{error}</p>{/if}

    <div class="pt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" onclick={() => (createOpen = false)}>Cancel</Button>
      <Button type="submit" disabled={pending || available.length < 1}>{pending ? 'Menyimpan…' : 'Create Bucket'}</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={editOpen} title="Ubah Virtual Bucket">
  <form onsubmit={submitEdit} class="space-y-4">
    <Field
      label="Nama bucket"
      for="eb-name"
      hint="Mengganti nama mengubah nama bucket di endpoint S3. Klien yang memakai nama lama perlu diperbarui."
    >
      <Input id="eb-name" bind:value={editDraft.name} required autocomplete="off" />
    </Field>

    <Field label="Routing rule" for="eb-method" hint="Berlaku untuk upload berikutnya; objek yang sudah ada tidak dipindah.">
      <Select id="eb-method" bind:value={editDraft.method} options={methodOptions} />
    </Field>

    <Field
      label="Akun R2 target"
      for="eb-accounts"
      hint="Akun yang masih menyimpan objek bucket ini tidak bisa dilepas. Akun baru dipindai dulu agar objek lamanya ikut terdaftar."
    >
      <MultiSelect id="eb-accounts" bind:value={editSelected} options={accountOptions} />
    </Field>

    {#if editError}<p class="text-[11px] text-rose-400" role="alert">{editError}</p>{/if}

    <div class="pt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" onclick={() => (editOpen = false)}>Cancel</Button>
      <Button type="submit" disabled={editBusy}>{editBusy ? 'Menyimpan…' : 'Simpan'}</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={deleteOpen} title="Hapus Virtual Bucket">
  <form onsubmit={submitDelete} class="space-y-4">
    <p class="text-xs text-zinc-300 leading-relaxed">
      Bucket <span class="font-mono text-zinc-100">{deleteTarget?.name}</span> dan semua API key-nya akan dihapus.
      Indeks {number.format(deleteTarget?.objects ?? 0)} objek di bucket ini ikut dibuang. File di akun R2
      <strong class="text-zinc-100">tidak ikut dihapus</strong>; file itu tetap ada di akun R2 masing-masing.
    </p>
    <Field label="Ketik nama bucket untuk konfirmasi" for="db-confirm">
      <Input id="db-confirm" bind:value={deleteConfirm} autocomplete="off" placeholder={deleteTarget?.name} />
    </Field>

    {#if deleteError}<p class="text-[11px] text-rose-400" role="alert">{deleteError}</p>{/if}

    <div class="pt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
      <Button type="submit" class="bg-rose-500! hover:bg-rose-400! text-white!" disabled={deleteBusy || deleteConfirm !== deleteTarget?.name}>
        {deleteBusy ? 'Menghapus…' : 'Hapus bucket'}
      </Button>
    </div>
  </form>
</Dialog>
