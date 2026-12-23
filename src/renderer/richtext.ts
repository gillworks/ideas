import type { Deco, RT, Seg } from '../shared/types.ts';
export const ATOM = '‣';
export const plain = (rt?: RT): string => rt ? rt.map(s => s[0]).join('') : '';
export const len = (rt?: RT) => rt ? rt.reduce((n, s) => n + s[0].length, 0) : 0;
export const isAtom = (s: Seg) => !!s[1]?.some(d => d[0] === 'p' || d[0] === 'u' || d[0] === 'd' || d[0] === 'e' || d[0] === 'eoi') && (s[0] === ATOM || s[1]!.some(d => d[0] === 'e'));
const same = (a?: Deco[], b?: Deco[]) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());
export function normalize(rt: RT): RT {
  const out: RT = [];
  for (const s of rt) {
    if (!s[0]) continue; const d = s[1]?.length ? s[1] : undefined, last = out.at(-1);
    if (last && !isAtom(s) && !isAtom(last) && same(last[1], d)) last[0] += s[0]; else out.push(d ? [s[0], d] : [s[0]]);
  }
  return out;
}
/* Offsets treat an atom (mention, date, equation) as one unit. */
const slen = (s: Seg) => isAtom(s) ? 1 : s[0].length;
export const size = (rt: RT = []) => rt.reduce((n, s) => n + slen(s), 0);
export function slice(rt: RT = [], from: number, to = Infinity): RT {
  const out: RT = []; let p = 0;
  for (const s of rt) { const l = slen(s), a = Math.max(from - p, 0), b = Math.min(to - p, l); if (a < b) out.push(isAtom(s) ? s : s[1] ? [s[0].slice(a, b), s[1]] : [s[0].slice(a, b)]); p += l; }
  return normalize(out);
}
export const concat = (...r: (RT | undefined)[]) => normalize(r.flatMap(x => (x ?? []).map(s => [...s] as Seg)));
export const splice = (rt: RT = [], from: number, to: number, ins: RT = []) => concat(slice(rt, 0, from), ins, slice(rt, to));
export const hasDeco = (rt: RT = [], from: number, to: number, kind: string) => { const s = slice(rt, from, to); return s.length > 0 && s.every(x => x[1]?.some(d => d[0] === kind)); };
export function applyDeco(rt: RT = [], from: number, to: number, deco: Deco, on: boolean): RT {
  const mid = slice(rt, from, to).map(s => { const d = (s[1] ?? []).filter(x => x[0] !== deco[0]); if (on) d.push(deco); return (d.length ? [s[0], d] : [s[0]]) as Seg; });
  return concat(slice(rt, 0, from), mid, slice(rt, to));
}
export const decosAt = (rt: RT = [], at: number): Deco[] => (slice(rt, Math.max(0, at - 1), at)[0]?.[1] ?? []).filter(d => 'bisc_ah'.includes(d[0]));

/* ── DOM ─────────────────────────────────────────────────────── */
const CLS: Record<string, string> = { b: 'rb', i: 'ri', s: 'rs', c: 'rc', _: 'ru', m: 'rm' };
export type AtomRenderer = (s: Seg) => { html: string; cls: string };
let renderAtom: AtomRenderer = s => ({ html: s[0], cls: 'atom' });
export const setAtomRenderer = (f: AtomRenderer) => { renderAtom = f; };
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function toHTML(rt: RT = []): string {
  return rt.map(s => {
    if (isAtom(s)) { const a = renderAtom(s); return `<span class="${a.cls}" contenteditable="false" data-atom="${esc(JSON.stringify(s))}">${a.html}</span>`; }
    const t = esc(s[0]); if (!s[1]?.length) return t;
    const cls: string[] = []; let href = '';
    for (const d of s[1]) { if (CLS[d[0]]) cls.push(CLS[d[0]]); else if (d[0] === 'h') cls.push('h-' + String(d[1]).replace('_background', '-bg')); else if (d[0] === 'a') { href = String(d[1]); cls.push('ra'); } }
    const data = `class="${cls.join(' ')}" data-deco="${esc(JSON.stringify(s[1]))}"`;
    return href ? `<a ${data} href="${esc(href)}" draggable="false">${t}</a>` : `<span ${data}>${t}</span>`;
  }).join('');
}
export function render(el: HTMLElement, rt: RT = []) { const h = toHTML(rt); el.innerHTML = plain(rt).endsWith('\n') ? h + '<br data-tail="1">' : h; }
export function parse(el: Node): RT {
  const out: RT = [];
  const walk = (n: Node, d?: Deco[]) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { const t = c.nodeValue!.replace(/\u200b/g, ''); if (t) out.push(d ? [t, d] : [t]); continue; }
      if (!(c instanceof HTMLElement)) continue;
      if (c.dataset.atom) { out.push(JSON.parse(c.dataset.atom)); continue; }
      if (c.tagName === 'BR') { if (!c.dataset.tail && (c.nextSibling || n !== el)) out.push(['\n']); continue; }
      walk(c, c.dataset.deco ? JSON.parse(c.dataset.deco) : d);
    }
  };
  walk(el); return normalize(out);
}
const units = (n: Node): number => { if (n.nodeType === 3) return n.nodeValue!.replace(/\u200b/g, '').length; if (n instanceof HTMLElement) { if (n.dataset.atom) return 1; if (n.tagName === 'BR') return n.dataset.tail ? 0 : 1; } let k = 0; n.childNodes.forEach(c => { k += units(c); }); return k; };
export function offsetOf(el: HTMLElement, node: Node, off: number): number {
  if (!el.contains(node)) return 0;
  const atom = (node.nodeType === 1 ? node as HTMLElement : node.parentElement)?.closest<HTMLElement>('[data-atom]');
  if (atom && el.contains(atom)) { node = atom.parentNode!; off = [...node.childNodes].indexOf(atom) + 1; }
  let k = 0;
  if (node.nodeType === 3) k = node.nodeValue!.slice(0, off).replace(/\u200b/g, '').length; else for (let i = 0; i < off; i++) k += node.childNodes[i] ? units(node.childNodes[i]) : 0;
  for (let n: Node = node; n !== el; n = n.parentNode!) for (let p = n.previousSibling; p; p = p.previousSibling) k += units(p);
  return k;
}
export function pointAt(el: HTMLElement, at: number): [Node, number] {
  let left = at;
  const go = (n: Node): [Node, number] | null => {
    for (let i = 0; i < n.childNodes.length; i++) {
      const c = n.childNodes[i], u = units(c);
      if (c.nodeType === 3) { if (left <= u) return [c, left]; left -= u; }
      else if (c instanceof HTMLElement && (c.dataset.atom || c.tagName === 'BR')) { if (left === 0) return [n, i]; left -= u; if (left === 0 && (i === n.childNodes.length - 1 || (n.childNodes[i + 1] as HTMLElement)?.dataset?.atom)) return [n, i + 1]; }
      else { if (left <= u) { const r = go(c); if (r) return r; } else left -= u; }
    }
    return null;
  };
  return go(el) ?? [el, el.childNodes.length];
}
export function selection(el: HTMLElement): { start: number; end: number } | null {
  const s = getSelection(); if (!s?.rangeCount) return null; const r = s.getRangeAt(0); if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  return { start: offsetOf(el, r.startContainer, r.startOffset), end: offsetOf(el, r.endContainer, r.endOffset) };
}
export function select(el: HTMLElement, start: number, end = start) {
  el.focus({ preventScroll: true }); const r = document.createRange(); r.setStart(...pointAt(el, start)); r.setEnd(...pointAt(el, end)); const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
}
/** Inline markdown typed by the user: returns the rewritten text when a closing marker was just typed. */
export function inlineMarkdown(rt: RT, caret: number): { rt: RT; caret: number; style: string } | null {
  const before = slice(rt, 0, caret);
  const t = before.map(s => isAtom(s) ? ATOM : s[0]).join('');
  const rules: [RegExp, Deco][] = [[/\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, ['b']], [/~~([^~]+)~~$/, ['s']], [/`([^`]+)`$/, ['c']], [/(?<![*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, ['i']], [/(?<![_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, ['i']], [/\$\$([^$]+)\$\$$/, ['e']]];
  for (const [re, d] of rules) {
    const m = re.exec(t); if (!m) continue; const a = caret - m[0].length, w = (m[0].length - m[1].length) / 2;
    if (d[0] === 'e') return { rt: splice(rt, a, caret, [[m[1], [['e', m[1]]]]]), caret: a + 1, style: 'e' };
    const inner = applyDeco(slice(rt, a + w, caret - w), 0, m[1].length, d, true); return { rt: splice(rt, a, caret, inner), caret: a + m[1].length, style: d[0] };
  }
  const link = /\[([^\]]+)\]\((https?:[^)\s]+)\)$/.exec(t); if (link) { const a = caret - link[0].length; return { rt: splice(rt, a, caret, [[link[1], [['a', link[2]]]]]), caret: a + link[1].length, style: 'a' }; }
  return null;
}
