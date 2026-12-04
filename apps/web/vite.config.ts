import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  // index.html arma las URLs absolutas del preview (og:url, og:image) con %VITE_SITE_URL%. Sin ella
  // el build saldría con el preview roto, y eso no se nota hasta que alguien comparte el link.
  if (command === 'build' && mode === 'production') {
    const siteUrl = loadEnv(mode, '.', 'VITE_').VITE_SITE_URL ?? '';
    if (!/^https?:\/\/[^/]+.*[^/]$/.test(siteUrl)) {
      throw new Error(
        `VITE_SITE_URL ${siteUrl ? `inválida ("${siteUrl}")` : 'vacía'}: tiene que ser la URL pública de la web, con https:// y sin barra final (por ejemplo https://black-station.onrender.com). Ver docs/DEPLOY.md §6.`,
      );
    }
  }

  return {
    plugins: [react()],
  };
});
