<script lang="ts">
  import { onMount } from 'svelte';
  import AppShell from '$lib/Shell/AppShell.svelte';
  import Topbar from '$lib/Shell/Topbar.svelte';
  import Notice from '$lib/Shell/Notice.svelte';
  import BucketOverview from '$lib/BucketOverview.svelte';
  import BucketFiles from '$lib/BucketFiles.svelte';
  import Dialog from '$lib/Dialog.svelte';
  import FilePreview from '$lib/FilePreview.svelte';
  import BucketOverviewTab from '$lib/BucketOverviewTab.svelte';
  import BucketAnalytics from '$lib/BucketAnalytics.svelte';
  import BucketS3 from '$lib/BucketS3.svelte';
  import BucketSettings from '$lib/BucketSettings.svelte';
  import BucketPolicy from '$lib/BucketPolicy.svelte';
  import BucketQuota from '$lib/BucketQuota.svelte';
  import UploadCard from '$lib/UploadCard.svelte';
  import ConnectDialog from '$lib/ConnectDialog.svelte';
  import CreateKeyDialog from '$lib/CreateKeyDialog.svelte';
  import { transferFile } from '$lib/upload';
  import { serverUser } from '$lib/user';
  import type { PageData } from './$types';
  import {
    api, jurisdictionLabel, permissionLabel,
    type ActivityEntry, type BucketTab, type Connection, type Metrics, type Notice as Message,
    type ObjectItem, type PendingUpload, type S3Key, type User
  } from '$lib/types';

  export let data: PageData;

  // `$: user` (bukan `let`) supaya data dari server menang atas nilai awal.
  let user: User | null | undefined = undefined;
  $: user = serverUser(data);

  let connections: Connection[] = [];
  let loadingConnections = false;
  let selected: Connection | null = null;
  let tab: BucketTab = 'files';

  let items: ObjectItem[] = [];
  let folders: string[] = [];
  let prefix = '';
  let cursorStack: (string | null)[] = [null];
  let nextCursor: string | null = null;
  $: page = cursorStack.length;
  let itemRequest: AbortController | null = null;
  let loadingItems = false;
  let itemsError = '';
  let objectSearch = '';
  let namePrefix = '';
  let copyRequest: { connectionId: string; source: string } | null = null;
  let copyDestination = '';
  let copyError = '';
  let previewItem: { item: ObjectItem; href: string } | null = null;

  let bucketSearch = '';
  let overviewStats: Record<string, { objects: number; bytes: number; updated_at: string | null }> = {};

  let metrics: Metrics | null = null;
  let activity: ActivityEntry[] = [];
  let uploads: PendingUpload[] = [];
  let loadingMetrics = false;
  let scanning = false;

  let keys: S3Key[] = [];
  let endpoint = '';
  let loadingKeys = false;
  let copied: string | null = null;
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  let message: Message | null = null;
  let busy = false;
  let connectOpen = false;
  let connectError = '';
  let connectBusy = false;
  let keyDialogOpen = false;
  let keyError = '';
  let keyBusy = false;
  let newSecret: { name: string; accessKeyId: string; secretAccessKey: string; endpoint: string } | null = null;
  let loggedIn = false;

  let fileInput: HTMLInputElement;
  let resumeInput: HTMLInputElement;
  let pendingResume: { upload: PendingUpload; connectionId: string } | null = null;
  let transfer = { active: false, name: '', percent: 0, phase: '', cancelling: false };
  let controller: AbortController | null = null;

  function notify(tone: Message['tone'], text: string) {
    message = { tone, text };
  }

  function fail(error: unknown) {
    notify('danger', error instanceof Error ? error.message : String(error));
  }

  function copy(text: string, field: string) {
    navigator.clipboard?.writeText(text).then(() => {
      copied = field;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = null), 2000);
    });
  }

  async function loadConnections() {
    if (!loggedIn) return;
    loadingConnections = true;
    try {
      connections = (await (await api('/api/connections')).json()) as Connection[];
      if (!selected || !connections.some(item => item.id === selected?.id)) {
        const stored = sessionStorage.getItem('r2:connection');
        const match = connections.find(item => item.id === stored);
        if (match) openBucket(match);
        else {
          selected = null;
          sessionStorage.removeItem('r2:connection');
        }
      } else {
        selected = connections.find(item => item.id === selected?.id) || null;
      }
    } catch (error) {
      if (String(error).includes('401')) {
        loggedIn = false;
        return;
      }
      fail(error);
    } finally {
      loadingConnections = false;
    }
  }

  function openBucket(connection: Connection) {
    const same = selected?.id === connection.id;
    selected = connection;
    sessionStorage.setItem('r2:connection', connection.id);
    if (!same || tab === 'files') {
      tab = 'files';
      resetExplorer();
    }
  }

  function goHome() {
    itemRequest?.abort();
    selected = null;
    sessionStorage.removeItem('r2:connection');
    loadStats();
  }

  function connectNow() {
    connectError = '';
    connectOpen = true;
  }

  async function loginCompleted() {
    user = await currentUser();
    loggedIn = true;
    await loadConnections();
    loadStats();
    applyRouteParams();
  }

  function openFromRoute(id: string) {
    const match = connections.find(connection => connection.id === id);
    if (match) openBucket(match);
  }

  function resetExplorer() {
    items = [];
    folders = [];
    prefix = '';
    navigateFolder('');
  }

  async function loadItems(cursor: string | null) {
    if (!selected) return;
    itemRequest?.abort();
    const request = new AbortController();
    itemRequest = request;
    loadingItems = true;
    itemsError = '';
    try {
      const params = new URLSearchParams({ 'list-type': '2', 'max-keys': '100', delimiter: '/' });
      if (prefix || namePrefix) params.set('prefix', prefix + namePrefix);
      if (cursor) params.set('continuation-token', cursor);
      const response = await api(`/api/connections/${selected.id}/objects?${params}`, { signal: request.signal });
      const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
      if (request.signal.aborted) return;
      const element = xml.querySelector('ListBucketResult');
      if (!element || xml.querySelector('parsererror')) throw new Error('Respons daftar objek tidak valid.');
      const tag = (parent: Element, name: string) => Array.from(parent.children).find(child => child.nodeName.replace(/^.*:/, '') === name);
      const contents = Array.from(element.children).filter(child => child.nodeName.replace(/^.*:/, '') === 'Contents');
      const prefixes = Array.from(element.children).filter(child => child.nodeName.replace(/^.*:/, '') === 'CommonPrefixes');
      items = contents.map(entry => ({
        key: tag(entry, 'Key')?.textContent || '',
        size: tag(entry, 'Size')?.textContent || '0',
        modified: tag(entry, 'LastModified')?.textContent || ''
      }));
      folders = prefixes.map(entry => tag(entry, 'Prefix')?.textContent || '').filter(Boolean);
      const truncated = tag(element, 'IsTruncated')?.textContent === 'true';
      nextCursor = truncated ? tag(element, 'NextContinuationToken')?.textContent || null : null;
    } catch (error) {
      if (request.signal.aborted) return;
      itemsError = error instanceof Error ? error.message : 'Daftar file tidak dapat dimuat.';
      items = [];
      folders = [];
      nextCursor = null;
    } finally {
      if (itemRequest === request) {
        itemRequest = null;
        loadingItems = false;
      }
    }
  }

  function resetFilePages() {
    cursorStack = [null];
    nextCursor = null;
    loadItems(null);
  }

  function navigateFolder(path: string) {
    prefix = path;
    namePrefix = '';
    objectSearch = '';
    resetFilePages();
  }

  function searchFilePrefix(value: string) {
    namePrefix = value;
    objectSearch = '';
    resetFilePages();
  }

  function goBack() {
    const lastSlash = prefix.lastIndexOf('/', prefix.length - 2);
    navigateFolder(prefix.slice(0, lastSlash + 1));
  }

  function nextPage() {
    if (!nextCursor) return;
    cursorStack = [...cursorStack, nextCursor];
    loadItems(nextCursor);
  }

  function prevPage() {
    if (cursorStack.length < 2) return;
    cursorStack = cursorStack.slice(0, -1);
    loadItems(cursorStack.at(-1) ?? null);
  }

  function downloadHref(item: ObjectItem) {
    return `/api/connections/${selected?.id}/objects?${new URLSearchParams({ key: item.key })}`;
  }

  function switchTab(next: BucketTab) {
    tab = next;
    if (next === 'files' && !items.length) loadItems(cursorStack.at(-1) ?? null);
    if (next === 'overview') loadMetrics();
    if (next === 's3') loadKeys();
  }

  async function loadStats() {
    if (!loggedIn) return;
    try {
      const response = await api('/api/connections?include=metrics');
      const list = await response.json() as {
        id: string; object_count: number; storage_bytes: number; metrics_updated_at: string | null
      }[];
      overviewStats = Object.fromEntries(list.flatMap(row => row.metrics_updated_at
        ? [[row.id, { objects: row.object_count, bytes: row.storage_bytes, updated_at: row.metrics_updated_at }]]
        : []));
    } catch {
      /* statistik opsional */
    }
  }

  async function loadMetrics() {
    if (!selected) return;
    loadingMetrics = true;
    try {
      const payload = (await (await api(`/api/connections/${selected.id}/metrics`)).json()) as {
        metrics: Metrics | null;
        recentActivity: ActivityEntry[];
        uploads: PendingUpload[];
      };
      metrics = payload.metrics;
      activity = payload.recentActivity || [];
      uploads = payload.uploads || [];
      scanning = Boolean(metrics?.scanning);
    } catch (error) {
      fail(error);
    } finally {
      loadingMetrics = false;
    }
  }

  async function scan() {
    if (!selected || scanning) return;
    scanning = true;
    try {
      let pages = 0;
      let truncated = true;
      while (truncated && pages < 20) {
        const payload = (await (await api(`/api/connections/${selected.id}/metrics`, { method: 'POST' })).json()) as { metrics: Metrics };
        metrics = payload.metrics;
        truncated = Boolean(payload.metrics?.scanning);
        pages += 1;
        if (!payload.metrics) break;
      }
      if (truncated) notify('info', 'Pemindaian dijeda setelah 20 halaman. Lanjutkan lagi untuk membaca sisa objek.');
      else notify('info', 'Pemindaian selesai. Angka ringkasan sudah diperbarui.');
      loadStats();
    } catch (error) {
      fail(error);
    } finally {
      scanning = false;
      loadMetrics();
    }
  }

  async function loadKeys() {
    if (!selected) return;
    loadingKeys = true;
    try {
      const payload = (await (await api(`/api/connections/${selected.id}/keys`)).json()) as { keys: S3Key[]; endpoint: string };
      keys = payload.keys || [];
      endpoint = payload.endpoint;
    } catch (error) {
      fail(error);
    } finally {
      loadingKeys = false;
    }
  }

  async function createConnection(values: { name: string; accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string; jurisdiction: string }) {
    connectBusy = true;
    connectError = '';
    try {
      await api('/api/connections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values)
      });
      connectOpen = false;
      await loadConnections();
      notify('info', `Bucket ${values.name} berhasil dihubungkan.`);
    } catch (error) {
      connectError = error instanceof Error ? error.message : String(error);
    } finally {
      connectBusy = false;
    }
  }

  async function createKey(values: { name: string; permission: 'read' | 'write' }) {
    if (!selected) return;
    keyBusy = true;
    keyError = '';
    try {
      const created = (await (await api(`/api/connections/${selected.id}/keys`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(values)
      })).json()) as { accessKeyId: string; secretAccessKey: string; endpoint: string };
      newSecret = { name: values.name, accessKeyId: created.accessKeyId, secretAccessKey: created.secretAccessKey, endpoint: created.endpoint };
      keyDialogOpen = false;
      await loadKeys();
    } catch (error) {
      keyError = error instanceof Error ? error.message : String(error);
    } finally {
      keyBusy = false;
    }
  }

  async function revokeKey(key: S3Key) {
    if (!selected) return;
    if (!confirm(`Cabut kunci ${key.access_key_id}? Tool yang memakainya akan kehilangan akses.`)) return;
    busy = true;
    try {
      await api(`/api/connections/${selected.id}/keys?${new URLSearchParams({ accessKeyId: key.access_key_id })}`, { method: 'DELETE' });
      await loadKeys();
      notify('info', 'Kunci akses dicabut.');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function saveLimits(limits: { maxFileMb: number; capacityGb: number }) {
    if (!selected) return;
    busy = true;
    try {
      await api(`/api/connections/${selected.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ maxFileBytes: Math.round(limits.maxFileMb * 1024 * 1024), capacityWarningBytes: Math.round(limits.capacityGb * 1024 ** 3) })
      });
      await loadConnections();
      notify('info', 'Batasan bucket disimpan.');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function removeConnection() {
    if (!selected) return;
    busy = true;
    try {
      await api(`/api/connections/${selected.id}`, { method: 'DELETE' });
      notify('info', `Koneksi ${selected.bucket} dihapus. Objek di R2 tidak tersentuh.`);
      goHome();
      await loadConnections();
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function share(item: ObjectItem) {
    if (!selected) return;
    busy = true;
    try {
      const payload = (await (await api(`/api/connections/${selected.id}/share`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: item.key, expires: 900 })
      })).json()) as { url: string };
      await navigator.clipboard?.writeText(payload.url);
      notify('info', 'Tautan unduh 15 menit disalin ke clipboard.');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function deleteObjects(entries: ObjectItem[]) {
    if (!selected || !entries.length || busy) return;
    const connectionId = selected.id;
    const label = entries.length === 1 ? entries[0].key : `${entries.length} file terpilih`;
    if (!confirm(`Hapus ${label} dari bucket? Tindakan ini tidak bisa dibatalkan.`)) return;
    busy = true;
    let failed = 0;
    let lastError = '';
    try {
      for (const { key } of entries) {
        try {
          await api(`/api/connections/${connectionId}/objects?${new URLSearchParams({ key })}`, { method: 'DELETE' });
        } catch (cause) {
          failed++;
          lastError = cause instanceof Error ? cause.message : 'File tidak dapat dihapus.';
        }
      }
      const deleted = entries.length - failed;
      if (entries.length === 1) {
        notify(failed ? 'danger' : 'info', failed ? lastError : `${label} dihapus.`);
      } else {
        notify(failed ? 'danger' : 'info', `${deleted} file dihapus.${failed ? ` ${failed} gagal. ${lastError}` : ''}`);
      }
      if (deleted && selected?.id === connectionId) await loadItems(cursorStack.at(-1) ?? null);
    } finally {
      busy = false;
    }
  }

  function openCopy(item: ObjectItem) {
    if (!selected) return;
    copyError = '';
    copyRequest = { connectionId: selected.id, source: item.key };
    copyDestination = prefix + 'salinan-' + item.key.slice(prefix.length);
  }

  async function copyObject() {
    if (!copyRequest || busy) return;
    const { connectionId, source } = copyRequest;
    const destination = copyDestination;
    copyError = '';
    busy = true;
    try {
      await api(`/api/connections/${connectionId}/copy`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source, destination })
      });
      copyRequest = null;
      notify('info', `File disalin ke ${destination}.`);
      if (selected?.id === connectionId) await loadItems(cursorStack.at(-1) ?? null);
    } catch (cause) {
      if (copyRequest) copyError = cause instanceof Error ? cause.message : 'File tidak dapat disalin.';
      else fail(cause);
    } finally {
      busy = false;
    }
  }

  function onFilePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!selected || !files.length) return;
    const folder = prefix;
    startTransfers(selected.id, files.map(file => ({ file, key: folder + file.name })));
  }

  function resumeUpload(upload: PendingUpload) {
    if (!selected) return;
    pendingResume = { upload, connectionId: selected.id };
    notify('info', `Pilih file ${upload.object_key.split('/').pop()} yang sama untuk melanjutkan.`);
    resumeInput?.click();
  }

  function onResumePicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const pending = pendingResume;
    pendingResume = null;
    if (file && pending) startTransfers(pending.connectionId, [{ file, key: pending.upload.object_key, resumeId: pending.upload.id }]);
  }

  async function startTransfers(connectionId: string, entries: { file: File; key: string; resumeId?: string }[]) {
    if (transfer.active) {
      notify('danger', 'Selesaikan atau batalkan antrean upload yang sedang berjalan dulu.');
      return;
    }
    const batch = new AbortController();
    controller = batch;
    let completed = 0;
    let failed = 0;
    let lastError = '';
    for (const [index, { file, key, resumeId }] of entries.entries()) {
      if (batch.signal.aborted) break;
      const sequence = entries.length > 1 ? `File ${index + 1}/${entries.length} · ` : '';
      transfer = { active: true, name: key, percent: 0, phase: sequence + 'Menyiapkan upload', cancelling: false };
      try {
        await transferFile({
          connectionId,
          key,
          file,
          resumeId,
          signal: batch.signal,
          progress: ({ phase, percent }) => {
            transfer = { ...transfer, phase: sequence + phase, percent };
          }
        });
        completed += 1;
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Upload gagal.';
        if (!(error instanceof DOMException && error.name === 'AbortError')) failed += 1;
      }
    }
    controller = null;
    transfer = { ...transfer, active: false, cancelling: false };
    const summary = entries.length === 1 && completed
      ? `${entries[0].file.name} selesai diunggah.`
      : `${completed} file selesai diunggah.${failed ? ` ${failed} file gagal.` : ''}`;
    if (batch.signal.aborted) {
      notify(failed ? 'danger' : 'info', [summary, 'Antrean dihentikan.', lastError].filter(Boolean).join(' '));
    } else {
      notify(failed ? 'danger' : 'info', [summary, lastError].filter(Boolean).join(' '));
    }
    if (completed) {
      if (selected?.id === connectionId) {
        if (tab === 'files') await loadItems(cursorStack.at(-1) ?? null);
        if (tab === 'overview') await loadMetrics();
      }
      loadStats();
    }
  }

  function cancelTransfer() {
    transfer = { ...transfer, cancelling: true };
    controller?.abort();
  }

  async function stopTransfer() {
    scanning = false;
    notify('info', 'Pemindaian dijeda. Lanjutkan kapan saja dari tab ini.');
    await loadMetrics();
  }

  async function abortUpload(upload: PendingUpload) {
    if (!selected) return;
    if (!confirm(`Batalkan sesi upload ${upload.object_key}? Bagian yang sudah terkirim akan dibersihkan.`)) return;
    busy = true;
    try {
      await api(`/api/connections/${selected.id}/multipart?${new URLSearchParams({ key: upload.object_key, uploadId: upload.id })}`, { method: 'DELETE' });
      await loadMetrics();
      notify('info', 'Sesi upload dibatalkan.');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  async function logout() {
    try {
      await api('/api/session', { method: 'DELETE' });
    } catch {
      /* sesi mungkin sudah kedaluwarsa */
    }
    loggedIn = false;
    user = null;
    connections = [];
    itemRequest?.abort();
    selected = null;
    sessionStorage.removeItem('r2:connection');
  }

  async function currentUser() {
    try {
      const payload = (await (await fetch('/api/session', { headers: { accept: 'application/json' } })).json()) as { authenticated?: boolean; user?: User | null };
      return payload.authenticated ? (payload.user ?? null) : null;
    } catch {
      return null;
    }
  }

  function applyRouteParams() {
    const params = new URL(location.href).searchParams;
    const target = params.get('bucket');
    if (target) openFromRoute(target);
    if (params.has('connect') && user?.admin) connectNow();
    if (target || params.has('connect')) history.replaceState(null, '', location.pathname);
  }

  onMount(async () => {
    loggedIn = Boolean(user);
    if (loggedIn) {
      await loadConnections();
      loadStats();
      applyRouteParams();
    }
  });
</script>

<svelte:head>
  <title>{selected ? `${selected.name} · R2 Hub` : 'R2 Hub — ruang kerja bucket'}</title>
</svelte:head>

  {#snippet mainContent()}
      {#if selected}
        <Topbar
          crumbs={[{ label: 'Semua bucket', onClick: goHome }, { label: selected.name }]}
          meta={`${permissionLabel(selected)} · ${jurisdictionLabel(selected)}`}
        />
        <div class="content">
          <div class="bucket-head">
            <div class="bucket-title">
              <h1>{selected.name}</h1>
              <p class="slug">{selected.bucket}</p>
            </div>
            <span class="chip">{permissionLabel(selected)}</span>
          </div>

          <div class="tabs" role="tablist" aria-label="Bagian bucket">
            <button role="tab" aria-selected={tab === 'files'} class:active={tab === 'files'} on:click={() => switchTab('files')}>File</button>
            <button role="tab" aria-selected={tab === 'overview'} class:active={tab === 'overview'} on:click={() => switchTab('overview')}>Ringkasan</button>
            <button role="tab" aria-selected={tab === 's3'} class:active={tab === 's3'} on:click={() => switchTab('s3')}>S3</button>
            <button role="tab" aria-selected={tab === 'settings'} class:active={tab === 'settings'} on:click={() => switchTab('settings')}>Pengaturan</button>
          </div>

          {#if message}
            <Notice tone={message.tone}>
              {message.text}
              <button slot="dismiss" on:click={() => (message = null)}>Tutup</button>
            </Notice>
          {/if}

          {#if transfer.active}
            <UploadCard
              name={transfer.name}
              percent={transfer.percent}
              meta={transfer.phase}
              cancelling={transfer.cancelling}
              onCancel={cancelTransfer}
            />
          {/if}

          {#if tab === 'files'}
            <BucketFiles
              {folders}
              {items}
              {prefix}
              bind:search={objectSearch}
              {namePrefix}
              onPrefixSearch={searchFilePrefix}
              busy={loadingItems}
              loadError={itemsError}
              uploadBusy={transfer.active}
              canWrite={selected.permission === 'write'}
              {page}
              hasNext={Boolean(nextCursor)}
              canPrev={cursorStack.length > 1}
              crumbs={prefix.split('/').filter(Boolean).map((name, index, all) => ({ name, path: all.slice(0, index + 1).join('/') + '/' }))}
              onOpenFolder={navigateFolder}
              onCrumb={navigateFolder}
              onRoot={() => navigateFolder('')}
              onBack={goBack}
              onRefresh={() => loadItems(cursorStack.at(-1) ?? null)}
              onPrev={prevPage}
              onNext={nextPage}
              onUpload={() => fileInput?.click()}
              onRemoveConnection={removeConnection}
              onPreview={item => { previewItem = { item, href: downloadHref(item) }; }}
              onShare={share}
              mutationBusy={busy}
              onCopyObject={openCopy}
              onDeleteSelected={deleteObjects}
              onDelete={item => deleteObjects([item])}
              {downloadHref}
            />
          {:else if tab === 'overview'}
            <BucketOverviewTab
              {metrics}
              {activity}
              {uploads}
              loading={loadingMetrics}
              {scanning}
              canWrite={selected.permission === 'write'}
              capacityWarningBytes={selected.capacity_warning_bytes || 0}
              onScan={scan}
              onStopScan={stopTransfer}
              onReload={loadMetrics}
              onResume={resumeUpload}
              onAbort={abortUpload}
            />
            {#key selected.id}
              <BucketAnalytics connectionId={selected.id} />
            {/key}
          {:else if tab === 's3'}
            <BucketS3
              connection={selected}
              {keys}
              {endpoint}
              busy={loadingKeys}
              canManage={Boolean(user?.admin)}
              {copied}
              onCopy={copy}
              onCreateKey={() => { keyError = ''; keyDialogOpen = true; }}
              onRevokeKey={revokeKey}
            />
          {:else}
            {#key selected.id}
              <BucketQuota connectionId={selected.id} admin={Boolean(user?.admin)} />
              {#if user?.admin}
                <BucketPolicy connectionId={selected.id} bucket={selected.bucket} />
              {/if}
            {/key}
            <BucketSettings
              connection={selected}
              canManage={Boolean(user?.admin)}
              {busy}
              maxFileMb={Math.round((selected.max_file_bytes || 0) / (1024 * 1024))}
              capacityGb={Math.round((selected.capacity_warning_bytes || 0) / 1024 ** 3)}
              onSaveLimits={saveLimits}
              onRefreshMetrics={() => loadMetrics()}
              onRemove={removeConnection}
            />
          {/if}
        </div>
      {:else}
        <Topbar crumbs={[{ label: 'Ruang kerja' }, { label: 'Semua bucket' }]} meta={user?.email || ''} />
        <div class="content">
          {#if message}
            <Notice tone={message.tone}>
              {message.text}
              <button slot="dismiss" on:click={() => (message = null)}>Tutup</button>
            </Notice>
          {/if}
          {#if loadingConnections && !connections.length}
            <p class="loading">Memuat bucket…</p>
          {:else}
            <BucketOverview
              {connections}
              {user}
              bind:search={bucketSearch}
              stats={overviewStats}
              busy={busy}
              onOpen={openBucket}
              onConnect={() => { connectError = ''; connectOpen = true; }}
            />
          {/if}
        </div>
      {/if}
  {/snippet}

<AppShell
  {user}
  {connections}
  selectedId={selected?.id ?? null}
  {busy}
  onHome={goHome}
  onOpen={openBucket}
  onConnect={connectNow}
  onLogin={loginCompleted}
  onLogout={logout}
  main={mainContent}
/>

{#if copyRequest}
  <Dialog open title="Salin file" subtitle={copyRequest.source} onClose={() => (copyRequest = null)}>
    <form class="copy-form" on:submit|preventDefault={copyObject}>
      {#if copyError}<Notice tone="danger">{copyError}</Notice>{/if}
      <label>
        <span>Nama tujuan dalam bucket ini</span>
        <input type="text" bind:value={copyDestination} maxlength="1024" required />
      </label>
      <button type="submit" disabled={busy || copyDestination === copyRequest.source}>{busy ? 'Menyalin…' : 'Salin file'}</button>
    </form>
  </Dialog>
{/if}

{#if previewItem}
  <FilePreview {...previewItem} onClose={() => (previewItem = null)} />
{/if}

<ConnectDialog
  bind:open={connectOpen}
  busy={connectBusy}
  error={connectError}
  onSubmit={createConnection}
/>

<CreateKeyDialog
  bind:open={keyDialogOpen}
  busy={keyBusy}
  error={keyError}
  {endpoint}
  secret={newSecret}
  {copied}
  onClose={() => { keyDialogOpen = false; newSecret = null; }}
  onSubmit={createKey}
  onCopy={copy}
/>

<input hidden type="file" multiple bind:this={fileInput} on:change={onFilePicked} />
<input hidden type="file" bind:this={resumeInput} on:change={onResumePicked} />

<style>
  .copy-form, .copy-form label {
    display: grid;
    gap: 8px;
  }

  .copy-form input, .copy-form button {
    min-height: 36px;
    padding-inline: 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-control);
    background: var(--canvas);
    color: var(--ink);
  }

  .copy-form button {
    justify-self: start;
    background: var(--accent);
    color: var(--accent-ink);
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: 20px;
    flex: 1;
    padding-block: 30px 32px;
    padding-inline: var(--workspace-gutter);
  }

  .bucket-head {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .bucket-title {
    min-width: 0;
    flex: 1;
  }

  h1 {
    font-size: 28px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.15;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .slug {
    margin-top: 5px;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .chip {
    flex: none;
    padding: 6px 10px;
    border-radius: var(--r-sm);
    background: var(--accent-soft);
    color: var(--accent-deep);
    font-size: 12px;
    font-weight: 700;
  }

  .tabs {
    display: flex;
    gap: 3px;
    align-self: flex-start;
    padding: 3px;
    border-radius: var(--r-control);
    background: var(--sunken);
  }

  .tabs button {
    min-height: 34px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--r-chip);
    background: none;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink-2);
  }

  .tabs button:hover {
    color: var(--ink);
  }

  .tabs button:hover:not(.active) {
    background: var(--line-soft);
  }

  .tabs button.active {
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow-sm);
  }

  .loading {
    padding: 40px 0;
    font-size: 13px;
    color: var(--ink-3);
  }

  @media (max-width: 900px) {
    .content {
      padding-block: 20px;
      gap: 16px;
    }

    h1 {
      font-size: 22px;
    }

    .tabs {
      align-self: stretch;
      overflow-x: auto;
    }

    .tabs button {
      flex: 1;
      padding: 0 10px;
      white-space: nowrap;
    }
  }
</style>
