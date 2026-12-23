import { build } from 'esbuild';
import fs from 'node:fs';
fs.mkdirSync('dist/main', { recursive: true }); fs.mkdirSync('dist/renderer', { recursive: true });
const common = { bundle: true, logLevel: 'warning', sourcemap: 'linked' };
await Promise.all([
  build({ ...common, entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts' }, outdir: 'dist/main', outExtension: { '.js': '.cjs' }, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }),
  build({ ...common, entryPoints: { app: 'src/renderer/main.tsx' }, outdir: 'dist/renderer', platform: 'browser', format: 'esm', target: 'chrome130', jsx: 'automatic', minify: process.env.DEV !== '1', define: { 'process.env.NODE_ENV': process.env.DEV === '1' ? '"development"' : '"production"' }, loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' } }),
]);
fs.copyFileSync('src/renderer/index.html', 'dist/renderer/index.html');
console.log('built');
