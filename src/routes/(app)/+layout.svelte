<script lang="ts">
  import type { Snippet } from 'svelte';
  import { goto } from '$app/navigation';
  import {
    AppShell,
    EndpointPill,
    QuotaSummary,
    SettingsDialog,
    UserMenu,
    TeamSwitcher,
    nodeTone
  } from '$lib/ui';
  import { formatSize } from '$lib/types';
  import type { PoolSummary } from '$lib/server/pool-summary';

  let {
    data,
    children
  }: {
    data: {
      user: { name?: string; email?: string };
      admin: boolean;
      isOwner: boolean;
      dialect: 'sqlite' | 'postgres';
      virtualBuckets: number;
      pool: PoolSummary;
      teamOptions: { id: string; name: string; personal: boolean; mine: boolean; members: number }[];
      activeTeamId: string | null;
    };
    children: Snippet;
  } = $props();

  let signingOut = $state(false);
  let settingsOpen = $state(false);

  async function logout() {
    signingOut = true;
    try {
      await fetch('/api/session', { method: 'DELETE' });
    } finally {
      signingOut = false;
      await goto('/login', { invalidateAll: true });
    }
  }

  const pool = $derived(data.pool);
  const segments = $derived(
    pool.nodes.map((node, index) => ({
      value: pool.capBytes > 0 ? (node.usedBytes / pool.capBytes) * 100 : 0,
      tone: nodeTone(index)
    }))
  );
  const counts = $derived({
    '/buckets': { value: data.virtualBuckets, tone: 'zinc' as const },
    '/pools': { value: pool.nodes.length, tone: 'emerald' as const }
  });
</script>

<AppShell {counts} admin={data.admin} owner={data.isOwner}>
  {#snippet headerActions()}
    <EndpointPill endpoint={pool.endpoint} nodes={pool.nodes.length} />
    <UserMenu
      name={data.user.name}
      email={data.user.email}
      onSignOut={logout}
      onSettings={() => (settingsOpen = true)}
      {signingOut}
    />
  {/snippet}

  {#snippet sidebarHeader()}
    <TeamSwitcher teamOptions={data.teamOptions} activeId={data.activeTeamId} />
  {/snippet}

  {#snippet sidebarFooter()}
    <QuotaSummary used={formatSize(pool.usedBytes)} cap={formatSize(pool.capBytes)} {segments} />
  {/snippet}

  {@render children()}
</AppShell>

<SettingsDialog
  bind:open={settingsOpen}
  endpoint={pool.endpoint}
  nodes={pool.nodes.length}
  capBytes={pool.capBytes}
  connectionIds={pool.connectionIds}
  dialect={data.dialect}
  admin={data.admin}
  user={data.user}
/>
