<script lang="ts">
  import { goto } from '$app/navigation';
  import { BrandMark, Icon } from '$lib/ui';

  let { data }: { data: { googleEnabled: boolean; googleError: string } } = $props();

  let email = $state('');
  let password = $state('');
  let showPassword = $state(false);
  let pending = $state(false);
  // svelte-ignore state_referenced_locally
  let error = $state(data.googleError);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (pending) return;
    pending = true;
    error = '';
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        error = body?.message || 'Gagal masuk. Coba lagi.';
        return;
      }
      await goto('/overview', { invalidateAll: true });
    } catch {
      error = 'Tidak dapat menghubungi server. Periksa koneksi Anda.';
    } finally {
      pending = false;
    }
  }

  const input =
    'w-full bg-zinc-900/70 border border-zinc-800 focus:border-orange-500/60 rounded-md px-3 py-2 text-xs font-mono text-zinc-100 outline-none transition';
  const ssoBtn =
    'flex items-center justify-center gap-2 py-2 px-3 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition';
</script>

<svelte:head><title>Login · R2 Hub</title></svelte:head>

<div class="min-h-screen flex flex-col justify-between p-5 sm:p-8 bg-canvas">
  <!-- Top Return Link -->
  <div class="max-w-5xl w-full mx-auto flex items-center justify-between">
    <a
      href="/"
      class="inline-flex items-center gap-2 text-xs font-mono text-zinc-400 hover:text-zinc-100 transition"
    >
      <Icon name="arrow-left" class="w-3.5 h-3.5" />
      <span>Back to R2 Hub</span>
    </a>
    <span class="text-[11px] font-mono text-zinc-600">GATEWAY AUTH • TLS 1.3</span>
  </div>

  <!-- Centered Minimal Login Box -->
  <div class="w-full max-w-sm mx-auto my-auto py-10">
    <div class="space-y-6">
      <div class="space-y-2">
        <BrandMark size="lg" />
        <h1 class="text-lg font-semibold tracking-tight text-zinc-100">Login to R2 Hub</h1>
        <p class="text-xs text-zinc-400">
          Akses konsol manajemen pool akun R2 dan kredensial 1-API S3.
        </p>
      </div>

      <!-- Google OAuth: hanya untuk email yang sudah terdaftar -->
      {#if data.googleEnabled}
      <a href="/api/auth/google" data-sveltekit-reload class="w-full {ssoBtn}">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        <span>Continue with Google</span>
      </a>

      <div class="relative flex items-center py-0.5">
        <div class="flex-grow border-t border-zinc-800/80"></div>
        <span class="shrink mx-3 text-[10px] font-mono uppercase text-zinc-600">or operator email</span>
        <div class="flex-grow border-t border-zinc-800/80"></div>
      </div>
      {/if}

      <!-- Email / Password Form -->
      <form onsubmit={submit} class="space-y-3.5">
        <div>
          <label for="email" class="block text-[11px] font-mono text-zinc-400 mb-1.5">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="text"
            required
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            placeholder="nama@email.com"
            bind:value={email}
            class={input}
          />
        </div>

        <div>
          <label for="password" class="block text-[11px] font-mono text-zinc-400 mb-1.5">Password</label>
          <div class="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              autocomplete="current-password"
              placeholder="Masukkan password"
              bind:value={password}
              class="{input} pr-9"
            />
            <button
              type="button"
              onclick={() => (showPassword = !showPassword)}
              aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              aria-pressed={showPassword}
              title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              class="absolute inset-y-0 right-0 px-2.5 flex items-center text-zinc-500 hover:text-zinc-200 transition"
            >
              <Icon name={showPassword ? 'eye-off' : 'eye'} class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {#if error}
          <p
            role="alert"
            class="rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
          >
            {error}
          </p>
        {/if}

        <button
          type="submit"
          disabled={pending}
          class="w-full py-2 px-4 rounded-md bg-orange-500 hover:bg-orange-400 text-zinc-950 font-semibold text-xs transition disabled:opacity-60 disabled:pointer-events-none"
        >
          {pending ? 'Memeriksa…' : 'Login'}
        </button>
      </form>
    </div>
  </div>

  <div class="max-w-5xl w-full mx-auto text-center text-[11px] font-mono text-zinc-600">
    R2 Hub Gateway • End-to-End Encrypted Credential Vault
  </div>
</div>
