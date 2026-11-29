<script lang="ts">
  import Footer from '$lib/landing/Footer.svelte';
  import Hero from '$lib/landing/Hero.svelte';
  import Navbar from '$lib/landing/Navbar.svelte';
  import Pillars from '$lib/landing/Pillars.svelte';
  import SdkSection from '$lib/landing/SdkSection.svelte';

  let { data }: { data: { user: unknown } } = $props();
  const signedIn = $derived(!!data.user);
</script>

<svelte:head>
  <title>R2 Hub — Unified Multi-Account S3 Gateway</title>
</svelte:head>

<div class="min-h-screen flex flex-col relative">
  <Navbar {signedIn} />
  <main>
    <Hero {signedIn} />
    <Pillars />
    <SdkSection {signedIn} />
  </main>
  <Footer {signedIn} />
</div>
