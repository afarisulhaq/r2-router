<script lang="ts">
  import { navigating } from '$app/state';
</script>

<!-- Bilah tipis di atas layar selama navigasi; muncul setelah jeda singkat agar tidak berkedip pada navigasi cepat. -->
{#if navigating.to}
  <div class="fixed inset-x-0 top-0 z-50 h-0.5 pointer-events-none" aria-hidden="true">
    <div
      class="animate-nav-progress h-full bg-orange-500 shadow-[0_0_8px] shadow-orange-500/60"
    ></div>
  </div>
{/if}
