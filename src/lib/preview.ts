export const previewLimit = 64 * 1024;
const textExtensions = new Set(['txt', 'md', 'csv', 'tsv', 'json', 'ndjson', 'log', 'yaml', 'yml']);

export function canPreviewText(key: string, size: string) {
  const extension = key.match(/\.([^.\/]+)$/)?.[1].toLowerCase();
  const bytes = Number(size);
  return Boolean(extension && textExtensions.has(extension)) && Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= previewLimit;
}

export async function readTextPreview(response: Response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const buffer = new Uint8Array(previewLimit);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength > previewLimit) throw new Error('File melebihi batas pratinjau. Unduh file untuk membukanya.');
      buffer.set(value, size);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size));
  } catch {
    throw new Error('File ini bukan teks UTF-8. Unduh file untuk membukanya.');
  }
  if (text.includes('\0')) throw new Error('File ini berisi data biner. Unduh file untuk membukanya.');
  return text;
}
