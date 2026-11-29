import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { Database as DatabaseSync } from 'bun:sqlite';
import { pathToFileURL } from 'node:url';

function derivedKey(secret: string | undefined) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Setiap kunci harus minimal 32 karakter.');
  return createHash('sha256').update(secret, 'utf8').digest();
}

function reencrypt(value: string, oldKey: Buffer, newKey: Buffer) {
  const [oldIv, sealed, extra] = String(value).split('.');
  const iv = Buffer.from(oldIv ?? '', 'base64');
  const encrypted = Buffer.from(sealed ?? '', 'base64');
  if (extra !== undefined || iv.length !== 12 || encrypted.length < 16) throw new Error('Format ciphertext tidak valid.');
  const decipher = createDecipheriv('aes-256-gcm', oldKey, iv);
  decipher.setAuthTag(encrypted.subarray(-16));
  let first;
  let last;
  try {
    first = decipher.update(encrypted.subarray(0, -16));
    last = decipher.final();
    const newIv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', newKey, newIv);
    const ciphertext = Buffer.concat([cipher.update(first), cipher.update(last), cipher.final(), cipher.getAuthTag()]);
    return newIv.toString('base64') + '.' + ciphertext.toString('base64');
  } finally {
    first?.fill(0);
    last?.fill(0);
  }
}

export async function rotateEncryptionKey(file: string, oldSecret: string | undefined, newSecret: string | undefined, { apply = false }: { apply?: boolean } = {}) {
  const oldKey = derivedKey(oldSecret);
  const newKey = derivedKey(newSecret);
  if (oldKey.equals(newKey)) throw new Error('Kunci baru harus berbeda dari kunci lama.');
  if (!(await stat(file)).isFile()) throw new Error('Pilih berkas snapshot SQLite.');
  const db = apply ? new DatabaseSync(file) : new DatabaseSync(file, { readonly: true });
  try {
    db.exec(apply ? 'BEGIN IMMEDIATE' : 'BEGIN');
    const connections = db.query<{ id: string; access_key_cipher: string; secret_key_cipher: string }, []>('SELECT id, access_key_cipher, secret_key_cipher FROM connections').all();
    const gateway = db.query<{ access_key_id: string; secret_cipher: string }, []>('SELECT access_key_id, secret_cipher FROM s3_keys').all();
    const hasPoolKeys = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'storage_pool_keys'").get();
    const poolKeys = hasPoolKeys ? db.query<{ access_key_id: string; secret_cipher: string }, []>('SELECT access_key_id, secret_cipher FROM storage_pool_keys').all() : [];
    const updatePoolKey = apply && hasPoolKeys ? db.prepare('UPDATE storage_pool_keys SET secret_cipher = ? WHERE access_key_id = ?') : null;
    const updateConnection = apply ? db.prepare('UPDATE connections SET access_key_cipher = ?, secret_key_cipher = ? WHERE id = ?') : null;
    const updateGateway = apply ? db.prepare('UPDATE s3_keys SET secret_cipher = ? WHERE access_key_id = ?') : null;
    try {
      for (const row of connections) {
        const access = reencrypt(row.access_key_cipher, oldKey, newKey);
        const secret = reencrypt(row.secret_key_cipher, oldKey, newKey);
        updateConnection?.run(access, secret, row.id);
      }
      for (const row of gateway) {
        const secret = reencrypt(row.secret_cipher, oldKey, newKey);
        updateGateway?.run(secret, row.access_key_id);
      }
      for (const row of poolKeys) {
        const secret = reencrypt(row.secret_cipher, oldKey, newKey);
        updatePoolKey?.run(secret, row.access_key_id);
      }
    } catch {
      throw new Error('Ciphertext tidak dapat diproses. Periksa kunci lama dan integritas snapshot.');
    }
    db.exec('COMMIT');
    return { connections: connections.length, gatewayKeys: gateway.length + poolKeys.length, applied: apply };
  } finally {
    if (db.inTransaction) db.exec('ROLLBACK');
    db.close();
    oldKey.fill(0);
    newKey.fill(0);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , file, flag, ...rest] = process.argv;
    if (!file || (flag && flag !== '--apply') || rest.length) {
      throw new Error('Penggunaan: bun scripts/rotate-encryption-key.ts snapshot.sqlite [--apply]');
    }
    const result = await rotateEncryptionKey(file, process.env.R2_ROTATION_OLD_KEY, process.env.R2_ROTATION_NEW_KEY, { apply: flag === '--apply' });
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (cause) {
    process.stderr.write(String(cause instanceof Error ? cause.message : cause) + '\n');
    process.exitCode = 1;
  }
}
