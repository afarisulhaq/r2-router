// Toast global sederhana: satu pesan aktif, hilang otomatis.
let message = $state('');
let visible = $state(false);
// Naik setiap toast baru; Toaster memakainya untuk kembali ke lapisan paling atas.
let sequence = $state(0);
let timer: ReturnType<typeof setTimeout> | undefined;

export const toastState = {
  get message() {
    return message;
  },
  get visible() {
    return visible;
  },
  get sequence() {
    return sequence;
  }
};

export function toast(text: string, duration = 2200) {
  message = text;
  sequence += 1;
  visible = true;
  clearTimeout(timer);
  timer = setTimeout(() => (visible = false), duration);
}
