import { isHttpError } from '@sveltejs/kit';
import { copyObject } from '$lib/server/copy-object';
import { authenticateS3, xmlEscape } from '$lib/server/s3-gateway';
import { servePoolS3 } from '$lib/server/pool-s3';
import { r2Request } from '$lib/server/r2';
import { withQuotaMutation } from '$lib/server/quota';
import { s3Multipart } from '$lib/server/s3-multipart';
import { activity, asList, checkFileLimit, parseXml, readUploadBody, validateKey } from '$lib/server/storage';
import type { RequestHandler } from './$types';
const xml = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' } });
async function virtualBucketResponse(response: Response, alias: string) {
  if (!response.ok || !response.body) return response;
  const text = (await response.text()).replace(/<(Name|Bucket)>[^<]*<\/\1>/g, (_match, tag: string) => `<${tag}>${xmlEscape(alias)}</${tag}>`);
  const headers = new Headers(response.headers); headers.delete('content-length'); headers.delete('content-encoding'); headers.set('content-type', 'application/xml');
  return new Response(text, { status: response.status, headers });
}
const handle: RequestHandler = async event => {
  try {
    const auth = await authenticateS3(event);
    if (auth.poolKey) return await servePoolS3(event, auth.settings, auth.settings.ENCRYPTION_KEY, auth.poolKey, auth.bodyHash);
    const { settings, record, connection, bodyHash } = auth;
    const raw = event.url.pathname.slice('/s3'.length).replace(/^\//, '');
    const slash = raw.indexOf('/'), bucket = decodeURIComponent(slash < 0 ? raw : raw.slice(0, slash));
    const key = slash < 0 ? '' : decodeURIComponent(raw.slice(slash + 1));
    if (!bucket && event.request.method === 'GET') return xml(`<ListAllMyBucketsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Buckets><Bucket><Name>${xmlEscape(connection.id)}</Name><CreationDate>${xmlEscape(connection.created_at)}</CreationDate></Bucket></Buckets></ListAllMyBucketsResult>`);
    if (bucket !== connection.id) return xml('<Error><Code>NoSuchBucket</Code></Error>', 404);
    const bulkDelete = !key && event.request.method === 'POST' && event.url.searchParams.has('delete');
    const multipart = event.url.searchParams.has('uploadId') || event.url.searchParams.has('uploads');
    const allowedQuery = new Set(key ? ['x-id', 'uploadId', 'uploads', 'partNumber', 'max-parts', 'part-number-marker'] : ['x-id', 'location', 'list-type', 'prefix', 'delimiter', 'continuation-token', 'start-after', 'encoding-type', 'max-keys', 'delete']);
    if ([...event.url.searchParams.keys()].some(name => !allowedQuery.has(name))) return xml('<Error><Code>NotImplemented</Code></Error>', 501);
    if (!key && event.url.searchParams.has('list-type') && event.url.searchParams.get('list-type') !== '2') return xml('<Error><Code>NotImplemented</Code></Error>', 501);
    if ((event.request.method === 'POST' && !multipart && !bulkDelete)) return xml('<Error><Code>NotImplemented</Code></Error>', 501);
    if (!['GET', 'HEAD', 'PUT', 'POST', 'DELETE'].includes(event.request.method)) return xml('<Error><Code>NotImplemented</Code></Error>', 501);
    if (['PUT', 'POST', 'DELETE'].includes(event.request.method) && record.permission !== 'write') return xml('<Error><Code>AccessDenied</Code></Error>', 403);
    if (key) validateKey(key);
    if (!key && ['PUT', 'DELETE'].includes(event.request.method)) return xml('<Error><Code>NotImplemented</Code></Error>', 501);
    if (!key && event.url.searchParams.has('location')) return xml('<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">auto</LocationConstraint>');
    let body: ArrayBuffer | undefined;
    if (event.request.method === 'PUT' || event.request.method === 'POST') { body = await readUploadBody(event.request); if (!multipart && !bulkDelete) checkFileLimit(body.byteLength, connection.max_file_bytes); }
    if (bodyHash !== 'UNSIGNED-PAYLOAD') {
      const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body || new ArrayBuffer(0))), byte => byte.toString(16).padStart(2, '0')).join('');
      if (actual !== bodyHash) return xml('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>', 400);
    }
    if (bulkDelete) {
      let requested: { Key?: string; VersionId?: string }[];
      let quiet = false;
      try {
        const parsed = parseXml(new TextDecoder().decode(body));
        requested = asList<{ Key?: string; VersionId?: string }>(parsed.Delete?.Object);
        quiet = parsed.Delete?.Quiet === 'true';
      } catch { return xml('<Error><Code>MalformedXML</Code></Error>', 400); }
      if (!requested.length || requested.length > 1000 || requested.some(item => !item.Key || item.VersionId)) return xml('<Error><Code>InvalidRequest</Code></Error>', 400);
      const deleted: string[] = [], failures: string[] = [];
      for (const item of requested) {
        const objectKey = item.Key!;
        try {
          validateKey(objectKey);
          const response = await withQuotaMutation(settings, connection.id, objectKey, null, async () => {
            const value = await r2Request(connection, settings.ENCRYPTION_KEY, 'DELETE', objectKey);
            return { value, stored: value.ok, uncertain: value.status >= 500 };
          });
          if (!response.ok) throw new Error('InternalError');
          deleted.push(`<Deleted><Key>${xmlEscape(objectKey)}</Key></Deleted>`);
          await activity(settings, connection.id, 'object.deleted', objectKey, 'S3 gateway', record.owner_id);
        } catch (cause) {
          const code = isHttpError(cause) ? cause.status === 429 ? 'SlowDown' : cause.status === 409 ? 'OperationAborted' : cause.status === 400 ? 'InvalidArgument' : cause.status === 403 ? 'AccessDenied' : 'InternalError' : 'InternalError';
          failures.push(`<Error><Key>${xmlEscape(objectKey)}</Key><Code>${code}</Code></Error>`);
        }
      }
      return xml(`<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${quiet ? '' : deleted.join('')}${failures.join('')}</DeleteResult>`);
    }
    const headers = new Headers();
    for (const name of ['content-type', 'range', 'if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since', 'content-disposition', 'cache-control']) { const value = event.request.headers.get(name); if (value) headers.set(name, value); }
    for (const [name, value] of event.request.headers) if (name.startsWith('x-amz-meta-')) headers.set(name, value);
    if (multipart) {
      if (!key) return xml('<Error><Code>NotImplemented</Code></Error>', 501);
      let response = await s3Multipart({ database: settings, quotaDatabase: settings, secret: settings.ENCRYPTION_KEY, connection, ownerId: record.owner_id, method: event.request.method, key, query: event.url.searchParams, headers, body });
      if (['GET', 'POST'].includes(event.request.method)) response = await virtualBucketResponse(response, connection.id);
      const output = new Headers(response.headers); output.set('cache-control', 'private, no-store');
      return new Response(response.body, { status: response.status, headers: output });
    }
    const copySource = event.request.headers.get('x-amz-copy-source');
    if (copySource && event.request.method === 'PUT') {
      const separator = copySource.replace(/^\//, '').indexOf('/');
      if (separator < 1 || copySource.includes('?')) return xml('<Error><Code>InvalidArgument</Code></Error>', 400);
      const sourcePath = copySource.replace(/^\//, '');
      const sourceBucket = decodeURIComponent(sourcePath.slice(0, separator));
      if (sourceBucket !== connection.id) return xml('<Error><Code>AccessDenied</Code></Error>', 403);
      const sourceKey = decodeURIComponent(sourcePath.slice(separator + 1));
      validateKey(sourceKey);
      if ([...event.request.headers.keys()].some(name => name.startsWith('x-amz-copy-source-if-') || name === 'x-amz-metadata-directive')) {
        return xml('<Error><Code>NotImplemented</Code></Error>', 501);
      }
      return xml(await copyObject(settings, settings.ENCRYPTION_KEY, connection, record.owner_id, sourceKey, key));
    }
    if (event.request.method === 'PUT') { headers.set('if-none-match', '*'); headers.set('x-amz-content-sha256', 'UNSIGNED-PAYLOAD'); }
    const query = new URLSearchParams();
    if (!key && event.request.method === 'GET') {
      query.set('list-type', '2');
      for (const name of ['prefix', 'delimiter', 'continuation-token', 'start-after', 'encoding-type', 'max-keys']) { const value = event.url.searchParams.get(name); if (value !== null) query.set(name, value); }
    }
    const upstream = () => r2Request(connection, settings.ENCRYPTION_KEY, event.request.method, key, query.size ? '?' + query : '', body, headers);
    let response = ['PUT', 'DELETE'].includes(event.request.method)
      ? await withQuotaMutation(settings, connection.id, key, event.request.method === 'PUT' ? body!.byteLength : null, async () => {
          const value = await upstream();
          return { value, stored: value.ok, uncertain: value.status >= 500 };
        })
      : await upstream();
    if (!key && event.request.method === 'GET') response = await virtualBucketResponse(response, connection.id);
    if (response.ok && ['PUT', 'DELETE'].includes(event.request.method)) await activity(settings, connection.id, event.request.method === 'PUT' ? 'object.uploaded' : 'object.deleted', key, 'S3 gateway', record.owner_id);
    const output = new Headers(response.headers); output.set('cache-control', 'private, no-store'); output.delete('set-cookie');
    return new Response(response.body, { status: response.status, headers: output });
  } catch (e) {
    const status = isHttpError(e) ? e.status : 500;
    const code = isHttpError(e) && /^[A-Za-z]+$/.test(e.body.message || '') ? e.body.message! : status === 429 ? 'SlowDown' : status === 409 ? 'OperationAborted' : status === 413 ? 'EntityTooLarge' : status === 400 ? 'InvalidArgument' : status === 403 ? 'AccessDenied' : 'InternalError';
    return xml(`<Error><Code>${xmlEscape(code)}</Code><Message>${xmlEscape(status === 500 ? 'Gateway request failed.' : code)}</Message></Error>`, status);
  }
};
export const GET = handle, HEAD = handle, PUT = handle, POST = handle, DELETE = handle;
