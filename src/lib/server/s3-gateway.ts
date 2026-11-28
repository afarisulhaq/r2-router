import { AwsV4Signer } from 'aws4fetch';
import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { decrypt, env, sameSecret } from './security';
import { getConnection } from './r2';
export async function authenticateS3(event: RequestEvent) {
  const settings = env(event), request = event.request;
  const authorization = request.headers.get('authorization') || '';
  const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request,\s*SignedHeaders=([a-z0-9;-]+),\s*Signature=([a-f0-9]{64})$/.exec(authorization);
  if (!match) throw error(403, 'SignatureDoesNotMatch');
  const [, accessKeyId, date, region, signedHeaders, provided] = match;
  const datetime = request.headers.get('x-amz-date') || '';
  if (!/^\d{8}T\d{6}Z$/.test(datetime) || datetime.slice(0, 8) !== date) throw error(403, 'RequestTimeTooSkewed');
  const timestamp = Date.parse(datetime.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 15 * 60 * 1000) throw error(403, 'RequestTimeTooSkewed');
  const names = signedHeaders.split(';');
  if (!names.includes('host') || !names.includes('x-amz-date') || names.includes('authorization') || [...new Set(names)].sort().join(';') !== signedHeaders) throw error(403, 'SignatureDoesNotMatch');
  for (const name of request.headers.keys()) if (name.startsWith('x-amz-meta-') && !names.includes(name)) throw error(403, 'SignatureDoesNotMatch');
  const record = await settings.DB.prepare('SELECT * FROM s3_keys WHERE access_key_id = ? AND revoked = 0').bind(accessKeyId).first<{ owner_id: string; connection_id: string; permission: string; secret_cipher: string }>();
  const poolKey = record ? null : await settings.DB.prepare('SELECT pool_id, permission, secret_cipher FROM storage_pool_keys WHERE access_key_id = ?')
    .bind(accessKeyId).first<{ pool_id: string; permission: string; secret_cipher: string }>();
  const credentials = record || poolKey;
  if (!credentials) throw error(403, 'InvalidAccessKeyId');
  if (record && record.owner_id !== 'admin') {
    const member = await settings.DB.prepare('SELECT disabled, must_change_password FROM team_users WHERE id = ?').bind(record.owner_id).first<{ disabled: number; must_change_password: number }>();
    const access = await settings.DB.prepare('SELECT permission FROM bucket_access WHERE user_id = ? AND connection_id = ?').bind(record.owner_id, record.connection_id).first<{ permission: string }>();
    if (!member || member.disabled || member.must_change_password || !access || (record.permission === 'write' && access.permission !== 'write')) throw error(403, 'AccessDenied');
  }
  const headers = new Headers();
  for (const name of names) { if (name !== 'host' && !request.headers.has(name)) throw error(403, 'SignatureDoesNotMatch'); if (name !== 'host') headers.set(name, request.headers.get(name) || ''); }
  const bodyHash = request.headers.get('x-amz-content-sha256');
  if (!bodyHash || (bodyHash !== 'UNSIGNED-PAYLOAD' && !/^[a-f0-9]{64}$/.test(bodyHash))) throw error(501, 'UnsupportedPayloadSigning');
  headers.set('x-amz-content-sha256', bodyHash);
  const signer = new AwsV4Signer({ url: event.url.toString(), method: request.method, headers, accessKeyId, secretAccessKey: await decrypt(credentials.secret_cipher, settings.ENCRYPTION_KEY), service: 's3', region, datetime, allHeaders: true });
  signer.signedHeaders = signedHeaders;
  signer.canonicalHeaders = names.map(name => name + ':' + (name === 'host' ? event.url.host : (request.headers.get(name) || '').trim().replace(/\s+/g, ' '))).join('\n');
  if (!sameSecret(await signer.signature(), provided)) throw error(403, 'SignatureDoesNotMatch');
  if (poolKey) return { settings, poolKey, bodyHash } as const;
  if (!record) throw error(403, 'InvalidAccessKeyId');
  return { settings, record, connection: await getConnection(settings.DB, record.connection_id), bodyHash };
}
export function xmlEscape(value: string) { return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!); }
