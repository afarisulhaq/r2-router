<script lang="ts">
  // Blok placeholder berdenyut. Ukuran diatur lewat class (mis. "h-3 w-24").
  let { class: klass = '', style }: { class?: string; style?: string } = $props();
</script>

<div class="animate-pulse rounded bg-zinc-800/70 {klass}" {style} aria-hidden="true"></div>
