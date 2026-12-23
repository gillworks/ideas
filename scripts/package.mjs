// Builds release/Ideas.app from dist/ (run `npm run build` first; `npm run package` does both).
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// Everything the app needs is bundled in dist/, so only that and a small manifest are packed. Built in a temporary folder so file-syncing tools can't touch the bundle.
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-pack-')), src = path.join(work, 'src'); fs.mkdirSync(src);
fs.cpSync(path.join(root, 'dist'), path.join(src, 'dist'), { recursive: true }); fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'ideas', productName: 'Ideas', version: pkg.version, main: 'dist/main/main.cjs' }));
const [out] = await packager({ dir: src, out: path.join(work, 'out'), name: 'Ideas', appBundleId: 'app.ideas.desktop', appCategoryType: 'public.app-category.productivity', platform: 'darwin', arch: process.arch, electronVersion: JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version, icon: path.join(root, 'assets/icon.icns'), asar: true, quiet: true, protocols: [{ name: 'Ideas', schemes: ['ideas'] }], extendInfo: { NSRequiresAquaSystemAppearance: false } });
const app = path.join(out, 'Ideas.app'); execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' }); execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
const dest = path.join(root, 'release', 'Ideas.app'); fs.rmSync(dest, { recursive: true, force: true }); fs.mkdirSync(path.dirname(dest), { recursive: true }); execFileSync('ditto', [app, dest]); fs.rmSync(work, { recursive: true, force: true }); console.log(dest);
