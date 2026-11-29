import { error } from '@sveltejs/kit';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { r2Request, type Connection } from './r2';
import { withQuotaMutation } from './quota';
import { xmlEscape } from './s3-gateway';
import { s3Multipart } from './s3-multipart';
import { checkFileLimit, parseXml, readUploadBody, validateKey } from './storage';

type PoolKey = { pool_id: string; permission: string };
type Pool = { id: string; name: string; method: string };
type PoolDatabase = { drizzle: any; schema: any; dialect?: 'sqlite' | 'postgres' };
type Location = { object_key: string; connection_id: string; size_bytes: number; etag: string; modified_at: string; state: string; upload_id: string | null };
type Member = Connection & { used_bytes: number | null; used_objects: number | null; daily_writes: number };

const namespace = 'http://s3.amazonaws.com/doc/2006-03-01/';

function xml(body: string) {
  return new Response(body, { headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' } });
}

async function placement(database: PoolDatabase, pool: Pool, size: number) {
  const { drizzle: db, schema } = database;
  const { connections, storagePoolMembers, quotaState, quotaDaily, storagePoolScans } = schema;
  const day = new Date().toISOString().slice(0, 10);
  const members: Member[] = await db.select({
    id: connections.id, name: connections.name, account_id: connections.accountId,
    bucket: connections.bucket, jurisdiction: connections.jurisdiction,
    access_key_cipher: connections.accessKeyCipher, secret_key_cipher: connections.secretKeyCipher,
    created_at: connections.createdAt, max_file_bytes: connections.maxFileBytes,
    quota_bytes: connections.quotaBytes, quota_objects: connections.quotaObjects,
    quota_daily_writes: connections.quotaDailyWrites,
    used_bytes: quotaState.bytes, used_objects: quotaState.objects,
    daily_writes: sql<number>`coalesce(${quotaDaily.writes}, 0)`
  }).from(storagePoolMembers)
    .innerJoin(connections, eq(connections.id, storagePoolMembers.connectionId))
    .leftJoin(quotaState, and(eq(quotaState.connectionId, connections.id), isNotNull(quotaState.generation), eq(quotaState.dirty, database.dialect === 'postgres' ? 0 : false), sql`${quotaState.scanId} IS NULL`))
    .leftJoin(quotaDaily, and(eq(quotaDaily.connectionId, connections.id), eq(quotaDaily.day, day)))
    .where(and(eq(storagePoolMembers.poolId, pool.id), sql`NOT EXISTS (SELECT 1 FROM ${storagePoolScans} WHERE ${storagePoolScans.poolId} = ${pool.id} AND ${storagePoolScans.connectionId} = ${connections.id} AND ${storagePoolScans.done} = 0)`))
    .orderBy(asc(storagePoolMembers.position));
  let ordered = members;
  if (pool.method === 'round-robin' && members.length) {
    const [updated] = await db.update(schema.storagePools)
      .set({ placementCursor: sql`(${schema.storagePools.placementCursor} + 1) % ${members.length}` })
      .where(eq(schema.storagePools.id, pool.id)).returning({ cursor: schema.storagePools.placementCursor });
    const start = ((updated?.cursor ?? 1) + members.length - 1) % members.length;
    ordered = [...members.slice(start), ...members.slice(0, start)];
  }
  if (pool.method === 'free-space') {
    const remaining = (member: typeof members[number]) => member.quota_bytes && member.used_bytes !== null ? member.quota_bytes - member.used_bytes : -1;
    ordered = members.filter(member => remaining(member) >= size).sort((a, b) => remaining(b) - remaining(a));
  }
  return ordered.filter(member =>
    (!member.max_file_bytes || size <= member.max_file_bytes) &&
    (!member.quota_bytes || (member.used_bytes !== null && member.used_bytes + size <= member.quota_bytes)) &&
    (!member.quota_objects || (member.used_objects !== null && member.used_objects < member.quota_objects)) &&
    (!member.quota_daily_writes || (member.used_bytes !== null && member.daily_writes < member.quota_daily_writes))
  );
}

export type PoolEntry =
  | { kind: 'file'; key: string; size: number; etag: string; modifiedAt: string }
  | { kind: 'prefix'; prefix: string };

// Membaca indeks objek pool (hanya yang 'ready') dengan semantik ListObjectsV2; dipakai gateway S3 dan penjelajah bucket di UI.
export async function scanEntries(database: PoolDatabase, pool: { id: string }, options: { prefix: string; delimiter: string; after: string; max: number }) {
  const { drizzle: db, schema } = database;
  const { storagePoolObjects } = schema;
  const { prefix, delimiter, after, max } = options;
  const entries: PoolEntry[] = [];
  const prefixes = new Set<string>();
  let cursor = after, last = after, more = false;
  while (max > 0) {
    const rows = await db.select().from(storagePoolObjects)
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.state, 'ready'),
        gt(storagePoolObjects.objectKey, cursor),
        sql`substr(${storagePoolObjects.objectKey}, 1, length(${prefix})) = ${prefix}`))
      .orderBy(asc(storagePoolObjects.objectKey)).limit(1001);
    for (const row of rows) {
      cursor = row.objectKey;
      const split = delimiter ? row.objectKey.indexOf(delimiter, prefix.length) : -1;
      if (split >= 0) {
        const common = row.objectKey.slice(0, split + delimiter.length);
        if (prefixes.has(common) || common <= after) { last = cursor; continue; }
        if (entries.length === max) { more = true; break; }
        prefixes.add(common);
        entries.push({ kind: 'prefix', prefix: common });
      } else {
        if (entries.length === max) { more = true; break; }
        entries.push({ kind: 'file', key: row.objectKey, size: row.sizeBytes, etag: row.etag, modifiedAt: row.modifiedAt });
      }
      last = cursor;
    }
    if (more || rows.length < 1001) break;
  }
  return { entries, more, last };
}

async function listObjects(database: PoolDatabase, pool: Pool, query: URLSearchParams) {
  const prefix = query.get('prefix') ?? '';
  const token = query.get('continuation-token');
  const delimiter = query.get('delimiter') ?? '';
  const encoding = query.get('encoding-type');
  const max = Number(query.get('max-keys') ?? 1000);
  if (!Number.isInteger(max) || max < 0 || max > 1000 || (encoding && encoding !== 'url')) throw error(400, 'InvalidArgument');
  const after = token ?? query.get('start-after') ?? '';
  const value = (key: string) => xmlEscape(encoding === 'url' ? encodeURIComponent(key) : key);
  const { entries: found, more, last } = await scanEntries(database, pool, { prefix, delimiter, after, max });
  const entries = found.map(entry => entry.kind === 'prefix'
    ? `<CommonPrefixes><Prefix>${value(entry.prefix)}</Prefix></CommonPrefixes>`
    : `<Contents><Key>${value(entry.key)}</Key><Size>${entry.size}</Size><ETag>${xmlEscape(entry.etag)}</ETag><LastModified>${xmlEscape(entry.modifiedAt)}</LastModified><StorageClass>STANDARD</StorageClass></Contents>`);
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

async function reserveLocation(database: PoolDatabase, pool: Pool, key: string, size: number) {
  const { drizzle: db, schema } = database;
  const { storagePoolObjects, storagePoolCandidates, storagePoolScans, storagePools } = schema;
  const [member] = await placement(database, pool, size);
  if (!member) throw error(429, 'SlowDown');
  checkFileLimit(size, member.max_file_bytes);
  const reservationToken = crypto.randomUUID();
  const eligible = db.select({
    poolId: sql<string>`${pool.id}`, objectKey: sql<string>`${key}`,
    connectionId: sql<string>`${member.id}`, sizeBytes: sql<number>`${size}`,
    etag: sql<string>`${reservationToken}`, modifiedAt: sql<string>`${new Date().toISOString()}`,
    uploadId: sql<null>`NULL`, state: sql<string>`'pending'`
  }).from(storagePools).where(and(eq(storagePools.id, pool.id),
    sql`NOT EXISTS (SELECT 1 FROM ${storagePoolCandidates} WHERE ${storagePoolCandidates.poolId} = ${pool.id} AND ${storagePoolCandidates.objectKey} = ${key})`,
    sql`NOT EXISTS (SELECT 1 FROM ${storagePoolScans} WHERE ${storagePoolScans.poolId} = ${pool.id} AND ${storagePoolScans.done} = 0)`));
  const lock = db.update(storagePools).set({ placementCursor: sql`${storagePools.placementCursor}` })
    .where(eq(storagePools.id, pool.id)).returning({ id: storagePools.id });
  const insert = db.insert(storagePoolObjects).select(eligible).onConflictDoNothing()
    .returning({ objectKey: storagePoolObjects.objectKey });
  await db.batch([lock, insert]);
  const [reserved] = await db.select({ objectKey: storagePoolObjects.objectKey }).from(storagePoolObjects)
    .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.etag, reservationToken))).limit(1);
  if (!reserved) throw error(409, 'OperationAborted');
  await db.update(storagePoolObjects).set({ etag: '' }).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.etag, reservationToken)));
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

async function getPoolConnection(database: PoolDatabase, id: string): Promise<Connection> {
  const { drizzle: db, schema } = database;
  const c = schema.connections;
  const [row] = await db.select({
    id: c.id, name: c.name, account_id: c.accountId, bucket: c.bucket, jurisdiction: c.jurisdiction,
    access_key_cipher: c.accessKeyCipher, secret_key_cipher: c.secretKeyCipher, created_at: c.createdAt,
    max_file_bytes: c.maxFileBytes, quota_bytes: c.quotaBytes, quota_objects: c.quotaObjects,
    quota_daily_writes: c.quotaDailyWrites
  }).from(c).where(eq(c.id, id)).limit(1);
  if (!row) throw error(404, 'Koneksi tidak ditemukan.');
  return row as Connection;
}

async function poolMultipart(event: RequestEvent, database: PoolDatabase, secret: string, pool: Pool, key: string, loc: Location | null, headers: Headers, bodyHash: string) {
  const { drizzle: db, schema } = database;
  const { storagePoolObjects, uploadSessions } = schema;
  const query = event.url.searchParams, method = event.request.method;
  if (event.request.headers.has('x-amz-copy-source')) throw error(501, 'NotImplemented');
  const body = ['PUT', 'POST'].includes(method) ? await uploadBody(event.request, bodyHash) : undefined;
  const options = { database, quotaDatabase: database, secret, ownerId: 'admin', method, key, query, headers, body };
  if (query.has('uploads') && method === 'POST' && !query.has('uploadId')) {
    if (loc) throw error(409, 'OperationAborted');
    const connection = await reserveLocation(database, pool, key, 0);
    try {
      const response = await s3Multipart({ ...options, connection, onInitiated: id => [db.update(storagePoolObjects).set({ uploadId: id }).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')))] });
      if (!response.ok) {
        await db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
        return response;
      }
      const id = parseXml(await response.clone().text()).InitiateMultipartUploadResult?.UploadId;
      if (!id) throw error(502, 'InvalidUploadResponse');
      return multipartResponse(response, pool.name);
    } catch (cause) {
      await db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
      throw cause;
    }
  }

  const uploadId = query.get('uploadId');
  if (!uploadId || !loc || loc.upload_id !== uploadId || loc.state !== 'pending') throw error(404, 'NoSuchUpload');
  const connection = await getPoolConnection(database, loc.connection_id);
  if (method === 'GET' || method === 'PUT') {
    const response = await s3Multipart({ ...options, connection });
    return method === 'GET' ? multipartResponse(response, pool.name) : response;
  }
  if (method !== 'POST' && method !== 'DELETE') throw error(501, 'NotImplemented');
  const [claim] = await db.update(storagePoolObjects).set({ state: 'finalizing' })
    .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.uploadId, uploadId), eq(storagePoolObjects.state, 'pending')))
    .returning({ key: storagePoolObjects.objectKey });
  if (!claim) throw error(409, 'OperationAborted');
  const session = async () => {
    const [row] = await db.select({ status: uploadSessions.status })
      .from(uploadSessions).where(and(eq(uploadSessions.id, uploadId), eq(uploadSessions.connectionId, connection.id))).limit(1);
    return row;
  };
  try {
    const callbacks = method === 'POST'
      ? { onCompleted: (size: number, etag: string) => [db.update(storagePoolObjects).set({ state: 'ready', sizeBytes: size, etag, modifiedAt: new Date().toISOString() }).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.uploadId, uploadId), eq(storagePoolObjects.state, 'finalizing')))] }
      : { onAborted: () => [db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.uploadId, uploadId)))] };
    const response = await s3Multipart({ ...options, connection, ...callbacks });
    const upload = await session();
    if (upload?.status === 'completed' || upload?.status === 'aborted') {
      // The pool location transition was committed atomically with the upload session.
    } else {
      await db.update(storagePoolObjects).set({ state: 'pending' })
        .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.uploadId, uploadId), eq(storagePoolObjects.state, 'finalizing')));
    }
    return method === 'POST' ? multipartResponse(response, pool.name) : response;
  } catch (cause) {
    if ((await session())?.status === 'uploading') {
      await db.update(storagePoolObjects).set({ state: 'pending' })
        .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.uploadId, uploadId), eq(storagePoolObjects.state, 'finalizing')));
    }
    throw cause;
  }
}

export async function servePoolS3(event: RequestEvent, database: PoolDatabase, secret: string, access: PoolKey, bodyHash: string) {
  const { drizzle: db, schema } = database;
  const { storagePools, storagePoolObjects, storagePoolScans, storagePoolCandidates } = schema;
  const [pool] = await db.select({ id: storagePools.id, name: storagePools.name, method: storagePools.method })
    .from(storagePools).where(eq(storagePools.id, access.pool_id)).limit(1);
  if (!pool) throw error(404, 'NoSuchBucket');
  const [bucket, ...parts] = event.url.pathname.split('/').slice(2);
  const key = decodeURIComponent(parts.join('/'));
  const { method } = event.request, query = event.url.searchParams;
  if (!bucket && method === 'GET') return xml(`<ListAllMyBucketsResult xmlns="${namespace}"><Buckets><Bucket><Name>${xmlEscape(pool.name)}</Name></Bucket></Buckets></ListAllMyBucketsResult>`);
  if (decodeURIComponent(bucket) !== pool.name) throw error(404, 'NoSuchBucket');
  const multipart = key && (query.has('uploads') || query.has('uploadId'));
  const supported = multipart ? ['x-id', 'uploads', 'uploadId', 'partNumber', 'max-parts', 'part-number-marker'] :
    key ? ['x-id', 'overwrite'] : ['x-id', 'list-type', 'prefix', 'delimiter', 'max-keys', 'start-after', 'continuation-token', 'encoding-type', 'location'];
  if ([...query.keys()].some(name => !supported.includes(name))) throw error(501, 'NotImplemented');
  if (!key) {
    if (method === 'HEAD') return new Response(null, { headers: { 'x-amz-bucket-region': 'auto' } });
    if (method !== 'GET') throw error(501, 'NotImplemented');
    if (query.has('location')) return xml(`<LocationConstraint xmlns="${namespace}">auto</LocationConstraint>`);
    if (query.get('list-type') !== '2') throw error(501, 'NotImplemented');
    return listObjects(database, pool, query);
  }
  validateKey(key);
  const headers = new Headers();
  for (const [name, value] of event.request.headers) {
    if (name.startsWith('x-amz-meta-') || ['range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'content-type', 'content-disposition', 'cache-control'].includes(name)) headers.set(name, value);
  }
  const [locRow] = await db.select().from(storagePoolObjects)
    .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key))).limit(1);
  const loc: Location | null = locRow ? {
    object_key: locRow.objectKey, connection_id: locRow.connectionId, size_bytes: locRow.sizeBytes,
    etag: locRow.etag, modified_at: locRow.modifiedAt, state: locRow.state, upload_id: locRow.uploadId
  } : null;
  if (!multipart && (method === 'GET' || method === 'HEAD')) {
    if (!loc || loc.state !== 'ready') throw error(404, 'NoSuchKey');
    return r2Request(await getPoolConnection(database, loc.connection_id), secret, method, key, '', undefined, headers);
  }
  if (access.permission !== 'write') throw error(403, 'AccessDenied');
  const [inventory] = await db.select({ poolId: storagePoolScans.poolId }).from(storagePoolScans)
    .where(and(eq(storagePoolScans.poolId, pool.id), eq(storagePoolScans.done, database.dialect === 'postgres' ? 1 : true),
      sql`NOT EXISTS (SELECT 1 FROM ${storagePoolScans} WHERE ${storagePoolScans.poolId} = ${pool.id} AND ${storagePoolScans.done} = 0)`)).limit(1);
  if (!inventory) throw error(409, 'OperationAborted');
  if (multipart) return poolMultipart(event, database, secret, pool, key, loc, headers, bodyHash);
  if (method === 'DELETE') {
    if (!loc || loc.state === 'deleted') return new Response(null, { status: 204 });
    const [claimed] = await db.update(storagePoolObjects).set({ state: 'deleting' })
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'ready'),
        sql`NOT EXISTS (SELECT 1 FROM ${storagePoolScans} WHERE ${storagePoolScans.poolId} = ${pool.id} AND ${storagePoolScans.done} = 0)`))
      .returning({ connectionId: storagePoolObjects.connectionId });
    if (!claimed) throw error(409, 'OperationAborted');
    const restore = () => db.update(storagePoolObjects).set({ state: 'ready' })
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'deleting')));
    let attempted = false;
    try {
      const connection = await getPoolConnection(database, loc.connection_id);
      const response = await withQuotaMutation(database, loc.connection_id, key, null, async () => {
        attempted = true;
        const value = await r2Request(connection, secret, 'DELETE', key);
        return { value, stored: value.ok, uncertain: value.status >= 500 };
      });
      if (response.ok) await db.batch([
        db.delete(storagePoolCandidates).where(and(eq(storagePoolCandidates.poolId, pool.id), eq(storagePoolCandidates.objectKey, key), eq(storagePoolCandidates.connectionId, loc.connection_id))),
        db.delete(storagePoolObjects).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'deleting')))
      ]);
      else if (response.status < 500) await restore();
      return response;
    } catch (cause) {
      if (!attempted) await restore();
      throw cause;
    }
  }
  if (method !== 'PUT' || event.request.headers.has('x-amz-copy-source')) throw error(501, 'NotImplemented');
  if (loc && loc.state === 'ready' && query.get('overwrite') !== '1') throw error(409, 'FILE_EXISTS');
  if (loc && loc.state !== 'ready') throw error(409, 'OperationAborted');
  const body = await uploadBody(event.request, bodyHash);
  if (loc) {
    const connection = await getPoolConnection(database, loc.connection_id);
    const [claimed] = await db.update(storagePoolObjects).set({ state: 'pending' })
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'ready')))
      .returning({ objectKey: storagePoolObjects.objectKey });
    if (!claimed) throw error(409, 'OperationAborted');
    headers.delete('if-none-match');
    let attempted = false;
    const restore = () => db.update(storagePoolObjects).set({
      state: 'ready', sizeBytes: loc.size_bytes, etag: loc.etag, modifiedAt: loc.modified_at
    }).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
    try {
      const response = await withQuotaMutation(database, connection.id, key, body.byteLength, async () => {
        attempted = true;
        const value = await r2Request(connection, secret, 'PUT', key, '', body, headers);
        return { value, stored: value.ok, uncertain: value.status >= 500 };
      }, undefined, true);
      if (response.ok) await db.update(storagePoolObjects).set({
        state: 'ready', sizeBytes: body.byteLength, etag: response.headers.get('etag') ?? '', modifiedAt: new Date().toISOString()
      }).where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
      else if (response.status < 500) await restore();
      return response;
    } catch (cause) {
      if (!attempted) await restore();
      throw cause;
    }
  }
  const member = await reserveLocation(database, pool, key, body.byteLength);
  headers.set('if-none-match', '*');
  let attempted = false;
  try {
    const response = await withQuotaMutation(database, member.id, key, body.byteLength, async () => {
      attempted = true;
      const value = await r2Request(member, secret, 'PUT', key, '', body, headers);
      return { value, stored: value.ok, uncertain: value.status >= 500 };
    });
    if (response.ok) await db.update(storagePoolObjects).set({ state: 'ready', etag: response.headers.get('etag') ?? '' })
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
    else if (response.status < 500) await db.delete(storagePoolObjects)
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
    return response;
  } catch (cause) {
    if (!attempted) await db.delete(storagePoolObjects)
      .where(and(eq(storagePoolObjects.poolId, pool.id), eq(storagePoolObjects.objectKey, key), eq(storagePoolObjects.state, 'pending')));
    throw cause;
  }
}
