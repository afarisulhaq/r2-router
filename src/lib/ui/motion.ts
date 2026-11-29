// Svelte transition (JS) tidak otomatis menghormati prefers-reduced-motion; pakai helper ini untuk durasinya.
export const motionMs = (ms: number) =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
