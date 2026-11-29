<script lang="ts">
  import { scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Icon from './Icon.svelte';
  import { motionMs } from './motion';

  // Dropdown kustom (pola select-only combobox + listbox): fokus tetap di tombol, panel opsi memakai
  // popover top-layer sehingga tidak terpotong <dialog> dan tetap bisa diberi gaya penuh.
  type Option = { value: string; label: string; disabled?: boolean };

  let {
    // Tanpa nilai bawaan: bind:value boleh menerima undefined (mis. draft[id] yang belum ada).
    value = $bindable(),
    options,
    id,
    name,
    disabled = false,
    placeholder = 'Pilih…',
    class: klass = ''
  }: {
    value?: string | undefined;
    options: Option[];
    id?: string;
    name?: string;
    disabled?: boolean;
    placeholder?: string;
    class?: string;
  } = $props();

  const uid = $props.id();
  const listId = `${uid}-list`;
  const optionId = (index: number) => `${uid}-opt-${index}`;

  let open = $state(false);
  let active = $state(0);
  let trigger = $state<HTMLButtonElement>();
  let panel = $state<HTMLUListElement>();
  let pos = $state({ top: 0, left: 0, width: 0, up: false });
  let typed = '';
  let typedAt = 0;

  const selected = $derived(options.find((option) => option.value === value));
  const enabled = (index: number) => !options[index]?.disabled;

  function place() {
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const height = Math.min(options.length * 32 + 8, 248);
    const up = rect.bottom + height + 8 > window.innerHeight && rect.top > height + 8;
    pos = {
      top: up ? rect.top - height - 4 : rect.bottom + 4,
      left: rect.left,
      width: rect.width,
      up
    };
  }

  function show() {
    if (disabled || open) return;
    active = Math.max(0, options.findIndex((option) => option.value === value));
    place();
    open = true;
  }

  function hide() {
    open = false;
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    value = option.value;
    hide();
    trigger?.focus();
  }

  function move(step: 1 | -1, from = active) {
    let next = from;
    for (let i = 0; i < options.length; i++) {
      next = (next + step + options.length) % options.length;
      if (enabled(next)) return (active = next);
    }
  }

  function onkeydown(event: KeyboardEvent) {
    const key = event.key;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    if (key === 'Escape') {
      // Cegah <dialog> induk ikut tertutup.
      event.preventDefault();
      event.stopPropagation();
      hide();
    } else if (key === 'ArrowDown') (event.preventDefault(), move(1));
    else if (key === 'ArrowUp') (event.preventDefault(), move(-1));
    else if (key === 'Home') (event.preventDefault(), move(1, -1));
    else if (key === 'End') (event.preventDefault(), move(-1, 0));
    else if (key === 'Enter' || key === ' ') (event.preventDefault(), choose(active));
    else if (key === 'Tab') hide();
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
      // Type-ahead: huruf berurutan dalam 600 ms mencari label berawalan sama.
      const now = Date.now();
      typed = now - typedAt > 600 ? key.toLowerCase() : typed + key.toLowerCase();
      typedAt = now;
      const hit = options.findIndex((option) => !option.disabled && option.label.toLowerCase().startsWith(typed));
      if (hit >= 0) active = hit;
    }
  }

  // Tampilkan panel di top layer begitu elemennya ada, dan jaga opsi aktif tetap terlihat.
  function popover(node: HTMLElement) {
    node.showPopover();
  }
  $effect(() => {
    if (open && panel) panel.children[active]?.scrollIntoView({ block: 'nearest' });
  });
</script>

<svelte:window
  onpointerdown={(event) => {
    if (!open) return;
    const target = event.target as Node;
    if (!trigger?.contains(target) && !panel?.contains(target)) hide();
  }}
  onresize={() => open && hide()}
  onscrollcapture={(event) => open && !panel?.contains(event.target as Node) && hide()}
/>
<!-- Scroll di dalam dialog/halaman menggeser tombol; panel ditutup agar tidak melayang di posisi lama. -->

<div class="relative">
  {#if name}<input type="hidden" {name} value={value ?? ''} />{/if}
  <button
    bind:this={trigger}
    {id}
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={listId}
    aria-activedescendant={open ? optionId(active) : undefined}
    {disabled}
    onclick={() => (open ? hide() : show())}
    {onkeydown}
    class="w-full flex items-center justify-between gap-2 text-left bg-zinc-900/70 border rounded-md pl-3 pr-2.5 py-2 text-xs outline-none transition focus-visible:ring-2 focus-visible:ring-orange-500/15 disabled:opacity-50 disabled:pointer-events-none
      {open ? 'border-orange-500/60 ring-2 ring-orange-500/15' : 'border-zinc-800 hover:border-zinc-700 focus-visible:border-orange-500/60'}
      {selected ? 'text-zinc-200' : 'text-zinc-600'} {klass}"
  >
    <span class="truncate">{selected?.label ?? placeholder}</span>
    <Icon
      name="chevron-down"
      strokeWidth={2}
      class="w-3.5 h-3.5 shrink-0 text-zinc-500 transition-transform duration-200 {open ? 'rotate-180' : ''}"
    />
  </button>

  {#if open}
    <ul
      bind:this={panel}
      use:popover
      popover="manual"
      id={listId}
      role="listbox"
      transition:scale={{ duration: motionMs(130), start: 0.96, easing: cubicOut }}
      style:top="{pos.top}px"
      style:left="{pos.left}px"
      style:min-width="{pos.width}px"
      class="fixed inset-auto m-0 max-h-62 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-xs text-zinc-200 shadow-2xl shadow-black/80 {pos.up ? 'origin-bottom' : 'origin-top'}"
    >
      {#each options as option, index (option.value)}
        <!-- Keyboard ditangani tombol (aria-activedescendant); klik di sini khusus pointer. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={optionId(index)}
          role="option"
          aria-selected={option.value === value}
          aria-disabled={option.disabled || undefined}
          onpointermove={() => !option.disabled && (active = index)}
          onclick={() => choose(index)}
          class="flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 cursor-pointer select-none transition-colors duration-100
            {option.disabled ? 'opacity-40 pointer-events-none' : ''}
            {index === active ? 'bg-zinc-800 text-zinc-50' : ''}
            {option.value === value ? 'text-orange-400' : ''}"
        >
          <span class="truncate">{option.label}</span>
          {#if option.value === value}
            <Icon name="check" strokeWidth={2.2} class="w-3.5 h-3.5 shrink-0" />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
