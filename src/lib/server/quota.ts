import { error } from '@sveltejs/kit';
import { dispatchNotification } from './notifications';

export type QuotaConnection = {
  id: string;
  quota_bytes?: number;
  quota_objects?: number;
  quota_daily_writes?: number;
};

export function rethrowQuotaAlias(cause: unknown): never {
  if (cause instanceof Error && cause.message.includes('R2_QUOTA_ALIAS')) {
    throw error(409, 'Kuota memerlukan satu koneksi untuk bucket fisik ini. Periksa koneksi yang mengarah ke bucket yang sama.');
  }
  throw cause;
}

export function quotaEnabled(connection: QuotaConnection) {
  return Boolean(connection.quota_bytes || connection.quota_objects || connection.quota_daily_writes);
}

async function reserve(db: D1Database, connectionId: string, key: string, bytes: number | null) {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const day = createdAt.slice(0, 10);

  // SQLite serializes this statement with other reservations and commits.
  const reserved = await db.prepare(`
    INSERT OR IGNORE INTO quota_reservations (id, connection_id, object_key, bytes, objects, created_at)
    SELECT ?, c.id, ?, ?, ?, ?
    FROM connections c LEFT JOIN quota_state q ON q.connection_id = c.id
    WHERE c.id = ?
      AND q.scan_id IS NULL
      AND (
        (c.quota_bytes = 0 AND c.quota_objects = 0 AND c.quota_daily_writes = 0)
        OR (
          q.generation IS NOT NULL AND q.dirty = 0
          AND (? = 0 OR c.quota_bytes = 0 OR q.bytes + ? + (
            SELECT COALESCE(SUM(bytes), 0) FROM quota_reservations WHERE connection_id = c.id
          ) <= c.quota_bytes)
          AND (? = 0 OR c.quota_objects = 0 OR q.objects + 1 + (
            SELECT COALESCE(SUM(objects), 0) FROM quota_reservations WHERE connection_id = c.id
          ) <= c.quota_objects)
          AND (c.quota_daily_writes = 0 OR ? = 0 OR (
            SELECT COALESCE(MAX(writes), 0) FROM quota_daily WHERE connection_id = c.id AND day = ?
          ) + (
            SELECT COUNT(*) FROM quota_reservations WHERE connection_id = c.id AND objects = 1 AND substr(created_at, 1, 10) = ?
          ) < c.quota_daily_writes)
        )
      )
  `).bind(id, key, bytes ?? 0, bytes === null ? 0 : 1, createdAt, connectionId,
    bytes === null ? 0 : 1, bytes ?? 0, bytes === null ? 0 : 1, bytes === null ? 0 : 1, day, day).run();

  if (reserved.meta.changes) return { id, day };
  const state = await db.prepare(`
    SELECT c.id, q.generation, q.scan_id, q.dirty,
      EXISTS (SELECT 1 FROM quota_reservations r WHERE r.connection_id = c.id AND r.object_key = ?) AS reserved
    FROM connections c LEFT JOIN quota_state q ON q.connection_id = c.id WHERE c.id = ?
  `).bind(key, connectionId).first<{ id: string; generation: string | null; scan_id: string | null; dirty: number; reserved: number }>();
  if (!state) throw error(404, 'Koneksi tidak ditemukan.');
  if (state.reserved) throw error(409, 'Objek sedang diubah. Coba lagi setelah operasi selesai.');
  if (state.scan_id || !state.generation || state.dirty) {
    throw error(409, 'Kuota bucket perlu direkonsiliasi. Minta admin membuka Pengaturan bucket.');
  }
  throw error(429, 'Kuota penyimpanan, objek, atau unggahan harian bucket sudah tercapai.');
}

async function commit(db: D1Database, connectionId: string, key: string, bytes: number | null, reservation: { id: string; day: string }) {
  const changes = bytes === null
    ? [
        db.prepare(`UPDATE quota_state SET bytes = bytes - COALESCE((
          SELECT bytes FROM quota_inventory i WHERE i.connection_id = quota_state.connection_id AND i.generation = quota_state.generation AND i.object_key = ?
        ), 0), objects = objects - EXISTS (
          SELECT 1 FROM quota_inventory i WHERE i.connection_id = quota_state.connection_id AND i.generation = quota_state.generation AND i.object_key = ?
        ) WHERE connection_id = ? AND generation IS NOT NULL`).bind(key, key, connectionId),
        db.prepare(`DELETE FROM quota_inventory WHERE connection_id = ? AND object_key = ? AND generation = (
          SELECT generation FROM quota_state WHERE connection_id = ?
        )`).bind(connectionId, key, connectionId)
      ]
    : [
        db.prepare(`UPDATE quota_state SET bytes = bytes + ? - COALESCE((
          SELECT bytes FROM quota_inventory i WHERE i.connection_id = quota_state.connection_id AND i.generation = quota_state.generation AND i.object_key = ?
        ), 0), objects = objects + (NOT EXISTS (
          SELECT 1 FROM quota_inventory i WHERE i.connection_id = quota_state.connection_id AND i.generation = quota_state.generation AND i.object_key = ?
        )) WHERE connection_id = ? AND generation IS NOT NULL`).bind(bytes, key, key, connectionId),
        db.prepare(`INSERT INTO quota_inventory (connection_id, generation, object_key, bytes)
          SELECT connection_id, generation, ?, ? FROM quota_state WHERE connection_id = ? AND generation IS NOT NULL
          ON CONFLICT (connection_id, generation, object_key) DO UPDATE SET bytes = excluded.bytes`).bind(key, bytes, connectionId),
        db.prepare(`INSERT INTO quota_daily (connection_id, day, writes)
          SELECT connection_id, ?, 1 FROM quota_state WHERE connection_id = ? AND generation IS NOT NULL
          ON CONFLICT (connection_id, day) DO UPDATE SET writes = quota_daily.writes + 1`).bind(reservation.day, connectionId)
      ];
  await db.batch([...changes, db.prepare('DELETE FROM quota_reservations WHERE id = ?').bind(reservation.id)]);
}

export async function withQuotaMutation<T>(
  db: D1Database, connectionId: string, key: string, bytes: number | null,
  perform: () => Promise<{ value: T; stored: boolean; uncertain?: boolean }>
): Promise<T> {
  const reservation = await reserve(db, connectionId, key, bytes);
  const release = db.prepare('DELETE FROM quota_reservations WHERE id = ?').bind(reservation.id);
  const invalidate = () => db.batch([
    db.prepare('UPDATE quota_state SET dirty = 1 WHERE connection_id = ?').bind(connectionId),
    release
  ]);
  try {
    const { value, stored, uncertain } = await perform();
    if (stored) await commit(db, connectionId, key, bytes, reservation);
    else if (uncertain) {
      await invalidate();
      await dispatchNotification(db, connectionId, 'failure').catch(() => {});
    }
    else await release.run();
    return value;
  } catch (cause) {
    await invalidate();
    await dispatchNotification(db, connectionId, 'failure').catch(() => {});
    throw cause;
  }
}
