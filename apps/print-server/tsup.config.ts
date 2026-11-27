import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: 'esm',
  target: 'node24',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // `serialport` queda externo: es nativo (bindings por plataforma).
  noExternal: ['@blackstation/shared', 'node-thermal-printer'],
  // node-thermal-printer (y iconv-lite) son CommonJS y usan `require`: en un bundle ESM no existe.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});
