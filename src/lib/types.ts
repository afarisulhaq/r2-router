export type Connection = {
  id: string;
  name: string;
  account_id: string;
  bucket: string;
  jurisdiction: string;
  created_at?: string;
  max_file_bytes?: number;
  capacity_warning_bytes?: number;
  permission?: string;
};

export type User = { id: string; name: string; email: string; admin: boolean; mustChangePassword: boolean };

export type ObjectItem = { key: string; size: string; modified: string };

export type PendingUpload = { id: string; object_key: string; size_bytes: number; created_at: string; source?: string };

export type Metrics = {
  object_count: number;
  storage_bytes: number;
  scanning: number;
  scan_count: number;
  scan_bytes: number;
  updated_at: string | null;
};

export type ActivityEntry = { action: string; object_key: string; created_at: string };

export type S3Key = { access_key_id: string; name: string; permission: string; created_at?: string; revoked: number };

export type BucketTab = 'files' | 'overview' | 's3' | 'settings';

export type Notice = { tone: 'info' | 'danger'; text: string };

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value)} ${units[unit]}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(value: string | null | undefined): string {
  if (!value) return 'belum pernah';
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff) || diff < 0) return formatDate(value);
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  return formatDate(value);
}

export function fileExtension(key: string): string {
  const name = key.split('/').filter(Boolean).pop() || key;
  const parts = name.split('.');
  if (parts.length < 2) return 'FILE';
  return (parts.pop() || 'FILE').slice(0, 4).toUpperCase();
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '—';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export const toneOrder = ['rose', 'sage', 'mint', 'amber'] as const;
export function tone(index: number) {
  return toneOrder[Math.max(0, index) % toneOrder.length];
}

export function permissionLabel(connection: Connection | null | undefined): string {
  if (!connection) return '—';
  return connection.permission === 'write' ? 'Baca & tulis' : 'Hanya baca';
}

export function jurisdictionLabel(connection: Connection | null | undefined): string {
  const value = connection?.jurisdiction || '';
  if (!value) return 'Jurisdiksi default';
  if (value === 'eu') return 'Jurisdiksi EU';
  if (value === 'fedramp') return 'Jurisdiksi FedRAMP';
  return `Jurisdiksi ${value.toUpperCase()}`;
}

export async function api(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) {
    let text = `Permintaan gagal (${response.status})`;
    try {
      const data = (await response.json()) as { message?: string };
      text = data.message || text;
    } catch {
      /* respons tanpa JSON */
    }
    throw new Error(text);
  }
  return response;
}
