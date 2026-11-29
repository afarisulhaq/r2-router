<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import Badge from './Badge.svelte';
  import CopyField from './CopyField.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import Button from './Button.svelte';
  import Field from './Field.svelte';
  import Input from './Input.svelte';
  import { toast } from './toast.svelte';
  import { formatSize } from '$lib/types';

  type Section = 'account' | 'general' | 'routing' | 'security' | 'system';

  let {
    open = $bindable(false),
    endpoint,
    nodes,
    capBytes,
    connectionIds,
    dialect,
    admin,
    user,
  }: {
    open?: boolean;
    endpoint: string;
    nodes: number;
    capBytes: number;
    connectionIds: string[];
    dialect: 'sqlite' | 'postgres';
    admin: boolean;
    user: { name?: string; email?: string };
  } = $props();

  const sections: { id: Section; label: string; title: string; icon: IconName }[] = [
    { id: 'account', label: 'Account', title: 'Account', icon: 'users' },
    { id: 'general', label: 'General', title: 'General', icon: 'grid' },
    { id: 'routing', label: 'Pool', title: 'Pool', icon: 'box' },
    { id: 'security', label: 'Security', title: 'Security', icon: 'key' },
    { id: 'system', label: 'Index & System', title: 'Index & System', icon: 'terminal' }
  ];

  let section = $state<Section>('account');
  let el = $state<HTMLDialogElement>();
  let syncing = $state(false);
  let progress = $state('');

  $effect(() => {
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  const current = $derived(sections.find((item) => item.id === section)!);

  // Pindai ulang metrik tiap bucket sampai selesai (R2 membatasi 1000 objek per halaman).
  async function resync() {
    syncing = true;
    try {
      for (const [index, id] of connectionIds.entries()) {
        progress = `Bucket ${index + 1}/${connectionIds.length}`;
        for (let page = 0; page < 500; page++) {
          const response = await fetch(`/api/connections/${id}/metrics`, { method: 'POST' });
          if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as { message?: string } | null;
            throw new Error(payload?.message ?? 'Pemindaian gagal.');
          }
          const { metrics } = (await response.json()) as { metrics: { scanning: boolean | number } | null };
          if (!metrics?.scanning) break;
        }
      }
      toast('Metrik bucket diperbarui');
      await invalidateAll();
    } catch (cause) {
      toast((cause as Error).message);
    } finally {
      syncing = false;
      progress = '';
    }
  }

  // Ubah kata sandi
  let currentPassword = $state('');
  let nextPassword = $state('');
  let confirmPassword = $state('');
  let passwordError = $state('');
  let passwordPending = $state(false);

  async function submitPassword(event: SubmitEvent) {
    event.preventDefault();
    passwordError = '';
    if (nextPassword !== confirmPassword) {
      passwordError = 'Konfirmasi kata sandi tidak cocok.';
      return;
    }
    passwordPending = true;
    try {
      const response = await fetch('/api/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword: nextPassword })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string } | null;
        passwordError = payload?.message ?? 'Gagal mengubah kata sandi.';
        return;
      }
      currentPassword = nextPassword = confirmPassword = '';
      toast('Kata sandi diperbarui');
    } finally {
      passwordPending = false;
    }
  }
</script>

<dialog
  bind:this={el}
  aria-label="Settings"
  onclose={() => (open = false)}
  onclick={(event) => event.target === el && (open = false)}
  class="m-auto w-full max-w-3xl h-[34rem] max-h-[90vh] rounded-xl bg-zinc-950 text-zinc-100 border border-zinc-800 shadow-2xl p-0 overflow-hidden backdrop:bg-black/30 backdrop:backdrop-blur-[3px]"
>
  <div class="flex flex-col sm:flex-row h-full">
    <nav
      class="sm:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-zinc-800/80 bg-zinc-950 p-3 flex sm:flex-col gap-1 overflow-x-auto"
      aria-label="Bagian pengaturan"
    >
      <div class="hidden sm:block px-2.5 pb-2 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
        Settings
      </div>
      {#each sections as item (item.id)}
        <button
          type="button"
          onclick={() => (section = item.id)}
          aria-current={section === item.id ? 'true' : undefined}
          class="flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition whitespace-nowrap
            {section === item.id
            ? 'bg-zinc-800/90 text-zinc-100'
            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'}"
        >
          <Icon name={item.icon} class="w-3.5 h-3.5 {section === item.id ? 'text-orange-400' : ''}" />
          {item.label}
        </button>
      {/each}
    </nav>

    <div class="flex-1 min-w-0 flex flex-col">
      <div class="px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between">
        <h3 class="text-sm font-semibold">{current.title}</h3>
        <IconButton label="Tutup" onclick={() => (open = false)} class="p-1">
          <Icon name="x" strokeWidth={2} />
        </IconButton>
      </div>

      <div class="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
        {#if section === 'account'}
          <div class="rounded-md border border-zinc-800 bg-zinc-900/30 px-3 py-3">
            <dl class="grid grid-cols-[5rem_1fr] gap-y-2">
              <dt class="text-zinc-500 font-mono">Nama</dt>
              <dd class="text-zinc-100 truncate">{user.name || '—'}</dd>
              <dt class="text-zinc-500 font-mono">Email</dt>
              <dd class="text-zinc-100 font-mono truncate">{user.email || '—'}</dd>
              <dt class="text-zinc-500 font-mono">Peran</dt>
              <dd><Badge tone={admin ? 'orange' : 'neutral'}>{admin ? 'Admin' : 'Member'}</Badge></dd>
            </dl>
          </div>

          <form onsubmit={submitPassword} class="space-y-4">
            <div class="text-[10px] font-mono uppercase tracking-wider text-zinc-500">Ubah kata sandi</div>
            <Field label="Kata sandi saat ini" for="pw-current" hint="Kosongkan jika akun Anda belum punya kata sandi (masuk lewat Google).">
              <Input id="pw-current" type="password" bind:value={currentPassword} autocomplete="current-password" />
            </Field>
            <Field label="Kata sandi baru" for="pw-new" hint="Minimal 8 karakter, berbeda dari yang lama.">
              <Input id="pw-new" type="password" bind:value={nextPassword} required minlength={8} autocomplete="new-password" />
            </Field>
            <Field label="Ulangi kata sandi baru" for="pw-confirm">
              <Input id="pw-confirm" type="password" bind:value={confirmPassword} required minlength={8} autocomplete="new-password" />
            </Field>
            {#if passwordError}<p class="text-[11px] text-rose-400" role="alert">{passwordError}</p>{/if}
            <div class="flex justify-end">
              <Button type="submit" disabled={passwordPending}>{passwordPending ? 'Menyimpan…' : 'Perbarui'}</Button>
            </div>
          </form>
        {:else if section === 'general'}
          <CopyField label="Unified Gateway Endpoint" value={endpoint} />
          <p class="text-zinc-500 -mt-3">
            Satu endpoint yang melayani seluruh virtual bucket. Bucket diakses dengan nama virtual bucket.
          </p>
          <CopyField label="S3 Addressing Style" value={`${endpoint}/<bucket>/<key>`} />
          <p class="text-zinc-500 -mt-3">
            Path-style. Region pada klien S3 bebas (mis. <span class="font-mono">auto</span>).
          </p>
        {:else if section === 'routing'}
          <div class="grid grid-cols-2 gap-3">
            <div class="rounded-md border border-zinc-800 bg-zinc-900/30 p-3">
              <div class="text-[11px] font-mono text-zinc-500">Akun R2 terhubung</div>
              <div class="text-lg font-semibold tabular-nums mt-1">{nodes}</div>
            </div>
            <div class="rounded-md border border-zinc-800 bg-zinc-900/30 p-3">
              <div class="text-[11px] font-mono text-zinc-500">Kapasitas gabungan</div>
              <div class="text-lg font-semibold tabular-nums mt-1">{formatSize(capBytes)}</div>
            </div>
          </div>
          <p class="text-zinc-500">
            Kapasitas dihitung dari kuota gratis R2 10 GB per akun. Algoritma routing (Priority, Round Robin, Free Space)
            dipilih per virtual bucket saat membuat bucket di halaman Virtual Buckets.
          </p>
        {:else if section === 'security'}
          {#each [['AWS Signature V4', 'Setiap request S3 wajib bertanda tangan v4 yang valid.'], ['Secret terenkripsi', 'Secret access key dan kredensial R2 disimpan terenkripsi.'], ['Sesi aman', 'Mengganti atau mereset kata sandi mengakhiri sesi aktif anggota.']] as [name, text] (name)}
            <div class="flex items-start justify-between gap-4 rounded-md border border-zinc-800 bg-zinc-900/30 px-3 py-2.5">
              <div>
                <div class="font-medium text-zinc-100">{name}</div>
                <div class="text-zinc-500 mt-0.5">{text}</div>
              </div>
              <Badge tone="emerald">Aktif</Badge>
            </div>
          {/each}
        {:else}
          <div class="flex items-start justify-between gap-4 rounded-md border border-zinc-800 bg-zinc-900/30 px-3 py-2.5">
            <div>
              <div class="font-medium text-zinc-100">Database</div>
              <div class="text-zinc-500 mt-0.5">Penyimpanan metadata, indeks objek, dan audit.</div>
            </div>
            <Badge>{dialect === 'postgres' ? 'Postgres (Neon)' : 'Cloudflare D1'}</Badge>
          </div>
          <div class="flex items-start justify-between gap-4 rounded-md border border-zinc-800 bg-zinc-900/30 px-3 py-2.5">
            <div>
              <div class="font-medium text-zinc-100">Metrik bucket</div>
              <div class="text-zinc-500 mt-0.5">
                Pindai ulang ukuran dan jumlah objek dari {connectionIds.length} bucket.
              </div>
            </div>
            <Button size="sm" variant="secondary" disabled={syncing || !connectionIds.length} onclick={resync}>
              {syncing ? progress || 'Memindai…' : 'Re-sync'}
            </Button>
          </div>
          {#if !admin}
            <p class="text-zinc-500">Anda hanya memindai bucket yang diberi akses.</p>
          {/if}
        {/if}
      </div>
    </div>
  </div>
</dialog>
