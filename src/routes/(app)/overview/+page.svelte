<script lang="ts">
  import { Button, Metric, MetricStrip, PageHeader, Panel, Terminal, nodeTone } from '$lib/ui';
  import { edgeTone } from '$lib/ui/tone';
  import { formatSize, relativeTime } from '$lib/types';
  import type { ActivityLine, PoolSummary } from '$lib/server/pool-summary';

  let { data }: { data: { pool: PoolSummary; activity: ActivityLine[]; admin: boolean } } = $props();

  const pool = $derived(data.pool);
  const percent = (used: number, cap: number) => (cap > 0 ? Math.round((used / cap) * 100) : 0);
  const capGb = $derived(Math.round(pool.capBytes / 1024 ** 3));
  const allScanned = $derived(pool.nodes.every((node) => node.scanned));

  // Label singkat bergaya HTTP untuk aksi yang tercatat di tabel activity.
  const verbs: Record<string, { label: string; class: string }> = {
    'object.uploaded': { label: 'PUT', class: 'text-emerald-400' },
    'object.copied': { label: 'COPY', class: 'text-emerald-400' },
    'object.deleted': { label: 'DELETE', class: 'text-amber-400' }
  };
  const verb = (action: string) => verbs[action] ?? { label: action, class: 'text-zinc-400' };
</script>

<svelte:head><title>Gateway Overview · R2 Hub</title></svelte:head>

<div class="space-y-6">
  <PageHeader
    title="Unified S3 Gateway Overview"
    description="Agregasi multi-akun Cloudflare R2 dalam satu endpoint kompatibel S3."
  >
    {#snippet actions()}
      {#if data.admin}<Button href="/buckets">Virtual Buckets</Button>{/if}
    {/snippet}
  </PageHeader>

  <MetricStrip>
    <Metric
      label="POOLED STORAGE"
      tag={`${percent(pool.usedBytes, pool.capBytes)}%`}
      tagTone="orange"
      value={formatSize(pool.usedBytes)}
      unit={`/ ${formatSize(pool.capBytes)}`}
      note={`${pool.nodes.length} × 10 GB Free Quota`}
    />
    <Metric
      label="OBJECTS"
      tag={allScanned ? undefined : 'PARTIAL'}
      tagTone="amber"
      value={new Intl.NumberFormat('id-ID').format(pool.objects)}
      unit="objek"
      note={allScanned ? 'Dari pemindaian terakhir' : 'Ada bucket belum dipindai'}
    />
    <Metric
      label="R2 ACCOUNTS"
      tag={pool.nodes.length ? 'POOLED' : undefined}
      tagTone="emerald"
      value={pool.nodes.length}
      unit="akun"
      note={capGb ? `${capGb} GB kapasitas gabungan` : 'Belum ada akun'}
    />
    <Metric
      label="BUCKETS"
      tag="CONNECTED"
      value={pool.bucketCount}
      unit="bucket"
      note="Terhubung ke gateway"
    />
  </MetricStrip>

  <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
    <Panel
      class="lg:col-span-4"
      title="Account Pool Health"
      meta={`${pool.nodes.length} akun`}
      metaTone="emerald"
    >
      {#each pool.nodes as node, index (node.accountId)}
        {@const tone = nodeTone(index)}
        <div class="px-4 py-3 flex items-center justify-between gap-3">
          <div class="border-l-2 {edgeTone[tone]} pl-2.5 min-w-0">
            <div class="text-xs font-medium text-zinc-100 truncate">{node.name}</div>
            <div class="text-[11px] font-mono text-zinc-500 mt-0.5 tabular-nums">
              {formatSize(node.usedBytes)} / {formatSize(node.capBytes)} • {node.buckets} bucket
            </div>
            {#if !node.scanned}
              <div class="text-[10px] font-mono text-amber-400 mt-0.5">belum dipindai</div>
            {/if}
          </div>
          <span class="text-xs font-mono text-zinc-300 tabular-nums">
            {percent(node.usedBytes, node.capBytes)}%
          </span>
        </div>
      {:else}
        <div class="flex min-h-36 items-center justify-center px-4 py-8 text-center text-xs text-zinc-500">
          Belum ada akun R2 terhubung. Tambahkan koneksi untuk mulai memakai gateway.
        </div>
      {/each}
    </Panel>

    <Terminal title="s3-gateway — aktivitas terbaru" class="lg:col-span-8" bodyClass="h-64 space-y-1.5">
      {#each data.activity as line (line.id)}
        {@const v = verb(line.action)}
        <div>
          <span class={v.class}>{v.label}</span>
          <span class="text-zinc-300">/{line.objectKey ?? ''}</span>
          <span class="text-zinc-500">→</span>
          <span class="text-orange-400">[{line.node}]</span>
          <span class="text-zinc-500">({relativeTime(line.createdAt)})</span>
        </div>
      {:else}
        <div class="text-zinc-500">Belum ada aktivitas objek yang tercatat.</div>
      {/each}
    </Terminal>
  </div>
</div>
