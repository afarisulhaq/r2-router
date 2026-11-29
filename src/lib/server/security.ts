import { createDatabase } from './db';
import { sqliteSchema } from './db/schema/sqlite/index';
import { postgresSchema } from './db/schema/postgres/index';
import { eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function key(secret: string) {
  if (!secret || secret.length < 32) throw error(500, 'Secret server belum dikonfigurasi.');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), enc.encode(value));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}
export async function decrypt(value: string, secret: string) {
  const [iv, data] = value.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(secret), unb64(data)));
}
async function signature(message: string, secret: string) {
  if (!secret || secret.length < 32) throw error(500, 'Session secret belum dikonfigurasi.');
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(message))));
}
export async function sessionToken(secret: string, userId: string, version = 1) {
  const expires = String(Date.now() + 8 * 60 * 60 * 1000);
  const payload = `${expires}.${userId}.${version}`;
  return `${payload}.${await signature(payload, secret)}`;
}
export const USER_ROLES = ['admin', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const isUserRole = (value: unknown): value is UserRole => typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
// `admin` berarti hak istimewa (role admin). Semua principal berasal dari tabel users; tidak ada admin bawaan.
export interface Principal { id: string; name: string; email: string; role: UserRole; admin: boolean; mustChangePassword: boolean }
export async function principal(event: RequestEvent): Promise<Principal | null> {
  const token = event.cookies.get('r2_session');
  const parts = token?.split('.') ?? [];
  if (parts.length < 4) return null;
  const [expires] = parts, sig = parts[parts.length - 1];
  if (!expires || !sig || !Number.isSafeInteger(Number(expires)) || Number(expires) <= Date.now() || !event.platform?.env.SESSION_SECRET) return null;
  const expected = await signature(parts.slice(0, -1).join('.'), event.platform.env.SESSION_SECRET);
  if (sig.length !== expected.length) return null;
  let diff = 0; for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff) return null;
  const userId = parts.slice(1, -2).join('.');
  const sessionVersion = parts[parts.length - 2];
  if (!userId || !/^\d+$/.test(sessionVersion)) return null;
  const settings = env(event), { users } = settings.schema;
  const [user] = await settings.drizzle.select({
    id: users.id, name: users.name, email: users.email,
    sessionVersion: users.sessionVersion, mustChangePassword: users.mustChangePassword,
    disabled: users.disabled, role: users.role
  }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.disabled || String(user.sessionVersion) !== sessionVersion) return null;
  const role: UserRole = isUserRole(user.role) ? user.role : 'member';
  return { id: user.id, name: user.name, email: user.email, role, admin: role === 'admin', mustChangePassword: !!user.mustChangePassword };
}
export async function isAuthenticated(event: RequestEvent) { return !!await principal(event); }
export async function requireAuth(event: RequestEvent) {
  const user = await principal(event);
  if (!user) throw error(401, 'Silakan masuk.');
  return user;
}
export async function requireAdmin(event: RequestEvent) { const user = await requireAuth(event); if (!user.admin) throw error(403, 'Hanya admin yang dapat melakukan tindakan ini.'); return user; }
export async function hashPassword(password: string, salt?: string) {
  const actualSalt = salt || b64(crypto.getRandomValues(new Uint8Array(16)));
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(actualSalt), iterations: 100000, hash: 'SHA-256' }, material, 256);
  return { salt: actualSalt, hash: b64(new Uint8Array(derived)) };
}
export function sameSecret(a: string, b: string) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
export function setSession(event: RequestEvent, token: string) { event.cookies.set('r2_session', token, { path: '/', httpOnly: true, secure: event.url.protocol === 'https:', sameSite: 'strict', maxAge: 28800 }); }
export function env(event: RequestEvent) {
  const settings = event.platform?.env;
  if (!settings?.DATABASE_URL && !settings?.DB) throw error(503, 'Database belum dikonfigurasi.');
  const injected = settings as typeof settings & { drizzle?: any; schema?: any; dialect?: 'sqlite' | 'postgres' };
  return { ...settings, drizzle: injected.drizzle ?? createDatabase(settings) as any, schema: injected.schema ?? (settings.DATABASE_URL ? postgresSchema : sqliteSchema), dialect: injected.dialect ?? (settings.DATABASE_URL ? 'postgres' as const : 'sqlite' as const) };
}
