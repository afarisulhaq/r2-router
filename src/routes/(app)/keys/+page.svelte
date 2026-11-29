<script lang="ts">
  import { page } from '$app/state';
  import { Badge, Button, CopyField, Dialog, Field, Icon, IconButton, Input, PageHeader, Panel, Select, toast } from '$lib/ui';
  import { relativeTime } from '$lib/types';

  type Permission = 'read' | 'write';
  type Bucket = { id: string; name: string; method: string; permission: Permission };
  type KeyRow = { access_key_id: string; owner_id: string | null; name: string; permission: Permission; created_at: string };
  type Inventory = { members: number; ready: boolean; scanning: boolean };
  type BucketKeys = { keys: KeyRow[]; inventory: Inventory };
  type Created = { accessKeyId: string; secretAccessKey: string; bucket: string; endpoint: string };
  type Row = { key: KeyRow; bucket: Bucket };

  let {
    data
  }: {
    data: {
      meId: string;
      owner: boolean;
      buckets: Bucket[];
      members: Record<string, string>;
    };
  } = $props();

  // Route data can briefly be incomplete during team changes/navigation; keep the page safe.
  const buckets = $derived(Array.isArray(data.buckets) ? data.buckets : []);
  const members = $derived(data.members ?? {});
  const endpoint = $derived(`${page.url.origin}/s3`);
  const methodLabel: Record<string, string> = { priority: 'Priority', 'round-robin': 'Round Robin', 'free-space': 'Free Space' };
  let byBucket = $state<Record<string, BucketKeys>>({});
  let loading = $state(true);
  let scanning = $state<string | null>(null);

  async function request(url: string, init?: RequestInit) {
    const response = await fetch(url, init);
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new Error(payload?.message ?? 'Permintaan gagal.');
    }
    return response.json();
  }

  async function load() {
    const currentBuckets = buckets;
    loading = true;
    try {
      const entries = await Promise.all(
        currentBuckets.map(async (bucket) => {
          const result = (await request(`/api/pools/${encodeURIComponent(bucket.id)}/keys`)) as BucketKeys;
          return [bucket.id, { keys: result.keys, inventory: result.inventory }] as const;
        })
      );
      byBucket = Object.fromEntries(entries);
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      loading = false;
    }
  }

  // Muat ulang saat daftar bucket berubah (mis. ganti team di sidebar).
  $effect(() => {
    void buckets;
    load();
  });

  // Satu daftar untuk semua key; tiap key diberi label bucket tujuannya.
  const rows = $derived<Row[]>(
    buckets
      .flatMap((bucket) => (byBucket[bucket.id]?.keys ?? []).map((key) => ({ key, bucket })))
      .sort((a, b) => b.key.created_at.localeCompare(a.key.created_at))
  );
  const unscanned = $derived(buckets.filter((bucket) => byBucket[bucket.id] && !byBucket[bucket.id].inventory.ready));

  // Buat key
  let createOpen = $state(false);
  let form = $state({ bucket: '', name: '', permission: 'read' as Permission });
  let formError = $state('');
  let busy = $state(false);
  let created = $state<Created | null>(null);
  let createdOpen = $state(false);

  const selected = $derived(buckets.find((bucket) => bucket.id === form.bucket));
  const canWrite = $derived(selected?.permission === 'write');

  function openCreate() {
    form = { bucket: buckets[0]?.id ?? '', name: '', permission: 'read' };
    formError = '';
    createOpen = true;
  }

  async function submitCreate(event: SubmitEvent) {
    event.preventDefault();
    formError = '';
    busy = true;
    try {
      created = (await request(`/api/pools/${encodeURIComponent(form.bucket)}/keys`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: form.name, permission: canWrite ? form.permission : 'read' })
      })) as Created;
      createOpen = false;
      createdOpen = true;
      await load();
    } catch (cause) {
      formError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  // Pemindaian inventaris bucket: diselesaikan bertahap bila akun punya banyak objek.
  async function scan(bucket: Bucket) {
    scanning = bucket.id;
    try {
      let action: 'start' | 'continue' = byBucket[bucket.id]?.inventory.scanning ? 'continue' : 'start';
      for (let round = 0; round < 40; round++) {
        const result = (await request(`/api/pools/${encodeURIComponent(bucket.id)}/inventory`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action })
        })) as { done?: boolean };
        action = 'continue';
        if (result.done) break;
      }
      await load();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      scanning = null;
    }
  }

  // Cabut key
  let revokeTarget = $state<Row | null>(null);
  let revokeOpen = $state(false);

  async function revoke() {
    if (!revokeTarget) return;
    busy = true;
    try {
      const target = revokeTarget;
      await request(`/api/pools/${encodeURIComponent(target.bucket.id)}/keys?accessKeyId=${encodeURIComponent(target.key.access_key_id)}`, { method: 'DELETE' });
      revokeOpen = false;
      toast('Key dicabut');
      await load();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>API Key · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader
    title="API Key"
    description={data.owner
      ? 'Key S3 untuk mengakses virtual bucket team ini dari aplikasi. Owner melihat semua key; member hanya key miliknya.'
      : 'Key S3 untuk mengakses virtual bucket yang diizinkan kepadamu. Secret hanya tampil sekali saat key dibuat.'}
  >
    {#snippet actions()}
      <Button variant="secondary" href="/docs">Lihat docs</Button>
      <Button onclick={() => openCreate()} disabled={!buckets.length}>Buat key</Button>
    {/snippet}
  </PageHeader>

  <div class="grid gap-3 sm:grid-cols-2">
    <CopyField label="Endpoint S3" value={endpoint} />
    <CopyField label="Region" value="auto" />
  </div>

  {#if buckets.length}
    <Panel title="Key" meta={`${rows.length} key`} metaTone="zinc">
      {#each unscanned as bucket (bucket.id)}
        <div class="px-4 py-2.5 flex items-center justify-between gap-3 text-[11px] text-amber-400">
          <span>Akun-akun bucket <span class="font-mono">{bucket.name}</span> belum selesai dipindai; upload lewat key bucket ini ditolak sampai selesai.</span>
          <Button size="sm" variant="secondary" onclick={() => scan(bucket)} disabled={scanning !== null}>{scanning === bucket.id ? 'Memindai…' : 'Pindai sekarang'}</Button>
        </div>
      {/each}
      {#each rows as row (row.key.access_key_id)}
        <div class="flex items-center gap-3 px-4 py-2.5">
          <div class="min-w-0 flex-1">
            <div class="text-xs text-zinc-100 truncate">
              {row.key.name}{#if row.key.owner_id && row.key.owner_id !== data.meId}<span class="text-zinc-500"> · {members[row.key.owner_id] ?? 'member'}</span>{/if}
            </div>
            <div class="text-[11px] font-mono text-zinc-500 truncate select-all">{row.key.access_key_id}</div>
          </div>
          <div class="hidden sm:flex items-center gap-2">
            <Badge tone="orange">{row.bucket.name}</Badge>
            <Badge tone={row.key.permission === 'write' ? 'orange' : 'neutral'}>{row.key.permission === 'write' ? 'Read & write' : 'Read only'}</Badge>
            <span class="text-[11px] text-zinc-500">{relativeTime(row.key.created_at)}</span>
          </div>
          <IconButton label={`Cabut key ${row.key.name}`} onclick={() => { revokeTarget = row; revokeOpen = true; }}>
            <Icon name="trash" class="w-4 h-4" />
          </IconButton>
        </div>
      {:else}
        <div class="flex min-h-24 items-center justify-center px-4 py-5 text-center text-xs text-zinc-500">{loading ? 'Memuat key…' : 'Belum ada key. Klik Buat key.'}</div>
      {/each}
    </Panel>
  {:else}
    <Panel title="Key">
      <div class="flex min-h-36 flex-col items-center justify-center gap-2 px-4 py-8 text-center text-xs text-zinc-500">
        <p>Belum ada virtual bucket yang bisa kamu akses di team ini.</p>
        <p>
          {#if data.owner}
            <a href="/buckets" class="text-orange-400 hover:underline">Buat virtual bucket</a> dulu, lalu buat key untuknya.
          {:else}
            Minta owner team membuat bucket dan memberi izin akses.
          {/if}
        </p>
      </div>
    </Panel>
  {/if}
</div>

<Dialog bind:open={createOpen} title="Buat API key">
  <form onsubmit={submitCreate} class="space-y-4">
    <Field label="Virtual bucket" for="key-bucket" hint={selected ? `Routing: ${methodLabel[selected.method] ?? selected.method}.` : undefined}>
      <Select id="key-bucket" bind:value={form.bucket} options={buckets.map((bucket) => ({ value: bucket.id, label: bucket.name }))} />
    </Field>
    <Field label="Nama key" for="key-name" hint="Pengingat pemakaian, mis. nama aplikasi atau server.">
      <Input id="key-name" bind:value={form.name} required maxlength={100} autocomplete="off" placeholder="backend-produksi" />
    </Field>
    <Field label="Izin" for="key-permission" hint={canWrite ? undefined : 'Izinmu di bucket ini hanya baca, jadi key juga hanya bisa membaca.'}>
      <Select
        id="key-permission"
        bind:value={form.permission}
        options={[
          { value: 'read', label: 'Read only' },
          { value: 'write', label: 'Read & write', disabled: !canWrite }
        ]}
      />
    </Field>
    {#if formError}<p class="text-[11px] text-rose-400" role="alert">{formError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button type="button" variant="secondary" onclick={() => (createOpen = false)}>Batal</Button>
      <Button type="submit" disabled={busy || !form.bucket}>{busy ? 'Membuat…' : 'Buat key'}</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={createdOpen} title="Key dibuat" class="max-w-xl">
  {#if created}
    <div class="space-y-4">
      <p class="text-xs text-amber-400">Salin secret sekarang. Secret tidak akan ditampilkan lagi setelah dialog ini ditutup.</p>
      <CopyField label="Access Key ID" value={created.accessKeyId} />
      <CopyField label="Secret Access Key" value={created.secretAccessKey} />
      <CopyField label="Bucket" value={created.bucket} />
      <CopyField label="Endpoint" value={created.endpoint} />
      <div class="pt-2 flex justify-between items-center gap-2">
        <a href="/docs" class="text-[11px] text-orange-400 hover:underline">Cara memakainya di tiap bahasa →</a>
        <Button onclick={() => { createdOpen = false; created = null; }}>Selesai</Button>
      </div>
    </div>
  {/if}
</Dialog>

<Dialog bind:open={revokeOpen} title={`Cabut key${revokeTarget ? ` · ${revokeTarget.key.name}` : ''}`}>
  <div class="space-y-4">
    <p class="text-xs text-zinc-300">Aplikasi yang memakai key ini langsung ditolak pada request berikutnya. Tindakan ini tidak bisa dibatalkan.</p>
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (revokeOpen = false)}>Batal</Button>
      <Button onclick={revoke} disabled={busy}>{busy ? 'Mencabut…' : 'Cabut key'}</Button>
    </div>
  </div>
</Dialog>
