<script lang="ts">
  export let open = false;
  export let title = '';
  export let subtitle = '';
  export let width = '560px';
  export let onClose: () => void = () => {};

  let dialog: HTMLDialogElement;

  $: if (open) {
    if (dialog && !dialog.open) dialog.showModal();
  } else if (dialog?.open) {
    dialog.close();
  }
</script>

<dialog bind:this={dialog} on:close={onClose} aria-label={title} style="--width: {width}">
  <div class="inner">
    <header>
      <h2>{title}</h2>
      {#if subtitle}<p>{subtitle}</p>{/if}
      <button class="close" on:click={onClose} aria-label="Tutup dialog">
        <span aria-hidden="true">×</span>
      </button>
    </header>
    <div class="body"><slot /></div>
    {#if $$slots.footer}
      <footer><slot name="footer" /></footer>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(var(--width), calc(100vw - 32px));
    max-height: calc(100dvh - 48px);
    padding: 0;
    border: 0;
    border-radius: var(--r-dialog);
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow-dialog);
    overflow: visible;
  }

  dialog::backdrop {
    background: var(--scrim);
  }

  .inner {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 48px);
  }

  header {
    position: relative;
    padding: 24px 26px 0;
  }

  h2 {
    padding-right: 40px;
    overflow-wrap: anywhere;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--ink);
  }

  header p {
    overflow-wrap: anywhere;
    margin-top: 6px;
    max-width: 52ch;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-3);
  }

  .close {
    position: absolute;
    top: 18px;
    right: 18px;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: var(--r-sm);
    background: var(--sunken);
    color: var(--ink-2);
    font-size: 17px;
    line-height: 1;
  }

  .close:hover {
    background: var(--sunken-hover);
    color: var(--ink);
  }

  .body {
    padding: 20px 26px;
    overflow-y: auto;
  }

  footer {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 10px;
    padding: 16px 26px 22px;
    border-top: 1px solid var(--line-soft);
  }

  footer :global(button) {
    min-height: 40px;
    padding: 0 18px;
    border-radius: var(--r-control);
    font-size: 13px;
    font-weight: 800;
  }
</style>
