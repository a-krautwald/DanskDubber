import { defineConfig, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

/** What the published page may do: run its own code, and talk to nobody else. */
const POLICY = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "connect-src 'self' data:",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "base-uri 'none'", "form-action 'none'",
].join('; ');
const policy: Plugin = { name: 'policy', apply: 'build', transformIndexHtml: () => [
  { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
  { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head' },
] };

// Relative base: works at https://<user>.github.io/<repo>/ whatever the repo is called.
export default defineConfig(({ mode }) => { const single = mode === 'single'; return {
  base: './',
  define: { __VERSION__: JSON.stringify(pkg.version) },
  plugins: single ? [] : [policy],
  // Fonts and textures are files of their own, except in the single-file version.
  build: { target: 'es2022', outDir: single ? 'dist-single' : 'dist', assetsInlineLimit: single ? 10_000_000 : 2048 },
  worker: { format: 'es' },
}; });
