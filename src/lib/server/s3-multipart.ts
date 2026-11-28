import { error } from '@sveltejs/kit';
import type { Connection } from './r2';
import { r2Request } from './r2';
import { activity, asList, checkFileLimit, parseXml } from './storage';
import { withQuotaMutation } from './quota';
import { xmlEscape } from './s3-gateway';
interface Options { db: D1Database; secret: string; connection: Connection; ownerId: string; method: string; key: string; query: URLSearchParams; headers: Headers; body?: ArrayBuffer }
export async function s3Multipart({ db, secret, connection, ownerId, method, key, query, headers, body }: Options): Promise<Response> {
  const id = query.get('uploadId');
  if (query.has('uploads') && method === 'POST') {
    const response = await r2Request(connection, secret, 'POST', key, '?uploads=', undefined, headers);
    const text = await response.text();
    if (!response.ok) return new Response(text, { status: response.status, headers: { 'content-type': 'application/xml' } });
    const uploadId = parseXml(text).InitiateMultipartUploadResult?.UploadId;
    if (!uploadId || typeof uploadId !== 'string') throw error(502, 'InvalidUploadResponse');
    try { await db.prepare("INSERT INTO upload_sessions (id, connection_id, object_key, size_bytes, part_size, created_at, source) VALUES (?, ?, ?, -1, 0, ?, 'gateway')").bind(uploadId, connection.id, key, new Date().toISOString()).run(); }
    catch (e) { await r2Request(connection, secret, 'DELETE', key, '?' + new URLSearchParams({ uploadId })); throw e; }
    return new Response(text, { headers: { 'content-type': 'application/xml' } });
  }
  if (!id) throw error(501, 'NotImplemented');
  const upload = await db.prepare("SELECT status FROM upload_sessions WHERE id = ? AND connection_id = ? AND object_key = ? AND source = 'gateway'").bind(id, connection.id, key).first<{ status: string }>();
  if (!upload || upload.status === 'completed' || (upload.status === 'aborted' && method !== 'DELETE')) throw error(404, 'NoSuchUpload');
  const upstreamQuery = new URLSearchParams({ uploadId: id });
  if (method === 'PUT') {
    const number = Number(query.get('partNumber'));
    if (!Number.isInteger(number) || number < 1 || number > 10000 || !body?.byteLength) throw error(400, 'InvalidArgument');
    const total = await db.prepare('SELECT CAST(COALESCE(SUM(size_bytes), 0) AS BIGINT) AS bytes FROM upload_parts WHERE upload_id = ? AND part_number != ?').bind(id, number).first<{ bytes: number }>();
    checkFileLimit((total?.bytes || 0) + body.byteLength, connection.max_file_bytes);
    upstreamQuery.set('partNumber', String(number));
    const response = await r2Request(connection, secret, 'PUT', key, '?' + upstreamQuery, body, { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' });
    if (response.ok) {
      const etag = response.headers.get('etag'); if (!etag) throw error(502, 'MissingETag');
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');
      await db.prepare('INSERT INTO upload_parts (upload_id, part_number, sha256, etag, size_bytes) VALUES (?, ?, ?, ?, ?) ON CONFLICT(upload_id, part_number) DO UPDATE SET sha256 = excluded.sha256, etag = excluded.etag, size_bytes = excluded.size_bytes').bind(id, number, hash, etag, body.byteLength).run();
    }
    return response;
  }
  if (method === 'POST') {
    const text = new TextDecoder().decode(body);
    if (text.length > 2 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(text)) throw error(400, 'MalformedXML');
    const parts = asList<{ PartNumber: string; ETag: string }>(parseXml(text).CompleteMultipartUpload?.Part);
    if (!parts.length || parts.length > 10000 || parts.some((part, i) => !Number.isInteger(Number(part.PartNumber)) || Number(part.PartNumber) < 1 || Number(part.PartNumber) > 10000 || (i > 0 && Number(part.PartNumber) <= Number(parts[i - 1].PartNumber)) || typeof part.ETag !== 'string')) throw error(400, 'InvalidPartOrder');
    const { results: stored } = await db.prepare('SELECT part_number, etag, size_bytes FROM upload_parts WHERE upload_id = ?').bind(id).all<{ part_number: number; etag: string; size_bytes: number }>();
    let size = 0;
    for (const part of parts) { const saved = stored.find(value => value.part_number === Number(part.PartNumber) && value.etag.replaceAll('"', '') === part.ETag.replaceAll('"', '')); if (!saved) throw error(400, 'InvalidPart'); size += saved.size_bytes; }
    checkFileLimit(size, connection.max_file_bytes);
    const complete = '<CompleteMultipartUpload>' + parts.map(part => `<Part><PartNumber>${Number(part.PartNumber)}</PartNumber><ETag>${xmlEscape(part.ETag)}</ETag></Part>`).join('') + '</CompleteMultipartUpload>';
    const { response, result, stored: completed } = await withQuotaMutation(db, connection.id, key, size, async () => {
      const response = await r2Request(connection, secret, 'POST', key, '?' + upstreamQuery, complete, { 'content-type': 'application/xml', 'if-none-match': '*' });
      const result = await response.text();
      const stored = response.ok && !parseXml(result).Error;
      return { value: { response, result, stored }, stored, uncertain: response.status >= 500 || (response.ok && !stored) };
    });
    if (completed) {
      await db.prepare("UPDATE upload_sessions SET status = 'completed', size_bytes = ? WHERE id = ?").bind(size, id).run();
      await activity(db, connection.id, 'object.uploaded', key, 'S3 multipart', ownerId);
    }
    return new Response(result, { status: response.status, headers: response.headers });
  }
  if (method === 'DELETE') {
    const response = await r2Request(connection, secret, 'DELETE', key, '?' + upstreamQuery);
    if (response.ok || response.status === 404) { await db.prepare("UPDATE upload_sessions SET status = 'aborted' WHERE id = ?").bind(id).run(); return new Response(null, { status: 204 }); }
    return response;
  }
  if (method === 'GET') {
    for (const name of ['max-parts', 'part-number-marker']) { const value = query.get(name); if (value !== null) upstreamQuery.set(name, value); }
    return r2Request(connection, secret, 'GET', key, '?' + upstreamQuery);
  }
  throw error(501, 'NotImplemented');
}
