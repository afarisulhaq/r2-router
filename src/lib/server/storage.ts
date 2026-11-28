import { XMLParser } from 'fast-xml-parser';
import { error } from '@sveltejs/kit';

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, removeNSPrefix: true });
export function parseXml(xml: string) { return parser.parse(xml); }
export function asList<T>(value: T | T[] | undefined): T[] { return value === undefined ? [] : Array.isArray(value) ? value : [value]; }
export function validateKey(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value || new TextEncoder().encode(value).length > 1024 || value.split('/').some(segment => segment === '.' || segment === '..')) throw error(400, 'Nama objek tidak valid.');
}
export async function activity(db: D1Database, connectionId: string, action: string, key?: string, detail?: string, actorId = 'admin') {
  await db.prepare('INSERT INTO activity (id, connection_id, action, object_key, detail, created_at, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), connectionId, action, key ?? null, detail ?? null, new Date().toISOString(), actorId).run();
}
export function checkFileLimit(size: number, limit = 0) {
  if (!Number.isSafeInteger(size) || size < 0) throw error(400, 'Ukuran file tidak valid.');
  if (limit > 0 && size > limit) throw error(413, 'Ukuran file melebihi limit yang ditetapkan untuk bucket ini.');
}
export async function readUploadBody(request: Request, expected?: number) {
  const length = Number(request.headers.get('content-length'));
  if (length > 16 * 1024 * 1024) throw error(413, 'Bagian upload melebihi 16 MiB.');
  if (!Number.isSafeInteger(length) || length < 0 || (expected !== undefined && length !== expected)) throw error(400, 'Ukuran bagian upload tidak sesuai.');
  const body = await request.arrayBuffer();
  if (body.byteLength !== length) throw error(400, 'Ukuran bagian upload tidak sesuai. Coba pilih ulang file.');
  return body;
}
