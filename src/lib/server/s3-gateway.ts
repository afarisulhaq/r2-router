import { AwsV4Signer } from 'aws4fetch';
import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { decrypt, env, sameSecret } from './security';
import { getConnection } from './r2';
import { and, eq } from 'drizzle-orm';
import { userConnectionPermission } from './teams';
import { poolStanding } from './pool-access';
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
  const { s3Keys, storagePoolKeys, users } = settings.schema;
  const [keyRecord] = await settings.drizzle.select().from(s3Keys)
    .where(and(eq(s3Keys.accessKeyId, accessKeyId), eq(s3Keys.revoked, settings.dialect === 'postgres' ? 0 : false))).limit(1);
  const record = keyRecord ? {
    owner_id: keyRecord.ownerId, connection_id: keyRecord.connectionId, permission: keyRecord.permission,
    secret_cipher: keyRecord.secretCipher
  } : null;
  const [poolRecord] = record ? [] : await settings.drizzle.select().from(storagePoolKeys)
    .where(and(eq(storagePoolKeys.accessKeyId, accessKeyId), eq(storagePoolKeys.revoked, settings.dialect === 'postgres' ? 0 : false))).limit(1);
  const poolKey = poolRecord ? {
    pool_id: poolRecord.poolId, permission: poolRecord.permission, secret_cipher: poolRecord.secretCipher
  } : null;
  // Key virtual bucket berlaku selama pemiliknya masih aktif dan masih punya akses ke bucket itu di tim pemiliknya;
  // izin tulis key tetap dibatasi oleh izin tulis pemiliknya di semua akun R2 bucket.
  if (poolRecord?.ownerId) {
    const { storagePools } = settings.schema;
    const [member] = await settings.drizzle.select({ disabled: users.disabled, mustChangePassword: users.mustChangePassword })
      .from(users).where(eq(users.id, poolRecord.ownerId)).limit(1);
    const [pool] = await settings.drizzle.select({ id: storagePools.id, teamId: storagePools.teamId }).from(storagePools).where(eq(storagePools.id, poolRecord.poolId)).limit(1);
    const standing = pool ? await poolStanding(settings, poolRecord.ownerId, pool) : null;
    const allowed = !!standing?.permission && (poolRecord.permission !== 'write' || standing.permission === 'write');
    if (!member || member.disabled || member.mustChangePassword || !allowed) throw error(403, 'AccessDenied');
  }
  const credentials = record || poolKey;
  if (!credentials) throw error(403, 'InvalidAccessKeyId');
  if (record && record.owner_id !== 'admin') {
    const [member] = await settings.drizzle.select({ disabled: users.disabled, mustChangePassword: users.mustChangePassword })
      .from(users).where(eq(users.id, record.owner_id)).limit(1);
    const access = await userConnectionPermission(settings, record.owner_id, record.connection_id);
    // Akses berasal dari tim pemilik bucket (role admin tidak memberi akses); izin per-key (read/write) tetap berlaku.
    const allowed = !!access && (record.permission !== 'write' || access === 'write');
    if (!member || member.disabled || member.mustChangePassword || !allowed) throw error(403, 'AccessDenied');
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
  return { settings, record, connection: await getConnection(settings, record.connection_id), bodyHash };
}
export function xmlEscape(value: string) { return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!); }
