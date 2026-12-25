// Packs the built site into one HTML file that opens with a double-click.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const files = readdirSync('dist-single/assets');
const get = (re) => { const f = files.find((x) => re.test(x)); if (!f) throw new Error(`No file matches ${re}`); return readFileSync(`dist-single/assets/${f}`, 'utf8'); };
const safe = (s) => s.replaceAll('</script', '<\\/script');
let html = readFileSync('dist-single/index.html', 'utf8');
html = html.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${get(/^index.*\.css$/)}</style>`);
html = html.replace('</body>', () => `<script>globalThis.__DESK_WORKLET__=${safe(JSON.stringify(get(/^worklet.*\.js$/)))};globalThis.__DESK_EXPORT__=${safe(JSON.stringify(get(/^export.*\.js$/)))}</script><script type="module">${safe(get(/^index.*\.js$/))}</script></body>`);
mkdirSync('release', { recursive: true });
writeFileSync(`release/DanskDubber-${version}.html`, html);
