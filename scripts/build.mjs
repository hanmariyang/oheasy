// esbuild 로 main · preload · renderer 를 dist/ 에 묶는다. koffi(네이티브)는 묶지 않는다.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const dev = process.argv.includes('--dev');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });

const common = { bundle: true, sourcemap: dev ? 'inline' : false, minify: !dev, logLevel: 'warning', legalComments: 'none' };

await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'koffi'] }),
  build({ ...common, entryPoints: ['src/main/preload-overlay.ts'], outfile: 'dist/preload-overlay.js', platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload-settings.ts'], outfile: 'dist/preload-settings.js', platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer/overlay.ts'], outfile: 'dist/renderer/overlay.js', platform: 'browser', format: 'iife', target: 'chrome130' }),
  build({ ...common, entryPoints: ['src/renderer/settings.ts'], outfile: 'dist/renderer/settings.js', platform: 'browser', format: 'iife', target: 'chrome130' }),
]);

for (const f of ['overlay.html', 'overlay.css', 'settings.html', 'settings.css']) cpSync(`src/renderer/${f}`, `dist/renderer/${f}`);
cpSync('src/assets/icons', 'dist/icons', { recursive: true });
console.log('built → dist/');
