import { error, isHttpError } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { audit } from './audit';
import { encrypt } from './security';
import { inventoryStep } from './pool-inventory';

type Settings = { drizzle: any; schema: any; dialect: string; ENCRYPTION_KEY: string };
export const ROUTING_METHODS = ['priority', 'round-robin', 'free-space'] as const;
export type RoutingMethod = (typeof ROUTING_METHODS)[number];
export const isRoutingMethod = (value: unknown): value is RoutingMethod =>
  typeof value === 'string' && (ROUTING_METHODS as readonly string[]).includes(value);

const flag = (settings: Settings, value: boolean) => (settings.dialect === 'postgres' ? (value ? 1 : 0) : value);

// Pool siap dipakai bila setiap anggota punya pemindaian inventaris yang selesai.
export async function poolInventoryState(settings: Settings, poolId: string) {
  const { drizzle: db, schema } = settings;
  const { storagePoolMembers: members, storagePoolScans: scans } = schema;
  const memberRows = (await db.select({ id: members.connectionId }).from(members).where(eq(members.poolId, poolId))) as { id: string }[];
  const scanRows = (await db.select({ id: scans.connectionId, done: scans.done }).from(scans).where(eq(scans.poolId, poolId))) as { id: string; done: number | boolean }[];
  const doneIds = new Set(scanRows.filter(row => Boolean(row.done)).map(row => row.id));
  const pending = scanRows.filter(row => !row.done).length;
  const unscanned = memberRows.filter(row => !doneIds.has(row.id)).length;
  return { members: memberRows.length, pending, ready: memberRows.length > 0 && pending === 0 && unscanned === 0 };
}
export const inventoryStatus = (state: { members: number; ready: boolean; pending: number }) => ({ members: state.members, ready: state.ready, scanning: state.pending > 0 });

// Menjalankan pemindaian inventaris secukupnya; sisanya diselesaikan lewat aksi "Pindai" dari halaman API Key.
export async function advanceInventory(settings: Settings, poolId: string, steps = 12) {
  let state = await poolInventoryState(settings, poolId);
  if (state.ready) return state;
  try {
    let action: 'start' | 'continue' = state.pending > 0 ? 'continue' : 'start';
    for (let i = 0; i < steps; i++) {
      const result = await inventoryStep(settings, poolId, action);
      action = 'continue';
      if (result.done) break;
    }
  } catch (cause) {
    if (!isHttpError(cause) || cause.status !== 409) throw cause;
  }
  return poolInventoryState(settings, poolId);
}

export type PoolKeyRow = { access_key_id: string; owner_id: string | null; name: string; permission: 'read' | 'write'; created_at: string };

// ownerId diisi untuk member (hanya key miliknya); kosong untuk owner (semua key bucket).
export async function listPoolKeys(settings: Settings, poolId: string, ownerId?: string): Promise<PoolKeyRow[]> {
  const { drizzle: db, schema } = settings;
  const keys = schema.storagePoolKeys;
  const filters = [eq(keys.poolId, poolId), eq(keys.revoked, flag(settings, false))];
  if (ownerId) filters.push(eq(keys.ownerId, ownerId));
  return (await db.select({
    access_key_id: keys.accessKeyId, owner_id: keys.ownerId, name: keys.name, permission: keys.permission, created_at: keys.createdAt
  }).from(keys).where(and(...filters)).orderBy(desc(keys.createdAt))) as PoolKeyRow[];
}

export async function createPoolKey(settings: Settings, actorId: string, poolId: string, name: string, permission: 'read' | 'write') {
  const { drizzle: db, schema } = settings;
  const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  const accessKeyId = 'R2P' + hex(12), secretAccessKey = hex(32);
  await db.batch([
    db.insert(schema.storagePoolKeys).values({
      accessKeyId, poolId, permission, ownerId: actorId, name,
      secretCipher: await encrypt(secretAccessKey, settings.ENCRYPTION_KEY), createdAt: new Date().toISOString()
    }),
    audit(db, schema, actorId, 'key.created', accessKeyId, { pool: poolId, permission })
  ]);
  return { accessKeyId, secretAccessKey };
}

export async function revokePoolKey(settings: Settings, actorId: string, poolId: string, accessKeyId: string, ownerOnly?: string) {
  const { drizzle: db, schema } = settings;
  const keys = schema.storagePoolKeys;
  const filters = [eq(keys.accessKeyId, accessKeyId), eq(keys.poolId, poolId), eq(keys.revoked, flag(settings, false))];
  if (ownerOnly) filters.push(eq(keys.ownerId, ownerOnly));
  const where = and(...filters);
  const [found] = await db.select({ id: keys.accessKeyId }).from(keys).where(where).limit(1);
  if (!found) throw error(404, 'Key tidak ditemukan.');
  await db.batch([
    db.update(keys).set({ revoked: flag(settings, true) }).where(where),
    audit(db, schema, actorId, 'key.revoked', accessKeyId, { pool: poolId })
  ]);
}
