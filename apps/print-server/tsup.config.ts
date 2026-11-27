import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: 'esm',
  target: 'node24',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Todo bundleado menos `serialport`, que es nativo (bindings por plataforma): el release solo
  // instala `serialport` (ver scripts/pack.mjs).
  noExternal: ['@blackstation/shared', 'node-thermal-printer', 'zod'],
  // node-thermal-printer (y iconv-lite) son CommonJS y usan `require`: en un bundle ESM no existe.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});
