import { useSyncExternalStore } from 'react';
import { block, get, setWs, tx, workspace } from './store.ts';
export interface Tab { id: string; stack: string[]; at: number }
interface Nav { tabs: Tab[]; active: string; peek: string | null; search: boolean; settings: boolean; trash: boolean; sidebar: boolean; find: boolean; toast: { text: string; undo?: boolean; n: number } | null }
const saved = (() => { try { return JSON.parse(localStorage.getItem('nav') ?? ''); } catch { return null; } })();
let state: Nav = { tabs: saved?.tabs ?? [], active: saved?.active ?? '', peek: null, search: false, settings: false, trash: false, sidebar: saved?.sidebar ?? true, find: false, toast: null };
const subs = new Set<() => void>();
export const nav = () => state;
export function setNav(p: Partial<Nav>) { state = { ...state, ...p }; localStorage.setItem('nav', JSON.stringify({ tabs: state.tabs.map(t => ({ ...t, stack: t.stack.slice(-50), at: Math.min(t.at, 49, t.stack.length - 1) })), active: state.active, sidebar: state.sidebar })); subs.forEach(f => f()); }
export const useNav = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);
export const currentTab = () => state.tabs.find(t => t.id === state.active);
export const currentPage = (n: Nav = state) => { const t = n.tabs.find(x => x.id === n.active); return t?.stack[t.at]; };
export function boot() {
  const ok = (i: string) => !!block(i)?.alive; let tabs = state.tabs.map(t => { const s = t.stack.filter(ok); return { ...t, stack: s, at: s.length - 1 }; }).filter(t => t.stack.length);
  if (!tabs.length) { const p = workspace().pages.find(ok); if (p) tabs = [{ id: 't1', stack: [p], at: 0 }]; }
  setNav({ tabs, active: tabs.some(t => t.id === state.active) ? state.active : tabs[0]?.id ?? '' });
}
function visited(id: string) { tx(() => setWs(w => ({ recents: [id, ...w.recents.filter(r => r !== id)].slice(0, 30) })), { undo: false }); }
export function open(id: string, how: 'here' | 'tab' | 'peek' = 'here') {
  const b = block(id); if (!b) return toast('That page is no longer in this workspace');
  if (how === 'peek') { setNav({ peek: id }); return visited(id); }
  const t = currentTab();
  if (how === 'tab' || !t) { const n = { id: 't' + Date.now(), stack: [id], at: 0 }; setNav({ tabs: [...state.tabs, n], active: n.id, peek: null, search: false }); }
  else if (t.stack[t.at] === id) setNav({ peek: null, search: false });
  else { const stack = [...t.stack.slice(0, t.at + 1), id]; setNav({ tabs: state.tabs.map(x => x === t ? { ...t, stack, at: stack.length - 1 } : x), peek: null, search: false }); }
  visited(id);
}
export function go(d: number) { const t = currentTab(); if (!t) return; let at = t.at + d; while (t.stack[at] && !block(t.stack[at])?.alive) at += d; if (t.stack[at]) setNav({ tabs: state.tabs.map(x => x === t ? { ...t, at } : x), peek: null }); }
export function closeTab(id = state.active) { const i = state.tabs.findIndex(t => t.id === id); if (i < 0) return; if (state.tabs.length === 1) return window.close(); const tabs = state.tabs.filter(t => t.id !== id); setNav({ tabs, active: id === state.active ? tabs[Math.min(i, tabs.length - 1)].id : state.active }); }
export function cycleTab(d: number) { const i = state.tabs.findIndex(t => t.id === state.active); setNav({ active: state.tabs[(i + d + state.tabs.length) % state.tabs.length]?.id ?? '' }); }
let n = 0;
export function toast(text: string, undo = false) { const k = ++n; setNav({ toast: { text, undo, n: k } }); setTimeout(() => { if (state.toast?.n === k) setNav({ toast: null }); }, 4500); }
/** Page id from an ideas://page link, when that page exists here. */
export function localPage(url: string): string | null {
  const m = /([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})(?=$|[?#/])/i.exec(url.split(/[?#]/)[0]); if (!m || !/^(\/|ideas:)/.test(url)) return null;
  const id = m.slice(1, 6).join('-').toLowerCase(); const b = block(id); return b && (b.type === 'page' || b.type.startsWith('collection_view')) ? id : get('collection', id)?.parent_id ?? null;
}
