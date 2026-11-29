<script lang="ts">
  let { signedIn }: { signedIn: boolean } = $props();
</script>

<footer class="py-8 px-5 sm:px-8 mt-auto">
  <div
    class="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500"
  >
    <div class="flex items-center gap-2 font-mono">
      <span class="text-zinc-300 font-semibold">R2 Hub</span>
      <span>• Unified Multi-Account S3 Gateway</span>
    </div>
    <div class="flex items-center gap-5 font-mono text-[11px]">
      <a href={signedIn ? '/overview' : '/login'} class="hover:text-zinc-300 transition">
        {signedIn ? 'Console' : 'Login'}
      </a>
      <span>SigV4 Ready</span>
    </div>
  </div>
</footer>
