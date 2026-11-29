<script lang="ts">
  import { fillTone, type Tone } from './tone';

  let { tone = 'emerald', label, class: klass = '' }: { tone?: Tone; label?: string; class?: string } =
    $props();
</script>

<span
  class="w-1.5 h-1.5 rounded-full shrink-0 {fillTone[tone]} {klass}"
  title={label}
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
></span>
