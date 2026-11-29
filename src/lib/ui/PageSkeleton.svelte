<script lang="ts">
  import Skeleton from './Skeleton.svelte';

  // Kerangka sesuai bentuk tiap halaman agar tata letak tidak melompat saat data tiba.
  let { kind, columns = 5 }: { kind: 'overview' | 'table' | 'cards'; columns?: number } =
    $props();

  const frame = 'rounded-lg border border-zinc-800/90 bg-zinc-900/20';
</script>

<div class="space-y-6" role="status" aria-busy="true" aria-live="polite">
  <span class="sr-only">Memuat halaman…</span>

  <!-- Header halaman -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div class="space-y-2">
      <Skeleton class="h-5 w-56" />
      <Skeleton class="h-3 w-80 max-w-full" />
    </div>
    <Skeleton class="h-8 w-28 rounded-md" />
  </div>

  {#if kind === 'overview'}
    <div
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-lg border border-zinc-800/90 bg-zinc-900/25 divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80"
    >
      {#each Array(4) as _, i (i)}
        <div class="p-4 space-y-3">
          <Skeleton class="h-3 w-24" />
          <Skeleton class="h-6 w-32" />
          <Skeleton class="h-3 w-28" />
        </div>
      {/each}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div class="{frame} lg:col-span-4 divide-y divide-zinc-800/70">
        <div class="px-4 py-2.5"><Skeleton class="h-3 w-32" /></div>
        {#each Array(3) as _, i (i)}
          <div class="px-4 py-3 flex items-center justify-between gap-3">
            <div class="space-y-2">
              <Skeleton class="h-3 w-28" />
              <Skeleton class="h-2.5 w-40" />
            </div>
            <Skeleton class="h-3 w-8" />
          </div>
        {/each}
      </div>
      <div class="{frame} lg:col-span-8 overflow-hidden">
        <div class="px-3.5 py-2 border-b border-zinc-800/80"><Skeleton class="h-3 w-48" /></div>
        <div class="p-3.5 h-64 space-y-3">
          {#each [70, 55, 82, 48, 64, 76] as width, i (i)}
            <Skeleton class="h-3" style="width: {width}%" />
          {/each}
        </div>
      </div>
    </div>
  {:else if kind === 'table'}
    <div class="{frame} overflow-hidden">
      <div class="flex gap-6 px-4 py-3 border-b border-zinc-800/80 bg-zinc-900/40">
        {#each Array(columns) as _, i (i)}<Skeleton class="h-3 flex-1" />{/each}
      </div>
      <div class="divide-y divide-zinc-800/70">
        {#each Array(5) as _, i (i)}
          <div class="flex items-center gap-6 px-4 py-3.5">
            {#each Array(columns) as _, j (j)}<Skeleton class="h-3 flex-1" />{/each}
          </div>
        {/each}
      </div>
    </div>
  {:else if kind === 'cards'}
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      {#each Array(3) as _, i (i)}
        <div class="p-4 rounded-lg bg-zinc-900/30 border border-zinc-800/90 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <Skeleton class="h-3 w-28" />
            <Skeleton class="h-3 w-16" />
          </div>
          <Skeleton class="h-3 w-40" />
          <div class="space-y-2">
            <div class="flex justify-between"><Skeleton class="h-3 w-20" /><Skeleton class="h-3 w-24" /></div>
            <Skeleton class="h-1 w-full rounded-full" />
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
