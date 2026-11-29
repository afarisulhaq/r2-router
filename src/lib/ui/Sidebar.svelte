<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import Icon from './Icon.svelte';
  import { nav } from './nav';

  let {
    mobileOpen,
    collapsed,
    onNavigate,
    header,
    footer,
    counts = {},
    admin = false,
    owner = false
  }: {
    mobileOpen: boolean;
    collapsed: boolean;
    onNavigate: () => void;
    header?: Snippet;
    footer?: Snippet;
    // Hitungan kecil di ujung kanan item nav, dikunci oleh href.
    counts?: Record<string, { value: number | string; tone?: 'emerald' | 'zinc' }>;
    admin?: boolean;
    owner?: boolean;
  } = $props();

  // Item khusus admin / owner disembunyikan untuk yang lain (halamannya tetap dijaga di server).
  const groups = $derived(
    nav
      .map((group) => ({ ...group, items: group.items.filter((item) => (!item.adminOnly || admin) && (!item.ownerOnly || owner)) }))
      .filter((group) => group.items.length)
  );

  const isActive = (href: string) =>
    page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);
</script>

<aside
  id="sidebar"
  class="fixed md:static inset-y-0 top-13 md:top-0 left-0 z-30 border-r border-zinc-800/80 bg-zinc-950 flex flex-col justify-between shrink-0 transition-all duration-200 ease-out overflow-hidden
    {mobileOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0
    {collapsed ? 'w-56 p-3 md:w-0 md:p-0 md:border-r-0 md:opacity-0' : 'w-56 p-3'}"
  inert={collapsed ? true : undefined}
>
  <div class="min-h-0 flex flex-col gap-4">
  {@render header?.()}
  <nav class="space-y-5 overflow-y-auto" aria-label="Navigasi utama">
    {#each groups as group (group.label)}
      <div class="space-y-0.5">
        <div class="px-2.5 pb-1.5 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
          {group.label}
        </div>
        {#each group.items as item (item.href)}
          {@const active = isActive(item.href)}
          <a
            href={item.href}
            onclick={onNavigate}
            aria-current={active ? 'page' : undefined}
            class="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs font-medium transition active:scale-[0.98]
              {active
              ? 'bg-zinc-900 text-zinc-100 border-zinc-800'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50 border-transparent'}"
          >
            <Icon
              name={item.icon}
              class="w-3.5 h-3.5 shrink-0 transition-colors duration-200 {active ? 'text-orange-400' : ''}"
            />
            <span class="flex-1">{item.label}</span>
            {#if counts[item.href]}
              <span
                class="text-[10px] font-mono tabular-nums {counts[item.href].tone === 'emerald'
                  ? 'text-emerald-400'
                  : 'text-zinc-500'}">{counts[item.href].value}</span
              >
            {/if}
          </a>
        {/each}
      </div>
    {/each}
  </nav>
  </div>

  {@render footer?.()}
</aside>
