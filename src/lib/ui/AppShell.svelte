<script lang="ts">
  import type { Snippet } from 'svelte';
  import Header from './Header.svelte';
  import Sidebar from './Sidebar.svelte';
  import Toaster from './Toaster.svelte';
  import NavProgress from './NavProgress.svelte';
  import PageSkeleton from './PageSkeleton.svelte';
  import { navigating } from '$app/state';
  import { fade } from 'svelte/transition';
  import { motionMs } from './motion';

  let {
    children,
    headerActions,
    sidebarHeader,
    sidebarFooter,
    counts,
    admin = false,
    owner = false
  }: {
    children: Snippet;
    headerActions?: Snippet;
    sidebarHeader?: Snippet;
    sidebarFooter?: Snippet;
    counts?: Record<string, { value: number | string; tone?: 'emerald' | 'zinc' }>;
    admin?: boolean;
    owner?: boolean;
  } = $props();

  // Skeleton menggantikan halaman lama selama halaman tujuan masih dimuat dari server.
  // Baru tampil setelah 150 ms agar navigasi cepat (atau yang sudah di-preload) tidak berkedip.
  const skeletons: Record<string, { kind: 'overview' | 'table' | 'cards'; columns?: number }> = {
    '/overview': { kind: 'overview' },
    '/buckets': { kind: 'table', columns: 5 },
    '/team': { kind: 'table', columns: 4 },
    '/keys': { kind: 'table', columns: 4 },
    '/users': { kind: 'table', columns: 5 },
    '/pools': { kind: 'cards' }
  };
  const skeleton = $derived.by(() => {
    const id = navigating.to?.route.id ?? '';
    const key = Object.keys(skeletons).find((path) => id.endsWith(path));
    return key ? skeletons[key] : null;
  });
  let showSkeleton = $state(false);
  $effect(() => {
    if (!skeleton) {
      showSkeleton = false;
      return;
    }
    const timer = setTimeout(() => (showSkeleton = true), 150);
    return () => clearTimeout(timer);
  });

  let mobileOpen = $state(false);
  let collapsed = $state(false);

  function toggle() {
    // Di bawah breakpoint md sidebar menjadi drawer; di atasnya bisa diciutkan.
    if (window.innerWidth < 768) mobileOpen = !mobileOpen;
    else collapsed = !collapsed;
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (mobileOpen = false)} />

<div class="h-screen flex flex-col overflow-hidden">
  <Header onToggle={toggle} actions={headerActions} />

  <div class="flex flex-1 overflow-hidden relative">
    {#if mobileOpen}
      <button
        type="button"
        aria-label="Tutup sidebar"
        tabindex="-1"
        onclick={() => (mobileOpen = false)}
        transition:fade={{ duration: motionMs(200) }}
        class="fixed inset-0 bg-black/60 backdrop-blur-sm z-20 md:hidden"
      ></button>
    {/if}

    <Sidebar
      {mobileOpen}
      {collapsed}
      {counts}
      {admin}
      {owner}
      onNavigate={() => (mobileOpen = false)}
      header={sidebarHeader}
      footer={sidebarFooter}
    />

    <main class="flex-1 overflow-y-auto p-5 sm:p-7 space-y-7 bg-canvas">
      {#if showSkeleton && skeleton}
        <PageSkeleton {...skeleton} />
      {:else}
        {@render children()}
      {/if}
    </main>
  </div>
</div>

<NavProgress />
<Toaster />
