<script lang="ts">
  import { page } from '$app/state';

  const endpoint = $derived(`${page.url.origin}/s3`);

  let { signedIn }: { signedIn: boolean } = $props();

  // k = kata kunci, s = string, c = komentar, tanpa kelas = teks biasa
  type Token = [text: string, kind?: 'k' | 's' | 'c'];
  const lines: Token[][] = $derived([
    [['import', 'k'], [' { S3Client, PutObjectCommand } '], ['from', 'k'], [' '], ['"@aws-sdk/client-s3"', 's'], [';']],
    [['// 1 endpoint & 1 API key untuk seluruh pool akun Cloudflare R2', 'c']],
    [['export const', 'k'], [' s3 = '], ['new', 'k'], [' S3Client({']],
    [['  region: '], ['"auto"', 's'], [',']],
    [['  endpoint: '], [`"${endpoint}"`, 's'], [',']],
    [['  credentials: {']],
    [['    accessKeyId: process.env.R2HUB_ACCESS_KEY!,']],
    [['    secretAccessKey: process.env.R2HUB_SECRET_KEY!,']],
    [['  },']],
    [['});']]
  ]);
  const tone = { k: 'text-orange-400', s: 'text-emerald-400', c: 'text-zinc-500' } as const;

  let copied = $state(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(endpoint);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      /* clipboard tidak tersedia */
    }
  }
</script>

<section id="sdk" class="py-16 px-5 sm:px-8 border-b border-zinc-800/70">
  <div class="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
    <div class="lg:col-span-5 space-y-3">
      <div class="text-[11px] font-mono text-zinc-500 uppercase tracking-wider">Drop-in S3 Compatible</div>
      <h2 class="text-xl font-semibold tracking-tight text-zinc-100">
        Gunakan AWS SDK tanpa ubah logika kode.
      </h2>
      <p class="text-xs text-zinc-400 leading-relaxed">
        Kompatibel penuh dengan Signature Version 4. Ubah
        <code class="font-mono text-zinc-200">endpoint</code> ke domain gateway Anda dan seluruh pool
        akun R2 langsung siap digunakan.
      </p>
      <div class="pt-2">
        <a
          href={signedIn ? '/overview' : '/login'}
          class="inline-block px-3.5 py-2 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition"
        >
          {signedIn ? 'Buka Live Workbench →' : 'Login →'}
        </a>
      </div>
    </div>

    <div class="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden">
      <div class="px-4 py-2 border-b border-zinc-800/80 bg-zinc-900/40 flex items-center justify-between">
        <span class="text-[11px] font-mono text-zinc-400">storage.ts</span>
        <button type="button" onclick={copy} class="text-[11px] font-mono text-orange-400 hover:underline">
          {copied ? 'Copied' : 'Copy Endpoint'}
        </button>
      </div>
      <pre class="p-4 font-mono text-xs text-zinc-300 overflow-x-auto leading-relaxed"><code
          >{#each lines as line, i (i)}{#each line as [text, kind]}{#if kind}<span class={tone[kind]}>{text}</span
              >{:else}{text}{/if}{/each}{'\n'}{/each}</code
        ></pre>
    </div>
  </div>
</section>
