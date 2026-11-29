import type { IconName } from './Icon.svelte';

// adminOnly = super admin (akun); ownerOnly = owner dari team yang sedang aktif.
export type NavItem = { href: string; label: string; icon: IconName; adminOnly?: boolean; ownerOnly?: boolean };
export type NavGroup = { label: string; items: NavItem[] };

// Hanya rute yang sudah ada. Tambahkan item baru bersamaan dengan halamannya.
export const nav: NavGroup[] = [
  {
    label: 'Storage Pool',
    items: [
      { href: '/overview', label: 'Gateway Overview', icon: 'grid' },
      { href: '/buckets', label: 'Virtual Buckets', icon: 'box' },
      { href: '/pools', label: 'R2 Account Pool', icon: 'folder', ownerOnly: true }
    ]
  },
  {
    label: 'Team',
    items: [
      { href: '/team', label: 'Member', icon: 'users' },
      { href: '/keys', label: 'API Key', icon: 'key' },
      { href: '/docs', label: 'Docs', icon: 'terminal' }
    ]
  },
  {
    label: 'Admin',
    items: [{ href: '/users', label: 'Pengguna', icon: 'users', adminOnly: true }]
  }
];
