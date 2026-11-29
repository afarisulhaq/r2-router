<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    columns,
    children,
    class: klass = ''
  }: {
    columns: { label: string; align?: 'right' }[];
    children: Snippet;
    class?: string;
  } = $props();
</script>

<div class="rounded-lg border border-zinc-800/90 bg-zinc-900/20 overflow-x-auto {klass}">
  <table class="w-full text-left border-collapse text-xs">
    <thead>
      <tr class="border-b border-zinc-800/80 text-zinc-500 font-mono text-[11px] bg-zinc-900/40">
        {#each columns as column (column.label)}
          <th class="py-2.5 px-4 font-medium {column.align === 'right' ? 'text-right' : ''}">
            {column.label}
          </th>
        {/each}
      </tr>
    </thead>
    <tbody class="divide-y divide-zinc-800/70 font-mono tabular-nums">
      {@render children()}
    </tbody>
  </table>
</div>
