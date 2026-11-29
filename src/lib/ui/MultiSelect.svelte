<script lang="ts">
  import { scale } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Icon from './Icon.svelte';
  import { motionMs } from './motion';

  // Dropdown multi-pilih yang bisa dicari, dengan pilihan tampil sebagai chip. Pola combobox + listbox seperti Select:
  // fokus tetap di input, panel memakai popover top-layer supaya tidak terpotong <dialog>.
  // Pilihan "semua" bersifat eksklusif: aktif selama `value` kosong, dan terkunci begitu ada item spesifik yang dipilih.
  type Option = { value: string; label: string };
  type Row = { value: string; label: string; all: boolean; checked: boolean; disabled: boolean };

  let {
    // Id item yang dipilih; array kosong berarti "semua".
    value = $bindable<string[]>([]),
    options,
    id,
    name,
    allLabel = 'Semua akun',
    lockedHint = 'Sudah memilih akun lain',
    placeholder = 'Cari akun…',
    class: klass = ''
  }: {
    value?: string[];
    options: Option[];
    id?: string;
    // Bila diisi, tiap id efektif dikirim sebagai <input type="hidden" name>; "semua" dikirim sebagai seluruh id.
    name?: string;
    allLabel?: string;
    lockedHint?: string;
    placeholder?: string;
    class?: string;
  } = $props();

  const uid = $props.id();
  const listId = `${uid}-list`;
  const rowId = (index: number) => `${uid}-opt-${index}`;
  const ALL = '__all__';

  let open = $state(false);
  let query = $state('');
  let active = $state(0);
  let box = $state<HTMLDivElement>();
  let input = $state<HTMLInputElement>();
  let panel = $state<HTMLUListElement>();
  let pos = $state({ top: 0, left: 0, width: 0, up: false });

  const isAll = $derived(value.length === 0);
  const chosen = $derived(options.filter((option) => value.includes(option.value)));
  const effective = $derived(isAll ? options : chosen);
  const rows = $derived.by<Row[]>(() => {
    const needle = query.trim().toLowerCase();
    const all: Row = { value: ALL, label: `${allLabel} (${options.length})`, all: true, checked: isAll, disabled: !isAll };
    const items = options.map<Row>((option) => ({
      value: option.value, label: option.label, all: false, checked: value.includes(option.value), disabled: false
    }));
    return [all, ...items].filter((row) => !needle || row.label.toLowerCase().includes(needle));
  });

  function place() {
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const height = Math.min(rows.length * 32 + 8, 248);
    const up = rect.bottom + height + 8 > window.innerHeight && rect.top > height + 8;
    pos = { top: up ? rect.top - height - 4 : rect.bottom + 4, left: rect.left, width: rect.width, up };
  }

  function show() {
    if (open) return;
    place();
    open = true;
    active = rows.findIndex((row) => !row.disabled);
    if (active < 0) active = 0;
  }

  function hide() {
    open = false;
    query = '';
  }

  // Memilih item spesifik mematikan "semua"; membuang item terakhir mengembalikannya.
  function toggle(row: Row | undefined) {
    if (!row || row.disabled || row.all) return;
    value = value.includes(row.value) ? value.filter((item) => item !== row.value) : [...value, row.value];
    query = '';
    active = Math.max(0, active);
  }

  function remove(id: string) {
    value = value.filter((item) => item !== id);
    input?.focus();
  }

  function move(step: 1 | -1) {
    let next = active;
    for (let i = 0; i < rows.length; i++) {
      next = (next + step + rows.length) % rows.length;
      if (!rows[next].disabled) return (active = next);
    }
  }

  function onkeydown(event: KeyboardEvent) {
    const key = event.key;
    if (!open && ['ArrowDown', 'ArrowUp'].includes(key)) {
      event.preventDefault();
      return show();
    }
    if (key === 'Backspace' && !query && value.length) {
      remove(value[value.length - 1]);
    } else if (!open) {
      return;
    } else if (key === 'Escape') {
      // Cegah <dialog> induk ikut tertutup.
      event.preventDefault();
      event.stopPropagation();
      hide();
    } else if (key === 'ArrowDown') (event.preventDefault(), move(1));
    else if (key === 'ArrowUp') (event.preventDefault(), move(-1));
    else if (key === 'Enter') (event.preventDefault(), toggle(rows[active]));
    else if (key === 'Tab') hide();
  }

  function popover(node: HTMLElement) {
    node.showPopover();
  }
  $effect(() => {
    // Hasil pencarian berubah: pilih baris pertama yang masih bisa dipilih.
    rows;
    if (!open) return;
    const first = rows.findIndex((row) => !row.disabled);
    if (!rows[active] || rows[active].disabled) active = first < 0 ? 0 : first;
  });
  $effect(() => {
    if (open && panel) panel.children[active]?.scrollIntoView({ block: 'nearest' });
  });
</script>

<svelte:window
  onpointerdown={(event) => {
    if (!open) return;
    const target = event.target as Node;
    if (!box?.contains(target) && !panel?.contains(target)) hide();
  }}
  onresize={() => open && hide()}
  onscrollcapture={(event) => open && !panel?.contains(event.target as Node) && hide()}
/>

<div class="relative">
  {#if name}
    {#each effective as option (option.value)}<input type="hidden" {name} value={option.value} />{/each}
  {/if}
  <!-- Klik di area kosong memfokuskan input; keyboard ditangani input. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    bind:this={box}
    onclick={() => (input?.focus(), show())}
    class="flex flex-wrap items-center gap-1.5 min-h-9 w-full bg-zinc-900/70 border rounded-md pl-2 pr-2.5 py-1.5 text-xs cursor-text transition
      {open ? 'border-orange-500/60 ring-2 ring-orange-500/15' : 'border-zinc-800 hover:border-zinc-700'} {klass}"
  >
    {#if isAll}
      <span class="inline-flex items-center rounded border border-orange-500/20 bg-orange-500/10 px-1.5 py-0.5 text-[11px] font-mono text-orange-400">
        {allLabel} ({options.length})
      </span>
    {:else}
      {#each chosen as option (option.value)}
        <span class="inline-flex max-w-full items-center gap-1 rounded border border-emerald-500/20 bg-emerald-500/10 pl-1.5 pr-0.5 py-0.5 text-[11px] font-mono text-emerald-400">
          <span class="truncate">{option.label}</span>
          <button
            type="button"
            aria-label="Hapus {option.label}"
            onclick={(event) => (event.stopPropagation(), remove(option.value))}
            class="rounded p-0.5 text-emerald-400/70 hover:bg-emerald-500/20 hover:text-emerald-300 outline-none focus-visible:ring-2 focus-visible:ring-orange-500/30"
          >
            <Icon name="x" strokeWidth={2.2} class="w-3 h-3" />
          </button>
        </span>
      {/each}
    {/if}
    <input
      bind:this={input}
      bind:value={query}
      {id}
      type="text"
      role="combobox"
      aria-expanded={open}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open ? rowId(active) : undefined}
      autocomplete="off"
      placeholder={isAll && chosen.length === 0 ? placeholder : ''}
      onfocus={show}
      oninput={() => (open || show(), (active = rows.findIndex((row) => !row.disabled)))}
      {onkeydown}
      class="min-w-16 flex-1 bg-transparent py-0.5 font-mono text-zinc-100 outline-none placeholder:text-zinc-600"
    />
    <Icon
      name="chevron-down"
      strokeWidth={2}
      class="w-3.5 h-3.5 shrink-0 text-zinc-500 transition-transform duration-200 {open ? 'rotate-180' : ''}"
    />
  </div>

  {#if open}
    <ul
      bind:this={panel}
      use:popover
      popover="manual"
      id={listId}
      role="listbox"
      aria-multiselectable="true"
      transition:scale={{ duration: motionMs(130), start: 0.96, easing: cubicOut }}
      style:top="{pos.top}px"
      style:left="{pos.left}px"
      style:min-width="{pos.width}px"
      class="fixed inset-auto m-0 max-h-62 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-xs text-zinc-200 shadow-2xl shadow-black/80 {pos.up ? 'origin-bottom' : 'origin-top'}"
    >
      {#each rows as row, index (row.value)}
        <!-- Keyboard ditangani input (aria-activedescendant); klik di sini khusus pointer. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={rowId(index)}
          role="option"
          aria-selected={row.checked}
          aria-disabled={row.disabled || undefined}
          onpointermove={() => !row.disabled && (active = index)}
          onpointerdown={(event) => event.preventDefault()}
          onclick={() => toggle(row)}
          class="flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 select-none transition-colors duration-100
            {row.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
            {index === active && !row.disabled ? 'bg-zinc-800 text-zinc-50' : ''}
            {row.checked ? 'text-orange-400' : ''}"
        >
          <span class="truncate">{row.label}</span>
          {#if row.all && row.disabled}
            <span class="shrink-0 text-[10px] text-zinc-500">{lockedHint}</span>
          {:else if row.checked}
            <Icon name="check" strokeWidth={2.2} class="w-3.5 h-3.5 shrink-0" />
          {/if}
        </li>
      {:else}
        <li class="px-2.5 py-2 text-zinc-500">Tidak ada akun yang cocok.</li>
      {/each}
    </ul>
  {/if}
</div>
