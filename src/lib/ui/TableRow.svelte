<script lang="ts">
  import type { Snippet } from 'svelte';

  let { children, onclick }: { children: Snippet; onclick?: () => void } = $props();

  function handleClick(event: MouseEvent) {
    if (!onclick || !(event.target instanceof Element)) return;
    if (event.target.closest('a, button, input, select, textarea, [role="menu"], [data-row-action]')) return;
    onclick();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!onclick || event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onclick();
    }
  }
</script>

<tr
  class="hover:bg-zinc-900/40 transition-colors duration-150 {onclick ? 'cursor-pointer' : ''}"
  onclick={handleClick}
  onkeydown={handleKeydown}
  role={onclick ? 'link' : undefined}
  tabindex={onclick ? 0 : undefined}
>
  {@render children()}
</tr>
