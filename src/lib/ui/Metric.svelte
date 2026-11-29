<script lang="ts">
  import { textTone, type Tone } from './tone';

  let {
    label,
    tag,
    tagTone = 'zinc',
    value,
    unit,
    note
  }: {
    label: string;
    tag?: string;
    tagTone?: Tone;
    value: string | number;
    unit?: string;
    note?: string;
  } = $props();
</script>

<div class="p-4">
  <div class="flex items-center justify-between text-[11px] font-mono text-zinc-500">
    <span>{label}</span>
    {#if tag}<span class={textTone[tagTone]}>{tag}</span>{/if}
  </div>
  <div class="mt-2 text-xl font-semibold text-zinc-100 tabular-nums">
    {value}{#if unit}&nbsp;<span class="text-xs font-normal text-zinc-500">{unit}</span>{/if}
  </div>
  {#if note}<div class="mt-1 text-[11px] text-zinc-500 font-mono">{note}</div>{/if}
</div>
