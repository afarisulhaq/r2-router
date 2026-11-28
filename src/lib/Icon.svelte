<script lang="ts">
  export let name = 'bucket';
  export let size = 20;
  const paths: Record<string, string[]> = {
    bucket: ['M5 8h14l-1.2 10a2.3 2.3 0 0 1-2.3 2H8.5a2.3 2.3 0 0 1-2.3-2L5 8Z', 'M8 8V6a4 4 0 0 1 8 0v2', 'M9 12v3m6-3v3'],
    grid: ['M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'],
    plus: ['M12 5v14M5 12h14'],
    close: ['m6 6 12 12M18 6 6 18'],
    arrow: ['M5 12h14m-5-5 5 5-5 5'],
    back: ['M19 12H5m5-5-5 5 5 5'],
    chevron: ['m9 5 7 7-7 7'],
    refresh: ['M20 7v5h-5', 'M4 17v-5h5', 'M6 7a7 7 0 0 1 11.5-1L20 9M4 15l2.5 3A7 7 0 0 0 18 17'],
    upload: ['M12 16V3m-5 5 5-5 5 5', 'M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4'],
    download: ['M12 3v13m-5-5 5 5 5-5', 'M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3'],
    trash: ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5'],
    folder: ['M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z'],
    file: ['M6 3h8l4 4v14H6V3Z', 'M14 3v5h4M9 12h6m-6 4h4'],
    search: ['M20 20l-4.5-4.5', 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z'],
    bell: ['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4'],
    logout: ['M10 4H4v16h6M10 12h11m-4-4 4 4-4 4'],
    lock: ['M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0v4M12 14v3'],
    check: ['m5 12 4 4L19 6'],
    cloud: ['M7 18a5 5 0 1 1 .7-10A6 6 0 0 1 19 10a4 4 0 0 1-1 8H7Z'],
    user: ['M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2'],
    key: ['M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'm12 10 8 8m-3-3 3-3m-6 0 3-3'],
    share: ['M12 16V3m-4 4 4-4 4 4', 'M5 11v9h14v-9'],
    info: ['M12 11v6M12 7h.01', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z'],
    smile: ['M8 14s1.5 2 4 2 4-2 4-2M8 9h.01M16 9h.01', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z'],
    link: ['m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M13 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0']
  };
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#each paths[name] || paths.bucket as path}<path d={path} />{/each}
</svg>
