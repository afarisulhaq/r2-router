import { error } from '@sveltejs/kit';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Connection } from './r2';
import { r2Request } from './r2';
import { asList, checkFileLimit, parseXml } from './storage';
import { withQuotaMutation } from './quota';
import { xmlEscape } from './s3-gateway';
interface Options { database: { drizzle: any; schema: any }; quotaDatabase: { drizzle: any; schema: any }; onInitiated?: (uploadId: string) => any[]; onCompleted?: (size: number, etag: string) => any[]; onAborted?: () => any[]; secret: string; connection: Connection; ownerId: string; method: string; key: string; query: URLSearchParams; headers: Headers; body?: ArrayBuffer }
export async function s3Multipart({ database, quotaDatabase, onInitiated, onCompleted, onAborted, secret, connection, ownerId, method, key, query, headers, body }: Options): Promise<Response> {
  const { drizzle: db, schema } = database;
  const { uploadSessions, uploadParts, activity: activityTable } = schema;
  const id = query.get('uploadId');
  if (query.has('uploads') && method === 'POST') {
    const response = await r2Request(connection, secret, 'POST', key, '?uploads=', undefined, headers);
    const text = await response.text();
    if (!response.ok) return new Response(text, { status: response.status, headers: { 'content-type': 'application/xml' } });
    const uploadId = parseXml(text).InitiateMultipartUploadResult?.UploadId;
    if (!uploadId || typeof uploadId !== 'string') throw error(502, 'InvalidUploadResponse');
    try {
      await db.batch([
        db.insert(uploadSessions).values({ id: uploadId, connectionId: connection.id, objectKey: key, sizeBytes: -1, partSize: 0, createdAt: new Date().toISOString(), source: 'gateway' }),
        ...(onInitiated?.(uploadId) ?? [])
      ]);
    } catch (cause) {
      await r2Request(connection, secret, 'DELETE', key, '?' + new URLSearchParams({ uploadId }));
      throw cause;
    }
    return new Response(text, { headers: { 'content-type': 'application/xml' } });
  }
  if (!id) throw error(501, 'NotImplemented');
  const [upload] = await db.select({ status: uploadSessions.status }).from(uploadSessions).where(and(eq(uploadSessions.id, id), eq(uploadSessions.connectionId, connection.id), eq(uploadSessions.objectKey, key), eq(uploadSessions.source, 'gateway'))).limit(1);
  if (!upload || upload.status === 'completed' || (upload.status === 'aborted' && method !== 'DELETE')) throw error(404, 'NoSuchUpload');
  const upstreamQuery = new URLSearchParams({ uploadId: id });
  if (method === 'PUT') {
    const number = Number(query.get('partNumber'));
    if (!Number.isInteger(number) || number < 1 || number > 10000 || !body?.byteLength) throw error(400, 'InvalidArgument');
    const [total] = await db.select({ bytes: sql<number>`CAST(COALESCE(SUM(${uploadParts.sizeBytes}), 0) AS BIGINT)` }).from(uploadParts).where(and(eq(uploadParts.uploadId, id), ne(uploadParts.partNumber, number)));
    checkFileLimit((total?.bytes || 0) + body.byteLength, connection.max_file_bytes);
    upstreamQuery.set('partNumber', String(number));
    const response = await r2Request(connection, secret, 'PUT', key, '?' + upstreamQuery, body, { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' });
    if (response.ok) {
      const etag = response.headers.get('etag'); if (!etag) throw error(502, 'MissingETag');
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');
      await db.insert(uploadParts).values({ uploadId: id, partNumber: number, sha256: hash, etag, sizeBytes: body.byteLength })
        .onConflictDoUpdate({ target: [uploadParts.uploadId, uploadParts.partNumber], set: { sha256: hash, etag, sizeBytes: body.byteLength } });
    }
    return response;
  }
  if (method === 'POST') {
    const text = new TextDecoder().decode(body);
    if (text.length > 2 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(text)) throw error(400, 'MalformedXML');
    const parts = asList<{ PartNumber: string; ETag: string }>(parseXml(text).CompleteMultipartUpload?.Part);
    if (!parts.length || parts.length > 10000 || parts.some((part, i) => !Number.isInteger(Number(part.PartNumber)) || Number(part.PartNumber) < 1 || Number(part.PartNumber) > 10000 || (i > 0 && Number(part.PartNumber) <= Number(parts[i - 1].PartNumber)) || typeof part.ETag !== 'string')) throw error(400, 'InvalidPartOrder');
    const stored: { part_number: number; etag: string; size_bytes: number }[] = await db.select({ part_number: uploadParts.partNumber, etag: uploadParts.etag, size_bytes: uploadParts.sizeBytes }).from(uploadParts).where(eq(uploadParts.uploadId, id));
    let size = 0;
    for (const part of parts) { const saved = stored.find(value => value.part_number === Number(part.PartNumber) && value.etag.replaceAll('"', '') === part.ETag.replaceAll('"', '')); if (!saved) throw error(400, 'InvalidPart'); size += saved.size_bytes; }
    checkFileLimit(size, connection.max_file_bytes);
    const complete = '<CompleteMultipartUpload>' + parts.map(part => `<Part><PartNumber>${Number(part.PartNumber)}</PartNumber><ETag>${xmlEscape(part.ETag)}</ETag></Part>`).join('') + '</CompleteMultipartUpload>';
    let remoteCompleted = false, completedEtag = '';
    try {
      const { response, result } = await withQuotaMutation(quotaDatabase, connection.id, key, size, async () => {
        const response = await r2Request(connection, secret, 'POST', key, '?' + upstreamQuery, complete, { 'content-type': 'application/xml', 'if-none-match': '*' });
        const result = await response.text();
        const stored = response.ok && !parseXml(result).Error;
        remoteCompleted = stored;
        completedEtag = stored ? parseXml(result).CompleteMultipartUploadResult?.ETag ?? '' : '';
        return { value: { response, result }, stored, uncertain: response.status >= 500 || (response.ok && !stored) };
      }, () => [
        db.update(uploadSessions).set({ status: 'completed', sizeBytes: size }).where(and(eq(uploadSessions.id, id), eq(uploadSessions.status, 'uploading'))),
        db.insert(activityTable).values({ id: crypto.randomUUID(), connectionId: connection.id, action: 'object.uploaded', objectKey: key, detail: 'S3 multipart', createdAt: new Date().toISOString(), actorId: ownerId }),
        ...(onCompleted?.(size, completedEtag) ?? [])
      ]);
      return new Response(result, { status: response.status, headers: response.headers });
    } catch (cause) {
      if (remoteCompleted) await db.update(uploadSessions).set({ status: 'completion_uncertain' })
        .where(and(eq(uploadSessions.id, id), eq(uploadSessions.status, 'uploading'))).catch(() => {});
      throw cause;
    }
  }
  if (method === 'DELETE') {
    const response = await r2Request(connection, secret, 'DELETE', key, '?' + upstreamQuery);
    if (response.ok || response.status === 404) {
      try {
        await db.batch([
          db.update(uploadSessions).set({ status: 'aborted' }).where(and(eq(uploadSessions.id, id), eq(uploadSessions.status, 'uploading'))),
          ...(onAborted?.() ?? [])
        ]);
      } catch (cause) {
        await db.update(uploadSessions).set({ status: 'abort_uncertain' }).where(and(eq(uploadSessions.id, id), eq(uploadSessions.status, 'uploading'))).catch(() => {});
        throw cause;
      }
      return new Response(null, { status: 204 });
    }
    return response;
  }
  if (method === 'GET') {
    for (const name of ['max-parts', 'part-number-marker']) { const value = query.get(name); if (value !== null) upstreamQuery.set(name, value); }
    return r2Request(connection, secret, 'GET', key, '?' + upstreamQuery);
  }
  throw error(501, 'NotImplemented');
}
