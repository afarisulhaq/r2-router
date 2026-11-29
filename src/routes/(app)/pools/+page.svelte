<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import {
    Button,
    Dialog,
    Field,
    Icon,
    Input,
    PageHeader,
    ProgressBar,
    Select,
    StatusDot,
    nodeTone,
    toast
  } from '$lib/ui';
  import { formatSize } from '$lib/types';
  import type { PoolSummary } from '$lib/server/pool-summary';

  let { data }: { data: { pool: PoolSummary } } = $props();

  const percent = (used: number, cap: number) => (cap > 0 ? Math.round((used / cap) * 100) : 0);

  // --- Tambah akun R2: bucket fisik dibuat otomatis lewat token Cloudflare ---
  const empty = { name: '', accountId: '', apiToken: '', jurisdiction: '' };
  let open = $state(false);
  let form = $state({ ...empty });
  let error = $state('');
  let pending = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    pending = true;
    error = '';
    try {
      const response = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...form, name: form.name.trim() || undefined })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        error = payload?.message ?? 'Gagal menghubungkan akun.';
        return;
      }
      form = { ...empty };
      open = false;
      toast('Akun R2 terhubung');
      await invalidateAll();
    } finally {
      pending = false;
    }
  }
</script>

<svelte:head><title>R2 Account Pool · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader
    title="Connected R2 Accounts"
    description="Node Cloudflare R2 yang digabungkan di balik satu endpoint S3."
  >
    {#snippet actions()}
      <Button onclick={() => (open = true)}>
        <Icon name="plus" class="w-3.5 h-3.5" strokeWidth={2} /> Add Account
      </Button>
    {/snippet}
  </PageHeader>

  {#if data.pool.nodes.length}
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      {#each data.pool.nodes as node, index (node.accountId)}
        <div class="p-4 rounded-lg bg-zinc-900/30 border border-zinc-800/90 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-zinc-100 truncate">{node.name}</span>
            <span class="inline-flex items-center gap-1.5 text-[10px] font-mono text-emerald-400">
              <StatusDot /> Connected
            </span>
          </div>
          <div class="text-[11px] font-mono text-zinc-500 truncate">
            ID: {node.accountId.length > 14
              ? `${node.accountId.slice(0, 8)}...${node.accountId.slice(-6)}`
              : node.accountId}
          </div>
          <div>
            <div class="flex justify-between text-[11px] font-mono mb-1 tabular-nums">
              <span class="text-zinc-400">Free Storage</span>
              <span class="text-zinc-200">
                {formatSize(node.usedBytes)} / {formatSize(node.capBytes)}
              </span>
            </div>
            <ProgressBar
              label={`Penggunaan ${node.name}`}
              segments={[{ value: percent(node.usedBytes, node.capBytes), tone: nodeTone(index) }]}
            />
            {#if !node.scanned}
              <div class="text-[10px] font-mono text-amber-400 mt-1.5">belum dipindai</div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="flex min-h-36 items-center justify-center rounded-lg border border-zinc-800/90 bg-zinc-900/20 px-4 py-8 text-center text-xs text-zinc-500">
      Belum ada akun R2 terhubung.
    </div>
  {/if}
</div>

<Dialog bind:open title="Hubungkan Akun R2">
  <form onsubmit={submit} class="space-y-4">
    <Field label="Nama koneksi" for="acc-name" hint="Kosongkan untuk memakai nama bucket otomatis.">
      <Input id="acc-name" bind:value={form.name} maxlength={100} placeholder="CF-Media-01" autocomplete="off" />
    </Field>
    <Field label="Cloudflare Account ID" for="acc-id" hint="32 karakter heksadesimal.">
      <Input id="acc-id" bind:value={form.accountId} required pattern="[a-fA-F0-9]{'{32}'}" autocomplete="off" />
    </Field>
    <Field
      label="Cloudflare API Token"
      for="acc-token"
      hint="Butuh izin Workers R2 Storage: Edit. Token tidak disimpan; hanya kredensial S3 turunannya yang disimpan terenkripsi."
    >
      <Input id="acc-token" type="password" bind:value={form.apiToken} required autocomplete="new-password" />
    </Field>
    <Field label="Jurisdiction" for="acc-jur" hint="Lokasi data bucket yang dibuat otomatis; tidak bisa diubah setelahnya.">
      <Select
        id="acc-jur"
        bind:value={form.jurisdiction}
        options={[
          { value: '', label: 'Default' },
          { value: 'eu', label: 'EU' },
          { value: 'fedramp', label: 'FedRAMP' }
        ]}
      />
    </Field>
    {#if error}<p class="text-[11px] text-rose-400" role="alert">{error}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" disabled={pending}>{pending ? 'Membuat bucket…' : 'Connect'}</Button>
    </div>
  </form>
</Dialog>
