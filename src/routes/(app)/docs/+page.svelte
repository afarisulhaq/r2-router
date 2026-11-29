<script lang="ts">
  import { page } from '$app/state';
  import { Badge, CopyField, Icon, PageHeader, Panel, copyText } from '$lib/ui';
  import { buildSnippets } from '$lib/docs/snippets';

  const endpoint = $derived(`${page.url.origin}/s3`);
  const snippets = $derived(buildSnippets(endpoint));
  let active = $state('cli');
  const current = $derived(snippets.find((item) => item.id === active) ?? snippets[0]);

  let copied = $state(false);
  async function copy() {
    if (await copyText(current.code, 'Kode')) {
      copied = true;
      setTimeout(() => (copied = false), 1600);
    }
  }

  const params: [string, string][] = [
    ['Endpoint', 'Origin deployment diikuti /s3 (lihat di atas).'],
    ['Region', 'auto, nilai bebas tetapi wajib terisi.'],
    ['Bucket', 'ID bucket yang tampil di halaman API Key, bukan nama bucket R2 fisik.'],
    ['Addressing', 'Path-style: endpoint/bucket/key. Virtual-hosted-style tidak didukung.'],
    ['Kredensial', 'Access Key ID dan Secret Access Key dari halaman API Key.']
  ];

  const limits = [
    'Maksimum 16 MiB per PUT atau per bagian multipart. File yang lebih besar wajib multipart dengan part size 8 MiB.',
    'Matikan checksum tambahan SDK (WHEN_REQUIRED). Gateway belum mendukung chunked/trailer signing, jadi SDK baru yang mengirim checksum otomatis akan ditolak.',
    'Mendukung ListObjectsV2, HeadObject, GetObject, PutObject, CopyObject dalam bucket yang sama, DeleteObject, DeleteObjects (sampai 1000 key), dan multipart upload.',
    'Belum tersedia: presigned URL gateway, versioning, ACL, SigV4A, membuat atau menghapus bucket, dan ListMultipartUploads.',
    'PutObject tidak menimpa objek yang sudah ada, berbeda dari default AWS S3.',
    'Key hanya-baca menolak PUT, POST, dan DELETE. Key yang dicabut langsung ditolak pada request berikutnya.'
  ];
</script>

<svelte:head><title>Docs · R2 Hub</title></svelte:head>

<div class="space-y-5 min-w-0">
  <PageHeader
    title="Docs"
    description="Pakai AWS SDK atau tool S3 apa pun dengan mengganti endpoint dan kredensial. Buat key di halaman API Key."
  />

  <CopyField label="Endpoint S3" value={endpoint} />

  <Panel title="Parameter koneksi">
    {#each params as [name, text] (name)}
      <div class="px-4 py-2.5 flex items-start gap-4 text-xs">
        <span class="w-24 shrink-0 font-mono text-zinc-400">{name}</span>
        <span class="text-zinc-300">{text}</span>
      </div>
    {/each}
  </Panel>

  <section class="rounded-lg border border-zinc-800/90 bg-zinc-900/20 min-w-0">
    <div class="flex overflow-x-auto border-b border-zinc-800/80 px-2 pt-2 gap-1" role="tablist" aria-label="Bahasa">
      {#each snippets as item (item.id)}
        <button
          type="button"
          role="tab"
          aria-selected={active === item.id}
          onclick={() => (active = item.id)}
          class="px-3 py-2 rounded-t-md text-xs font-medium whitespace-nowrap transition
            {active === item.id ? 'bg-zinc-800/90 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'}"
        >
          {item.label}
        </button>
      {/each}
    </div>

    <div class="px-4 py-2.5 border-b border-zinc-800/80 flex items-center justify-between gap-3">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-[11px] font-mono text-zinc-400 truncate">{current.file}</span>
        {#if current.install}<Badge class="shrink-0">{current.install}</Badge>{/if}
      </div>
      <button
        type="button"
        onclick={copy}
        class="text-[11px] shrink-0 inline-flex items-center gap-1 transition-colors {copied ? 'text-emerald-400' : 'text-orange-400 hover:underline'}"
      >
        {#if copied}<Icon name="check" class="w-3 h-3 animate-copy-pop" strokeWidth={2.4} />{/if}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <pre class="p-4 font-mono text-xs text-zinc-300 overflow-x-auto leading-relaxed"><code>{current.code}</code></pre>
  </section>

  <Panel title="Batasan gateway">
    {#each limits as text (text)}
      <div class="px-4 py-2.5 text-xs text-zinc-300">{text}</div>
    {/each}
  </Panel>
</div>
