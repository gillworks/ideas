import { useCallback, useSyncExternalStore } from 'react';
import type { Api, Block, Collection, Comment, Kind, Op, RecordOf, RT, User, View, Workspace } from '../shared/types.ts';

export const api: Api = (globalThis as any).api;
export const uid = (): string => crypto.randomUUID();

const maps: { [K in Kind]: Map<string, RecordOf[K]> } = { block: new Map(), collection: new Map(), view: new Map(), user: new Map(), comment: new Map(), workspace: new Map() };
const rowsByCollection = new Map<string, Set<string>>();
const commentsByBlock = new Map<string, Set<string>>();
const subs = new Map<string, Set<() => void>>();
const globalSubs = new Set<() => void>();
let version = 0;

const key = (k: Kind, id: string) => k + ':' + id;
export const get = <K extends Kind>(k: K, id?: string | null): RecordOf[K] | undefined => id ? maps[k].get(id) : undefined;
export const block = (id?: string | null) => get('block', id);
export const all = <K extends Kind>(k: K) => maps[k].values();
export const workspace = (): Workspace => maps.workspace.get('workspace')!;
export const rowIds = (cid: string): string[] => [...(rowsByCollection.get(cid) ?? [])];
export const commentsOf = (bid: string): Comment[] => [...(commentsByBlock.get(bid) ?? [])].map(i => maps.comment.get(i)!).sort((a, b) => a.created - b.created);

function index(k: Kind, before: any, after: any) {
  if (k === 'block') {
    const was = before?.parent_table === 'collection' && before.alive ? before.parent_id : null, now = after?.parent_table === 'collection' && after.alive ? after.parent_id : null;
    if (was !== now) {
      if (was) rowsByCollection.get(was)?.delete(before.id);
      if (now) { if (!rowsByCollection.has(now)) rowsByCollection.set(now, new Set()); rowsByCollection.get(now)!.add(after.id); }
    }
  } else if (k === 'comment') {
    if (before) commentsByBlock.get(before.block_id)?.delete(before.id);
    if (after) { if (!commentsByBlock.has(after.block_id)) commentsByBlock.set(after.block_id, new Set()); commentsByBlock.get(after.block_id)!.add(after.id); }
  }
}
export function ingest(recs: { kind: Kind; json: string }[]) {
  for (const r of recs) { const v = JSON.parse(r.json); index(r.kind, maps[r.kind].get(v.id), v); (maps[r.kind] as Map<string, any>).set(v.id, v); }
  if (!maps.workspace.size) seed();
  version++;
}
function seed() {
  const now = Date.now(), me = uid(), page = uid(), kids: Block[] = [];
  const mk = (type: string, text: string, extra: Partial<Block> = {}): string => { const b: Block = { id: uid(), type, parent_id: page, parent_table: 'block', content: [], props: text ? { title: [[text]] } : {}, format: {}, alive: true, created: now, edited: now, ...extra }; kids.push(b); return b.id; };
  const content = [mk('text', 'Everything here is saved on this Mac as you type.'), mk('sub_header', 'Try it'), mk('to_do', 'Type / for blocks, or @ to link a page'), mk('to_do', 'Drag the handle beside a block to move it'), mk('to_do', 'Press ⌘K to search')];
  tx(() => {
    put('user', { id: me, name: 'Me' }); kids.forEach(b => put('block', b));
    put('block', { id: page, type: 'page', parent_id: 'workspace', parent_table: 'space', content, props: { title: [['Welcome to Ideas']] }, format: { page_icon: '💡' }, alive: true, created: now, edited: now });
    put('workspace', { id: 'workspace', name: 'My workspace', me, pages: [page], favorites: [], recents: [], settings: {} });
  }, { undo: false });
}

/* ── transactions ─────────────────────────────────────────────── */
interface Change { kind: Kind; id: string; before: any; after: any }
interface Entry { changes: Map<string, Change>; tag?: string; time: number; caret?: any }
let current: Map<string, Change> | null = null;
const undoStack: Entry[] = [], redoStack: Entry[] = [];
export const hooks: { caret?: () => any; restore?: (c: any) => void; error?: (e: unknown) => void } = {};

export function put<K extends Kind>(k: K, rec: RecordOf[K]) {
  if (!current) throw new Error('put() outside tx()');
  const id = rec.id, kk = key(k, id), before = maps[k].get(id), c = current.get(kk);
  if (c) c.after = rec; else current.set(kk, { kind: k, id, before, after: rec });
  index(k, before, rec); (maps[k] as Map<string, any>).set(id, rec);
}
export function patch<K extends Kind>(k: K, id: string, p: Partial<RecordOf[K]> | ((r: RecordOf[K]) => Partial<RecordOf[K]>)) {
  const r = maps[k].get(id) as any; if (!r) return;
  const next = { ...r, ...(typeof p === 'function' ? p(r) : p) };
  if (k === 'block') { next.edited = Date.now(); touchPage(id); }
  put(k, next);
}
export const setFormat = (id: string, f: Record<string, any>) => patch('block', id, b => { const n = { ...b.format, ...f }; for (const k in n) if (n[k] === undefined || n[k] === null) delete n[k]; return { format: n }; });
export const setProp = (id: string, p: string, v: RT | undefined) => patch('block', id, b => { const n = { ...b.props }; if (v && v.length) n[p] = v; else delete n[p]; return { props: n }; });
export const setWs = (p: Partial<Workspace> | ((w: Workspace) => Partial<Workspace>)) => patch('workspace', 'workspace', p);

const touched = new Set<string>();
function touchPage(id: string) { const p = pageOf(id); if (p) touched.add(p); }
export function pageOf(id: string): string | null {
  let b = maps.block.get(id), n = 0;
  while (b && n++ < 200) { if (b.type === 'page' || b.type === 'collection_view_page') return b.id; b = b.parent_table === 'block' ? maps.block.get(b.parent_id) : undefined; }
  return null;
}
function notify(changes: Map<string, Change>) {
  version++;
  const called = new Set<() => void>();
  for (const [kk, c] of changes) {
    subs.get(kk)?.forEach(f => called.add(f));
    if (c.kind === 'block') { for (const s of [c.before, c.after]) if (s?.parent_table === 'collection') subs.get('rows:' + s.parent_id)?.forEach(f => called.add(f)); }
    if (c.kind === 'comment') for (const s of [c.before, c.after]) if (s) subs.get('comments:' + s.block_id)?.forEach(f => called.add(f));
  }
  called.forEach(f => f()); globalSubs.forEach(f => f());
}
let queue: Promise<void> = Promise.resolve();
function persist(changes: Map<string, Change>) {
  const ops: Op[] = [...changes.values()].map(c => ({ kind: c.kind, id: c.id, json: c.after ? JSON.stringify(c.after) : null }));
  if (ops.length && api) queue = queue.then(() => api.commit(ops)).catch(e => { console.error('save failed', e); hooks.error?.(e); });
}
export const flushed = () => queue;

export function tx<T>(fn: () => T, opt: { undo?: boolean; tag?: string } = {}): T {
  if (current) return fn();
  current = new Map(); const caret = hooks.caret?.(); let out: T; let changes = current;
  try {
    out = fn();
    for (const p of touched) { const b = maps.block.get(p); if (b && !current.has(key('block', p))) put('block', { ...b, edited: Date.now() }); }
  } catch (e) {
    for (const c of changes.values()) { index(c.kind, c.after, c.before); c.before ? (maps[c.kind] as Map<string, any>).set(c.id, c.before) : maps[c.kind].delete(c.id); }
    throw e;
  } finally { touched.clear(); current = null; }
  for (const [k, c] of changes) if (c.before === c.after) changes.delete(k);
  if (!changes.size) return out;
  if (opt.undo !== false) {
    const top = undoStack.at(-1);
    if (opt.tag && top?.tag === opt.tag && Date.now() - top.time < 900) {
      for (const [k, c] of changes) { const e = top.changes.get(k); e ? (e.after = c.after) : top.changes.set(k, c); } top.time = Date.now();
    } else { undoStack.push({ changes, tag: opt.tag, time: Date.now(), caret }); if (undoStack.length > 400) undoStack.shift(); }
    redoStack.length = 0;
  }
  persist(changes); notify(changes); scheduleSnapshot(changes);
  return out;
}
function replay(from: Entry[], to: Entry[], side: 'before' | 'after') {
  const e = from.pop(); if (!e) return; const caret = hooks.caret?.();
  const out = new Map<string, Change>();
  for (const [k, c] of e.changes) {
    const now = maps[c.kind].get(c.id), next = c[side]; index(c.kind, now, next);
    next ? (maps[c.kind] as Map<string, any>).set(c.id, next) : maps[c.kind].delete(c.id); out.set(k, { kind: c.kind, id: c.id, before: now, after: next });
  }
  to.push({ ...e, tag: undefined }); persist(out); notify(out);
  const target = side === 'before' ? e.caret : caret; if (target) requestAnimationFrame(() => hooks.restore?.(target));
}
export const undo = () => replay(undoStack, redoStack, 'before');
export const redo = () => replay(redoStack, undoStack, 'after');

/* ── page history: a snapshot a few minutes after edits settle ── */
const pending = new Map<string, number>(), lastSnap = new Map<string, number>();
export function pageTree(id: string): Block[] {
  const out: Block[] = []; const walk = (i: string, top: boolean) => { const b = maps.block.get(i); if (!b) return; out.push(b); if (top || (b.type !== 'page' && b.type !== 'collection_view_page')) b.content.forEach(c => walk(c, false)); };
  walk(id, true); return out;
}
function scheduleSnapshot(ch: Map<string, Change>) {
  for (const c of ch.values()) if (c.kind === 'block') {
    const p = pageOf(c.id); if (!p || pending.has(p)) continue;
    const wait = Date.now() - (lastSnap.get(p) ?? 0) > 600_000 ? 20_000 : 600_000;
    pending.set(p, window.setTimeout(() => { pending.delete(p); lastSnap.set(p, Date.now()); api?.snapshot(p, JSON.stringify(pageTree(p))); }, wait));
  }
}

/* ── subscriptions ────────────────────────────────────────────── */
function sub(k: string, f: () => void) { if (!subs.has(k)) subs.set(k, new Set()); subs.get(k)!.add(f); return () => { const s = subs.get(k); s?.delete(f); if (s && !s.size) subs.delete(k); }; }
export function useRecord<K extends Kind>(k: K, id?: string | null): RecordOf[K] | undefined {
  return useSyncExternalStore(useCallback(f => id ? sub(key(k, id), f) : () => {}, [k, id]), () => get(k, id));
}
export const useBlock = (id?: string | null) => useRecord('block', id);
export const useWorkspace = () => useRecord('workspace', 'workspace')!;
const ver = new Map<string, number>();
export function useRows(cid: string): string[] { // re-renders on any change to rows of the collection
  useSyncExternalStore(useCallback(f => sub('rows:' + cid, () => { ver.set(cid, (ver.get(cid) ?? 0) + 1); f(); }), [cid]), () => ver.get(cid) ?? 0);
  return rowIds(cid);
}
export function useComments(bid: string): Comment[] {
  useSyncExternalStore(useCallback(f => sub('comments:' + bid, () => { ver.set('c' + bid, (ver.get('c' + bid) ?? 0) + 1); f(); }), [bid]), () => ver.get('c' + bid) ?? 0);
  return commentsOf(bid);
}
export const useVersion = () => useSyncExternalStore(f => { globalSubs.add(f); return () => globalSubs.delete(f); }, () => version);

/* ── tree operations ──────────────────────────────────────────── */
export const isPage = (b?: Block) => b?.type === 'page' || b?.type === 'collection_view_page';
export function newBlock(type: string, parent: string, extra: Partial<Block> = {}, table: Block['parent_table'] = 'block'): Block {
  const now = Date.now(), me = workspace()?.me;
  return { id: uid(), type, parent_id: parent, parent_table: table, content: [], props: {}, format: {}, alive: true, created: now, edited: now, created_by: me, edited_by: me, ...extra };
}
export function insertInto(parent: string, ids: string[], at: number) {
  patch('block', parent, p => { const c = p.content.filter(x => !ids.includes(x)); c.splice(Math.max(0, Math.min(at, c.length)), 0, ...ids); return { content: c }; });
}
export function addBlock(b: Block, at?: number) { put('block', b); insertInto(b.parent_id, [b.id], at ?? 1e9); return b.id; }
export function addAfter(ref: string, b: Block) { const r = block(ref)!; b.parent_id = r.parent_id; b.parent_table = 'block'; return addBlock(b, (block(r.parent_id)?.content.indexOf(ref) ?? 0) + 1); }
export function detach(id: string) {
  const b = block(id); if (!b) return;
  if (b.parent_table === 'block') patch('block', b.parent_id, p => ({ content: p.content.filter(x => x !== id) }));
  else if (b.parent_table === 'space') setWs(w => ({ pages: w.pages.filter(x => x !== id) }));
}
export const isInside = (id: string, ancestor: string) => { let b = block(id), n = 0; while (b && n++ < 300) { if (b.id === ancestor) return true; b = parentOf(b); } return false; };
export function parentOf(b: Block): Block | undefined { return b.parent_table === 'block' ? block(b.parent_id) : b.parent_table === 'collection' ? block(get('collection', b.parent_id)?.parent_id) : undefined; }
export function removeBlock(id: string) { // soft delete, recoverable with undo or from Trash for pages
  const b = block(id); if (!b) return; detach(id); patch('block', id, { alive: false, deleted: Date.now() }); cleanColumns(b.parent_id);
  setWs(w => w.favorites.includes(id) ? { favorites: w.favorites.filter(f => f !== id) } : {});
}
export function restoreBlock(id: string) {
  const b = block(id); if (!b) return; patch('block', id, { alive: true, deleted: undefined });
  if (b.parent_table === 'collection') { if (!get('collection', b.parent_id)?.alive) { patch('block', id, { parent_table: 'space', parent_id: 'workspace' }); setWs(w => ({ pages: [...w.pages, id] })); } return; }
  const p = b.parent_table === 'block' ? block(b.parent_id) : undefined;
  if (p?.alive) insertInto(p.id, [id], 1e9); else { patch('block', id, { parent_table: 'space', parent_id: 'workspace' }); setWs(w => ({ pages: [...w.pages.filter(x => x !== id), id] })); }
}
export function cleanColumns(id: string) { // drop empty columns; unwrap a list with a single column left
  const c = block(id); if (c?.type !== 'column' || !c.alive) return; const list = block(c.parent_id); if (list?.type !== 'column_list') return;
  if (!c.content.length) { patch('block', list.id, l => ({ content: l.content.filter(x => x !== id) })); patch('block', id, { alive: false }); }
  const left = block(list.id)!.content; if (left.length > 1) { if (!c.content.length) left.forEach(x => setFormat(x, { column_ratio: 1 / left.length })); return; }
  const at = block(list.parent_id)!.content.indexOf(list.id), kids = left.length ? block(left[0])!.content : [];
  patch('block', list.parent_id, p => { const n = [...p.content]; n.splice(at, 1, ...kids); return { content: n }; });
  kids.forEach(k => patch('block', k, { parent_id: list.parent_id })); [list.id, ...left].forEach(x => patch('block', x, { alive: false }));
}
export function moveBlocks(ids: string[], parent: string, at: number, table: Block['parent_table'] = 'block') {
  ids = ids.filter(i => i !== parent && !(table === 'block' && isInside(parent, i))); if (!ids.length) return;
  const olds = new Set(ids.map(i => block(i)!.parent_id));
  if (table === 'block') { const c = block(parent)!.content; at -= ids.filter(i => { const x = c.indexOf(i); return x >= 0 && x < at; }).length; }
  ids.forEach(detach); ids.forEach(i => patch('block', i, { parent_id: parent, parent_table: table }));
  if (table === 'block') insertInto(parent, ids, at); else if (table === 'space') setWs(w => { const p = w.pages.filter(x => !ids.includes(x)); p.splice(at, 0, ...ids); return { pages: p }; });
  olds.forEach(cleanColumns);
}
/** Deep-copies a block with everything under it, including database rows and views. */
export function cloneTree(id: string, parent: string, table: Block['parent_table']): string {
  const b = block(id)!; const nid = uid(), now = Date.now();
  const n: Block = { ...structuredClone(b), id: nid, parent_id: parent, parent_table: table, created: now, edited: now, alive: true, is_template: undefined, content: [] };
  put('block', n);
  if (b.collection_id && b.view_ids) {
    const c = get('collection', b.collection_id), own = c && c.parent_id === b.id; let cid = b.collection_id;
    if (own) {
      cid = uid(); const map = new Map<string, string>(); put('collection', { ...structuredClone(c), id: cid, parent_id: nid, templates: [] });
      for (const r of rowIds(c.id)) map.set(r, cloneTree(r, cid, 'collection'));
      const templates = c.templates.filter(t => block(t)).map(t => { const x = cloneTree(t, cid, 'collection'); patch('block', x, { is_template: true }); return x; }); patch('collection', cid, { templates });
      n.view_ids = b.view_ids.map(v => { const o = get('view', v)!; const vid = uid(); put('view', { ...structuredClone(o), id: vid, parent_id: nid, collection_id: cid, page_sort: o.page_sort.map(p => map.get(p) ?? p) }); return vid; });
    } else n.view_ids = b.view_ids.map(v => { const vid = uid(); put('view', { ...structuredClone(get('view', v)!), id: vid, parent_id: nid }); return vid; });
    put('block', { ...n, collection_id: cid });
  }
  patch('block', nid, { content: b.content.filter(c => block(c)?.alive).map(c => cloneTree(c, nid, 'block')) });
  return nid;
}
export type { Block, Collection, Comment, RT, User, View, Workspace };
