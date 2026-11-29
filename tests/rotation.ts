import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Database as DatabaseSync } from 'bun:sqlite';
import { createServer } from 'vite';
import { loadModule } from './helpers';
import { rotateEncryptionKey } from '../scripts/rotate-encryption-key.ts';

const directory = await mkdtemp(join(tmpdir(), 'r2-rotation-fixture-'));
const snapshot = join(directory, 'fixture.sqlite');
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
try {
  const { encrypt, decrypt } = await loadModule<typeof import('../src/lib/server/security.ts')>(vite, '/src/lib/server/security.ts');
  const old = 'old-fixture-key-at-least-32-characters';
  const next = 'new-fixture-key-at-least-32-characters';
  const bad = 'bad-fixture-key-at-least-32-characters';
  const db = new DatabaseSync(snapshot);
  db.exec('CREATE TABLE connections (id TEXT PRIMARY KEY, access_key_cipher TEXT, secret_key_cipher TEXT); CREATE TABLE s3_keys (access_key_id TEXT PRIMARY KEY, secret_cipher TEXT)');
  const access = await encrypt('fixture-access', old);
  const secret = await encrypt('fixture-storage-secret', old);
  const gateway = await encrypt('fixture-gateway-secret', old);
  db.prepare('INSERT INTO connections VALUES (?, ?, ?)').run('fixture', access, secret);
  db.prepare('INSERT INTO s3_keys VALUES (?, ?)').run('gateway', gateway);
  db.close();

  type ConnectionRow = { access_key_cipher: string; secret_key_cipher: string };
  type KeyRow = { secret_cipher: string };
  function inspect(): [ConnectionRow, KeyRow] {
    const db = new DatabaseSync(snapshot, { readonly: true });
    try { const connection = db.prepare('SELECT * FROM connections').get() as ConnectionRow | null; const key = db.prepare('SELECT * FROM s3_keys').get() as KeyRow | null; if (!connection || !key) throw new Error('Fixture rows missing'); return [connection, key]; }
    finally { db.close(); }
  }
  const prior = inspect();
  assert.deepEqual(await rotateEncryptionKey(snapshot, old, next), { connections: 1, gatewayKeys: 1, applied: false });
  assert.deepEqual(inspect(), prior);
  await assert.rejects(async () => await rotateEncryptionKey(snapshot, bad, next, { apply: true }), /Ciphertext/);
  assert.deepEqual(inspect(), prior);
  assert.deepEqual(await rotateEncryptionKey(snapshot, old, next, { apply: true }), { connections: 1, gatewayKeys: 1, applied: true });
  const [connection, key] = inspect();
  assert.equal(await decrypt(connection.access_key_cipher, next), 'fixture-access');
  assert.equal(await decrypt(connection.secret_key_cipher, next), 'fixture-storage-secret');
  assert.equal(await decrypt(key.secret_cipher, next), 'fixture-gateway-secret');
  await assert.rejects(async () => await decrypt(key.secret_cipher, old));
  console.log('Passed: offline encryption rotation dry run, rollback, and compatibility with the Worker cipher.');
} finally {
  await vite.close();
  await rm(directory, { recursive: true, force: true });
}
