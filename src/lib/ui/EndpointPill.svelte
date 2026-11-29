<script lang="ts">
  import { copyText } from './clipboard';
  import Icon from './Icon.svelte';
  import StatusDot from './StatusDot.svelte';

  let { endpoint, nodes }: { endpoint: string; nodes: number } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    if (!(await copyText(endpoint, 'Endpoint'))) return;
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1600);
  }
</script>

<div class="flex items-center bg-zinc-900/80 border border-zinc-800 rounded-md p-0.5 pl-2.5">
  <span class="mr-2"><StatusDot label="Gateway online" /></span>
  <span class="hidden lg:inline text-[11px] font-mono text-zinc-500 mr-1.5">S3:</span>
  <code class="text-xs font-mono text-zinc-200 select-all max-w-40 sm:max-w-none truncate">
    {endpoint}
  </code>
  <span
    class="hidden sm:inline-flex items-center ml-2 px-1.5 py-0.5 rounded bg-zinc-950 text-[10px] font-mono text-zinc-400 border border-zinc-800 tabular-nums"
  >
    {nodes} {nodes === 1 ? 'Node' : 'Nodes'}
  </span>
  <button
    type="button"
    onclick={copy}
    class="ml-1.5 px-2 py-1 rounded text-[11px] font-mono transition flex items-center gap-1
      {copied
      ? 'bg-emerald-500/15 text-emerald-400'
      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white'}"
    title="Salin endpoint"
    aria-label="Salin endpoint"
  >
    {#key copied}
      <Icon name={copied ? 'check' : 'copy'} class="w-3 h-3 {copied ? 'animate-copy-pop' : ''}" strokeWidth={2} />
    {/key}
    <span class="hidden md:inline">{copied ? 'Copied' : 'Copy'}</span>
  </button>
</div>
