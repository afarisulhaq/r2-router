<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { Badge, Button, Dialog, Icon, PageHeader, Table, TableCell, TableRow, toast } from '$lib/ui';
  import { formatDateTime, formatSize } from '$lib/types';

  type FileRow = { key: string; size: number; modified: string };
  let {
    data
  }: {
    data: {
      pool: { id: string; name: string; method: string };
      owner: boolean;
      canWrite: boolean;
      prefix: string;
      folders: string[];
      files: FileRow[];
      next: string | null;
      after: string;
      ready: boolean;
    };
  } = $props();

  const MAX_UPLOAD = 16 * 1024 * 1024;
  const number = new Intl.NumberFormat('id-ID');
  const methodLabel: Record<string, string> = { priority: 'Priority', 'round-robin': 'Round Robin', 'free-space': 'Free Space' };

  // Remah roti: tiap segmen awalan menjadi tautan ke folder itu.
  const crumbs = $derived(
    data.prefix
      .split('/')
      .filter(Boolean)
      .map((name, index, all) => ({ name, prefix: all.slice(0, index + 1).join('/') + '/' }))
  );
  const folderHref = (prefix: string) => `/buckets/${data.pool.id}${prefix ? `?prefix=${encodeURIComponent(prefix)}` : ''}`;
  const parent = $derived(data.prefix.replace(/[^/]+\/$/, ''));
  const nextHref = $derived(
    data.next ? `/buckets/${data.pool.id}?${new URLSearchParams({ ...(data.prefix ? { prefix: data.prefix } : {}), after: data.next })}` : ''
  );
  const fileName = (key: string) => key.slice(data.prefix.length);
  const downloadHref = (key: string) => `/api/pools/${data.pool.id}/objects?${new URLSearchParams({ key })}`;

  async function failure(response: Response, fallback: string) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    return payload?.message ?? fallback;
  }

  // --- Upload (satu permintaan per file, maksimal 16 MiB) ---
  let picker = $state<HTMLInputElement>();
  let uploading = $state('');
  let overwriteOpen = $state(false);
  let overwriteFile = $state<File | null>(null);
  let overwriteResolve: ((confirmed: boolean) => void) | undefined;

  function askOverwrite(file: File): Promise<boolean> {
    overwriteFile = file;
    overwriteOpen = true;
    return new Promise((resolve) => { overwriteResolve = resolve; });
  }

  function resolveOverwrite(confirmed: boolean) {
    overwriteOpen = false;
    overwriteResolve?.(confirmed);
    overwriteResolve = undefined;
    overwriteFile = null;
  }

  // Menutup dialog lewat Esc atau backdrop dianggap sebagai batal.
  $effect(() => {
    if (!overwriteOpen && overwriteResolve) {
      overwriteResolve(false);
      overwriteResolve = undefined;
      overwriteFile = null;
    }
  });

  async function upload(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    let done = 0;
    for (const file of files) {
      if (file.size > MAX_UPLOAD) {
        toast(`${file.name}: melebihi 16 MiB, pakai S3 API untuk file sebesar ini.`);
        continue;
      }
      uploading = `Mengunggah ${file.name} (${done + 1}/${files.length})…`;
      try {
        const uploadFile = (overwrite = false) => fetch(`/api/pools/${data.pool.id}/objects?${new URLSearchParams({
          key: data.prefix + file.name,
          ...(overwrite ? { overwrite: '1' } : {})
        })}`, {
          method: 'PUT',
          body: file,
          headers: { 'content-type': file.type || 'application/octet-stream' }
        });
        let response = await uploadFile();
        if (response.status === 409) {
          const message = await failure(response, 'Upload gagal.');
          if (message === 'FILE_EXISTS') {
            if (!(await askOverwrite(file))) continue;
            response = await uploadFile(true);
          } else {
            throw new Error(message);
          }
        }
        if (!response.ok) throw new Error(await failure(response, 'Upload gagal.'));
        done++;
      } catch (cause) {
        toast(`${file.name}: ${(cause as Error).message}`);
      }
    }
    uploading = '';
    if (done) {
      toast(done === 1 ? 'File diunggah' : `${done} file diunggah`);
      await invalidateAll();
    }
  }

  // --- Hapus file ---
  let deleteOpen = $state(false);
  let deleteTarget = $state<FileRow | null>(null);
  let deleting = $state(false);

  function askDelete(file: FileRow) {
    deleteTarget = file;
    deleteOpen = true;
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    deleting = true;
    try {
      const response = await fetch(downloadHref(deleteTarget.key), { method: 'DELETE' });
      if (!response.ok) throw new Error(await failure(response, 'Gagal menghapus file.'));
      deleteOpen = false;
      toast('File dihapus');
      await invalidateAll();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      deleting = false;
    }
  }

  // --- Pindai inventaris (diperlukan sebelum bucket bisa ditulis) ---
  let scanning = $state(false);

  async function scan() {
    scanning = true;
    try {
      let action = 'start';
      for (let i = 0; i < 500; i++) {
        const response = await fetch(`/api/pools/${data.pool.id}/inventory`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action })
        });
        if (!response.ok) throw new Error(await failure(response, 'Pemindaian gagal.'));
        if (((await response.json()) as { done: boolean }).done) break;
        action = 'continue';
      }
      toast('Pemindaian selesai');
      await invalidateAll();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      scanning = false;
    }
  }

  const empty = $derived(data.folders.length === 0 && data.files.length === 0);
</script>

<svelte:head><title>{data.pool.name} · Virtual Buckets · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader title={data.pool.name} description="Isi bucket virtual, digabung dari semua akun R2 targetnya.">
    {#snippet actions()}
      <Badge tone="neutral">{methodLabel[data.pool.method] ?? data.pool.method}</Badge>
      <Button variant="secondary" href="/buckets">Semua bucket</Button>
      {#if data.canWrite}
        <Button onclick={() => picker?.click()} disabled={!data.ready || !!uploading}>
          <Icon name="plus" class="w-3.5 h-3.5" strokeWidth={2} /> Upload
        </Button>
        <input bind:this={picker} type="file" multiple class="hidden" onchange={upload} />
      {/if}
    {/snippet}
  </PageHeader>

  {#if !data.ready}
    <div class="flex items-center justify-between gap-3 rounded-lg border border-amber-400/30 bg-amber-400/5 px-4 py-3 text-xs text-amber-300">
      <span>Isi bucket belum dipindai, jadi daftar bisa belum lengkap dan upload belum bisa dilakukan.</span>
      <Button size="sm" variant="soft" onclick={scan} disabled={scanning}>{scanning ? 'Memindai…' : 'Pindai sekarang'}</Button>
    </div>
  {/if}

  <nav aria-label="Lokasi folder" class="flex flex-wrap items-center gap-1.5 text-xs font-mono text-zinc-400">
    <a href={folderHref('')} class="inline-flex items-center gap-1.5 hover:text-orange-400 transition-colors {data.prefix ? '' : 'text-zinc-100'}">
      <Icon name="folder" class="w-3.5 h-3.5" /> {data.pool.name}
    </a>
    {#each crumbs as crumb, index (crumb.prefix)}
      <span class="text-zinc-600">/</span>
      {#if index === crumbs.length - 1}
        <span class="text-zinc-100" aria-current="page">{crumb.name}</span>
      {:else}
        <a href={folderHref(crumb.prefix)} class="hover:text-orange-400 transition-colors">{crumb.name}</a>
      {/if}
    {/each}
    {#if uploading}<span class="ml-3 text-orange-400">{uploading}</span>{/if}
  </nav>

  <Table columns={[{ label: 'Nama' }, { label: 'Ukuran' }, { label: 'Diubah' }, { label: 'Action', align: 'right' }]}>
    {#if data.prefix}
      <TableRow>
        <TableCell strong colspan={4}>
          <a href={folderHref(parent)} class="inline-flex items-center gap-2 text-zinc-400 hover:text-orange-400 transition-colors">
            <Icon name="arrow-left" class="w-4 h-4" /> ..
          </a>
        </TableCell>
      </TableRow>
    {/if}
    {#each data.folders as folder (folder)}
      <TableRow>
        <TableCell strong>
          <a href={folderHref(folder)} class="inline-flex items-center gap-2 hover:text-orange-400 transition-colors">
            <Icon name="folder" class="w-4 h-4 text-orange-400/80" />
            {fileName(folder).slice(0, -1)}
          </a>
        </TableCell>
        <TableCell muted>—</TableCell>
        <TableCell muted>—</TableCell>
        <TableCell align="right">
          <Button size="sm" variant="secondary" href={folderHref(folder)}>Buka</Button>
        </TableCell>
      </TableRow>
    {/each}
    {#each data.files as file (file.key)}
      <TableRow>
        <TableCell><span class="break-all">{fileName(file.key)}</span></TableCell>
        <TableCell>{formatSize(file.size)}</TableCell>
        <TableCell>{formatDateTime(file.modified)}</TableCell>
        <TableCell align="right">
          <div class="flex items-center justify-end gap-2">
            <Button size="sm" variant="secondary" href={downloadHref(file.key)}>Unduh</Button>
            {#if data.canWrite}
              <Button size="sm" variant="secondary" onclick={() => askDelete(file)}>Hapus</Button>
            {/if}
          </div>
        </TableCell>
      </TableRow>
    {/each}
    {#if empty}
      <TableRow>
        <TableCell muted align="center" colspan={4}>
          {data.after ? 'Tidak ada entri lagi.' : data.prefix ? 'Folder ini kosong.' : 'Bucket ini masih kosong.'}
          {#if data.canWrite && data.ready && !data.after}Klik Upload untuk menambah file.{/if}
        </TableCell>
      </TableRow>
    {/if}
  </Table>

  {#if data.after || data.next}
    <div class="flex items-center justify-between text-xs text-zinc-400">
      <span>{number.format(data.folders.length + data.files.length)} entri di halaman ini</span>
      <div class="flex items-center gap-2">
        {#if data.after}
          <Button size="sm" variant="secondary" href={folderHref(data.prefix)}>Kembali ke awal</Button>
        {/if}
        {#if data.next}
          <Button size="sm" variant="secondary" href={nextHref}>Berikutnya</Button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<Dialog bind:open={overwriteOpen} title="File sudah ada">
  <div class="space-y-4">
    <p class="text-xs text-zinc-300 leading-relaxed">
      File <span class="font-mono text-zinc-100 break-all">{overwriteFile?.name}</span> sudah ada di bucket ini.
      Apakah kamu ingin menimpa file yang lama?
    </p>
    <div class="pt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" onclick={() => resolveOverwrite(false)}>Batal</Button>
      <Button class="bg-orange-500! hover:bg-orange-400! text-white!" onclick={() => resolveOverwrite(true)}>Timpa file</Button>
    </div>
  </div>
</Dialog>

<Dialog bind:open={deleteOpen} title="Hapus file">
  <div class="space-y-4">
    <p class="text-xs text-zinc-300 leading-relaxed">
      File <span class="font-mono text-zinc-100 break-all">{deleteTarget?.key}</span> akan dihapus permanen dari akun R2 tempat
      file itu disimpan.
    </p>
    <div class="pt-2 flex items-center justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteOpen = false)}>Cancel</Button>
      <Button class="bg-rose-500! hover:bg-rose-400! text-white!" onclick={confirmDelete} disabled={deleting}>
        {deleting ? 'Menghapus…' : 'Hapus file'}
      </Button>
    </div>
  </div>
</Dialog>
