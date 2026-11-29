import { desc } from 'drizzle-orm';

type Settings = { drizzle: any; schema: any };

export type AccountView = {
  id: string; name: string; email: string; role: 'admin' | 'member'; disabled: boolean;
  must_change_password: boolean; created_at: string; google_linked: boolean; has_password: boolean;
};

// Daftar akun untuk super admin. Hash kata sandi dan ID Google tidak ikut keluar; cukup penanda apakah sudah ada.
export async function loadAccounts(settings: Settings): Promise<AccountView[]> {
  const { drizzle: db, schema } = settings, { users } = schema;
  const rows = await db.select({
    id: users.id, name: users.name, email: users.email, role: users.role, disabled: users.disabled,
    must_change_password: users.mustChangePassword, created_at: users.createdAt, googleSub: users.googleSub, passwordHash: users.passwordHash
  }).from(users).orderBy(desc(users.createdAt), desc(users.id)) as any[];
  return rows.map(({ googleSub, passwordHash, ...account }) => ({
    ...account,
    role: account.role === 'admin' ? 'admin' : 'member',
    disabled: Boolean(account.disabled),
    must_change_password: Boolean(account.must_change_password),
    google_linked: !!googleSub,
    has_password: !!passwordHash
  }));
}
