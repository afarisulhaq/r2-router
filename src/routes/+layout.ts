import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '../app.css';

import type { LayoutLoad } from './$types';

// Teruskan data server (mis. user) agar halaman tanpa load sendiri, seperti /team, tidak menampilkan layar masuk sekilas.
export const load: LayoutLoad = ({ data }) => data;
