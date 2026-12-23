/** Formula language: prop("Name"), literals, + - * / % ^, comparisons, and/or/not, a ? b : c, functions and .method() chaining. */
type Node = { k: 'lit'; v: any } | { k: 'prop'; name: string } | { k: 'call'; fn: string; args: Node[] } | { k: 'list'; items: Node[] } | { k: 'var'; name: string };
type Tok = { t: 'num' | 'str' | 'id' | 'op'; v: string; at: number };
export class FormulaError extends Error {}
function lex(src: string): Tok[] {
  const out: Tok[] = []; const re = /\s+|\/\*[\s\S]*?\*\/|(\d+\.?\d*|\.\d+)|"((?:[^"\\]|\\.)*)"|([\p{L}_][\p{L}\p{N}_]*)|(==|!=|>=|<=|&&|\|\||[-+*\/%^<>()?:,.!\[\]])/uy; let i = 0;
  while (i < src.length) { re.lastIndex = i; const m = re.exec(src); if (!m) throw new FormulaError(`Unexpected "${src[i]}"`); if (m[1]) out.push({ t: 'num', v: m[1], at: i }); else if (m[2] !== undefined) out.push({ t: 'str', v: m[2].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), at: i }); else if (m[3]) out.push({ t: 'id', v: m[3], at: i }); else if (m[4]) out.push({ t: 'op', v: m[4], at: i }); i = re.lastIndex; }
  return out;
}
export function parseFormula(src: string): Node {
  const T = lex(src); let p = 0;
  const is = (v: string) => T[p] && T[p].t !== 'str' && T[p].v === v, eat = (v: string) => is(v) && !!++p, need = (v: string) => { if (!eat(v)) throw new FormulaError(`Expected "${v}"${T[p] ? ` before "${T[p].v}"` : ' at the end'}`); };
  const call = (fn: string, ...args: Node[]): Node => ({ k: 'call', fn, args });
  const bin = (next: () => Node, ops: Record<string, string>) => () => { let l = next(); for (;;) { const o = T[p] && T[p].t !== 'str' ? ops[T[p].v] : undefined; if (!o) return l; p++; l = call(o, l, next()); } };
  const args = () => { const a: Node[] = []; if (!is(')')) do a.push(expr()); while (eat(',')); need(')'); return a; };
  const atom = (): Node => {
    const t = T[p++]; if (!t) throw new FormulaError('The formula ends too early');
    if (t.t === 'num') return { k: 'lit', v: +t.v }; if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.v === '(') { const e = expr(); need(')'); return e; }
    if (t.v === '[') { const items: Node[] = []; if (!is(']')) do items.push(expr()); while (eat(',')); need(']'); return { k: 'list', items }; }
    if (t.t === 'id') {
      if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
      if (t.v === 'prop') { need('('); const n = T[p++]; if (n?.t !== 'str') throw new FormulaError('prop() needs a property name in quotes'); need(')'); return { k: 'prop', name: n.v }; }
      if (eat('(')) return call(t.v, ...args());
      if (t.v === 'pi') return { k: 'lit', v: Math.PI }; if (t.v === 'e') return { k: 'lit', v: Math.E };
      return { k: 'var', name: t.v };
    }
    throw new FormulaError(`Unexpected "${t.v}"`);
  };
  const post = () => { let e = atom(); while (eat('.')) { const n = T[p++]; if (n?.t !== 'id') throw new FormulaError('Expected a function name after "."'); e = eat('(') ? call(n.v, e, ...args()) : call(n.v, e); } return e; };
  const unary = (): Node => eat('-') ? call('unaryMinus', unary()) : eat('+') ? call('toNumber', unary()) : eat('!') || eat('not') ? call('not', unary()) : pow();
  const pow = (): Node => { const l = post(); return eat('^') ? call('pow', l, unary()) : l; };
  const mul = bin(unary, { '*': 'multiply', '/': 'divide', '%': 'mod' }), add = bin(mul, { '+': 'add', '-': 'subtract' });
  const cmp = bin(add, { '>': 'larger', '<': 'smaller', '>=': 'largerEq', '<=': 'smallerEq' }), eq = bin(cmp, { '==': 'equal', '!=': 'unequal' });
  const and = bin(eq, { and: 'and', '&&': 'and' }), or = bin(and, { or: 'or', '||': 'or' });
  const expr = (): Node => { const c = or(); if (!eat('?')) return c; const a = expr(); need(':'); return call('if', c, a, expr()); };
  const r = expr(); if (T[p]) throw new FormulaError(`Unexpected "${T[p].v}"`); return r;
}
export class DateVal { start: Date; end?: Date; time: boolean; constructor(start: Date, end?: Date, time = false) { this.start = start; this.end = end; this.time = time; } }
const num = (v: any): number => typeof v === 'number' ? v : typeof v === 'boolean' ? +v : v instanceof DateVal ? +v.start : v === '' || v == null ? 0 : (n => isNaN(n) ? NaN : n)(parseFloat(String(v).replace(/,/g, '')));
export const show = (v: any): string => v == null ? '' : v instanceof DateVal ? fmt(v.start, v.time ? 'MMM D, YYYY h:mm A' : 'MMM D, YYYY') + (v.end ? ' → ' + fmt(v.end, v.time ? 'MMM D, YYYY h:mm A' : 'MMM D, YYYY') : '') : Array.isArray(v) ? v.map(show).join(', ') : typeof v === 'number' ? (isFinite(v) ? String(+v.toPrecision(15)) : '') : String(v);
const empty = (v: any) => v == null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length);
const truthy = (v: any) => !empty(v);
const D = (v: any): Date | null => v instanceof DateVal ? v.start : v instanceof Date ? v : v ? (d => isNaN(+d) ? null : d)(new Date(v)) : null;
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');
export function fmt(d: Date, f: string): string {
  const h = d.getHours(), h12 = h % 12 || 12;
  const M: Record<string, string> = { YYYY: String(d.getFullYear()), YY: String(d.getFullYear()).slice(2), MMMM: MON[d.getMonth()], MMM: MON[d.getMonth()].slice(0, 3), MM: pad(d.getMonth() + 1), M: String(d.getMonth() + 1), DD: pad(d.getDate()), D: String(d.getDate()), dddd: DAY[d.getDay()], ddd: DAY[d.getDay()].slice(0, 3), HH: pad(h), H: String(h), hh: pad(h12), h: String(h12), mm: pad(d.getMinutes()), m: String(d.getMinutes()), ss: pad(d.getSeconds()), A: h < 12 ? 'AM' : 'PM', a: h < 12 ? 'am' : 'pm' };
  return f.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|A|a/g, (x, lit) => lit ?? M[x]);
}
export function shift(d: Date, n: number, unit: string): Date {
  const r = new Date(d), u = unit.replace(/s$/, '');
  if (u === 'year') r.setFullYear(r.getFullYear() + n); else if (u === 'quarter' || u === 'month') { const day = r.getDate(); r.setDate(1); r.setMonth(r.getMonth() + n * (u === 'quarter' ? 3 : 1)); r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate())); }
  else if (u === 'week') r.setDate(r.getDate() + 7 * n); else if (u === 'day') r.setDate(r.getDate() + n); else r.setTime(+r + n * ({ hour: 36e5, minute: 6e4, second: 1e3, millisecond: 1 }[u] ?? 0)); return r;
}
function between(a: Date, b: Date, unit: string) { const u = unit.replace(/s$/, ''), ms = +a - +b; if (u === 'year' || u === 'quarter' || u === 'month') { let m = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth(); if (m > 0 && +shift(b, m, 'month') > +a) m--; if (m < 0 && +shift(b, m, 'month') < +a) m++; return Math.trunc(m / (u === 'year' ? 12 : u === 'quarter' ? 3 : 1)) || 0; } return Math.trunc(ms / ({ week: 6048e5, day: 864e5, hour: 36e5, minute: 6e4, second: 1e3 }[u] ?? 1)) || 0; }
const flat = (a: any[]) => a.flat(9).filter(x => x != null && x !== '').map(num);
const eqv = (a: any, b: any) => a instanceof DateVal || b instanceof DateVal ? +(D(a) ?? 0) === +(D(b) ?? 0) : Array.isArray(a) || Array.isArray(b) ? show(a) === show(b) : typeof a === 'boolean' || typeof b === 'boolean' ? !!a === !!b : (a ?? '') === (b ?? '') || (typeof a !== typeof b && String(a ?? '') === String(b ?? ''));
const ord = (a: any, b: any) => typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : num(a) - num(b);
const F: Record<string, (...a: any[]) => any> = {
  add: (a, b) => typeof a === 'number' && typeof b === 'number' ? a + b : typeof a === 'string' || typeof b === 'string' ? show(a) + show(b) : num(a) + num(b), subtract: (a, b) => num(a) - num(b), multiply: (a, b) => num(a) * num(b), divide: (a, b) => num(a) / num(b), mod: (a, b) => num(a) % num(b), pow: (a, b) => num(a) ** num(b), unaryMinus: a => -num(a), unaryPlus: num,
  equal: eqv, unequal: (a, b) => !eqv(a, b), larger: (a, b) => ord(a, b) > 0, largerEq: (a, b) => ord(a, b) >= 0, smaller: (a, b) => ord(a, b) < 0, smallerEq: (a, b) => ord(a, b) <= 0, not: a => !truthy(a), empty, length: a => Array.isArray(a) ? a.length : [...show(a)].length,
  concat: (...a) => Array.isArray(a[0]) ? a.flat() : a.map(show).join(''), join: (...a) => Array.isArray(a[0]) ? a[0].map(show).join(show(a[1] ?? ', ')) : a.slice(1).map(show).join(show(a[0])), contains: (a, b) => show(a).includes(show(b)), includes: (a, b) => Array.isArray(a) ? a.some(x => eqv(x, b)) : show(a).includes(show(b)), test: (a, r) => new RegExp(show(r)).test(show(a)), match: (a, r) => show(a).match(new RegExp(show(r), 'g')) ?? [], replace: (a, r, s) => show(a).replace(new RegExp(show(r)), show(s)), replaceAll: (a, r, s) => show(a).replace(new RegExp(show(r), 'g'), show(s)),
  slice: (a, s, e) => Array.isArray(a) ? a.slice(num(s), e === undefined ? undefined : num(e)) : show(a).slice(num(s), e === undefined ? undefined : num(e)), substring: (a, s, e) => show(a).substring(num(s), e === undefined ? undefined : num(e)), lower: a => show(a).toLowerCase(), upper: a => show(a).toUpperCase(), trim: a => show(a).trim(), repeat: (a, n) => show(a).repeat(Math.max(0, Math.min(1000, num(n)))), split: (a, s) => show(a).split(show(s ?? ',')), format: show, toNumber: a => { const n = num(a); return isNaN(n) ? null : n; }, style: a => a, unstyle: a => a, link: a => a,
  abs: a => Math.abs(num(a)), round: (a, n = 0) => { const k = 10 ** num(n); return Math.round((num(a) + Number.EPSILON) * k) / k; }, floor: a => Math.floor(num(a)), ceil: a => Math.ceil(num(a)), sqrt: a => Math.sqrt(num(a)), cbrt: a => Math.cbrt(num(a)), exp: a => Math.exp(num(a)), ln: a => Math.log(num(a)), log10: a => Math.log10(num(a)), log2: a => Math.log2(num(a)), sign: a => Math.sign(num(a)), min: (...a) => Math.min(...flat(a)), max: (...a) => Math.max(...flat(a)), sum: (...a) => flat(a).reduce((x, y) => x + y, 0), mean: (...a) => { const f = flat(a); return f.length ? f.reduce((x, y) => x + y, 0) / f.length : null; }, median: (...a) => { const f = flat(a).sort((x, y) => x - y), m = f.length >> 1; return f.length ? f.length % 2 ? f[m] : (f[m - 1] + f[m]) / 2 : null; },
  now: () => new DateVal(new Date(), undefined, true), today: () => { const d = new Date(); d.setHours(0, 0, 0, 0); return new DateVal(d); }, timestamp: a => +(D(a) ?? NaN), fromTimestamp: a => new DateVal(new Date(num(a)), undefined, true), parseDate: a => { const d = D(/^\d{4}-\d\d-\d\d$/.test(show(a)) ? show(a) + 'T00:00' : show(a)); return d && new DateVal(d, undefined, /T|:/.test(show(a))); },
  dateAdd: (a, n, u) => { const d = D(a); return d && new DateVal(shift(d, num(n), show(u)), undefined, a.time); }, dateSubtract: (a, n, u) => { const d = D(a); return d && new DateVal(shift(d, -num(n), show(u)), undefined, a.time); }, dateBetween: (a, b, u) => { const x = D(a), y = D(b); return x && y ? between(x, y, show(u)) : null; }, dateStart: a => a instanceof DateVal ? new DateVal(a.start, undefined, a.time) : null, dateEnd: a => a instanceof DateVal ? new DateVal(a.end ?? a.start, undefined, a.time) : null, dateRange: (a, b) => { const x = D(a), y = D(b); return x && y ? new DateVal(x, y) : null; }, start: a => F.dateStart(a), end: a => F.dateEnd(a), formatDate: (a, f) => { const d = D(a); return d ? fmt(d, show(f)) : ''; },
  year: a => D(a)?.getFullYear() ?? null, month: a => (d => d ? d.getMonth() + 1 : null)(D(a)), date: a => D(a)?.getDate() ?? null, day: a => (d => d ? d.getDay() || 7 : null)(D(a)), hour: a => D(a)?.getHours() ?? null, minute: a => D(a)?.getMinutes() ?? null, week: a => { const d = D(a); if (!d) return null; const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((+t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); },
  at: (a, i) => (a ?? [])[num(i)], first: a => (a ?? [])[0], last: a => (a ?? []).at?.(-1), reverse: a => [...(a ?? [])].reverse(), unique: a => (a ?? []).filter((x: any, i: number) => a.findIndex((y: any) => eqv(x, y)) === i), flat: a => (a ?? []).flat(), count: a => Array.isArray(a) ? a.length : empty(a) ? 0 : 1, name: show, email: show,
};
export const FUNCTIONS = [...Object.keys(F).filter(f => !['unaryMinus', 'unaryPlus'].includes(f)), 'if', 'ifs', 'and', 'or', 'map', 'filter', 'find', 'some', 'every', 'sort', 'let'].sort();
export function evaluate(n: Node, prop: (name: string) => any, vars: Record<string, any> = {}): any {
  const ev = (x: Node, v = vars) => evaluate(x, prop, v);
  if (n.k === 'lit') return n.v; if (n.k === 'prop') return prop(n.name); if (n.k === 'list') return n.items.map(i => ev(i));
  if (n.k === 'var') { if (n.name in vars) return vars[n.name]; throw new FormulaError(`Unknown name "${n.name}"`); }
  const a = n.args, each = (f: (v: any) => any) => { const l = ev(a[0]); return (Array.isArray(l) ? l : l == null ? [] : [l]) as any[]; };
  switch (n.fn) {
    case 'if': return truthy(ev(a[0])) ? ev(a[1]) : a[2] ? ev(a[2]) : null;
    case 'ifs': for (let i = 0; i + 1 < a.length; i += 2) if (truthy(ev(a[i]))) return ev(a[i + 1]); return a.length % 2 ? ev(a.at(-1)!) : null;
    case 'and': return a.every(x => truthy(ev(x))); case 'or': return a.some(x => truthy(ev(x)));
    case 'let': return a[0]?.k === 'var' ? ev(a[2], { ...vars, [a[0].name]: ev(a[1]) }) : null;
    case 'map': case 'filter': case 'find': case 'some': case 'every': return (each(x => x) as any)[n.fn]((current: any, index: number) => { const r = ev(a[1], { ...vars, current, index }); return n.fn === 'map' ? r : truthy(r); });
    case 'sort': return [...each(x => x)].sort((x, y) => a[1] ? ord(ev(a[1], { ...vars, current: x }), ev(a[1], { ...vars, current: y })) : ord(x, y));
  }
  const f = Object.hasOwn(F, n.fn) ? F[n.fn] : null; if (!f) throw new FormulaError(`Unknown function "${n.fn}"`);
  return f(...a.map(x => ev(x)));
}
