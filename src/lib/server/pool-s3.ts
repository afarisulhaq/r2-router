import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { getConnection, r2Request, type Connection } from './r2';
import { withQuotaMutation } from './quota';
import { xmlEscape } from './s3-gateway';
import { s3Multipart } from './s3-multipart';
import { checkFileLimit, parseXml, readUploadBody, validateKey } from './storage';

type PoolKey = { pool_id: string; permission: string };
type Pool = { id: string; name: string; method: string };
type Location = { object_key: string; connection_id: string; size_bytes: number; etag: string; modified_at: string; state: string; upload_id: string | null };
type Member = Connection & { used_bytes: number | null; used_objects: number | null; daily_writes: number };

const namespace = 'http://s3.amazonaws.com/doc/2006-03-01/';

function xml(body: string) {
  return new Response(body, { headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' } });
}

async function placement(db: D1Database, pool: Pool, size: number) {
  const { results: members } = await db.prepare(`SELECT c.*, q.bytes AS used_bytes, q.objects AS used_objects, COALESCE(d.writes, 0) AS daily_writes
    FROM storage_pool_members m JOIN connections c ON c.id = m.connection_id
    LEFT JOIN quota_state q ON q.connection_id = c.id AND q.generation IS NOT NULL AND q.dirty = 0 AND q.scan_id IS NULL
    LEFT JOIN quota_daily d ON d.connection_id = c.id AND d.day = ?
    WHERE m.pool_id = ? AND NOT EXISTS (SELECT 1 FROM quota_state scan WHERE scan.connection_id = c.id AND scan.scan_id IS NOT NULL)
    ORDER BY m.position`).bind(new Date().toISOString().slice(0, 10), pool.id).all<Member>();
  let ordered = members;
  if (pool.method === 'round-robin' && members.length) {
    const cursor = await db.prepare('UPDATE storage_pools SET placement_cursor = (placement_cursor + 1) % ? WHERE id = ? RETURNING placement_cursor')
      .bind(members.length, pool.id).first<number>('placement_cursor');
    const start = ((cursor ?? 1) + members.length - 1) % members.length;
    ordered = [...members.slice(start), ...members.slice(0, start)];
  }
  if (pool.method === 'free-space') {
    const remaining = (member: Member) => member.quota_bytes && member.used_bytes !== null ? member.quota_bytes - member.used_bytes : -1;
    ordered = members.filter(member => remaining(member) >= size).sort((a, b) => remaining(b) - remaining(a));
  }
  return ordered.filter(member =>
    (!member.max_file_bytes || size <= member.max_file_bytes) &&
    (!member.quota_bytes || (member.used_bytes !== null && member.used_bytes + size <= member.quota_bytes)) &&
    (!member.quota_objects || (member.used_objects !== null && member.used_objects < member.quota_objects)) &&
    (!member.quota_daily_writes || (member.used_bytes !== null && member.daily_writes < member.quota_daily_writes))
  );
}

async function listObjects(db: D1Database, pool: Pool, query: URLSearchParams) {
  const prefix = query.get('prefix') ?? '';
  const token = query.get('continuation-token');
  const delimiter = query.get('delimiter') ?? '';
  const encoding = query.get('encoding-type');
  const max = Number(query.get('max-keys') ?? 1000);
  if (!Number.isInteger(max) || max < 0 || max > 1000 || (encoding && encoding !== 'url')) throw error(400, 'InvalidArgument');
  const after = token ?? query.get('start-after') ?? '';
  const value = (key: string) => xmlEscape(encoding === 'url' ? encodeURIComponent(key) : key);
  const entries: string[] = [];
  const prefixes = new Set<string>();
  let cursor = after;
  let last = after;
  let more = false;
  while (max > 0) {
    const { results } = await db.prepare(`SELECT * FROM storage_pool_objects
      WHERE pool_id = ? AND state = 'ready' AND object_key > ?
      AND substr(object_key, 1, length(?)) = ? ORDER BY object_key LIMIT 1001`)
      .bind(pool.id, cursor, prefix, prefix).all<Location>();
    for (const row of results) {
      cursor = row.object_key;
      const split = delimiter ? row.object_key.indexOf(delimiter, prefix.length) : -1;
      if (split >= 0) {
        const common = row.object_key.slice(0, split + delimiter.length);
        if (prefixes.has(common) || common <= after) { last = cursor; continue; }
        if (entries.length === max) { more = true; break; }
        prefixes.add(common);
        entries.push(`<CommonPrefixes><Prefix>${value(common)}</Prefix></CommonPrefixes>`);
      } else {
        if (entries.length === max) { more = true; break; }
        entries.push(`<Contents><Key>${value(row.object_key)}</Key><Size>${row.size_bytes}</Size><ETag>${xmlEscape(row.etag)}</ETag><LastModified>${xmlEscape(row.modified_at)}</LastModified><StorageClass>STANDARD</StorageClass></Contents>`);
      }
      last = cursor;
    }
    if (more || results.length < 1001) break;
  }
  return xml(`<ListBucketResult xmlns="${namespace}"><Name>${xmlEscape(pool.name)}</Name><Prefix>${value(prefix)}</Prefix><KeyCount>${entries.length}</KeyCount><MaxKeys>${max}</MaxKeys><IsTruncated>${more}</IsTruncated>${encoding ? '<EncodingType>url</EncodingType>' : ''}${delimiter ? `<Delimiter>${value(delimiter)}</Delimiter>` : ''}${entries.join('')}${more ? `<NextContinuationToken>${xmlEscape(last)}</NextContinuationToken>` : ''}</ListBucketResult>`);
}

async function uploadBody(request: Request, bodyHash: string) {
  const body = await readUploadBody(request);
  if (bodyHash !== 'UNSIGNED-PAYLOAD') {
    const hash = await crypto.subtle.digest('SHA-256', body);
    const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== bodyHash) throw error(400, 'XAmzContentSHA256Mismatch');
  }
  return body;
}

async function reserveLocation(db: D1Database, pool: Pool, key: string, size: number) {
  const [member] = await placement(db, pool, size);
  if (!member) throw error(429, 'SlowDown');
  checkFileLimit(size, member.max_file_bytes);
  const reserved = await db.prepare(`INSERT INTO storage_pool_objects
    (pool_id, object_key, connection_id, size_bytes, modified_at, state)
    SELECT ?, ?, ?, ?, ?, 'pending'
    WHERE NOT EXISTS (SELECT 1 FROM storage_pool_candidates WHERE pool_id = ? AND object_key = ?)
    AND NOT EXISTS (SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND done = 0)
    ON CONFLICT (pool_id, object_key) DO NOTHING`).bind(pool.id, key, member.id, size, new Date().toISOString(), pool.id, key, pool.id).run();
  if (!reserved.meta.changes) throw error(409, 'OperationAborted');
  return member;
}

async function multipartResponse(response: Response, bucket: string) {
  if (!response.ok || !response.body) return response;
  const body = (await response.text()).replace(/<Bucket>[^<]*<\/Bucket>/g, `<Bucket>${xmlEscape(bucket)}</Bucket>`);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.set('content-type', 'application/xml');
  return new Response(body, { status: response.status, headers });
}

async function poolMultipart(event: RequestEvent, db: D1Database, secret: string, pool: Pool, key: string, loc: Location | null, headers: Headers, bodyHash: string) {
  const query = event.url.searchParams;
  const method = event.request.method;
  if (event.request.headers.has('x-amz-copy-source')) throw error(501, 'NotImplemented');
  const body = ['PUT', 'POST'].includes(method) ? await uploadBody(event.request, bodyHash) : undefined;
  const options = { db, secret, ownerId: 'admin', method, key, query, headers, body };
  if (query.has('uploads') && method === 'POST' && !query.has('uploadId')) {
    if (loc) throw error(409, 'OperationAborted');
    const connection = await reserveLocation(db, pool, key, 0);
    try {
      const response = await s3Multipart({ ...options, connection });
      if (!response.ok) {
        await db.prepare("DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND upload_id IS NULL").bind(pool.id, key).run();
        return response;
      }
      const id = parseXml(await response.clone().text()).InitiateMultipartUploadResult?.UploadId;
      if (!id) throw error(502, 'InvalidUploadResponse');
      await db.prepare('UPDATE storage_pool_objects SET upload_id = ? WHERE pool_id = ? AND object_key = ?').bind(id, pool.id, key).run();
      return multipartResponse(response, pool.name);
    } catch (cause) {
      await db.prepare("DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND upload_id IS NULL").bind(pool.id, key).run();
      throw cause;
    }
  }

  const uploadId = query.get('uploadId');
  if (!uploadId || !loc || loc.upload_id !== uploadId || loc.state !== 'pending') throw error(404, 'NoSuchUpload');
  const connection = await getConnection(db, loc.connection_id);
  if (method === 'GET' || method === 'PUT') {
    const response = await s3Multipart({ ...options, connection });
    return method === 'GET' ? multipartResponse(response, pool.name) : response;
  }
  if (method !== 'POST' && method !== 'DELETE') throw error(501, 'NotImplemented');
  const claim = await db.prepare("UPDATE storage_pool_objects SET state = 'finalizing' WHERE pool_id = ? AND object_key = ? AND upload_id = ? AND state = 'pending'")
    .bind(pool.id, key, uploadId).run();
  if (!claim.meta.changes) throw error(409, 'OperationAborted');
  const session = () => db.prepare('SELECT status, size_bytes FROM upload_sessions WHERE id = ? AND connection_id = ?')
    .bind(uploadId, connection.id).first<{ status: string; size_bytes: number }>();
  try {
    const response = await s3Multipart({ ...options, connection });
    const upload = await session();
    if (upload?.status === 'completed') {
      const tag = parseXml(await response.clone().text()).CompleteMultipartUploadResult?.ETag ?? '';
      await db.prepare("UPDATE storage_pool_objects SET state = 'ready', size_bytes = ?, etag = ?, modified_at = ? WHERE pool_id = ? AND object_key = ? AND upload_id = ?")
        .bind(upload.size_bytes, tag, new Date().toISOString(), pool.id, key, uploadId).run();
    } else if (upload?.status === 'aborted') {
      await db.prepare('DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND upload_id = ?').bind(pool.id, key, uploadId).run();
    } else {
      await db.prepare("UPDATE storage_pool_objects SET state = 'pending' WHERE pool_id = ? AND object_key = ? AND upload_id = ?")
        .bind(pool.id, key, uploadId).run();
    }
    return method === 'POST' ? multipartResponse(response, pool.name) : response;
  } catch (cause) {
    if ((await session())?.status === 'uploading') {
      await db.prepare("UPDATE storage_pool_objects SET state = 'pending' WHERE pool_id = ? AND object_key = ? AND upload_id = ?")
        .bind(pool.id, key, uploadId).run();
    }
    throw cause;
  }
}

export async function servePoolS3(event: RequestEvent, db: D1Database, secret: string, access: PoolKey, bodyHash: string) {
  const pool = await db.prepare('SELECT id, name, method FROM storage_pools WHERE id = ?').bind(access.pool_id).first<Pool>();
  if (!pool) throw error(404, 'NoSuchBucket');
  const [bucket, ...parts] = event.url.pathname.split('/').slice(2);
  const key = decodeURIComponent(parts.join('/'));
  const { method } = event.request;
  const query = event.url.searchParams;
  if (!bucket && method === 'GET') return xml(`<ListAllMyBucketsResult xmlns="${namespace}"><Buckets><Bucket><Name>${xmlEscape(pool.name)}</Name></Bucket></Buckets></ListAllMyBucketsResult>`);
  if (decodeURIComponent(bucket) !== pool.name) throw error(404, 'NoSuchBucket');
  const multipart = key && (query.has('uploads') || query.has('uploadId'));
  const supported = multipart ? ['x-id', 'uploads', 'uploadId', 'partNumber', 'max-parts', 'part-number-marker'] :
    key ? ['x-id'] : ['x-id', 'list-type', 'prefix', 'delimiter', 'max-keys', 'start-after', 'continuation-token', 'encoding-type', 'location'];
  if ([...query.keys()].some(name => !supported.includes(name))) throw error(501, 'NotImplemented');
  if (!key) {
    if (method === 'HEAD') return new Response(null, { headers: { 'x-amz-bucket-region': 'auto' } });
    if (method !== 'GET') throw error(501, 'NotImplemented');
    if (query.has('location')) return xml(`<LocationConstraint xmlns="${namespace}">auto</LocationConstraint>`);
    if (query.get('list-type') !== '2') throw error(501, 'NotImplemented');
    return listObjects(db, pool, query);
  }
  validateKey(key);
  const headers = new Headers();
  for (const [name, value] of event.request.headers) {
    if (name.startsWith('x-amz-meta-') || ['range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'content-type', 'content-disposition', 'cache-control'].includes(name)) headers.set(name, value);
  }
  const address = db.prepare('SELECT * FROM storage_pool_objects WHERE pool_id = ? AND object_key = ?').bind(pool.id, key);
  const loc = await address.first<Location>();
  if (!multipart && (method === 'GET' || method === 'HEAD')) {
    if (!loc || loc.state !== 'ready') throw error(404, 'NoSuchKey');
    return r2Request(await getConnection(db, loc.connection_id), secret, method, key, '', undefined, headers);
  }
  if (access.permission !== 'write') throw error(403, 'AccessDenied');
  const inventory = await db.prepare(`SELECT 1 FROM storage_pool_scans s WHERE s.pool_id = ? AND s.done = 1
    AND NOT EXISTS (SELECT 1 FROM storage_pool_scans pending WHERE pending.pool_id = s.pool_id AND pending.done = 0)`).bind(pool.id).first();
  if (!inventory) throw error(409, 'OperationAborted');
  if (multipart) return poolMultipart(event, db, secret, pool, key, loc, headers, bodyHash);
  if (method === 'DELETE') {
    if (!loc || loc.state === 'deleted') return new Response(null, { status: 204 });
    const claimed = await db.prepare("UPDATE storage_pool_objects SET state = 'deleting' WHERE pool_id = ? AND object_key = ? AND state = 'ready' AND NOT EXISTS (SELECT 1 FROM storage_pool_scans WHERE pool_id = ? AND done = 0)").bind(pool.id, key, pool.id).run();
    if (!claimed.meta.changes) throw error(409, 'OperationAborted');
    const restore = () => db.prepare("UPDATE storage_pool_objects SET state = 'ready' WHERE pool_id = ? AND object_key = ? AND state = 'deleting'").bind(pool.id, key).run();
    let attempted = false;
    try {
      const connection = await getConnection(db, loc.connection_id);
      const response = await withQuotaMutation(db, loc.connection_id, key, null, async () => {
        attempted = true;
        const value = await r2Request(connection, secret, 'DELETE', key);
        return { value, stored: value.ok, uncertain: value.status >= 500 };
      });
      if (response.ok) {
        await db.batch([
          db.prepare('DELETE FROM storage_pool_candidates WHERE pool_id = ? AND object_key = ? AND connection_id = ?').bind(pool.id, key, loc.connection_id),
          db.prepare(`UPDATE storage_pool_objects SET state = 'deleted' WHERE pool_id = ? AND object_key = ? AND state = 'deleting'
            AND EXISTS (SELECT 1 FROM storage_pool_candidates WHERE pool_id = ? AND object_key = ?)`).bind(pool.id, key, pool.id, key),
          db.prepare("DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND state = 'deleting'").bind(pool.id, key)
        ]);
      } else if (response.status < 500) await restore();
      return response;
    } catch (cause) {
      if (!attempted) await restore();
      throw cause;
    }
  }
  if (method !== 'PUT' || event.request.headers.has('x-amz-copy-source')) throw error(501, 'NotImplemented');
  if (loc) throw error(409, 'OperationAborted');
  const body = await uploadBody(event.request, bodyHash);
  const member = await reserveLocation(db, pool, key, body.byteLength);
  headers.set('if-none-match', '*');
  let attempted = false;
  try {
    const response = await withQuotaMutation(db, member.id, key, body.byteLength, async () => {
      attempted = true;
      const value = await r2Request(member, secret, 'PUT', key, '', body, headers);
      return { value, stored: value.ok, uncertain: value.status >= 500 };
    });
    if (response.ok) {
      await db.prepare("UPDATE storage_pool_objects SET state = 'ready', etag = ? WHERE pool_id = ? AND object_key = ?")
        .bind(response.headers.get('etag') ?? '', pool.id, key).run();
    } else if (response.status < 500) {
      await db.prepare("DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND state = 'pending'").bind(pool.id, key).run();
    }
    return response;
  } catch (cause) {
    if (!attempted) await db.prepare("DELETE FROM storage_pool_objects WHERE pool_id = ? AND object_key = ? AND state = 'pending'").bind(pool.id, key).run();
    throw cause;
  }
}
