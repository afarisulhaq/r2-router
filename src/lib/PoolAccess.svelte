<script lang="ts">
  import Dialog from '$lib/Dialog.svelte';
  import { api } from '$lib/types';

  export let id: string;
  export let name: string;

  type Key = { access_key_id: string; permission: string };
  type Conflict = { object_key: string; connection_id: string; name: string; account_id: string; size_bytes: number };
  let keys: Key[] = [];
  let conflicts: Conflict[] = [];
  let unfinished = 0;
  let open = false;
  let busy = false;
  let permission = 'write';
  let message = '';
  let credentials: { accessKeyId: string; secretAccessKey: string; endpoint: string } | null = null;

  $: endpoint = '/api/pools/' + encodeURIComponent(id);

  async function refresh() {
    const [keyResponse, inventoryResponse] = await Promise.all([api(endpoint + '/keys'), api(endpoint + '/inventory')]);
    keys = await keyResponse.json();
    ({ conflicts, unfinished } = await inventoryResponse.json() as { conflicts: Conflict[]; unfinished: number });
  }

  async function run(task: () => Promise<void>) {
    busy = true;
    message = '';
    try {
      await task();
      await refresh();
    } catch (cause) {
      message = cause instanceof Error ? cause.message : 'Permintaan gagal.';
    } finally {
      busy = false;
    }
  }

  async function post(path: string, body: object) {
    return api(endpoint + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  function openPanel() {
    open = true;
    run(async () => {});
  }

  function close() {
    credentials = null;
    open = false;
  }

  function scan(action: 'start' | 'continue') {
    run(async () => {
      const scanPage = async (step: 'start' | 'continue') => await (await post('/inventory', { action: step })).json() as { done: boolean };
      let result = await scanPage(action);
      for (let page = 1; !result.done && open && page < 20; page++) {
        result = await scanPage('continue');
      }
      message = result.done ? 'Inventaris siap. Periksa konflik key di bawah.' : 'Progres tersimpan. Lanjutkan untuk memproses sisanya.';
    });
  }
</script>

<button type="button" on:click={openPanel}>Kelola S3</button>

<Dialog bind:open title={`Pengaturan S3 · ${name}`} width="640px" onClose={close}>
  <section>
    <h3>Endpoint S3</h3>
    <p>Bucket virtual <code>{name}</code> · Region <code>auto</code> · Path style</p>
    <label>Izin key
      <select bind:value={permission} disabled={busy}>
        <option value="read">Baca</option>
        <option value="write">Baca dan tulis</option>
      </select>
    </label>
    <button type="button" disabled={busy} on:click={() => run(async () => {
      credentials = await (await post('/keys', { permission })).json();
    })}>Buat key S3</button>
    {#if credentials}
      <dl>
        <dt>Endpoint</dt><dd><code>{credentials.endpoint}</code></dd>
        <dt>Access key ID</dt><dd><code>{credentials.accessKeyId}</code></dd>
        <dt>Secret access key · ditampilkan sekali</dt><dd><code>{credentials.secretAccessKey}</code></dd>
      </dl>
    {/if}
    {#each keys as key (key.access_key_id)}
      <div class="row">
        <code>{key.access_key_id}</code>
        <span>{key.permission === 'read' ? 'Baca' : 'Baca dan tulis'}</span>
        <button type="button" disabled={busy} on:click={() => run(async () => {
          await api(endpoint + '/keys?key=' + encodeURIComponent(key.access_key_id), { method: 'DELETE' });
          if (credentials?.accessKeyId === key.access_key_id) credentials = null;
        })}>Cabut key</button>
      </div>
    {/each}
  </section>

  <section>
    <h3>Inventaris file lama</h3>
    <p>Hentikan penulisan langsung ke bucket anggota selama pemindaian. Key yang muncul di beberapa bucket perlu dipilih sumbernya.</p>
    <button type="button" disabled={busy} on:click={() => scan(unfinished ? 'continue' : 'start')}>
      {unfinished ? `Lanjutkan · ${unfinished} bucket tersisa` : 'Pindai bucket anggota'}
    </button>
    {#each conflicts as conflict (`${conflict.object_key}:${conflict.connection_id}`)}
      <div class="row">
        <strong>{conflict.object_key}</strong>
        <span>{conflict.name} · {conflict.account_id.slice(0, 8)} · {conflict.size_bytes} byte</span>
        <button type="button" disabled={busy} on:click={() => run(async () => {
          await post('/inventory', { action: 'resolve', key: conflict.object_key, connectionId: conflict.connection_id });
        })}>Pilih sumber ini</button>
      </div>
    {/each}
  </section>
  {#if busy || message}<p role="status">{busy ? 'Memproses…' : message}</p>{/if}
</Dialog>

<style>
  section { display: grid; gap: 9px; margin-block-end: 18px; }
  h3, p, dl, dd { margin: 0; }
  code, strong, span { overflow-wrap: anywhere; }
  p, span, dt { color: var(--ink-2); }
  dd { margin-block-end: 8px; }
  label { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  button, select { justify-self: start; min-block-size: 44px; padding-inline: 12px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface); font-weight: 800; }
  .row, dl { padding: 10px; border: 1px solid var(--line); border-radius: var(--r-sm); }
  .row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
</style>
