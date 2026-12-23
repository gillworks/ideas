import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import katex from 'katex';
import type { RT } from '../shared/types.ts';
import { api, block, get, tx, useBlock, addAfter, newBlock, patch, setProp, workspace, all } from './store.ts';
import * as R from './richtext.ts';
import * as E from './editing.ts';
import { dateText, isoDay, title } from './dbmodel.ts';
import { localPage, open } from './nav.ts';
import { Icon } from './icons.tsx';
import { PageIcon, Popover, type Anchor } from './ui.tsx';

export const tex = (s: string, block = false) => { try { return katex.renderToString(s, { displayMode: block, throwOnError: false, output: 'html' }); } catch { return R.esc(s); } };
const FILEI = '<svg class="ic" width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5.500 3.500h6l3 3v10h-9ZM11.500 3.500v3h3"/></svg>';
R.setAtomRenderer(s => {
  const d = s[1]!.find(x => 'pude'.includes(x[0]) || x[0] === 'eoi')!;
  if (d[0] === 'p') { const b = block(d[1]), i = b && (get('collection', b.collection_id)?.icon ?? b.format.page_icon); return { cls: 'atom a-page' + (b?.alive ? '' : ' gone'), html: (i ? /^(https?|ideas):/.test(i) ? `<img src="${R.esc(i)}" alt="">` : `<i>${R.esc(i)}</i>` : FILEI) + `<u>${R.esc(b ? title(b) || 'Untitled' : 'Missing page')}</u>` }; }
  if (d[0] === 'u') return { cls: 'atom a-user', html: '@' + R.esc(get('user', d[1])?.name ?? 'Someone') }; if (d[0] === 'd') return { cls: 'atom a-date', html: '@' + R.esc(dateText(d[1], 'relative')) };
  if (d[0] === 'e') return { cls: 'atom a-eq', html: tex(String(d[1])) }; return { cls: 'atom', html: R.esc(s[0]) };
});

/* ── the / and @ pop-up menu ──────────────────────────────────── */
export interface Choice { label: string; icon?: string; emoji?: string; hint?: string; group?: string; words?: string; run: (key: string) => void }
interface TM { key: string; at: number; kind: '/' | '@' | 'url'; q: string; anchor: Anchor; i: number; items: Choice[] }
let tm: TM | null = null; const tmSubs = new Set<() => void>(); const setTM = (v: TM | null) => { tm = v; tmSubs.forEach(f => f()); };
const ins = (type: string, x?: any) => (k: string) => { E.insertBlock(E.splitKey(k)[0], type, x); };
const BASIC: Choice[] = [
  { group: 'Basic', label: 'Text', icon: 'text', words: 'paragraph plain', run: ins('text') }, { label: 'Page', icon: 'page', words: 'subpage', run: ins('page') }, { label: 'To-do list', icon: 'todo', words: 'checkbox task', hint: '[]', run: ins('to_do') },
  { label: 'Heading 1', icon: 'h1', words: 'title h1', hint: '#', run: ins('header') }, { label: 'Heading 2', icon: 'h2', words: 'h2', hint: '##', run: ins('sub_header') }, { label: 'Heading 3', icon: 'h3', words: 'h3', hint: '###', run: ins('sub_sub_header') }, { label: 'Heading 4', icon: 'h3', words: 'h4', hint: '####', run: ins('header_4') },
  { label: 'Bulleted list', icon: 'bullet', words: 'unordered', hint: '-', run: ins('bulleted_list') }, { label: 'Numbered list', icon: 'number', words: 'ordered', hint: '1.', run: ins('numbered_list') }, { label: 'Toggle list', icon: 'toggle', words: 'collapse', hint: '>', run: ins('toggle') }, { label: 'Toggle heading 1', icon: 'toggle', words: 'h1', run: ins('header', { format: { toggleable: true } }) }, { label: 'Toggle heading 2', icon: 'toggle', words: 'h2', run: ins('sub_header', { format: { toggleable: true } }) }, { label: 'Toggle heading 3', icon: 'toggle', words: 'h3', run: ins('sub_sub_header', { format: { toggleable: true } }) },
  { label: 'Quote', icon: 'quote', hint: '"', run: ins('quote') }, { label: 'Callout', icon: 'callout', words: 'box note', run: ins('callout', { format: { page_icon: '💡', block_color: 'gray_background' } }) }, { label: 'Divider', icon: 'divider', words: 'line hr', hint: '---', run: ins('divider') }, { label: 'Table', icon: 'table', words: 'simple grid', run: ins('table') }, { label: 'Code', icon: 'code', words: 'snippet', hint: '```', run: ins('code', { props: { language: [['Plain Text']] } }) }, { label: 'Equation', icon: 'equation', words: 'math latex katex', run: ins('equation') },
  { label: 'Link to page', icon: 'link', words: 'alias existing', run: ins('alias') }, { label: 'Table of contents', icon: 'toc', words: 'outline', run: ins('table_of_contents') }, { label: 'Synced block', icon: 'sync', words: 'copy mirror', run: k => { const id = E.insertBlock(E.splitKey(k)[0], 'transclusion_container'); tx(() => { const t = newBlock('text', id); addAfter(id, t); E.moveBlocksInto(t.id, id); }); } }, { label: 'Breadcrumb', icon: 'chevron', run: ins('breadcrumb') },
  ...[2, 3, 4].map(n => ({ label: `${n} columns`, icon: 'columns', words: 'layout side', run: ins('columns', { format: { n } }) })),
  { group: 'Database', label: 'Table view', icon: 'table', words: 'database db inline', run: ins('db:table:inline') }, { label: 'Board view', icon: 'board', words: 'database kanban', run: ins('db:board:inline') }, { label: 'List view', icon: 'list', words: 'database', run: ins('db:list:inline') }, { label: 'Gallery view', icon: 'gallery', words: 'database cards', run: ins('db:gallery:inline') }, { label: 'Calendar view', icon: 'calendar', words: 'database', run: ins('db:calendar:inline') }, { label: 'Timeline view', icon: 'timeline', words: 'database gantt', run: ins('db:timeline:inline') }, { label: 'Database, full page', icon: 'db', words: 'table', run: ins('db:table:page') }, { label: 'Linked view of a database', icon: 'relation', words: 'existing', run: ins('collection_view', { view_ids: [] }) },
  { group: 'Media', label: 'Image', icon: 'image', words: 'picture photo', run: ins('image') }, { label: 'Video', icon: 'video', words: 'youtube loom vimeo', run: ins('video') }, { label: 'Audio', icon: 'video', words: 'sound mp3', run: ins('audio') }, { label: 'File', icon: 'file', words: 'upload attachment', run: ins('file') }, { label: 'PDF', icon: 'page', run: ins('pdf') }, { label: 'Web bookmark', icon: 'bookmark', words: 'link preview', run: ins('bookmark') }, { label: 'Embed', icon: 'code', words: 'iframe figma maps', run: ins('embed') },
];
const TURNS: Choice[] = [['text', 'Text', 'text'], ['header', 'Heading 1', 'h1'], ['sub_header', 'Heading 2', 'h2'], ['sub_sub_header', 'Heading 3', 'h3'], ['header_4', 'Heading 4', 'h3'], ['page', 'Page', 'page'], ['to_do', 'To-do list', 'todo'], ['bulleted_list', 'Bulleted list', 'bullet'], ['numbered_list', 'Numbered list', 'number'], ['toggle', 'Toggle list', 'toggle'], ['code', 'Code', 'code'], ['quote', 'Quote', 'quote'], ['callout', 'Callout', 'callout']].map(([t, label, icon]) => ({ label, icon, words: t, run: k => { const id = E.splitKey(k)[0]; E.turnInto([id], t); requestAnimationFrame(() => E.focus(id)); } }));
export const TURN_TYPES = TURNS;
const COLOR: Choice[] = ['default', 'gray', 'brown', 'orange', 'yellow', 'teal', 'blue', 'purple', 'pink', 'red'].flatMap(c => [{ label: c === 'default' ? 'Default color' : cap(c), icon: 'palette', words: 'color text ' + c, run: (k: string) => E.colour([E.splitKey(k)[0]], c) }, ...(c === 'default' ? [] : [{ label: cap(c) + ' background', icon: 'palette', words: 'color highlight ' + c, run: (k: string) => E.colour([E.splitKey(k)[0]], c + '_background') }])]);
function cap(s: string) { return s === 'teal' ? 'Green' : s[0].toUpperCase() + s.slice(1); }
export function pagesMatching(q: string, n = 8, skip?: string) { const s = q.trim().toLowerCase(); if (!s) return workspace().recents.map(i => block(i)!).filter(b => b?.alive && b.id !== skip).slice(0, n); const out: [number, any][] = []; for (const b of all('block')) { if (!b.alive || b.id === skip || b.is_template || !(b.type === 'page' || b.type === 'collection_view_page' || b.type === 'collection_view')) continue; const t = title(b).toLowerCase(), i = t.indexOf(s); if (i >= 0) out.push([(i ? 10 : 0) + t.length / 100, b]); } return out.sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]); }
function choices(kind: TM['kind'], q: string, key: string, at: number): Choice[] {
  const s = q.trim().toLowerCase();
  if (kind === '/') { const isRow = (c: Choice) => (c.label + ' ' + (c.words ?? '')).toLowerCase(); const list = s ? [...BASIC, ...(s.startsWith('turn') ? TURNS.map(t => ({ ...t, label: 'Turn into ' + t.label.toLowerCase() })) : []), ...COLOR] : BASIC; return s ? list.filter(c => s.startsWith('turn') ? c.label.toLowerCase().startsWith(s) || s === 'turn' : isRow(c).split(' ').some(w => w.startsWith(s)) || isRow(c).includes(s)).map(c => ({ ...c, group: undefined })) : list; }
  const put = (rt: RT) => (k: string) => E.replaceText(k, at, at, [...rt, [' ']]); const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
  const dates = [['today', 0], ['tomorrow', 1], ['yesterday', -1], ['next week', 7]].map(([w, n]) => ({ label: cap(w as string), icon: 'calendar', words: 'date', hint: dateText({ type: 'date', start_date: day(n as number) }), run: put([['‣', [['d', { type: 'date', start_date: day(n as number) }]]]]) })); const typed = s && /\d/.test(s) ? new Date(s + (/\d{4}/.test(s) ? '' : ' ' + new Date().getFullYear())) : null; if (typed && !isNaN(+typed)) dates.unshift({ label: dateText({ type: 'date', start_date: isoDay(typed) }), icon: 'calendar', words: s, hint: 'Date', run: put([['‣', [['d', { type: 'date', start_date: isoDay(typed) }]]]]) });
  const people = [...all('user')].filter(u => s ? u.name.toLowerCase().includes(s) : u.id === workspace().me).slice(0, 4).map(u => ({ label: u.name, icon: 'person', run: put([['‣', [['u', u.id]]]]) }));
  const pages = pagesMatching(q, 7).map(b => ({ label: title(b) || 'Untitled', icon: 'page', emoji: get('collection', b.collection_id)?.icon ?? b.format.page_icon, run: put([['‣', [['p', b.id]]]]) }));
  const d = dates.filter(x => !s || x.label.toLowerCase().includes(s) || x.words === s); const out: Choice[] = [...d.map((x, i) => i ? x : { ...x, group: 'Date' }), ...people.map((x, i) => i ? x : { ...x, group: 'People' }), ...pages.map((x, i) => i ? x : { ...x, group: s ? 'Link to page' : 'Recent pages' })];
  if (s) out.push({ group: 'New', label: `New page “${q.trim()}” inside this page`, icon: 'plus', run: k => { let id = ''; tx(() => { const b = newBlock('page', E.pageRootOf(E.splitKey(k)[0])!, { props: { title: [[q.trim()]] } }); id = b.id; addAfter(E.splitKey(k)[0], b); }); E.replaceText(k, at, at, [['‣', [['p', id]]], [' ']]); } }); return out;
}
function openTM(kind: TM['kind'], key: string, at: number) { const s = getSelection(); const r = s?.rangeCount ? s.getRangeAt(0).getClientRects()[0] ?? E.textEl(key)?.getBoundingClientRect() : null; if (!r) return; setTM({ key, at, kind, q: '', anchor: { x: r.left, y: r.top, h: 22 }, i: 0, items: choices(kind, '', key, at) }); }
export function urlMenu(key: string, url: string, from: number) {
  openTM('url', key, from); if (!tm) return; const id = E.splitKey(key)[0]; const swap = (type: string, props: any) => () => { E.replaceText(key, from, from + R.size([[url]]), []); E.insertBlock(id, type, { props }); };
  setTM({ ...tm, items: [{ label: 'Keep as link', icon: 'link', run: () => {} }, { label: 'Bookmark card', icon: 'bookmark', run: swap('bookmark', { link: [[url]] }) }, { label: /youtu|vimeo|loom/.test(url) ? 'Video' : 'Embed', icon: 'code', run: swap(/youtu|vimeo|loom/.test(url) ? 'video' : /(twitter|x)\.com\/.+\/status/.test(url) ? 'tweet' : /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url) ? 'image' : 'embed', { source: [[url]] }) }] });
}
function runTM(n: number) { const m = tm; if (!m?.items[n]) return; setTM(null); if (m.kind !== 'url') E.replaceText(m.key, m.at, m.at + 1 + m.q.length, []); m.items[n].run(m.key); }
export function TypeMenu() {
  const m = useSyncExternalStore(f => { tmSubs.add(f); return () => tmSubs.delete(f); }, () => tm); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [m?.i]); if (!m) return null;
  return <Popover at={m.anchor} width={318} className="typemenu" onClose={() => setTM(null)}><div ref={ref} className="menu">{m.items.map((c, i) => <div key={i}>{c.group && <div className="menu-h">{c.group}</div>}<div role="menuitem" className={'mi ' + (i === m.i ? 'on' : '')} onMouseDown={e => { e.preventDefault(); runTM(i); }} onMouseMove={() => { if (tm && tm.i !== i) setTM({ ...tm, i }); }}>{c.emoji ? <PageIcon icon={c.emoji} size={16} /> : <Icon n={c.icon ?? 'page'} />}<span className="mi-l">{c.label}</span>{c.hint && <span className="mi-h">{c.hint}</span>}</div></div>)}{!m.items.length && <div className="menu-none">No results</div>}</div></Popover>;
}
function syncTM(key: string) { if (!tm || tm.key !== key || tm.kind === 'url') { if (tm?.kind === 'url') setTM(null); return; } const c = E.caret(); const t = R.slice(E.textOf(key), tm.at, c?.start ?? 0).map(s => s[0]).join(''); if (!c || c.start <= tm.at || !t.startsWith(tm.kind) || (tm.q.length > 2 && !tm.items.length && t.length > tm.q.length + 3) || /^.\s/.test(t)) return setTM(null); const q = t.slice(1); setTM({ ...tm, q, i: 0, items: choices(tm.kind, q, key, tm.at) }); }

/* ── editable text ────────────────────────────────────────────── */
export function onTextKey(e: React.KeyboardEvent<HTMLElement>, key: string) {
  const [id, prop] = E.splitKey(key), mod = e.metaKey || e.ctrlKey, b = block(id)!; const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.nativeEvent.isComposing) return;
  if (tm && tm.key === key) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); const n = tm.items.length; if (n) setTM({ ...tm, i: (tm.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n }); return; } if ((e.key === 'Enter' || e.key === 'Tab') && tm.items.length) { stop(); runTM(tm.i); return; } if (e.key === 'Escape') { stop(); setTM(null); return; } }
  if (e.key === 'Enter') { if (mod) { stop(); if (b.type === 'to_do') tx(() => setProp(id, 'checked', b.props.checked?.[0]?.[0] === 'Yes' ? undefined : [['Yes']])); else if (E.isToggle(b)) E.openToggles.set(id, !E.openToggles.has(id)); return; } stop(); if (e.shiftKey) { const c = E.caret(); if (c) E.replaceText(key, c.start, c.end, [['\n']]); } else E.split(key); return; }
  if (e.key === 'Backspace' && !mod && !e.altKey) { const c = E.caret(); if (c && c.start === 0 && c.end === 0 && E.backspace(key)) stop(); return; }
  if (e.key === 'Delete' && !mod) { const c = E.caret(); if (c && c.start === c.end && c.end === R.size(E.textOf(key)) && E.forwardDelete(key)) stop(); return; }
  if (e.key === 'Tab') { stop(); if (prop !== 'title') E.moveCaret(key, e.shiftKey ? -1 : 1); else if (b.type !== 'page') e.shiftKey ? E.outdent(id) : E.indent([id]); return; }
  if (e.key === 'Escape') { stop(); if (b.type !== 'page') E.selectBlocks([id]); else (e.currentTarget as HTMLElement).blur(); return; }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
    const up = e.key === 'ArrowUp'; if (mod && e.shiftKey) { stop(); E.nudge([id], up ? -1 : 1); return; } if (mod || !E.atEdge(e.currentTarget, up ? 'up' : 'down')) return;
    if (e.shiftKey) { const c = E.caret(), n = R.size(E.textOf(key)); if (c && (up ? c.start === 0 : c.end === n) && b.type !== 'page') { stop(); E.selectBlocks([id]); } return; } if (E.moveCaret(key, up ? -1 : 1, E.caretX())) stop(); return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !mod && !e.altKey && !e.shiftKey) { const c = E.caret(); if (c && c.start === c.end && (e.key === 'ArrowLeft' ? c.start === 0 : c.end === R.size(E.textOf(key)))) { if (E.moveCaret(key, e.key === 'ArrowLeft' ? -1 : 1)) stop(); } E.dropPending(); return; }
  if (!mod) return; const k = e.key.toLowerCase();
  if (e.altKey && /^Digit\d$/.test(e.code) && prop === 'title' && b.type !== 'page') { stop(); const t = ['text', 'header', 'sub_header', 'sub_sub_header', 'to_do', 'bulleted_list', 'numbered_list', 'toggle', 'code', 'page'][+e.code[5]]; E.turnInto([id], t); requestAnimationFrame(() => E.focus(id)); return; }
  const F: Record<string, any> = e.shiftKey ? { s: ['s'], x: ['s'], h: ['h', 'yellow_background'] } : { b: ['b'], i: ['i'], u: ['_'], e: ['c'] };
  if (F[k]) { stop(); E.format(F[k]); return; } if (k === 'd' && !e.shiftKey && b.type !== 'page') { stop(); E.duplicate([id]); return; }
  if (k === 'a' && !e.shiftKey) { const c = E.caret(), n = R.size(E.textOf(key)); if (c && c.start === 0 && c.end === n) { stop(); b.type === 'page' ? E.selectBlocks(b.content) : E.selectAll(id); } }
}
export function EditableText({ k, className, placeholder, readOnly, tag = 'div', onFocus }: { k: string; className?: string; placeholder?: string; readOnly?: boolean; tag?: 'div' | 'h1' | 'span'; onFocus?: () => void }) {
  const [id, prop] = E.splitKey(k), b = useBlock(id), ref = useRef<HTMLElement>(null), last = useRef<RT | undefined | null>(null), composing = useRef(false); const v = b?.props[prop];
  useLayoutEffect(() => { const el = ref.current; if (!el || last.current === v && last.current !== null) return; const s = document.activeElement === el ? R.selection(el) : null; R.render(el, v); last.current = v; if (s) R.select(el, Math.min(s.start, R.size(v)), Math.min(s.end, R.size(v))); }, [v]);
  const emit = () => {
    const el = ref.current; if (!el || composing.current) return; const rt = R.parse(el), c = R.selection(el); if (!rt.length && el.innerHTML) el.innerHTML = ''; const before = block(id)?.props[prop] ?? [];
    tx(() => setProp(id, prop, rt), { tag: 'type:' + k }); last.current = block(id)!.props[prop]; if (!c || c.start !== c.end) return; const grew = R.size(rt) > R.size(before), ch = R.slice(rt, c.start - 1, c.start)[0]?.[0] ?? '';
    if (grew && prop === 'title' && E.startShortcut(id, ch, c.start)) return; if (grew && '*~`_$)'.includes(ch) && ch) { const m = R.inlineMarkdown(rt, c.start); if (m) { tx(() => setProp(id, prop, m.rt)); E.focus(k, m.caret); E.leaveStyle(k, m.caret, m.style); return; } }
    if (grew && !tm) { const prev = R.plain(R.slice(rt, c.start - 2, c.start - 1)); if (ch === '/' && prop === 'title' && b?.type !== 'page' && (!prev || /\s/.test(prev))) openTM('/', k, c.start - 1); else if (ch === '@' && (!prev || /[\s(]/.test(prev))) openTM('@', k, c.start - 1); else if (ch === '[' && prev === '[') { E.replaceText(k, c.start - 2, c.start, [['@']]); openTM('@', k, c.start - 2); } } else syncTM(k);
  };
  // The native event, because React's onBeforeInput is synthesised from key presses and skips spaces and formatting commands.
  useEffect(() => { const el = ref.current; if (!el) return; const f = (ev: InputEvent) => { if (ev.inputType.startsWith('format')) return ev.preventDefault(); const p = ev.data && !ev.isComposing ? E.takePending() : null; const c = p && E.caret(); if (c) { ev.preventDefault(); E.replaceText(k, c.start, c.end, [[ev.data!, p]]); } }; el.addEventListener('beforeinput', f); return () => el.removeEventListener('beforeinput', f); }, [k]);
  const T = tag as any;
  return <T ref={ref} className={'txt ' + (className ?? '')} data-text={k} data-ph={placeholder} contentEditable={!readOnly} suppressContentEditableWarning spellCheck role="textbox" aria-label={placeholder ?? 'Text'} onInput={emit} onFocus={() => { E.clearSel(); onFocus?.(); }} onBlur={() => { E.dropPending(); setTimeout(() => { if (tm?.key === k && document.activeElement !== ref.current) setTM(null); }, 150); }}
    onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; emit(); }}
    onKeyDown={(e: any) => onTextKey(e, k)} onPaste={(e: any) => { E.onPaste(e.nativeEvent, urlMenu); e.stopPropagation(); }} onClick={linkClick} />;
}
export function linkClick(e: React.MouseEvent) { const t = e.target as HTMLElement, a = t.closest('a'), p = t.closest<HTMLElement>('.a-page'); if (p) { e.preventDefault(); return open(JSON.parse(p.dataset.atom!)[1][0][1], e.metaKey ? 'tab' : 'here'); } if (!a) return; e.preventDefault(); if (getSelection()?.toString()) return; const u = a.getAttribute('href')!, l = localPage(u); l ? open(l, e.metaKey ? 'tab' : 'here') : api.openExternal(/^[a-z]+:/i.test(u) ? u : 'https://' + u); }
export const StaticText = ({ rt, className }: { rt?: RT; className?: string }) => <span className={'txt ' + (className ?? '')} onClick={linkClick} dangerouslySetInnerHTML={{ __html: R.toHTML(rt) }} />;
void patch;
