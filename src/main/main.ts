import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { Store } from './db.ts';

app.setName('Ideas');
if (process.env.IDEAS_DATA_DIR) app.setPath('userData', process.env.IDEAS_DATA_DIR);
const DATA = app.getPath('userData');
const FILES = path.join(DATA, 'files');
const ROOT = path.join(__dirname, '..', 'renderer');

protocol.registerSchemesAsPrivileged([{ scheme: 'ideas', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

let store: Store; let win: BrowserWindow | null = null;
const MIME: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', pdf: 'application/pdf', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf' };

function serve(req: Request): Response {
  const u = new URL(req.url);
  const base = u.host === 'app' ? ROOT : u.host === 'file' ? FILES : null;
  if (!base) return new Response('not found', { status: 404 });
  const file = path.normalize(path.join(base, decodeURIComponent(u.pathname)));
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('not found', { status: 404 });
  const size = fs.statSync(file).size;
  const headers: Record<string, string> = { 'content-type': MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
  // Uploaded SVG/HTML must never run script in the app's origin.
  if (u.host === 'file') headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') ?? '');
  if (m && size) {
    const start = m[1] ? +m[1] : Math.max(0, size - +m[2]); const end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as any, { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)) as any, { headers: { ...headers, 'content-length': String(size) } });
}

const decode = (s?: string) => s?.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
async function unfurl(url: string) {
  if (!/^https?:\/\//i.test(url)) return {};
  const res = await net.fetch(url, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
  if (!(res.headers.get('content-type') ?? '').includes('html')) return {};
  const html = (await res.text()).slice(0, 600_000);
  const meta: Record<string, string> = {};
  for (const t of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(t)?.[1]?.toLowerCase(); const v = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(t);
    if (k && v && !(k in meta)) meta[k] = v[1] ?? v[2];
  }
  const link = (html.match(/<link\b[^>]*>/gi) ?? []).find(t => /rel\s*=\s*["'][^"']*icon/i.test(t));
  const abs = (h?: string) => { try { return h ? new URL(decode(h)!, res.url || url).href : undefined; } catch { return undefined; } };
  return {
    title: decode(meta['og:title'] ?? meta['twitter:title'] ?? /<title[^>]*>([^<]*)/i.exec(html)?.[1]),
    description: decode(meta['og:description'] ?? meta['description']),
    image: abs(meta['og:image'] ?? meta['twitter:image']),
    icon: abs(/href\s*=\s*["']([^"']+)["']/i.exec(link ?? '')?.[1] ?? '/favicon.ico'),
  };
}
const external = (url: string) => { if (/^(https?|mailto|tel):/i.test(url)) return shell.openExternal(url); };

const stateFile = path.join(DATA, 'window.json');
function createWindow() {
  let s: any = {}; try { s = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  const visible = s.x !== undefined && screen.getAllDisplays().some(d => s.x < d.bounds.x + d.bounds.width - 80 && s.x + s.width > d.bounds.x + 80 && s.y >= d.bounds.y - 10 && s.y < d.bounds.y + d.bounds.height - 80);
  win = new BrowserWindow({
    width: s.width ?? 1440, height: s.height ?? 940, ...(visible ? { x: s.x, y: s.y } : {}), minWidth: 620, minHeight: 420, show: false,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 15 }, backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181c' : '#fdfcf9',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.once('ready-to-show', () => { if (!process.env.IDEAS_HIDDEN) win?.show(); });
  const save = () => { if (win && !win.isMinimized() && !win.isFullScreen()) try { fs.writeFileSync(stateFile, JSON.stringify(win.getBounds())); } catch {} };
  win.on('resized', save); win.on('moved', save); win.on('close', save); win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('ideas://app/')) { e.preventDefault(); external(url); } });
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable && !p.selectionText) return;
    const items: Electron.MenuItemConstructorOptions[] = p.dictionarySuggestions.slice(0, 5).map(w => ({ label: w, click: () => win?.webContents.replaceMisspelling(w) }));
    if (p.misspelledWord) items.push({ label: 'Add to Dictionary', click: () => win?.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
    items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste });
    Menu.buildFromTemplate(items).popup();
  });
  win.loadURL('ideas://app/index.html');
}

function buildMenu() {
  const cmd = (label: string, id: string, accelerator?: string): Electron.MenuItemConstructorOptions => ({ label, accelerator, click: () => win ? win.webContents.send('menu', id) : createWindow() });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Ideas', submenu: [{ role: 'about' }, { type: 'separator' }, cmd('Settings…', 'settings', 'Cmd+,'), { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'File', submenu: [cmd('New Page', 'new-page', 'Cmd+N'), cmd('New Tab', 'new-tab', 'Cmd+T'), cmd('Close Tab', 'close-tab', 'Cmd+W'), { type: 'separator' }, cmd('Export Page as Markdown…', 'export'), cmd('Back Up Now', 'backup')] },
    { label: 'Edit', submenu: [cmd('Undo', 'undo', 'Cmd+Z'), cmd('Redo', 'redo', 'Cmd+Shift+Z'), { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' }, { type: 'separator' }, cmd('Search…', 'search', 'Cmd+K'), cmd('Find in Page…', 'find', 'Cmd+F')] },
    { label: 'View', submenu: [cmd('Toggle Sidebar', 'sidebar', 'Cmd+\\'), cmd('Switch Light / Dark', 'theme', 'Cmd+Shift+L'), { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    { label: 'Go', submenu: [cmd('Back', 'back', 'Cmd+['), cmd('Forward', 'forward', 'Cmd+]'), { type: 'separator' }, cmd('Next Tab', 'next-tab', 'Ctrl+Tab'), cmd('Previous Tab', 'prev-tab', 'Ctrl+Shift+Tab')] },
    { role: 'windowMenu' },
  ]));
}

app.whenReady().then(() => {
  store = new Store(DATA);
  protocol.handle('ideas', serve);
  // Video hosts refuse to play without a web referrer; give their iframes a neutral one.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://*.youtube.com/*', 'https://*.youtube-nocookie.com/*', 'https://player.vimeo.com/*'] }, (d, cb) => { d.requestHeaders['Referer'] ??= 'https://ideas.localhost/'; cb({ requestHeaders: d.requestHeaders }); });
  session.defaultSession.setPermissionRequestHandler((_w, perm, cb) => cb(perm === 'fullscreen' || perm === 'clipboard-sanitized-write'));
  const h = (name: string, fn: (...a: any[]) => any) => ipcMain.handle(name, (e, ...a) => { if (!e.senderFrame?.url.startsWith('ideas://app/')) throw new Error('blocked'); return fn(...a); });
  h('load', () => store.load());
  h('commit', ops => store.commit(ops));
  h('saveFile', (name: string, bytes: ArrayBuffer) => {
    const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10); const id = crypto.randomUUID() + ext;
    fs.writeFileSync(path.join(FILES, id), Buffer.from(bytes)); return { url: `ideas://file/${id}`, name, size: bytes.byteLength };
  });
  h('unfurl', (u: string) => unfurl(u).catch(() => ({})));
  h('openExternal', external);
  h('revealFile', (u: string) => { const f = path.join(FILES, path.basename(decodeURIComponent(new URL(u).pathname))); if (fs.existsSync(f)) shell.showItemInFolder(f); });
  h('snapshot', (p, j) => store.snapshot(p, j)); h('listHistory', p => store.listHistory(p)); h('getHistory', i => store.getHistory(i));
  h('exportText', async (name: string, text: string) => { const r = await dialog.showSaveDialog(win!, { defaultPath: name }); if (r.canceled || !r.filePath) return false; fs.writeFileSync(r.filePath, text); return true; });
  h('backup', async () => { const f = path.join(DATA, 'backups', `manual-${new Date().toISOString().replace(/[:.]/g, '-')}.db`); fs.mkdirSync(path.dirname(f), { recursive: true }); await store.backupTo(f); return f; });
  h('setTheme', m => { nativeTheme.themeSource = m; });
  h('dataPath', () => DATA);
  buildMenu(); createWindow();
  store.dailyBackup().catch(e => console.error('backup failed', e));
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
// ideas://page/<id> links clicked in other apps.
app.on('open-url', (e, url) => {
  e.preventDefault(); const id = /^ideas:\/\/page\/([0-9a-f-]{36})$/i.exec(url)?.[1]; if (!id) return;
  const go = () => { if (!win) createWindow(); const send = () => win?.webContents.send('menu', 'open:' + id); win!.webContents.isLoading() ? win!.webContents.once('did-finish-load', () => setTimeout(send, 400)) : send(); win?.show(); win?.focus(); };
  app.isReady() && store ? go() : app.whenReady().then(() => setTimeout(go, 50));
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => { try { store?.close(); } catch {} });
