/** Editing operations: everything the block editor does that isn't drawing. */
import { flushSync } from 'react-dom';
import { useSyncExternalStore } from 'react';
import type { Block, Deco, RT } from '../shared/types.ts';
import { addAfter, addBlock, api, block, cloneTree, get, hooks, insertInto, isInside, isPage, moveBlocks, newBlock, patch, put, removeBlock, setFormat, setProp, tx, uid } from './store.ts';
import * as R from './richtext.ts';
import { localPage, open, toast } from './nav.ts';
import { title } from './dbmodel.ts';

/* ── focus & caret ────────────────────────────────────────────── */
export type Caret = { key: string; start: number; end: number };
export const textEl = (key: string) => document.querySelector<HTMLElement>(`.peek [data-text="${CSS.escape(key)}"]`) ?? document.querySelector<HTMLElement>(`[data-text="${CSS.escape(key)}"]`);
export function caret(): Caret | null {
  const a = document.activeElement as HTMLElement | null; const el = a?.closest<HTMLElement>('[data-text]'); if (!el) return null;
  if (el instanceof HTMLTextAreaElement) return { key: el.dataset.text!, start: el.selectionStart, end: el.selectionEnd };
  const s = R.selection(el); return s ? { key: el.dataset.text!, ...s } : null;
}
export function focus(key: string, at: number | 'start' | 'end' = 'end', end?: number) {
  const el = textEl(key); if (!el) return false;
  if (el instanceof HTMLTextAreaElement) { const p = at === 'start' ? 0 : at === 'end' ? el.value.length : at; el.focus(); el.setSelectionRange(p, end ?? p); return true; }
  const n = R.size(R.parse(el)), p = at === 'start' ? 0 : at === 'end' ? n : Math.min(at, n); R.select(el, p, end ?? p); el.scrollIntoView({ block: 'nearest' }); return true;
}
hooks.caret = caret; hooks.restore = c => focus(c.key, c.start, c.end);
export function act(fn: () => string | [string, number | 'start' | 'end'] | void, tag?: string) {
  let f: any; flushSync(() => { f = tx(fn, { tag }); }); if (f) { clearSel(); Array.isArray(f) ? focus(f[0], f[1]) : focus(f); }
}
const texts = () => { const scope = document.activeElement?.closest('.page-root') ?? document.querySelector('.peek .page-root') ?? document.querySelector('.page-root'); return [...(scope?.querySelectorAll<HTMLElement>('[data-text]') ?? [])].filter(e => e.offsetParent !== null); };
const neighbour = (key: string, d: number) => { const t = texts(), i = t.findIndex(e => e.dataset.text === key); return i < 0 ? undefined : t[i + d]; };
export function atEdge(el: HTMLElement, dir: 'up' | 'down'): boolean {
  if (el instanceof HTMLTextAreaElement) return dir === 'up' ? !el.value.slice(0, el.selectionStart).includes('\n') : !el.value.slice(el.selectionEnd).includes('\n');
  const s = getSelection(); if (!s?.rangeCount) return true; const r = s.getRangeAt(0).cloneRange(); r.collapse(dir === 'up'); let b = r.getClientRects()[0]; const box = el.getBoundingClientRect();
  if (!b) { const o = R.selection(el), n = R.size(R.parse(el)); if (!n) return true; return dir === 'up' ? o?.start === 0 : o?.end === n; }
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24; return dir === 'up' ? b.top - box.top < lh * 0.8 : box.bottom - b.bottom < lh * 0.8;
}
export function moveCaret(key: string, d: 1 | -1, x?: number): boolean {
  const t = neighbour(key, d); if (!t) return false; const k = t.dataset.text!;
  if (x === undefined || t instanceof HTMLTextAreaElement) return focus(k, d > 0 ? 'start' : 'end');
  t.focus({ preventScroll: true }); t.scrollIntoView({ block: 'nearest' }); const b = t.getBoundingClientRect(), lh = parseFloat(getComputedStyle(t).lineHeight) || 24; const p = (document as any).caretRangeFromPoint(Math.min(Math.max(x, b.left + 1), b.right - 1), d > 0 ? b.top + lh / 2 : b.bottom - lh / 2) as Range | null;
  if (p && t.contains(p.startContainer)) { const s = getSelection()!; s.removeAllRanges(); s.addRange(p); return true; } return focus(k, d > 0 ? 'start' : 'end');
}
export const caretX = () => { const s = getSelection(); if (!s?.rangeCount) return undefined; const r = s.getRangeAt(0); return (r.getClientRects()[0] ?? (r.startContainer as HTMLElement).getBoundingClientRect?.())?.left; };

/* ── block selection ──────────────────────────────────────────── */
let sel: ReadonlySet<string> = new Set(); let anchor: string | null = null; const selSubs = new Set<() => void>();
const setSel = (s: Set<string>) => { sel = s; selSubs.forEach(f => f()); };
export const selected = () => [...sel];
export const useSelected = (id: string) => useSyncExternalStore(f => { selSubs.add(f); return () => selSubs.delete(f); }, () => sel.has(id));
export const clearSel = () => { if (sel.size) setSel(new Set()); anchor = null; };
export function selectBlocks(ids: string[], a?: string) { (document.activeElement as HTMLElement)?.blur?.(); getSelection()?.removeAllRanges(); setSel(new Set(ids)); anchor = a ?? ids[0] ?? null; }
const blockEls = (scope: ParentNode = document) => [...scope.querySelectorAll<HTMLElement>('.page-root [data-block-id]')].filter(e => e.offsetParent !== null);
const topmost = (ids: string[]) => { const s = new Set(ids); return ids.filter(i => { let b = block(block(i)?.parent_id), n = 0; while (b && n++ < 100) { if (s.has(b.id)) return false; b = b.parent_table === 'block' ? block(b.parent_id) : undefined; } return true; }); };
export function selectRange(a: string, b: string) {
  const els = blockEls(), i = els.findIndex(e => e.dataset.blockId === a), j = els.findIndex(e => e.dataset.blockId === b); if (i < 0 || j < 0) return;
  const ids = els.slice(Math.min(i, j), Math.max(i, j) + 1).map(e => e.dataset.blockId!).filter(x => !['column', 'column_list'].includes(block(x)?.type ?? '')); const [lo] = i < j ? [a] : [b]; void lo;
  selectBlocks(topmost(ids.filter(x => !(x !== a && x !== b && isInside(a, x) && isInside(b, x)))), a);
}
export function selectRect(r: { l: number; t: number; r: number; b: number }, scope: ParentNode) {
  const ids = blockEls(scope).filter(e => { const b = e.getBoundingClientRect(); return b.left < r.r && b.right > r.l && b.top < r.b && b.bottom > r.t && !['column', 'column_list'].includes(e.dataset.type!); }).map(e => e.dataset.blockId!);
  const leaf = ids.filter(i => { const e = blockEls(scope).find(x => x.dataset.blockId === i)!; const body = e.querySelector(':scope > .body')?.getBoundingClientRect(); return !body || (body.top < r.b && body.bottom > r.t); }); setSel(new Set(topmost(leaf))); anchor = leaf[0] ?? null;
}
export function selectAll(from: string) { const root = pageRoot(from); if (root) selectBlocks(block(root)!.content); }
const pageRoot = (id: string) => { let b = block(id), n = 0; while (b && !isPage(b) && n++ < 200) b = block(b.parent_id); return b?.id; };
export const pageRootOf = pageRoot;

/* ── text edits ───────────────────────────────────────────────── */
export const splitKey = (key: string): [string, string] => { const i = key.indexOf(':'); return i < 0 ? [key, 'title'] : [key.slice(0, i), key.slice(i + 1)]; };
export const textOf = (key: string): RT => { const [id, p] = splitKey(key); return block(id)?.props[p] ?? []; };
export const setText = (key: string, rt: RT, tag?: string) => { const [id, p] = splitKey(key); tx(() => setProp(id, p, rt), { tag }); };
export function replaceText(key: string, from: number, to: number, ins: RT) { flushSync(() => setText(key, R.splice(textOf(key), from, to, ins))); focus(key, from + R.size(ins)); }
export const TEXTUAL = new Set(['text', 'header', 'sub_header', 'sub_sub_header', 'header_4', 'bulleted_list', 'numbered_list', 'to_do', 'toggle', 'quote', 'callout']);
const NEST = new Set(['text', 'bulleted_list', 'numbered_list', 'to_do', 'toggle', 'quote', 'callout']);
const CONTINUE = new Set(['bulleted_list', 'numbered_list', 'to_do', 'toggle']);
export const openToggles = (() => { const s: Record<string, 1> = JSON.parse(localStorage.getItem('open') ?? '{}'); const subs = new Set<() => void>(); return { has: (i: string) => !!s[i], set(i: string, v: boolean) { if (v) s[i] = 1; else delete s[i]; localStorage.setItem('open', JSON.stringify(s)); subs.forEach(f => f()); }, use: (i: string) => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => !!s[i]) }; })();
export const isToggle = (b: Block) => b.type === 'toggle' || !!b.format.toggleable;

export function turnInto(ids: string[], type: string, format: Record<string, any> = {}) {
  tx(() => ids.forEach(id => {
    const b = block(id); if (!b || !TEXTUAL.has(b.type) && b.type !== 'code') return;
    if (type === 'page') { patch('block', id, { type: 'page', format: {}, props: { title: b.props.title ?? [] } }); return; }
    const f = { ...b.format, ...format }; if (!format.toggleable) delete f.toggleable; if (type === 'callout' && !f.page_icon) f.page_icon = '💡'; if (type === 'code') return void patch('block', id, { type, format: {}, props: { title: [[R.plain(b.props.title)]], language: [['Plain Text']] } });
    patch('block', id, { type, format: f });
  }));
}
export function split(key: string) {
  const [id, prop] = splitKey(key), c = caret(), b = block(id); if (!b || !c) return;
  if (prop !== 'title') return moveCaret(key, 1);
  const rt = b.props.title ?? [], n = R.size(rt);
  if (isPage(b)) return act(() => { const t = newBlock('text', id, { props: { title: R.slice(rt, c.end) } }); setProp(id, 'title', R.slice(rt, 0, c.start)); return [addBlock(t, 0), 'start']; });
  if (!n && b.type !== 'text' && TEXTUAL.has(b.type)) { const p = block(b.parent_id)!; return !isPage(p) && p.type !== 'column' && CONTINUE.has(b.type) ? outdent(id) : (flushSync(() => turnInto([id], 'text')), void focus(id)); }
  if (!n && b.type === 'text' && ['bulleted_list', 'numbered_list', 'to_do', 'text', 'toggle', 'quote', 'callout'].includes(block(b.parent_id)?.type ?? '') && block(b.parent_id)!.content.at(-1) === id && block(b.parent_id)!.content.length > 1) return outdent(id);
  if (c.start === 0 && c.end === 0 && n && !(isToggle(b) && openToggles.has(id))) return act(() => { const p = block(b.parent_id)!; const nb = newBlock(CONTINUE.has(b.type) ? b.type : 'text', p.id); addBlock(nb, p.content.indexOf(id)); return [id, 'start']; });
  act(() => {
    const rest = R.slice(rt, c.end); setProp(id, 'title', R.slice(rt, 0, c.start)); const inside = (isToggle(b) && openToggles.has(id)) || b.type === 'callout';
    if (inside) { const t = newBlock('text', id, { props: rest.length ? { title: rest } : {} }); return [addBlock(t, 0), 'start']; }
    const t = newBlock(CONTINUE.has(b.type) ? b.type : 'text', b.parent_id, { props: rest.length ? { title: rest } : {} }); addAfter(id, t);
    if (b.content.length && !isToggle(b) && CONTINUE.has(b.type)) { patch('block', t.id, { content: b.content }); b.content.forEach(k => patch('block', k, { parent_id: t.id })); patch('block', id, { content: [] }); }
    return [t.id, 'start'];
  });
}
export function backspace(key: string): boolean {
  const [id, prop] = splitKey(key), b = block(id); if (!b || prop !== 'title' || isPage(b)) return false;
  if (b.type !== 'text') { if (b.type === 'code' && R.size(b.props.title)) return false; if (b.type === 'code') act(() => { patch('block', id, { type: 'text', format: {}, props: {} }); return id; }); else { flushSync(() => turnInto([id], 'text')); focus(id, 'start'); } return true; }
  const p = block(b.parent_id)!; if (!isPage(p) && p.type !== 'column' && p.content.at(-1) === id && NEST.has(p.type) && p.type !== 'callout') { outdent(id); return true; }
  const prev = neighbour(key, -1); const sib = p.content[p.content.indexOf(id) - 1], sb = block(sib);
  if (sb && !TEXTUAL.has(sb.type) && !['column_list', 'table', 'code'].includes(sb.type)) { if (!R.size(b.props.title) && !b.content.length) act(() => removeBlock(id)); selectBlocks([sib]); return true; }
  if (!prev) return true; const pk = prev.dataset.text!, [pid, pp] = splitKey(pk), pb = block(pid)!;
  if (pp !== 'title' || pb.type === 'code') { if (!R.size(b.props.title)) act(() => removeBlock(id)); focus(pk); return true; }
  const at = R.size(pb.props.title);
  act(() => { setProp(pid, 'title', R.concat(pb.props.title, b.props.title)); const kids = b.content; if (kids.length) { isPage(pb) ? moveBlocks(kids, pid, 0) : moveBlocks(kids, b.parent_id, p.content.indexOf(id) + 1); } removeBlock(id); return [pk, at]; });
  return true;
}
export function forwardDelete(key: string): boolean {
  const next = neighbour(key, 1); if (!next) return true; const nk = next.dataset.text!, [nid, np] = splitKey(nk), nb = block(nid); const [id, prop] = splitKey(key); if (!nb || np !== 'title' || prop !== 'title' || !TEXTUAL.has(nb.type)) return true; const at = R.size(textOf(key));
  act(() => { setProp(id, 'title', R.concat(textOf(key), nb.props.title)); if (nb.content.length) moveBlocks(nb.content, nb.parent_id, block(nb.parent_id)!.content.indexOf(nid) + 1); removeBlock(nid); return [key, at]; }); return true;
}
export function indent(ids: string[]) {
  const c = caret(); flushSync(() => tx(() => { const p = block(block(ids[0])?.parent_id); if (!p) return; const prev = block(p.content[p.content.indexOf(ids[0]) - 1]); if (!prev || !(NEST.has(prev.type) || prev.format.toggleable)) return; if (isToggle(prev)) openToggles.set(prev.id, true); moveBlocks(ids, prev.id, prev.content.length); })); if (c) focus(c.key, c.start, c.end);
}
export function outdent(id: string, ids = [id]) {
  const c = caret(); flushSync(() => tx(() => { const last = ids.at(-1)!, b = block(id)!, p = block(b.parent_id); if (!p || isPage(p) || p.type === 'column') return; const g = block(p.parent_id); if (!g || p.parent_table !== 'block') return; const after = p.content.slice(p.content.indexOf(last) + 1); moveBlocks(ids, g.id, g.content.indexOf(p.id) + 1); const lb = block(last)!; if (after.length && NEST.has(lb.type)) moveBlocks(after, last, lb.content.length); })); if (c) focus(c.key, c.start, c.end);
}
export function nudge(ids: string[], d: 1 | -1) {
  const c = caret(); flushSync(() => tx(() => { const p = block(block(ids[0])?.parent_id); if (!p) return; const i = p.content.indexOf(ids[0]), j = p.content.indexOf(ids.at(-1)!); if (d < 0 ? i <= 0 : j >= p.content.length - 1) return; moveBlocks(ids, p.id, d < 0 ? i - 1 : j + 2); })); if (c) focus(c.key, c.start, c.end);
}
export function duplicate(ids: string[]) { let out: string[] = []; flushSync(() => tx(() => { const last = block(ids.at(-1)!)!; if (last.parent_table !== 'block') return; out = ids.map(i => cloneTree(i, last.parent_id, 'block')); insertInto(last.parent_id, out, block(last.parent_id)!.content.indexOf(last.id) + 1); })); selectBlocks(out); }
export function removeSelected(ids = selected()) { const first = blockEls().find(e => ids.includes(e.dataset.blockId!)); const prev = first?.querySelector<HTMLElement>('[data-text]') ? neighbourOf(first) : undefined; const pages = ids.filter(i => isPage(block(i))).length; act(() => { ids.forEach(removeBlock); }); clearSel(); if (prev) focus(prev); if (pages) toast(pages > 1 ? `${pages} pages moved to Trash` : 'Page moved to Trash', true); }
const neighbourOf = (e: HTMLElement) => { const t = [...(e.closest('.page-root')?.querySelectorAll<HTMLElement>('[data-text]') ?? [])], i = t.findIndex(x => e.contains(x)); return t[i - 1]?.dataset.text; };
export const moveBlocksInto = (id: string, parent: string) => moveBlocks([id], parent, 1e9);
export function moveBlocksTo(ids: string[], page: string | null) {
  if (page === null) return moveBlocks(ids, 'workspace', 1e9, 'space'); const p = block(page)!;
  if (p.type.startsWith('collection_view') && p.collection_id) { ids.forEach(i => { if (isPage(block(i))) moveBlocks([i], p.collection_id!, 0, 'collection'); }); return; } moveBlocks(ids, page, 1e9);
}
export function colour(ids: string[], c: string | null) { tx(() => ids.forEach(i => setFormat(i, { block_color: c && c !== 'default' ? c : undefined }))); }

/* ── inline formatting ────────────────────────────────────────── */
let pendingDeco: Deco[] | null = null; export const takePending = () => { const p = pendingDeco; pendingDeco = null; return p; }; export const dropPending = () => { pendingDeco = null; };
/** Typing after a closing marker continues in the style from before it. */
export const leaveStyle = (key: string, at: number, style: string) => { pendingDeco = R.decosAt(textOf(key), at).filter(d => d[0] !== style); };
export function format(deco: Deco, on?: boolean) {
  const c = caret(); if (!c) return; const rt = textOf(c.key);
  if (c.start === c.end) { const cur = pendingDeco ?? R.decosAt(rt, c.start); pendingDeco = cur.some(d => d[0] === deco[0]) ? cur.filter(d => d[0] !== deco[0]) : [...cur, deco]; return; }
  flushSync(() => setText(c.key, R.applyDeco(rt, c.start, c.end, deco, on ?? !R.hasDeco(rt, c.start, c.end, deco[0])))); focus(c.key, c.start, c.end);
}

/* ── markdown shortcuts at the start of a block ───────────────── */
const STARTS: [RegExp, string, Record<string, any>?][] = [[/^#$/, 'header'], [/^##$/, 'sub_header'], [/^###$/, 'sub_sub_header'], [/^####$/, 'header_4'], [/^[-*+]$/, 'bulleted_list'], [/^\d+[.)]$/, 'numbered_list'], [/^a[.)]$/, 'numbered_list'], [/^\[ ?\]$/, 'to_do'], [/^\[[xX]\]$/, 'to_do', { checked: true }], [/^>$/, 'toggle'], [/^[|"]$/, 'quote']];
export function startShortcut(id: string, typed: string, at: number): boolean {
  const b = block(id); if (!b || !TEXTUAL.has(b.type)) return false; const before = R.plain(R.slice(b.props.title, 0, at));
  if (typed === ' ') { for (const [re, type, x] of STARTS) if (re.test(before.trimEnd()) && before.length === at && before.endsWith(' ')) { if (b.type === type) return false; const start = /^(\d+)/.exec(before); act(() => { setProp(id, 'title', R.slice(b.props.title, at)); turnInto([id], type, type === 'numbered_list' && start && start[1] !== '1' ? { list_start_index: +start[1] } : {}); if (x?.checked) setProp(id, 'checked', [['Yes']]); return [id, 'start']; }); if (type === 'toggle') openToggles.set(id, true); return true; } }
  if (before === '---' && b.type === 'text' && R.size(b.props.title) === 3) { act(() => { patch('block', id, { type: 'divider', props: {} }); const n = newBlock('text', b.parent_id); addAfter(id, n); return n.id; }); return true; }
  if (before === '```' && b.type === 'text') { act(() => { patch('block', id, { type: 'code', props: { title: R.slice(b.props.title, 3), language: [['Plain Text']] }, format: {} }); return id; }); return true; }
  return false;
}

/* ── inserting new blocks ─────────────────────────────────────── */
export function createDatabase(parent: Block, inline: boolean, view = 'table', at?: string): string {
  const cid = uid(), vid = uid(), me = newBlock(inline ? 'collection_view' : 'collection_view_page', parent.id, { collection_id: cid, view_ids: [vid] }); const st = uid().slice(0, 4), tg = uid().slice(0, 4), dt = uid().slice(0, 4);
  const opts = [['Not started', 'gray', 'To-do'], ['In progress', 'blue', 'In progress'], ['Done', 'teal', 'Complete']].map(([value, color, group]) => ({ id: uid(), value, color, group }));
  put('collection', { id: cid, name: [], schema: { title: { name: 'Name', type: 'title' }, [st]: { name: 'Status', type: 'status', options: opts }, [tg]: { name: 'Tags', type: 'multi_select', options: [] }, [dt]: { name: 'Date', type: 'date' } }, format: {}, parent_id: me.id, templates: [], alive: true });
  put('view', { id: vid, type: view, name: '', parent_id: me.id, collection_id: cid, format: view === 'board' ? { board_columns_by: { property: st, type: 'status' } } : {}, query: view === 'calendar' ? { calendar_by: dt } : view === 'timeline' ? { timeline_by: dt } : {}, page_sort: [], alive: true });
  at ? addAfter(at, me) : addBlock(me); for (let i = 0; i < 3; i++) put('block', newBlock('page', cid, {}, 'collection')); return me.id;
}
/** Puts a new block where the caret's block is: replaces it if empty, otherwise adds below. */
export function insertBlock(ref: string, type: string, extra: Partial<Block> = {}): string {
  const r = block(ref)!; const empty = r.type === 'text' && !R.size(r.props.title) && !r.content.length;
  if (TEXTUAL.has(type) && TEXTUAL.has(r.type) && !isPage(r)) { if (empty || !R.size(r.props.title)) { act(() => { turnInto([ref], type, extra.format); return ref; }); if (type === 'toggle' || extra.format?.toggleable) openToggles.set(ref, true); return ref; } }
  let id = ''; const host = isPage(r) ? r.id : r.parent_id;
  flushSync(() => tx(() => {
    if (type === 'columns') { const n = extra.format?.n ?? 2, list = newBlock('column_list', host); id = isPage(r) ? addBlock(list, 0) : addAfter(ref, list); for (let i = 0; i < n; i++) { const c = newBlock('column', list.id, { format: { column_ratio: 1 / n } }); addBlock(c); addBlock(newBlock('text', c.id)); } }
    else if (type === 'table') { const cols = [uid().slice(0, 4), uid().slice(0, 4), uid().slice(0, 4)]; const t = newBlock('table', host, { format: { table_block_column_order: cols, table_block_column_header: true } }); id = isPage(r) ? addBlock(t, 0) : addAfter(ref, t); for (let i = 0; i < 3; i++) addBlock(newBlock('table_row', t.id)); }
    else if (type.startsWith('db:')) { id = createDatabase(block(host)!, type.split(':')[2] !== 'page', type.split(':')[1], isPage(r) ? undefined : ref); }
    else { const n = newBlock(type, host, extra); id = isPage(r) ? addBlock(n, 0) : addAfter(ref, n); }
    if (empty && !isPage(r)) removeBlock(ref);
    const p = block(host)!; if (p.content.at(-1) === id && !TEXTUAL.has(type) && type !== 'page') addBlock(newBlock('text', host));
  }));
  if (type === 'page') open(id); else if (type === 'columns') focus(block(block(id)!.content[0])!.content[0]); else if (type === 'table') { const t = block(id)!; focus(t.content[0] + ':' + t.format.table_block_column_order[0]); } else if (!type.startsWith('db:')) focus(id); return id;
}

/* ── clipboard ────────────────────────────────────────────────── */
interface Tree { b: Block; kids: Tree[] }
const MIME = 'web application/x-ideas-blocks', MIME2 = 'application/x-ideas-blocks';
const treeOf = (id: string): Tree => { const b = block(id)!; return { b, kids: isPage(b) || b.type === 'collection_view' ? [] : b.content.filter(c => block(c)?.alive).map(treeOf) }; };
export function blockMarkdown(id: string, depth = 0, n = 1, deep = false): string {
  const b = block(id); if (!b?.alive) return ''; const pad = '    '.repeat(depth), t = md(b.props.title), kids = (d = depth + 1) => childrenMarkdown(b.content, d, deep); const src = () => b.props.source?.[0]?.[0] ?? b.format.display_source ?? '';
  switch (b.type) {
    case 'header': return `${pad}# ${t}\n` + kids(depth); case 'sub_header': return `${pad}## ${t}\n` + kids(depth); case 'sub_sub_header': return `${pad}### ${t}\n` + kids(depth); case 'header_4': return `${pad}#### ${t}\n` + kids(depth);
    case 'bulleted_list': case 'toggle': return `${pad}- ${t}\n` + kids(); case 'numbered_list': return `${pad}${n}. ${t}\n` + kids(); case 'to_do': return `${pad}- [${R.plain(b.props.checked) === 'Yes' ? 'x' : ' '}] ${t}\n` + kids();
    case 'quote': return t.split('\n').map(l => `${pad}> ${l}\n`).join('') + kids(depth); case 'callout': return `${pad}> ${b.format.page_icon && !/^(http|ideas)/.test(b.format.page_icon) ? b.format.page_icon + ' ' : ''}${t}\n` + kids(depth); case 'divider': return `${pad}---\n`; case 'code': return `${pad}\`\`\`${(R.plain(b.props.language) || '').toLowerCase().replace('plain text', '')}\n${R.plain(b.props.title)}\n${pad}\`\`\`\n`;
    case 'image': return `${pad}![${R.plain(b.props.caption)}](${src()})\n`; case 'bookmark': return `${pad}[${t || R.plain(b.props.link)}](${R.plain(b.props.link)})\n`; case 'equation': return `${pad}$$${R.plain(b.props.title)}$$\n`;
    case 'video': case 'audio': case 'file': case 'pdf': case 'embed': case 'tweet': case 'figma': return `${pad}[${t || b.type}](${src()})\n`; case 'column_list': case 'column': case 'transclusion_container': return kids(depth);
    case 'table': { const cols = (b.format.table_block_column_order ?? []) as string[]; return b.content.map((r, i) => `${pad}| ${cols.map(c => md(block(r)?.props[c]).replace(/\|/g, '\\|')).join(' | ')} |\n` + (i ? '' : `${pad}|${cols.map(() => ' --- ').join('|')}|\n`)).join(''); }
    case 'page': case 'collection_view_page': case 'collection_view': return `${pad}[${title(b) || 'Untitled'}](ideas://page/${b.id})\n`; case 'alias': { const p = block(b.format.alias_pointer?.id); return p ? `${pad}[${title(p)}](ideas://page/${p.id})\n` : ''; }
    default: return `${pad}${t}\n` + kids();
  }
}
const childrenMarkdown = (ids: string[], d: number, deep: boolean) => { let n = 0; return ids.map(i => { n = block(i)?.type === 'numbered_list' ? n + 1 : 0; return blockMarkdown(i, d, n || 1, deep); }).join(''); };
export const pageMarkdown = (id: string) => { const b = block(id)!; let out = `# ${title(b) || 'Untitled'}\n\n`, prev = ''; let n = 0; for (const i of b.content) { const t = block(i)?.type ?? ''; n = t === 'numbered_list' ? n + 1 : 0; if (prev && !(CONTINUE.has(prev) && prev === t)) out += '\n'; out += blockMarkdown(i, 0, n || 1); prev = t; } return out; };
export function md(rt?: RT): string { return (rt ?? []).map(s => { if (R.isAtom(s)) return atomText(s); let t = s[0]; const has = (k: string) => s[1]?.find(d => d[0] === k); if (has('c')) t = '`' + t + '`'; if (has('b')) t = `**${t}**`; if (has('i')) t = `*${t}*`; if (has('s')) t = `~~${t}~~`; const a = has('a'); return a ? `[${t}](${a[1]})` : t; }).join(''); }
export function atomText(s: R_Seg): string { const d = s[1]![0]; if (d[0] === 'p') return `[${title(block(d[1])) || 'Untitled'}](ideas://page/${d[1]})`; if (d[0] === 'u') return '@' + (get('user', d[1])?.name ?? 'Someone'); if (d[0] === 'e') return `$${d[1]}$`; if (d[0] === 'd') return d[1]?.start_date ?? ''; return s[0]; }
type R_Seg = [string, Deco[]?];
const HT: Record<string, string> = { header: 'h1', sub_header: 'h2', sub_sub_header: 'h3', header_4: 'h4', quote: 'blockquote', text: 'p', callout: 'p' };
const treeHTML = (t: Tree): string => { const h = R.toHTML(t.b.props.title), k = t.kids.map(treeHTML).join(''); switch (t.b.type) { case 'bulleted_list': case 'to_do': case 'toggle': return `<ul><li>${h}${k}</li></ul>`; case 'numbered_list': return `<ol><li>${h}${k}</li></ol>`; case 'code': return `<pre><code>${R.esc(R.plain(t.b.props.title))}</code></pre>`; case 'divider': return '<hr>'; case 'image': return `<img src="${R.esc(R.plain(t.b.props.source))}">`; default: { const e = HT[t.b.type] ?? 'div'; return `<${e}>${h}</${e}>${k}`; } } };
export function onCopy(e: ClipboardEvent, cut = false) {
  if (!sel.size || !e.clipboardData) return; e.preventDefault(); const ids = [...sel], trees = ids.map(treeOf); let n = 0;
  e.clipboardData.setData('text/plain', ids.map(i => { n = block(i)?.type === 'numbered_list' ? n + 1 : 0; return blockMarkdown(i, 0, n || 1); }).join('').trimEnd()); e.clipboardData.setData('text/html', `<meta name="ideas" content="${R.esc(JSON.stringify(trees))}">` + trees.map(treeHTML).join('')); if (cut) removeSelected(ids);
}
const plant = (t: Tree, parent: string): string => { if (isPage(t.b) || t.b.type === 'collection_view') { if (block(t.b.id)) return cloneTree(t.b.id, parent, 'block'); } const id = uid(), now = Date.now(); put('block', { ...t.b, id, parent_id: parent, parent_table: 'block', content: [], alive: true, created: now, edited: now, deleted: undefined }); patch('block', id, { content: t.kids.map(k => plant(k, id)) }); return id; };
const T = (type: string, rt: RT, kids: Tree[] = [], x: Partial<Block> = {}): Tree => ({ b: newBlock(type, '', { props: { ...(rt.length ? { title: rt } : {}), ...x.props }, format: x.format ?? {} }), kids });
export function htmlToTrees(html: string): Tree[] {
  const doc = new DOMParser().parseFromString(html, 'text/html'); const out: Tree[] = [];
  const INLINE = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'STRIKE', 'CODE', 'SPAN', 'BR', 'SUB', 'SUP', 'MARK', 'SMALL', 'FONT', 'KBD', 'LABEL', 'TIME', 'ABBR', 'CITE', 'Q']);
  const inline = (n: Node, d: Deco[] = [], pre = false): RT => { const r: RT = []; n.childNodes.forEach(c => { if (c.nodeType === 3) { const t = pre ? c.nodeValue! : c.nodeValue!.replace(/[\s\u00a0]+/g, ' '); if (t) r.push(d.length ? [t, d] : [t]); return; } if (!(c instanceof HTMLElement) || /^(STYLE|SCRIPT|UL|OL|TABLE|IMG|INPUT)$/.test(c.tagName)) return; if (c.dataset.atom) { try { r.push(JSON.parse(c.dataset.atom)); } catch {} return; } if (c.tagName === 'BR') { r.push(['\n']); return; } const x = [...d], add = (k: Deco) => { if (!x.some(y => y[0] === k[0])) x.push(k); }; const st = c.style; if (c.dataset.deco) try { (JSON.parse(c.dataset.deco) as Deco[]).forEach(add); } catch {} if (/^(B|STRONG)$/.test(c.tagName) && st.fontWeight !== 'normal' || +st.fontWeight >= 600 || st.fontWeight === 'bold') add(['b']); if (/^(I|EM)$/.test(c.tagName) || st.fontStyle === 'italic') add(['i']); if (c.tagName === 'U') add(['_']); if (/^(S|DEL|STRIKE)$/.test(c.tagName) || st.textDecoration.includes('line-through')) add(['s']); if (/^(CODE|KBD)$/.test(c.tagName)) add(['c']); if (c.tagName === 'A' && /^(https?|mailto|ideas):/.test(c.getAttribute('href') ?? '')) add(['a', c.getAttribute('href')!]); r.push(...inline(c, x, pre)); }); return r; };
  const trim = (rt: RT): RT => { const r = R.normalize(rt.map(s => [...s] as any)); if (r.length && !R.isAtom(r[0])) r[0][0] = r[0][0].trimStart(); if (r.length && !R.isAtom(r.at(-1)!)) r.at(-1)![0] = r.at(-1)![0].trimEnd(); return r.filter(s => s[0]); };
  const walk = (el: Element, into: Tree[]) => {
    let run: Node[] = []; const flush = () => { if (!run.length) return; const w = document.createElement('div'); run.forEach(x => w.append(x.cloneNode(true))); run = []; const rt = trim(inline(w)); if (rt.length) into.push(T('text', rt)); };
    for (const c of [...el.childNodes]) {
      if (c.nodeType === 3) { run.push(c); continue; } if (!(c instanceof HTMLElement) || /^(STYLE|SCRIPT|META|LINK|TITLE|HEAD)$/.test(c.tagName)) continue;
      if (INLINE.has(c.tagName) && !c.querySelector('p,div,ul,ol,h1,h2,h3,li,table,pre,img')) { run.push(c); continue; } flush(); const tag = c.tagName;
      if (/^H[1-6]$/.test(tag)) { const rt = trim(inline(c)); if (rt.length) into.push(T(['header', 'sub_header', 'sub_sub_header', 'header_4'][Math.min(+tag[1], 4) - 1], rt)); }
      else if (tag === 'P') { const rt = trim(inline(c)); if (rt.length) into.push(T('text', rt)); c.querySelectorAll('img').forEach(i => img(i, into)); }
      else if (tag === 'UL' || tag === 'OL') { for (const li of c.children) { if (li.tagName === 'UL' || li.tagName === 'OL') { const k: Tree[] = []; const w = document.createElement('div'); w.append(li.cloneNode(true)); walk(w, k); (into.at(-1)?.kids ?? into).push(...k); continue; } const box = li.querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox]'); const kids: Tree[] = []; const p = li.querySelector(':scope > p, :scope > div'); const rt = trim(inline(p && !trim(inlineOwn(li)).length ? p : li)); for (const s of li.querySelectorAll(':scope > ul, :scope > ol, :scope > div > ul, :scope > div > ol')) { const w = document.createElement('div'); w.append(s.cloneNode(true)); walk(w, kids); } into.push(T(box ? 'to_do' : tag === 'UL' ? 'bulleted_list' : 'numbered_list', rt, kids, box?.checked || box?.hasAttribute('checked') ? { props: { checked: [['Yes']] } } : {})); } }
      else if (tag === 'BLOCKQUOTE') into.push(T('quote', trim(inline(c)))); else if (tag === 'PRE') into.push(T('code', [[(c.textContent ?? '').replace(/\n$/, '')]], [], { props: { language: [['Plain Text']] } })); else if (tag === 'HR') into.push(T('divider', [])); else if (tag === 'IMG') img(c as HTMLImageElement, into);
      else if (tag === 'TABLE') { const rows = [...(c as HTMLTableElement).rows]; const n = Math.max(0, ...rows.map(r => r.cells.length)); if (n) { const cols = Array.from({ length: n }, (_, i) => 'c' + i); into.push(T('table', [], rows.map(r => ({ b: newBlock('table_row', '', { props: Object.fromEntries([...r.cells].map((x, i) => [cols[i], trim(inline(x))])) }), kids: [] })), { format: { table_block_column_order: cols, table_block_column_header: !!c.querySelector('th') } })); } }
      else walk(c, into);
    } flush();
  };
  const inlineOwn = (el: Element): RT => { const w = document.createElement('div'); el.childNodes.forEach(c => { if (c.nodeType === 3 || c instanceof HTMLElement && INLINE.has(c.tagName)) w.append(c.cloneNode(true)); }); return inline(w); };
  const img = (i: HTMLImageElement, into: Tree[]) => { if (/^(https?|data|ideas):/.test(i.src)) into.push(T('image', [], [], { props: { source: [[i.src]] } })); };
  walk(doc.body, out); return out;
}
export function markdownToTrees(text: string): Tree[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), root: Tree[] = [], stack: { d: number; kids: Tree[] }[] = [{ d: -1, kids: root }]; const inl = (s: string): RT => { let rt: RT = [[s]]; const re = /\*\*(.+?)\*\*|~~(.+?)~~|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*)\*|(https?:\/\/[^\s<>()]+)/g; const out: RT = []; let p = 0, m; while ((m = re.exec(s))) { if (m.index > p) out.push([s.slice(p, m.index)]); out.push(m[1] ? [m[1], [['b']]] : m[2] ? [m[2], [['s']]] : m[3] ? [m[3], [['c']]] : m[4] ? [m[4], [['a', m[5]]]] : m[6] ? [m[6], [['i']]] : [m[7], [['a', m[7]]]]); p = re.lastIndex; } if (p) { if (p < s.length) out.push([s.slice(p)]); rt = out; } return R.normalize(rt); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; if (!l.trim()) continue; const d = /^[\t ]*/.exec(l)![0].replace(/\t/g, '    ').length, s = l.trim(); let m;
    if ((m = /^```(\S*)/.exec(s))) { const body: string[] = []; while (++i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i]); root.push(T('code', [[body.join('\n')]], [], { props: { language: [[m[1] || 'Plain Text']] } })); stack.length = 1; continue; }
    if (/^\|.*\|$/.test(s) && /^\|[\s:|-]+\|$/.test(lines[i + 1]?.trim() ?? '')) { const cells = (x: string) => x.trim().slice(1, -1).split(/(?<!\\)\|/).map(y => y.trim().replace(/\\\|/g, '|')); const head = cells(s), cols = head.map((_, k) => 'c' + k), rows = [head]; i++; while (/^\|.*\|$/.test(lines[i + 1]?.trim() ?? '')) rows.push(cells(lines[++i])); root.push(T('table', [], rows.map(r => ({ b: newBlock('table_row', '', { props: Object.fromEntries(r.slice(0, cols.length).map((x, k) => [cols[k], inl(x)])) }), kids: [] })), { format: { table_block_column_order: cols, table_block_column_header: true } })); stack.length = 1; continue; }
    const t = (m = /^(#{1,6})\s+(.*)/.exec(s)) ? T(['header', 'sub_header', 'sub_sub_header', 'header_4'][Math.min(m[1].length, 4) - 1], inl(m[2])) : (m = /^[-*+]\s+\[([ xX])\]\s*(.*)/.exec(s)) ? T('to_do', inl(m[2]), [], m[1] !== ' ' ? { props: { checked: [['Yes']] } } : {}) : (m = /^[-*+•]\s+(.*)/.exec(s)) ? T('bulleted_list', inl(m[1])) : (m = /^\d+[.)]\s+(.*)/.exec(s)) ? T('numbered_list', inl(m[1])) : (m = /^>\s?(.*)/.exec(s)) ? T('quote', inl(m[1])) : /^([-*_])\1{2,}$/.test(s) ? T('divider', []) : (m = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(s)) ? T('image', [], [], { props: { source: [[m[2]]], ...(m[1] ? { caption: [[m[1]]] } : {}) } }) : T('text', inl(s));
    while (stack.length > 1 && stack.at(-1)!.d >= d) stack.pop(); stack.at(-1)!.kids.push(t); if (CONTINUE.has(t.b.type)) stack.push({ d, kids: t.kids }); else if (d === 0) stack.length = 1;
  }
  return root;
}
export function insertTrees(ref: string, trees: Tree[]) {
  if (!trees.length) return; let ids: string[] = []; const r = block(ref)!;
  flushSync(() => tx(() => { const host = isPage(r) ? r.id : r.parent_id; ids = trees.map(t => plant(t, host)); insertInto(host, ids, isPage(r) ? 0 : block(host)!.content.indexOf(ref) + 1); if (r.type === 'text' && !R.size(r.props.title) && !r.content.length) removeBlock(ref); }));
  const last = block(ids.at(-1)!); if (last && TEXTUAL.has(last.type)) focus(last.id); else selectBlocks(ids);
}
export async function insertFiles(ref: string, files: File[]) {
  for (const f of files) { const s = await api.saveFile(f.name || 'image.png', await f.arrayBuffer()); const type = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : f.type === 'application/pdf' ? 'pdf' : 'file'; insertTrees(ref, [T(type, [[s.name]], [], { props: { source: [[s.url]], size: [[fileSize(s.size)]] } })]); }
}
export const fileSize = (n: number) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
export function onPaste(e: ClipboardEvent, onUrl?: (key: string, url: string, from: number) => void) {
  const d = e.clipboardData; if (!d) return; const c = caret(), ref = c ? splitKey(c.key)[0] : selected().at(-1); if (!ref) return; const inCell = c && splitKey(c.key)[1] !== 'title'; const code = block(ref)?.type === 'code' && c; if (code) return;
  const html = d.getData('text/html'), text = d.getData('text/plain'), files = [...d.files]; e.preventDefault();
  if (files.length && !text && !inCell) return void insertFiles(ref, files);
  const own = /<meta name="ideas" content="([^"]*)"/.exec(html); if (own && !inCell) try { const el = document.createElement('textarea'); el.innerHTML = own[1]; return insertTrees(ref, JSON.parse(el.value)); } catch {}
  if (c && /^https?:\/\/\S+$/.test(text.trim())) { const u = text.trim(); const rt = textOf(c.key), lp = localPage(u); if (c.start !== c.end) { flushSync(() => setText(c.key, R.applyDeco(rt, c.start, c.end, ['a', u], true))); return void focus(c.key, c.end); } replaceText(c.key, c.start, c.end, lp ? [['‣', [['p', lp]]]] : [[u, [['a', u]]]]); if (!lp && !inCell) onUrl?.(c.key, u, c.start); return; }
  let trees = html && !/^\s*<meta[^>]*>\s*<(span|pre)[^>]*>[^<]*<\/(span|pre)>\s*$/i.test(html) ? htmlToTrees(html) : []; if (!trees.length || (trees.length === 1 && trees[0].b.type === 'text' && /\n\s*([-*+]|\d+\.|#{1,4}|```)/.test('\n' + text))) trees = markdownToTrees(text); if (!trees.length) return;
  if (c && (inCell || (trees.length === 1 && trees[0].b.type === 'text' && !trees[0].kids.length))) { const rt = inCell ? [[text.replace(/\n/g, ' ')]] as RT : trees[0].b.props.title; return replaceText(c.key, c.start, c.end, rt); }
  insertTrees(ref, trees);
}
void MIME; void MIME2;
