// Satu sumber untuk warna status/aksen. Class ditulis utuh agar Tailwind dapat memindainya.
export type Tone = 'orange' | 'amber' | 'emerald' | 'rose' | 'zinc';

export const textTone: Record<Tone, string> = {
  orange: 'text-orange-400',
  amber: 'text-amber-400',
  emerald: 'text-emerald-400',
  rose: 'text-rose-400',
  zinc: 'text-zinc-400'
};

export const fillTone: Record<Tone, string> = {
  orange: 'bg-orange-500',
  amber: 'bg-amber-400',
  emerald: 'bg-emerald-400',
  rose: 'bg-rose-400',
  zinc: 'bg-zinc-500'
};

export const edgeTone: Record<Tone, string> = {
  orange: 'border-orange-500',
  amber: 'border-amber-400',
  emerald: 'border-emerald-400',
  rose: 'border-rose-400',
  zinc: 'border-zinc-600'
};

// Identitas node pada daftar pool (urutan sama seperti index.html).
export const nodeTones: Tone[] = ['orange', 'amber', 'emerald'];
export const nodeTone = (index: number): Tone => nodeTones[Math.max(0, index) % nodeTones.length];
