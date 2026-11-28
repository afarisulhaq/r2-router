<script lang="ts">
  import type { Snippet } from 'svelte';
  import Sidebar from '$lib/Shell/Sidebar.svelte';
  import LoginGate from '$lib/LoginGate.svelte';
  import type { Connection, User } from '$lib/types';

  export let user: User | null | undefined = undefined;
  export let connections: Connection[] = [];
  export let selectedId: string | null = null;
  export let busy = false;
  export let onHome: () => void = () => {};
  export let onOpen: (connection: Connection) => void = () => {};
  export let onConnect: () => void = () => {};
  export let onLogin: () => void = () => {};
  export let onLogout: () => void = () => {};

  export let children: Snippet | undefined = undefined;
  export let main: Snippet | undefined = undefined;
</script>

{#if user !== null}
  <div class="app">
    <Sidebar
      {connections}
      {selectedId}
      user={user ?? null}
      {busy}
      {onHome}
      {onOpen}
      {onConnect}
      {onLogout}
    />
    <div class="workspace-content">
      {#if main}{@render main()}{:else if children}{@render children()}{/if}
    </div>
  </div>
{:else}
  <LoginGate onSuccess={onLogin} />
{/if}

<style>
  .app {
    display: flex;
    min-height: 100dvh;
  }

  .workspace-content {
    --workspace-gutter: 40px;
    flex: 1;
    min-inline-size: 0;
  }

  @media (max-width: 900px) {
    .app {
      flex-direction: column;
    }

    .workspace-content {
      --workspace-gutter: 20px;
    }
  }
</style>
