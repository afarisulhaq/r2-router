import type { ViteDevServer } from 'vite';
import type { RequestEvent } from '@sveltejs/kit';
import { eq, isNull } from 'drizzle-orm';

export async function loadModule<T>(vite: ViteDevServer, path: string): Promise<T> {
  return await vite.ssrLoadModule(path) as T;
}

export type TestRequestEvent = {
  url: URL;
  request: Request;
  params: Record<string, string>;
  platform: { env: Record<string, unknown> };
  cookies: { get(name: string): string | undefined };
  [key: string]: unknown;
};

export function requestEvent(value: object): TestRequestEvent {
  return value as unknown as TestRequestEvent;
}

export function svelteRequestEvent(value: TestRequestEvent): RequestEvent<Record<string, string>, string | null> {
  return value as unknown as RequestEvent<Record<string, string>, string | null>;
}

export async function responseJson<T>(response: Response): Promise<T> {
  return await response.json() as T;
}

export interface HttpErrorLike extends Error { status: number; body: { message: string } }

export function isHttpError(cause: unknown): cause is HttpErrorLike {
  return typeof cause === 'object' && cause !== null && 'status' in cause && typeof cause.status === 'number' && 'body' in cause && typeof cause.body === 'object' && cause.body !== null && 'message' in cause.body && typeof cause.body.message === 'string';
}

export function errorStatus(cause: unknown): number | undefined {
  if (typeof cause !== 'object' || cause === null || !('status' in cause)) return undefined;
  const status = cause.status;
  return typeof status === 'number' ? status : undefined;
}


export function setFetchMock(handler: (request: Request) => Promise<Response>): void {
  const current = globalThis.fetch;
  const replacement = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => handler(input instanceof Request ? input : new Request(input, init)),
    { preconnect: current.preconnect }
  );
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: replacement });
}

export function setFetchRaw(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): void {
  const current = globalThis.fetch;
  const replacement = Object.assign(handler, { preconnect: current.preconnect });
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: replacement });
}

export function mockFetch(handler: (request: Request) => Promise<Response>): void {
  const current = globalThis.fetch;
  const replacement = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => handler(input instanceof Request ? input : new Request(input, init)),
    { preconnect: current.preconnect }
  );
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: replacement });
}

export type TestRouteModule = {
  GET: (event: TestRequestEvent) => Promise<Response>;
  POST: (event: TestRequestEvent) => Promise<Response>;
  PUT: (event: TestRequestEvent) => Promise<Response>;
  PATCH: (event: TestRequestEvent) => Promise<Response>;
  DELETE: (event: TestRequestEvent) => Promise<Response>;
};

export async function loadRoute(vite: ViteDevServer, path: string): Promise<TestRouteModule> {
  return await vite.ssrLoadModule(path) as TestRouteModule;
}

export type TestPageModule<T = unknown> = {
  load: (event: TestRequestEvent) => Promise<T>;
  actions?: Record<string, (event: TestRequestEvent) => Promise<unknown>>;
};

export async function loadPage<T = unknown>(vite: ViteDevServer, path: string): Promise<TestPageModule<T>> {
  return await vite.ssrLoadModule(path) as TestPageModule<T>;
}

export function mockFetchRaw(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): void {
  const replacement = Object.assign(handler, { preconnect: globalThis.fetch.preconnect });
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: replacement });
}

// Admin untuk test: pengguna ber-role admin di tabel users. Id "admin" sengaja sama dengan identitas lama
// sehingga baris warisan (aktor audit, pemilik key, penerima notifikasi bertanda "admin") tetap cocok.
export async function ensureTestAdmin(database: { drizzle: any; schema: any; dialect: string }): Promise<string> {
  const pg = database.dialect === 'postgres';
  await database.drizzle.insert(database.schema.users).values({
    id: 'admin', name: 'Test Admin', email: 'test-admin@example.test', passwordHash: '', passwordSalt: '', role: 'admin',
    disabled: pg ? 0 : false, sessionVersion: 1, mustChangePassword: pg ? 0 : false, createdAt: new Date().toISOString()
  }).onConflictDoNothing();
  // Seperti akun sungguhan, admin test punya tim pribadi (tempat bucket test-nya dimiliki).
  await ensurePersonalTeam(database.drizzle, database.schema, pg, 'admin');
  return 'admin';
}

// Tim pribadi pengguna (dibuat bila belum ada). Pemilik bucket di test = owner tim ini.
export async function ensurePersonalTeam(drizzle: any, schema: any, pg: boolean, userId: string): Promise<string> {
  const teamId = 'team-' + userId, now = new Date().toISOString();
  const [user] = await drizzle.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  await drizzle.insert(schema.teams).values({ id: teamId, name: (user?.name ?? userId) + "'s team", personal: pg ? 1 : true, createdAt: now }).onConflictDoNothing();
  await drizzle.insert(schema.teamMembers).values({ teamId, userId, role: 'owner', createdAt: now }).onConflictDoNothing();
  return teamId;
}

// Bucket yang dimasukkan langsung ke DB belum punya tim. Panggil ini setelah insert supaya `userId` (default: admin test)
// menjadi owner tim pemilik semua bucket tanpa tim. Akses bucket hanya berasal dari tim pemilik, bukan dari role admin.
export async function ownBuckets(database: { drizzle: any; schema: any; dialect: string }, userId = 'admin'): Promise<string> {
  const pg = database.dialect === 'postgres';
  if (userId === 'admin') await ensureTestAdmin(database);
  const teamId = await ensurePersonalTeam(database.drizzle, database.schema, pg, userId);
  await database.drizzle.update(database.schema.connections).set({ teamId }).where(isNull(database.schema.connections.teamId));
  return teamId;
}

// Beri pengguna akses bucket sebagai member tim pemilik bucket dengan izin per bucket. Bucket tanpa tim lebih dulu
// dimiliki tim pribadi admin test.
export async function grantBucket(drizzle: any, schema: any, pg: boolean, userId: string, connectionId: string, permission: 'read' | 'write', ownerId = 'admin'): Promise<void> {
  const database = { drizzle, schema, dialect: pg ? 'postgres' : 'sqlite' };
  await ownBuckets(database, ownerId);
  const [connection] = await drizzle.select({ teamId: schema.connections.teamId }).from(schema.connections).where(eq(schema.connections.id, connectionId)).limit(1);
  const teamId = connection.teamId as string;
  await drizzle.insert(schema.teamMembers).values({ teamId, userId, role: 'member', createdAt: new Date().toISOString() }).onConflictDoNothing();
  await drizzle.insert(schema.teamMemberAccess).values({ teamId, userId, connectionId, permission }).onConflictDoNothing();
}
