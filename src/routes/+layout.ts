import '../app.css';

import type { LayoutLoad } from './$types';

// Teruskan data server (mis. user) ke semua halaman.
export const load: LayoutLoad = ({ data }) => data;
