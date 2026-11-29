<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { ActionMenu, Badge, Button, Dialog, Field, Icon, IconButton, Input, PageHeader, Panel, Select, toast } from '$lib/ui';
  import type { IconName } from '$lib/ui/Icon.svelte';
  import { initials, relativeTime } from '$lib/types';

  type Permission = 'none' | 'read' | 'write';
  type TeamRole = 'owner' | 'member';
  type Member = {
    id: string;
    name: string;
    email: string;
    role: TeamRole;
    disabled: boolean;
    google_linked: boolean;
    has_password: boolean;
  };
  type Team = {
    id: string;
    name: string;
    personal: boolean;
    created_at: string;
    my_role: TeamRole | null;
    can_manage: boolean;
    members: Member[];
    access: { user_id: string; connection_id: string; permission: 'read' | 'write' }[];
  };
  let {
    data
  }: { data: { meId: string; team: Team | null; connections: { id: string; name: string }[] } } = $props();

  const team = $derived(data.team);
  const title = $derived(team ? team.name : 'Team');
  // Berapa bucket yang bisa dibuka seorang member (owner selalu semua bucket team).
  const bucketCount = (member: Member) =>
    member.role === 'owner' || !team ? (data.connections?.length ?? 0) : team.access.filter((item) => item.user_id === member.id).length;
  const ownerCount = $derived(team ? team.members.filter((member) => member.role === 'owner').length : 0);

  // Satu helper untuk semua mutasi: pesan galat dari API (SvelteKit `message`) ditampilkan apa adanya.
  async function call(url: string, method: string, body?: unknown) {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new Error(payload?.message ?? 'Permintaan gagal.');
    }
  }
  const fail = (cause: unknown) => toast((cause as Error).message);
  let busy = $state(false);

  // Ganti nama team
  let renameOpen = $state(false);
  let renameName = $state('');
  let renameError = $state('');

  function openRename() {
    if (!team) return;
    renameName = team.name;
    renameError = '';
    renameOpen = true;
  }

  async function submitRename(event: SubmitEvent) {
    event.preventDefault();
    if (!team) return;
    busy = true;
    renameError = '';
    try {
      await call(`/api/teams/${team.id}`, 'PATCH', { name: renameName });
      renameOpen = false;
      toast('Nama team diperbarui');
      await invalidateAll();
    } catch (cause) {
      renameError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  // Hapus team (owner, bukan Personal; bucket-nya harus sudah dihapus). Cookie team aktif otomatis jatuh ke team lain.
  let deleteOpen = $state(false);

  async function deleteTeam() {
    if (!team) return;
    busy = true;
    try {
      await call(`/api/teams/${team.id}`, 'DELETE');
      deleteOpen = false;
      toast('Team dihapus');
      await invalidateAll();
    } catch (cause) {
      fail(cause);
    } finally {
      busy = false;
    }
  }

  // Undang member
  let invite = $state({ email: '', role: 'member' as TeamRole });
  let inviteError = $state('');

  async function inviteMember(event: SubmitEvent) {
    event.preventDefault();
    if (!team) return;
    busy = true;
    inviteError = '';
    try {
      await call(`/api/teams/${team.id}/members`, 'POST', invite);
      invite = { email: '', role: 'member' };
      toast('Member ditambahkan');
      await invalidateAll();
    } catch (cause) {
      inviteError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  async function changeMemberRole(member: Member) {
    if (!team) return;
    const role: TeamRole = member.role === 'owner' ? 'member' : 'owner';
    try {
      await call(`/api/teams/${team.id}/members/${member.id}`, 'PATCH', { role });
      toast(role === 'owner' ? 'Dijadikan owner' : 'Dijadikan member biasa');
      await invalidateAll();
    } catch (cause) {
      fail(cause);
    }
  }

  async function removeMember(member: Member) {
    if (!team) return;
    try {
      await call(`/api/teams/${team.id}/members/${member.id}`, 'DELETE');
      toast(member.id === data.meId ? 'Kamu keluar dari team' : 'Member dikeluarkan');
      await invalidateAll();
    } catch (cause) {
      fail(cause);
    }
  }

  // Izin bucket per member (owner). Owner team selalu punya akses penuh, jadi hanya member biasa yang diatur.
  let accessOpen = $state(false);
  let accessTarget = $state<Member | null>(null);
  let draft = $state<Record<string, Permission>>({});
  let accessError = $state('');

  function openAccess(member: Member) {
    if (!team) return;
    accessTarget = member;
    draft = Object.fromEntries(
      data.connections.map((connection) => [
        connection.id,
        team.access.find((row) => row.user_id === member.id && row.connection_id === connection.id)?.permission ?? 'none'
      ])
    );
    accessError = '';
    accessOpen = true;
  }

  async function saveAccess(event: SubmitEvent) {
    event.preventDefault();
    if (!team || !accessTarget) return;
    busy = true;
    accessError = '';
    try {
      const access = Object.entries(draft)
        .filter(([, permission]) => permission !== 'none')
        .map(([connectionId, permission]) => ({ connectionId, permission }));
      await call(`/api/teams/${team.id}/access`, 'PUT', { userId: accessTarget.id, access });
      accessOpen = false;
      toast('Izin bucket tersimpan');
      await invalidateAll();
    } catch (cause) {
      accessError = (cause as Error).message;
    } finally {
      busy = false;
    }
  }

  type MenuItem = { label: string; onclick: () => void; icon?: IconName; danger?: boolean; disabled?: boolean };
  function memberActions(member: Member) {
    if (!team) return [];
    const items: MenuItem[] = [];
    if (member.role !== 'owner') items.push({ label: 'Atur akses bucket', icon: 'folder', onclick: () => openAccess(member), disabled: (data.connections?.length ?? 0) === 0 });
    items.push(
      {
        label: member.role === 'owner' ? 'Jadikan member biasa' : 'Jadikan owner',
        icon: 'users',
        onclick: () => changeMemberRole(member),
        disabled: member.role === 'owner' && ownerCount <= 1
      },
      {
        label: member.id === data.meId ? 'Keluar dari team' : 'Keluarkan dari team',
        icon: 'logout',
        danger: true,
        onclick: () => removeMember(member),
        disabled: member.role === 'owner' && (team.personal || ownerCount <= 1)
      }
    );
    return items;
  }
</script>

<svelte:head><title>Member · R2 Hub</title></svelte:head>

<div class="space-y-5">
  <PageHeader
    title="Member"
    description={team
      ? team.personal
        ? 'Team pribadi hanya untuk satu orang. Buat team baru dari dropdown di sidebar untuk berbagi akses.'
        : 'Siapa saja yang ada di team ini dan bucket apa yang bisa mereka buka. Owner mengatur izin tiap member.'
      : 'Kamu belum tergabung di team mana pun.'}
  />

  {#if team}
    <div class="space-y-4 min-w-0">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <h2 class="text-sm font-semibold text-zinc-100 truncate">{title}</h2>
            {#if team.personal}<Badge>Pribadi</Badge>{/if}
            {#if team.my_role === 'owner'}<Badge tone="orange">Owner</Badge>{/if}
          </div>
          <p class="text-[11px] text-zinc-500 mt-0.5">Dibuat {relativeTime(team.created_at)}</p>
        </div>
        {#if team.can_manage}
          <div class="flex items-center gap-1">
            <IconButton label="Ganti nama team" onclick={openRename}>
              <Icon name="edit" class="w-4 h-4" />
            </IconButton>
            {#if team.can_manage && !team.personal}
              <IconButton label="Hapus team" onclick={() => (deleteOpen = true)}>
                <Icon name="trash" class="w-4 h-4" />
              </IconButton>
            {/if}
          </div>
        {/if}
      </div>

      <Panel title="Member" meta={`${team.members.length}`}>
        {#if team.can_manage && !team.personal}
          <form onsubmit={inviteMember} class="p-3 space-y-2">
            <div class="flex flex-col sm:flex-row gap-2">
              <Input type="email" bind:value={invite.email} placeholder="email@contoh.com" required autocomplete="off" aria-label="Email yang diundang" class="sm:flex-1" />
              <Select
                bind:value={invite.role}
                class="sm:!w-36"
                options={[
                  { value: 'member', label: 'Member' },
                  { value: 'owner', label: 'Owner' }
                ]}
              />
              <Button type="submit" disabled={busy}>{busy ? 'Mengundang…' : 'Undang'}</Button>
            </div>
            {#if inviteError}
              <p class="text-[11px] text-rose-400" role="alert">{inviteError}</p>
            {:else}
              <p class="text-[11px] text-zinc-500">
                Email yang belum punya akun dibuatkan akun tanpa kata sandi; orang itu masuk lewat Google dengan email yang sama.
              </p>
            {/if}
          </form>
        {/if}
        {#each team.members as member (member.id)}
          <div class="flex items-center gap-3 px-4 py-2.5">
            <span class="w-7 h-7 shrink-0 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-mono font-semibold text-zinc-300">
              {initials(member.name || member.email)}
            </span>
            <div class="min-w-0 flex-1">
              <div class="text-xs text-zinc-100 truncate">
                {member.name}{#if member.id === data.meId}<span class="text-zinc-500"> (kamu)</span>{/if}
              </div>
              <div class="text-[11px] text-zinc-500 truncate">{member.email}</div>
            </div>
            <div class="hidden sm:flex gap-1">
              {#if member.role === 'owner'}<Badge tone="orange">Owner</Badge>{/if}
              {#if member.role !== 'owner' && team.can_manage}<Badge>{bucketCount(member)} bucket</Badge>{/if}
              {#if member.google_linked}<Badge>Google</Badge>{/if}
              {#if member.disabled}<Badge tone="rose">Nonaktif</Badge>{/if}
            </div>
            {#if team.can_manage}
              <ActionMenu label={`Aksi untuk ${member.name}`} items={memberActions(member)} />
            {:else if member.id === data.meId && !team.personal}
              <Button size="sm" variant="secondary" onclick={() => removeMember(member)}>Keluar</Button>
            {/if}
          </div>
        {/each}
      </Panel>
    </div>
  {/if}
</div>

<Dialog bind:open={renameOpen} title="Ganti nama team">
  <form onsubmit={submitRename} class="space-y-4">
    <Field label="Nama team" for="rn-name">
      <Input id="rn-name" bind:value={renameName} required maxlength={100} autocomplete="off" />
    </Field>
    {#if renameError}<p class="text-[11px] text-rose-400" role="alert">{renameError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (renameOpen = false)}>Batal</Button>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </div>
  </form>
</Dialog>

<Dialog bind:open={deleteOpen} title={`Hapus team${team ? ` · ${team.name}` : ''}`}>
  <div class="space-y-4">
    <p class="text-xs text-zinc-300">
      Member tidak ikut terhapus, tetapi akses mereka ke team ini hilang. Team yang masih punya bucket tidak bisa dihapus. Tindakan ini tidak bisa dibatalkan.
    </p>
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (deleteOpen = false)}>Batal</Button>
      <Button onclick={deleteTeam} disabled={busy}>{busy ? 'Menghapus…' : 'Hapus team'}</Button>
    </div>
  </div>
</Dialog>

<Dialog bind:open={accessOpen} title={`Akses bucket${accessTarget ? ` · ${accessTarget.name}` : ''}`}>
  <form onsubmit={saveAccess} class="space-y-4">
    <p class="text-[11px] text-zinc-500">Izin ini hanya berlaku untuk bucket team ini. Member tanpa izin tidak melihat bucket tersebut.</p>
    <div class="rounded-md border border-zinc-800 divide-y divide-zinc-800/70 max-h-64 overflow-y-auto">
      {#each data.connections as connection (connection.id)}
        <div class="flex items-center justify-between gap-3 px-3 py-2">
          <label for={`perm-${connection.id}`} class="text-xs text-zinc-200 truncate">{connection.name}</label>
          <Select
            id={`perm-${connection.id}`}
            bind:value={draft[connection.id]}
            class="!w-32"
            options={[
              { value: 'none', label: 'Tidak ada' },
              { value: 'read', label: 'Read' },
              { value: 'write', label: 'Write' }
            ]}
          />
        </div>
      {:else}
        <div class="px-3 py-4 text-xs text-zinc-500">Belum ada bucket di team ini.</div>
      {/each}
    </div>
    {#if accessError}<p class="text-[11px] text-rose-400" role="alert">{accessError}</p>{/if}
    <div class="pt-2 flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (accessOpen = false)}>Batal</Button>
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    </div>
  </form>
</Dialog>
