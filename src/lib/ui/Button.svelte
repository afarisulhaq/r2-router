<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  let {
    variant = 'primary',
    size = 'sm',
    href,
    children,
    class: klass = '',
    ...rest
  }: {
    variant?: 'primary' | 'secondary' | 'soft' | 'light' | 'ghost';
    size?: 'sm' | 'md';
    href?: string;
    children: Snippet;
  } & HTMLButtonAttributes = $props();

  const styles = {
    primary:
      'bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold hover:shadow-[0_4px_18px_-4px] hover:shadow-orange-500/50',
    secondary: 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 font-medium',
    soft: 'bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-orange-400 font-medium',
    light: 'bg-zinc-100 hover:bg-white text-zinc-950 font-semibold',
    ghost: 'text-zinc-300 hover:text-white font-medium'
  } as const;
  const sizes = { sm: 'px-3 py-1.5', md: 'px-4 py-2.5' } as const;

  const cls = $derived(
    `inline-flex items-center justify-center gap-2 rounded-md text-xs transition active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none ${sizes[size]} ${styles[variant]} ${klass}`
  );
</script>

{#if href}
  <a {href} class={cls}>{@render children()}</a>
{:else}
  <button type="button" class={cls} {...rest}>{@render children()}</button>
{/if}
