import { SQL } from 'bun';
import { Database } from 'bun:sqlite';
import { readFile, readdir, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const tables = [
  'connections', 'team_users', 'bucket_access', 'login_attempts', 'bucket_metrics',
  'upload_sessions', 'upload_parts', 'activity', 's3_keys', 'quota_state', 'quota_inventory',
  'quota_reservations', 'quota_daily', 'administrative_audit', 'notification_recipients',
  'notifications', 'bucket_policy_locks', 'webhook_outbox', 'storage_pools', 'storage_pool_members', 'storage_pool_keys', 'storage_pool_objects', 'storage_pool_scans', 'storage_pool_candidates'
];

export async function readNeonSchema() {
  const directory = new URL('../migrations/neon/', import.meta.url);
  const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  return (await Promise.all(files.map(name => readFile(new URL(name, directory), 'utf8')))).join('\n');
}

export async function migrateD1Snapshot(file, apply) {
  if (!(await stat(file)).isFile()) throw new Error('Gunakan salinan database SQLite D1.');
  const sqlite = new Database(file, { readonly: true, safeIntegers: true });
  try {
    sqlite.exec('BEGIN');
    const available = new Set(sqlite.query("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(table => table.name));
    const present = table => available.has(table) || !table.startsWith('storage_pool');
    const counts = Object.fromEntries(tables.map(table => [table, present(table) ? Number(sqlite.query(`SELECT COUNT(*) AS total FROM "${table}"`).get().total) : 0]));
    const scans = sqlite.query('SELECT COUNT(*) AS total FROM quota_state WHERE scan_id IS NOT NULL').get();
    const deliveries = sqlite.query('SELECT COUNT(*) AS total FROM webhook_outbox WHERE lease IS NOT NULL').get();
    if (counts.quota_reservations || counts.bucket_policy_locks || scans.total > 0n || deliveries.total > 0n) {
      throw new Error('Hentikan perubahan objek, rekonsiliasi kuota, perubahan aturan, dan pengiriman webhook sebelum mengambil snapshot final.');
    }
    if (apply) await apply(counts, table => present(table) ? sqlite.query(`SELECT * FROM "${table}"`).iterate() : []);
    return counts;
  } finally {
    if (sqlite.inTransaction) sqlite.exec('ROLLBACK');
    sqlite.close();
  }
}

export async function importD1IntoPostgres(transaction, counts, rows, schema) {
  const present = await transaction.unsafe("SELECT to_regclass('public.connections') AS existing");
  if (present[0]?.existing) throw new Error('Target sudah memiliki schema R2 Hub. Pilih database kosong untuk impor.');
  await transaction.unsafe(schema).simple();
  await transaction.unsafe('DELETE FROM notification_recipients');
  for (const table of tables) {
    for (const row of rows(table)) {
      const fields = Object.keys(row);
      if (fields.some(field => !/^[a-z_]+$/.test(field))) throw new Error('Nama kolom snapshot tidak valid.');
      const names = fields.map(field => `"${field}"`).join(', ');
      const parameters = fields.map((_field, index) => '$' + (index + 1)).join(', ');
      await transaction.unsafe(`INSERT INTO "${table}" (${names}) VALUES (${parameters})`, fields.map(field => row[field]));
    }
    const inserted = await transaction.unsafe(`SELECT COUNT(*) AS total FROM "${table}"`);
    if (Number(inserted[0].total) !== counts[table]) throw new Error(`Jumlah baris berbeda untuk ${table}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let client;
  try {
    const [, , file, mode, ...extra] = process.argv;
    if (!file || (mode && mode !== '--apply') || extra.length) throw new Error('Penggunaan: bun scripts/migrate-d1-to-neon.mjs snapshot.sqlite [--apply]');
    if (mode && !process.env.DATABASE_URL) throw new Error('Atur DATABASE_URL untuk database Neon yang kosong.');
    const schema = await readNeonSchema();
    const counts = await migrateD1Snapshot(file, mode ? async (counts, rows) => {
      client = new SQL(process.env.DATABASE_URL);
      await client.begin(transaction => importD1IntoPostgres(transaction, counts, rows, schema));
    } : undefined);
    process.stdout.write(JSON.stringify({ applied: Boolean(mode), counts }, null, 2) + '\n');
  } catch (cause) {
    const message = cause instanceof Error && !('code' in cause) ? cause.message : 'Impor gagal. Transaksi database dibatalkan.';
    process.stderr.write(message + '\n');
    process.exitCode = 1;
  } finally {
    await client?.close();
  }
}
