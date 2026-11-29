<script lang="ts">
  import { toastState } from './toast.svelte';

  let el = $state<HTMLDivElement>();

  // <dialog> modal berada di top layer browser, jadi z-index tidak bisa mengalahkannya.
  // Popover manual juga masuk top layer, dan yang dibuka paling akhir berada paling atas:
  // tiap toast baru membukanya ulang agar selalu di atas modal yang sedang terbuka.
  $effect(() => {
    if (!el || toastState.sequence === 0) return;
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  });
</script>

<div
  bind:this={el}
  popover="manual"
  role="status"
  aria-live="polite"
  class="fixed inset-auto m-0 bottom-4 right-4 px-3.5 py-2 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-100 shadow-xl transition-all duration-300 ease-out pointer-events-none overflow-visible
    {toastState.visible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-8 scale-95 opacity-0'}"
>
  {toastState.message}
</div>
