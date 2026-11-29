import { toast } from './toast.svelte';

// Mengembalikan true bila berhasil, agar tombol bisa menampilkan status "tersalin".
export async function copyText(value: string, label = 'Nilai'): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    toast(`${label} disalin`);
    return true;
  } catch {
    toast('Gagal menyalin. Salin secara manual.');
    return false;
  }
}
