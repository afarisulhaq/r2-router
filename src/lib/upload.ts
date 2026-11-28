export interface TransferProgress { phase: string; percent: number }
interface TransferOptions {
  connectionId: string; key: string; file: File; resumeId?: string;
  signal: AbortSignal; progress: (value: TransferProgress) => void;
}
class TransferError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}
async function call(url: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new TransferError('Koneksi terputus saat transfer. Periksa jaringan dan coba lagi.');
  }
  if (!response.ok) {
    const input = await response.json().catch(() => ({})) as { message?: string };
    throw new TransferError(input.message || `Permintaan gagal (HTTP ${response.status}).`, response.status);
  }
  return response;
}
async function delay(signal: AbortSignal, ms: number) {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(new DOMException('Dibatalkan', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
export async function transferFile({ connectionId, key, file, resumeId, signal, progress }: TransferOptions) {
  const base = `/api/connections/${connectionId}/multipart`;
  const url = (id?: string, number?: number) => {
    const params = new URLSearchParams({ key });
    if (id) params.set('uploadId', id);
    if (number) params.set('partNumber', String(number));
    return `${base}?${params}`;
  };
  let id = resumeId || '', completeStarted = false;
  let partSize = Math.max(8 * 1024 * 1024, Math.ceil(file.size / 10000 / (1024 * 1024)) * 1024 * 1024);
  if (partSize > 16 * 1024 * 1024) throw new Error('File terlalu besar untuk upload ini.');
  progress({ phase: 'Menyiapkan upload', percent: 0 });
  try {
    signal.throwIfAborted();
    if (!file.size && !id) {
      await call(`/api/connections/${connectionId}/objects?${new URLSearchParams({ key })}`, { method: 'PUT', body: file, headers: { 'content-type': file.type || 'application/octet-stream' }, signal });
      return;
    }
    let previous: { number: number; etag: string; size: number; sha256?: string }[] = [];
    if (id) {
      const data = await (await call(url(id), { signal })).json() as { size: number; partSize: number; parts: typeof previous };
      if (data.size !== file.size) throw new Error('Ukuran file berbeda dari sesi upload. Pilih file yang sesuai.');
      partSize = data.partSize; previous = data.parts;
    } else {
      const data = await (await call(url(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ size: file.size, partSize, contentType: file.type || 'application/octet-stream' }) })).json() as { uploadId: string };
      id = data.uploadId;
    }
    signal.throwIfAborted();
    const parts: { number: number; etag: string }[] = [];
    for (let offset = 0, number = 1; offset < file.size; offset += partSize, number++) {
      signal.throwIfAborted();
      const part = file.slice(offset, Math.min(offset + partSize, file.size));
      const existing = previous.find(value => value.number === number && value.size === part.size && value.sha256);
      if (existing) {
        progress({ phase: `Memeriksa bagian ${number} yang sudah terkirim`, percent: Math.round(offset / file.size * 100) });
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await part.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== existing.sha256) throw new Error('Isi file berbeda dari bagian yang sudah terkirim. Pilih file yang sesuai atau batalkan sesi lama.');
        parts.push({ number, etag: existing.etag });
      } else {
        for (let attempt = 0; ; attempt++) {
          progress({ phase: `Mengunggah bagian ${number}/${Math.ceil(file.size / partSize)}${attempt ? ` · percobaan ${attempt + 1}` : ''}`, percent: Math.round(offset / file.size * 100) });
          try {
            const data = await (await call(url(id, number), { method: 'PUT', body: part, headers: { 'content-type': 'application/octet-stream' }, signal })).json() as { etag: string };
            parts.push({ number, etag: data.etag }); break;
          } catch (e) {
            if (signal.aborted || attempt >= 2 || (e instanceof TransferError && e.status !== 429 && e.status < 500)) throw e;
            await delay(signal, 1000 * 2 ** attempt);
          }
        }
      }
      progress({ phase: 'Bagian tersimpan', percent: Math.round((offset + part.size) / file.size * 100) });
    }
    signal.throwIfAborted(); completeStarted = true;
    progress({ phase: 'Menyelesaikan upload', percent: 100 });
    await call(url(id), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ parts }) });
  } catch (e) {
    if (signal.aborted && id && !completeStarted) {
      try { await call(url(id), { method: 'DELETE' }); } catch { throw new Error('Upload dihentikan, tetapi pembersihan belum berhasil. Batalkan sesi dari tab Ringkasan.'); }
      throw new DOMException('Upload dibatalkan dan bagian yang belum selesai dibersihkan.', 'AbortError');
    }
    if (signal.aborted && !completeStarted && !id) throw new DOMException('Upload dibatalkan.', 'AbortError');
    const message = e instanceof Error ? e.message : 'Upload gagal.';
    throw new Error(message + (completeStarted ? ' Periksa objek sebelum mencoba ulang; penyelesaian mungkin sudah diterima R2.' : id ? ' Sesi disimpan. Lanjutkan dari tab Ringkasan dengan memilih file yang sama.' : ''));
  }
}
