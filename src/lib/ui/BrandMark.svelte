<script lang="ts">
  // Sama persis dengan static/favicon.svg: node pusat yang terhubung ke tiga node akun R2.
  // sm: header workbench · md: navbar landing · lg: halaman login
  let { size = 'md' }: { size?: 'sm' | 'md' | 'lg' } = $props();

  const box = { sm: 'w-6 h-6', md: 'w-7 h-7', lg: 'w-8 h-8' } as const;
  const dimension = { sm: 24, md: 28, lg: 32 } as const;
</script>

<svg
  width={dimension[size]}
  height={dimension[size]}
  class="{box[size]} shrink-0"
  viewBox="0 0 32 32"
  aria-hidden="true"
>
  <rect width="32" height="32" rx="7" fill="#09090b" />
  <rect
    x="0.75"
    y="0.75"
    width="30.5"
    height="30.5"
    rx="6.25"
    fill="#f97316"
    fill-opacity="0.12"
    stroke="#f97316"
    stroke-opacity="0.45"
    stroke-width="1.5"
  />
  <g stroke="#fb923c" stroke-width="2" stroke-linecap="round">
    <path d="M16 16 L16 6.5" />
    <path d="M16 16 L7.8 20.8" />
    <path d="M16 16 L24.2 20.8" />
  </g>
  <circle cx="16" cy="6.5" r="3" fill="#fdba74" />
  <circle cx="7.8" cy="20.8" r="3" fill="#fdba74" />
  <circle cx="24.2" cy="20.8" r="3" fill="#fdba74" />
  <circle cx="16" cy="16" r="4.5" fill="#f97316" />
  <circle cx="16" cy="16" r="1.6" fill="#09090b" />
</svg>
