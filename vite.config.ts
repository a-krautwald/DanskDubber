import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

// Relative base: works at https://<user>.github.io/<repo>/ whatever the repo is called.
export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', assetsInlineLimit: 100_000 },
  worker: { format: 'es' },
});
