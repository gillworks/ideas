import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.tsx';
import { block, useBlock, useRecord } from './store.ts';
import { title } from './dbmodel.ts';
import EMOJI from './emoji.ts';

export type Anchor = { x: number; y: number; w?: number; h?: number };
export const rectOf = (e: Element): Anchor => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const Depth = createContext(0);
export function Popover({ at, onClose, children, width, side, className, align }: { at: Anchor; onClose: () => void; children: ReactNode; width?: number; side?: boolean; className?: string; align?: 'end' }) {
  const ref = useRef<HTMLDivElement>(null), d = useContext(Depth); const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const e = ref.current; if (!e) return; const w = e.offsetWidth, h = Math.min(e.scrollHeight + 2, innerHeight * 0.72); const aw = at.w ?? 0, ah = at.h ?? 0; let left = side ? at.x + aw + 2 : align === 'end' ? at.x + aw - w : at.x, top = side ? at.y - 6 : at.y + ah + 4;
      if (left + w > innerWidth - 8) left = side ? at.x - w - 2 : innerWidth - w - 8; if (top + h > innerHeight - 8) top = side ? innerHeight - h - 8 : at.y - h - 4 > 8 ? at.y - h - 4 : Math.max(8, innerHeight - h - 8);
      setPos({ left: Math.max(8, left), top: Math.max(8, top), maxHeight: innerHeight * 0.72 });
    };
    place(); const o = new ResizeObserver(place); if (ref.current) o.observe(ref.current); return () => o.disconnect();
  }, [at.x, at.y, at.w, at.h, side, align]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { const open = document.querySelectorAll('.pop'); if (open[open.length - 1] === ref.current) { e.stopPropagation(); e.preventDefault(); onClose(); } } };
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return createPortal(<Depth.Provider value={d + 1}><div className={'pop-layer'} onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); e.stopPropagation(); onClose(); } }} onContextMenu={e => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }}>
    <div ref={ref} className={'pop ' + (className ?? '')} style={{ width, ...(pos ?? { left: -9999, top: 0 }) }} onMouseDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation(); }}>{children}</div></div></Depth.Provider>, document.body);
}
export interface Item { label: ReactNode; text?: string; icon?: string; left?: ReactNode; hint?: ReactNode; danger?: boolean; checked?: boolean; onPick?: () => void; sub?: (close: () => void) => ReactNode; divider?: boolean; heading?: string; keepOpen?: boolean; disabled?: boolean }
const textOf = (i: Item) => i.text ?? (typeof i.label === 'string' ? i.label : '');
export function Menu({ items, onClose, search, footer, empty }: { items: Item[]; onClose: () => void; search?: string; footer?: ReactNode; empty?: string }) {
  const [q, setQ] = useState(''), [i, setI] = useState(search !== undefined ? 0 : -1), [sub, setSub] = useState<{ at: Anchor; n: number } | null>(null); const box = useRef<HTMLDivElement>(null);
  const shown = items.filter(x => !q || (!x.divider && textOf(x).toLowerCase().includes(q.toLowerCase())));
  const pick = (n: number, el?: Element | null) => { const it = shown[n]; if (!it || it.disabled || it.divider) return; if (it.sub) { const e = el ?? box.current?.querySelector(`[data-n="${n}"]`); if (e) setSub({ at: rectOf(e), n }); return; } it.onPick?.(); if (!it.keepOpen) onClose(); };
  const step = (d: number) => { let n = i; for (let k = 0; k < shown.length; k++) { n = (n + d + shown.length) % shown.length; if (!shown[n].divider && !shown[n].disabled) break; } setI(n); box.current?.querySelector(`[data-n="${n}"]`)?.scrollIntoView({ block: 'nearest' }); };
  const onKey = (e: { key: string; preventDefault(): void }) => { if (e.key === 'ArrowDown') { e.preventDefault(); step(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); } else if (e.key === 'Enter') { e.preventDefault(); pick(i); } };
  useEffect(() => { if (search === undefined) box.current?.focus(); }, []);
  return <div className="menu" ref={box} tabIndex={-1} onKeyDown={onKey}>
    {search !== undefined && <input className="menu-q" autoFocus placeholder={search || 'Search…'} value={q} onChange={e => { setQ(e.target.value); setI(0); }} />}
    {shown.map((x, n) => x.divider ? <div key={n} className="menu-hr" /> : <div key={n}>{x.heading && !q && <div className="menu-h">{x.heading}</div>}
      <div role="menuitem" data-n={n} className={`mi ${n === i ? 'on' : ''} ${x.danger ? 'danger' : ''} ${x.disabled ? 'off' : ''}`} onMouseEnter={() => { setI(n); if (sub && sub.n !== n) setSub(null); }} onClick={e => pick(n, e.currentTarget)}>
        {x.left ?? (x.icon ? <Icon n={x.icon} /> : null)}<span className="mi-l">{x.label}</span>{x.hint && <span className="mi-h">{x.hint}</span>}{x.checked && <Icon n="check" />}{x.sub && <Icon n="chevron" s={13} />}</div></div>)}
    {!shown.length && <div className="menu-none">{empty ?? 'No matches'}</div>}{footer}
    {sub && shown[sub.n]?.sub && <Popover at={sub.at} side onClose={() => setSub(null)}>{shown[sub.n].sub!(() => { setSub(null); onClose(); })}</Popover>}
  </div>;
}
export function useMenu() {
  const [m, setM] = useState<{ at: Anchor; body: (close: () => void) => ReactNode; width?: number; align?: 'end' } | null>(null); const close = () => setM(null);
  const show = (e: { currentTarget: Element } | Anchor, body: ReactNode | Item[] | ((close: () => void) => ReactNode), o: { width?: number; align?: 'end' } = {}) => setM({ at: 'currentTarget' in e ? rectOf(e.currentTarget) : e, body: typeof body === 'function' ? body : Array.isArray(body) && body.length && typeof body[0] === 'object' && body[0] && 'label' in (body[0] as any) ? (c => <Menu items={body as Item[]} onClose={c} />) : () => body as ReactNode, ...o });
  return { show, close, open: !!m, node: m && <Popover at={m.at} width={m.width} align={m.align} onClose={close}>{m.body(close)}</Popover> };
}
export function Btn({ icon, children, onClick, title: t, active, className, disabled }: { icon?: string; children?: ReactNode; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; title?: string; active?: boolean; className?: string; disabled?: boolean }) {
  return <button type="button" className={`btn ${active ? 'active' : ''} ${children ? '' : 'sq'} ${className ?? ''}`} aria-label={t} title={t} disabled={disabled} onClick={onClick} onMouseDown={e => e.preventDefault()}>{icon && <Icon n={icon} />}{children}</button>;
}
export function PageIcon({ icon, size = 18, fallback = 'page' }: { icon?: string | null; size?: number; fallback?: string }) {
  const [bad, setBad] = useState(false); useEffect(() => setBad(false), [icon]);
  if (!icon || bad) return <span className="pi" style={{ width: size, height: size }}><Icon n={fallback} s={size} /></span>;
  if (/^(https?|ideas|data):/.test(icon)) return <span className="pi" style={{ width: size, height: size }}><img src={icon} alt="" draggable={false} onError={() => setBad(true)} style={{ borderRadius: Math.max(3, size / 9) }} /></span>;
  return <span className="pi" style={{ width: size, height: size, fontSize: size * 0.88, lineHeight: size + 'px' }}>{icon}</span>;
}
export const iconOf = (id?: string | null) => { const b = block(id); return b?.format.page_icon; };
export function PageName({ id, size = 18, plain: p }: { id: string; size?: number; plain?: boolean }) {
  const b = useBlock(id), c = useRecord('collection', b?.collection_id); if (!b) return <span className="muted">Missing page</span>;
  return <><PageIcon icon={c?.icon ?? b.format.page_icon} size={size} fallback={b.type.startsWith('collection_view') ? 'db' : 'page'} /><span className={p ? '' : 'pname'}>{title(b) || 'Untitled'}</span></>;
}
export function EmojiPicker({ onPick, onRemove, onFile }: { onPick: (e: string) => void; onRemove?: () => void; onFile?: (f: File) => void }) {
  const [q, setQ] = useState(''), [url, setUrl] = useState(''); const file = useRef<HTMLInputElement>(null);
  const list = useMemo(() => { const s = q.trim().toLowerCase(); return s ? EMOJI.map(g => ({ name: g.name, items: g.items.filter(x => x[1].includes(s)) })).filter(g => g.items.length) : EMOJI; }, [q]);
  return <div className="emoji"><div className="emoji-top"><input autoFocus placeholder="Search emoji…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && list[0]) onPick(list[0].items[0][0]); }} /><Btn title="Random" icon="spark" onClick={() => { const a = EMOJI.flatMap(g => g.items); onPick(a[Math.floor(Math.random() * a.length)][0]); }} />{onRemove && <Btn onClick={onRemove}>Remove</Btn>}</div>
    <div className="emoji-grid">{list.map(g => <div key={g.name}><div className="menu-h">{g.name}</div><div className="emoji-row">{g.items.map(([c, k]) => <button key={c} title={k.split('|')[0]} onClick={() => onPick(c)}>{c}</button>)}</div></div>)}{!list.length && <div className="menu-none">No emoji found</div>}</div>
    {onFile && <div className="emoji-foot"><input placeholder="Paste an image link" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && /^https?:/.test(url)) onPick(url); }} /><Btn onClick={() => file.current?.click()}>Upload</Btn><input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} /></div>}</div>;
}
export const Switch = ({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) => <button type="button" role="switch" aria-checked={on} className={'switch ' + (on ? 'on' : '')} onClick={e => { e.stopPropagation(); onChange(!on); }}><i /></button>;
export const Tag = ({ color, children, onRemove }: { color?: string; children: ReactNode; onRemove?: () => void }) => <span className={'tag t-' + (color ?? 'default')}><span>{children}</span>{onRemove && <button onClick={e => { e.stopPropagation(); onRemove(); }} aria-label="Remove"><Icon n="x" s={11} /></button>}</span>;
export function Prompt({ initial = '', placeholder, onDone, action = 'Save' }: { initial?: string; placeholder?: string; onDone: (v: string) => void; action?: string }) { const [v, set] = useState(initial); return <form className="prompt" onSubmit={e => { e.preventDefault(); onDone(v.trim()); }}><input autoFocus value={v} placeholder={placeholder} onChange={e => set(e.target.value)} onFocus={e => e.target.select()} /><button className="btn primary">{action}</button></form>; }
