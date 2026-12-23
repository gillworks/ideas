import type { Block, Collection, Option, Prop, RT, View } from '../shared/types.ts';
import { block, get, rowIds, workspace } from './store.ts';
import { plain } from './richtext.ts';
import { DateVal, evaluate, fmt, FormulaError, parseFormula, shift, show } from './formula.ts';

export const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'teal', 'blue', 'purple', 'pink', 'red'];
export const PROP_TYPES: [string, string][] = [['text', 'Text'], ['number', 'Number'], ['select', 'Select'], ['multi_select', 'Multi-select'], ['status', 'Status'], ['date', 'Date'], ['person', 'Person'], ['file', 'Files & media'], ['checkbox', 'Checkbox'], ['url', 'URL'], ['email', 'Email'], ['phone_number', 'Phone'], ['formula', 'Formula'], ['relation', 'Relation'], ['rollup', 'Rollup'], ['created_time', 'Created time'], ['created_by', 'Created by'], ['last_edited_time', 'Last edited time'], ['last_edited_by', 'Last edited by'], ['auto_increment_id', 'ID']];
export const typeName = (t: string) => t === 'title' ? 'Title' : PROP_TYPES.find(p => p[0] === t)?.[1] ?? t.replace(/_/g, ' ');
export const READONLY = new Set(['formula', 'rollup', 'created_time', 'created_by', 'last_edited_time', 'last_edited_by', 'auto_increment_id', 'last_visited_time', 'location']);

/* ── values ───────────────────────────────────────────────────── */
export interface DateValue { type: string; start_date: string; start_time?: string; end_date?: string; end_time?: string; time_zone?: string; reminder?: any }
export const dateOf = (rt?: RT): DateValue | null => { for (const s of rt ?? []) for (const d of s[1] ?? []) if (d[0] === 'd') return d[1]; return null; };
export const dateRT = (d: DateValue | null): RT | undefined => d ? [['‣', [['d', { ...d, type: 'date' + (d.start_time ? 'time' : '') + (d.end_date ? 'range' : '') }]]]] : undefined;
export const idsOf = (rt: RT | undefined, kind: 'p' | 'u'): string[] => (rt ?? []).flatMap(s => (s[1] ?? []).filter(d => d[0] === kind).map(d => String(d[1])));
export const idsRT = (ids: string[], kind: 'p' | 'u'): RT => ids.flatMap((i, n) => [...(n ? [[',']] : []), ['‣', [[kind, i]]]] as RT);
export const filesOf = (rt?: RT): { name: string; url: string }[] => (rt ?? []).filter(s => s[1]?.some(d => d[0] === 'a')).map(s => ({ name: s[0], url: String(s[1]!.find(d => d[0] === 'a')![1]) }));
export const filesRT = (f: { name: string; url: string }[]): RT => f.flatMap((x, n) => [...(n ? [[',']] : []), [x.name, [['a', x.url]]]] as RT);
export const tagsOf = (rt?: RT): string[] => plain(rt).split(',').map(s => s.trim()).filter(Boolean);
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const toDate = (day: string, time?: string) => new Date(`${day}T${time ?? '00:00'}`);
export function dateText(d: DateValue | null, style?: string): string {
  if (!d?.start_date) return '';
  const one = (day: string, time?: string) => {
    const x = toDate(day, time); if (isNaN(+x)) return day;
    const diff = Math.round((+toDate(day) - +toDate(isoDay(new Date()))) / 864e5);
    const base = style === 'relative' && Math.abs(diff) < 2 ? ['Yesterday', 'Today', 'Tomorrow'][diff + 1] : fmt(x, style && style !== 'relative' ? style : 'MMM D, YYYY');
    return base + (time ? ' ' + fmt(x, 'h:mm A') : '');
  };
  return one(d.start_date, d.start_time) + (d.end_date ? ' → ' + one(d.end_date, d.end_time) : '');
}
const CUR: Record<string, [string, number]> = { dollar: ['$', 2], euro: ['€', 2], pound: ['£', 2], yen: ['¥', 0], rupee: ['₹', 2], won: ['₩', 0], yuan: ['CN¥', 2], canadian_dollar: ['CA$', 2], australian_dollar: ['A$', 2], real: ['R$', 2], franc: ['CHF ', 2], ruble: ['₽', 2], singapore_dollar: ['S$', 2], new_zealand_dollar: ['NZ$', 2], hong_kong_dollar: ['HK$', 2], mexican_peso: ['MX$', 2] };
export function numText(n: number | null, format?: string): string {
  if (n === null || !isFinite(n)) return ''; const f = format ?? 'number';
  if (CUR[f]) return (n < 0 ? '-' : '') + CUR[f][0] + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: CUR[f][1], maximumFractionDigits: CUR[f][1] });
  if (f === 'percent') return (n * 100).toLocaleString('en-US', { maximumFractionDigits: 10 }) + '%';
  if (f === 'number_with_commas') return n.toLocaleString('en-US', { maximumFractionDigits: 10 }); return String(n);
}
export const title = (b?: Block): string => { if (!b) return ''; if (b.type.startsWith('collection_view')) { const c = get('collection', b.collection_id); return plain(c?.name).trim() || plain(b.props.title); } return plain(b.props.title); };
export const userName = (id?: string) => get('user', id)?.name ?? 'Unknown';

const parsed = new Map<string, any>();
let depth = 0;
/** The computed JS value of a property, used by formulas, filters, sorting and grouping. */
export function value(row: Block, pid: string, c: Collection): any {
  const p = c.schema[pid]; if (!p) return null; const rt = row.props[pid], s = plain(rt);
  switch (p.type) {
    case 'number': return s === '' ? null : Number(s.replace(/[^0-9.eE+-]/g, ''));
    case 'checkbox': return s === 'Yes';
    case 'multi_select': return tagsOf(rt);
    case 'date': { const d = dateOf(rt); return d?.start_date ? new DateVal(toDate(d.start_date, d.start_time), d.end_date ? toDate(d.end_date, d.end_time) : undefined, !!d.start_time) : null; }
    case 'person': return idsOf(rt, 'u').map(userName);
    case 'relation': return idsOf(rt, 'p').map(i => block(i)).filter(b => b?.alive).map(b => title(b));
    case 'file': return filesOf(rt).map(f => f.name);
    case 'created_time': return new DateVal(new Date(row.created), undefined, true); case 'last_edited_time': return new DateVal(new Date(row.edited), undefined, true);
    case 'created_by': return userName(row.created_by); case 'last_edited_by': return userName(row.edited_by);
    case 'auto_increment_id': return s ? Number(s) : null;
    case 'formula': {
      const src = p.formula_text ?? ''; if (!src.trim()) return null; if (depth > 12) return null;
      let ast = parsed.get(src); if (!ast) { ast = parseFormula(src); parsed.set(src, ast); }
      depth++; try { return evaluate(ast, name => { const id = Object.keys(c.schema).find(k => c.schema[k].name === name); if (!id) throw new FormulaError(`There is no property called "${name}"`); const v = value(row, id, c); return v ?? (['text', 'title', 'select', 'status', 'url', 'email', 'phone_number'].includes(c.schema[id].type) ? '' : v); }); } finally { depth--; }
    }
    case 'rollup': {
      const rel = p.relation_property && c.schema[p.relation_property]; if (!rel) return s || null; const tc = get('collection', rel.collection_id); if (!tc || !p.target_property || depth > 12) return null;
      const rows = idsOf(row.props[p.relation_property!], 'p').map(i => block(i)).filter((b): b is Block => !!b?.alive);
      depth++; try { return calc(p.aggregation ?? 'show_original', rows, p.target_property, tc, true); } finally { depth--; }
    }
    default: return s;
  }
}
export function safeValue(row: Block, pid: string, c: Collection): any { try { return value(row, pid, c); } catch { return null; } }
export function valueText(row: Block, pid: string, c: Collection): string {
  const p = c.schema[pid]; if (!p) return ''; const v = safeValue(row, pid, c);
  if (p.type === 'date') return dateText(dateOf(row.props[pid]), p.date_format); if (typeof v === 'number') return numText(v, p.number_format); if (typeof v === 'boolean') return v ? 'Yes' : 'No'; return show(v);
}
export const isEmpty = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/* ── calculations ─────────────────────────────────────────────── */
export const CALCS: [string, string, string?][] = [['none', 'None'], ['count', 'Count all'], ['count_values', 'Count values'], ['unique', 'Count unique'], ['empty', 'Count empty'], ['not_empty', 'Count not empty'], ['percent_empty', 'Percent empty'], ['percent_not_empty', 'Percent not empty'], ['checked', 'Checked', 'checkbox'], ['unchecked', 'Unchecked', 'checkbox'], ['percent_checked', 'Percent checked', 'checkbox'], ['sum', 'Sum', 'number'], ['average', 'Average', 'number'], ['median', 'Median', 'number'], ['min', 'Min', 'number'], ['max', 'Max', 'number'], ['range', 'Range', 'number'], ['earliest_date', 'Earliest date', 'date'], ['latest_date', 'Latest date', 'date'], ['date_range', 'Date range', 'date']];
export function calc(kind: string, rows: Block[], pid: string, c: Collection, raw = false): any {
  const vals = rows.map(r => safeValue(r, pid, c)), full = vals.filter(v => !isEmpty(v)), nums = vals.flat().filter((v): v is number => typeof v === 'number' && isFinite(v)), dates = vals.flat().filter((v): v is DateVal => v instanceof DateVal);
  const pct = (n: number) => rows.length ? Math.round(1000 * n / rows.length) / 10 + '%' : ''; const N = (n: number) => raw ? n : numText(+n.toPrecision(12), c.schema[pid]?.number_format); const sorted = [...nums].sort((a, b) => a - b), m = sorted.length >> 1; const ds = dates.map(d => +d.start).sort((a, b) => a - b);
  switch (kind) {
    case 'show_original': return full.flat(); case 'show_unique': return [...new Set(full.flat().map(show))];
    case 'count': return rows.length; case 'count_values': return full.flat().length; case 'unique': return new Set(full.flat().map(show)).size;
    case 'empty': return rows.length - full.length; case 'not_empty': return full.length; case 'percent_empty': return pct(rows.length - full.length); case 'percent_not_empty': return pct(full.length);
    case 'checked': return vals.filter(v => v === true).length; case 'unchecked': return vals.filter(v => v !== true).length; case 'percent_checked': return pct(vals.filter(v => v === true).length); case 'percent_unchecked': return pct(vals.filter(v => v !== true).length);
    case 'sum': return N(nums.reduce((a, b) => a + b, 0)); case 'average': return nums.length ? N(nums.reduce((a, b) => a + b, 0) / nums.length) : ''; case 'median': return nums.length ? N(sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2) : ''; case 'min': return nums.length ? N(sorted[0]) : ''; case 'max': return nums.length ? N(sorted.at(-1)!) : ''; case 'range': return nums.length ? N(sorted.at(-1)! - sorted[0]) : '';
    case 'earliest_date': return ds.length ? raw ? new DateVal(new Date(ds[0])) : fmt(new Date(ds[0]), 'MMM D, YYYY') : ''; case 'latest_date': return ds.length ? raw ? new DateVal(new Date(ds.at(-1)!)) : fmt(new Date(ds.at(-1)!), 'MMM D, YYYY') : ''; case 'date_range': return ds.length ? Math.round((ds.at(-1)! - ds[0]) / 864e5) + ' days' : '';
  } return '';
}

/* ── filters ──────────────────────────────────────────────────── */
export interface Rule { property: string; filter: { operator: string; value?: any } }
export interface Group { operator: 'and' | 'or'; filters: (Rule | Group)[] }
const TEXT: [string, string, boolean?][] = [['string_contains', 'contains'], ['string_does_not_contain', 'does not contain'], ['string_is', 'is'], ['string_is_not', 'is not'], ['string_starts_with', 'starts with'], ['string_ends_with', 'ends with'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const ENUM: typeof TEXT = [['enum_is', 'is'], ['enum_is_not', 'is not'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const MULTI: typeof TEXT = [['enum_contains', 'contains'], ['enum_does_not_contain', 'does not contain'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const NUM: typeof TEXT = [['number_equals', '='], ['number_does_not_equal', '≠'], ['number_greater_than', '>'], ['number_less_than', '<'], ['number_greater_than_or_equal_to', '≥'], ['number_less_than_or_equal_to', '≤'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const DATE: typeof TEXT = [['date_is', 'is'], ['date_is_before', 'is before'], ['date_is_after', 'is after'], ['date_is_on_or_before', 'is on or before'], ['date_is_on_or_after', 'is on or after'], ['date_is_within', 'is within'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const PERSON: typeof TEXT = [['person_contains', 'contains'], ['person_does_not_contain', 'does not contain'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
const REL: typeof TEXT = [['relation_contains', 'contains'], ['relation_does_not_contain', 'does not contain'], ['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]];
export function operators(p: Prop): typeof TEXT {
  switch (p.type) { case 'number': case 'auto_increment_id': return NUM; case 'select': case 'status': return ENUM; case 'multi_select': return MULTI; case 'checkbox': return [['checkbox_is', 'is']]; case 'date': case 'created_time': case 'last_edited_time': return DATE; case 'person': case 'created_by': case 'last_edited_by': return PERSON; case 'relation': return REL; case 'file': return [['is_empty', 'is empty', true], ['is_not_empty', 'is not empty', true]]; default: return TEXT; }
}
export const WITHIN: [string, string][] = [['the_past_week', 'the past week'], ['the_past_month', 'the past month'], ['the_past_year', 'the past year'], ['this_week', 'this week'], ['the_next_week', 'the next week'], ['the_next_month', 'the next month'], ['the_next_year', 'the next year']];
export const RELATIVE: [string, string][] = [['today', 'today'], ['tomorrow', 'tomorrow'], ['yesterday', 'yesterday'], ['one_week_ago', 'one week ago'], ['one_week_from_now', 'one week from now'], ['one_month_ago', 'one month ago'], ['one_month_from_now', 'one month from now']];
const day0 = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
function resolveDay(v: any): Date | null {
  const x = v?.value; if (x && typeof x === 'object' && x.start_date) return toDate(x.start_date);
  const t = day0(); switch (x) { case 'today': return t; case 'tomorrow': return shift(t, 1, 'day'); case 'yesterday': return shift(t, -1, 'day'); case 'one_week_ago': return shift(t, -1, 'week'); case 'one_week_from_now': return shift(t, 1, 'week'); case 'one_month_ago': return shift(t, -1, 'month'); case 'one_month_from_now': return shift(t, 1, 'month'); } return null;
}
function within(v: any): [Date, Date] | null {
  const t = day0(), m = /^the_(past|next)_(week|month|year)$/.exec(v?.value ?? ''); if (m) return m[1] === 'past' ? [shift(t, -1, m[2]), shift(t, 1, 'day')] : [t, shift(shift(t, 1, m[2]), 1, 'day')];
  if (v?.value === 'this_week') { const s = shift(t, -((t.getDay() + 6) % 7), 'day'); return [s, shift(s, 7, 'day')]; } return null;
}
export function matches(row: Block, f: Rule | Group | undefined, c: Collection): boolean {
  if (!f) return true;
  if ('filters' in f) { const r = f.filters.filter(Boolean); return !r.length || (f.operator === 'or' ? r.some(x => matches(row, x, c)) : r.every(x => matches(row, x, c))); }
  const p = c.schema[f.property]; if (!p || !f.filter) return true; const op = f.filter.operator, V = f.filter.value, v = safeValue(row, f.property, c);
  if (op === 'is_empty') return isEmpty(v); if (op === 'is_not_empty') return !isEmpty(v); if (op === 'checkbox_is') return !!v === (V?.value ?? V ?? true); if (op === 'checkbox_is_not') return !!v !== (V?.value ?? V ?? true);
  const list = (Array.isArray(V) ? V : V == null ? [] : [V]).filter(x => x && x.value !== undefined && x.value !== ''); if (!list.length) return true; const x = list[0].value;
  const s = show(v).toLowerCase(), q = String(x).toLowerCase();
  switch (op) {
    case 'string_contains': return s.includes(q); case 'string_does_not_contain': return !s.includes(q); case 'string_is': return s === q; case 'string_is_not': return s !== q; case 'string_starts_with': return s.startsWith(q); case 'string_ends_with': return s.endsWith(q);
    case 'enum_is': case 'enum_is_not': case 'enum_contains': case 'enum_does_not_contain': case 'status_is': case 'status_is_not': { const mine = Array.isArray(v) ? v : [v]; const hit = list.some(o => o.type === 'is_group' ? mine.some(m => p.options?.find(z => z.value === m)?.group === o.value) : mine.includes(o.value)); return op.includes('not') ? !hit : hit; }
    case 'person_contains': case 'person_does_not_contain': { const ids = p.type === 'person' ? idsOf(row.props[f.property], 'u') : [p.type === 'created_by' ? row.created_by : row.edited_by]; const hit = list.some(o => ids.includes(o.value === 'me' ? workspace().me : o.value?.id ?? o.value)); return op.includes('not') ? !hit : hit; }
    case 'relation_contains': case 'relation_does_not_contain': { const ids = idsOf(row.props[f.property], 'p'), hit = list.some(o => ids.includes(o.value?.id ?? o.value)); return op.includes('not') ? !hit : hit; }
  }
  if (op.startsWith('number')) { if (typeof v !== 'number') return op === 'number_does_not_equal'; const n = Number(x); switch (op) { case 'number_equals': return v === n; case 'number_does_not_equal': return v !== n; case 'number_greater_than': return v > n; case 'number_less_than': return v < n; case 'number_greater_than_or_equal_to': return v >= n; case 'number_less_than_or_equal_to': return v <= n; } }
  if (op.startsWith('date')) {
    if (!(v instanceof DateVal)) return false; const d = +day0(v.start);
    if (op === 'date_is_within') { const w = within(list[0]); return !w || (d >= +w[0] && d < +w[1]); }
    const t = resolveDay(list[0]); if (!t) return true; const n = +t; switch (op) { case 'date_is': return d === n; case 'date_is_before': return d < n; case 'date_is_after': return d > n; case 'date_is_on_or_before': return d <= n; case 'date_is_on_or_after': return d >= n; }
  }
  return true;
}
/** Values a new row needs so that it still shows up under the view's filter. */
export function filterDefaults(f: Rule | Group | undefined, c: Collection, out: Record<string, RT> = {}): Record<string, RT> {
  if (!f) return out; if ('filters' in f) { if (f.operator !== 'or' || f.filters.length === 1) f.filters.forEach(x => filterDefaults(x, c, out)); return out; }
  const v = Array.isArray(f.filter?.value) ? f.filter.value[0] : f.filter?.value; if (v?.value === undefined || v.type === 'is_group') return out;
  if (['enum_is', 'enum_contains', 'status_is', 'string_is'].includes(f.filter.operator)) out[f.property] = [[String(v.value)]]; if (f.filter.operator === 'checkbox_is' && (v.value === true || v === true)) out[f.property] = [['Yes']]; if (f.filter.operator === 'date_is' && resolveDay(v)) out[f.property] = dateRT({ type: 'date', start_date: isoDay(resolveDay(v)!) })!;
  return out;
}

/* ── sorting, grouping, the whole query ───────────────────────── */
export function compare(a: Block, b: Block, pid: string, c: Collection): number {
  const p = c.schema[pid], x = safeValue(a, pid, c), y = safeValue(b, pid, c); if (isEmpty(x) || isEmpty(y)) return isEmpty(x) && isEmpty(y) ? 0 : NaN;
  if (p.type === 'select' || p.type === 'status') { const i = (v: any) => p.options?.findIndex(o => o.value === v) ?? -1; return i(x) - i(y); }
  if (x instanceof DateVal && y instanceof DateVal) return +x.start - +y.start; if (typeof x === 'number' && typeof y === 'number') return x - y; if (typeof x === 'boolean') return +x - +y; return show(x).localeCompare(show(y), undefined, { numeric: true, sensitivity: 'base' });
}
export function query(view: View, c: Collection, search = ''): Block[] {
  let rows = rowIds(c.id).map(i => block(i)!).filter(b => b.alive && !b.is_template);
  const f = view.query.filter as Group | undefined, pf = (view.format.property_filters ?? []) as any[]; const extra = pf.map(x => x.filter).filter(Boolean) as Rule[];
  rows = rows.filter(r => matches(r, f, c) && extra.every(x => matches(r, x, c)));
  if (search.trim()) { const q = search.toLowerCase(); rows = rows.filter(r => Object.keys(c.schema).some(k => valueText(r, k, c).toLowerCase().includes(q))); }
  const order = new Map(view.page_sort.map((id, i) => [id, i])); rows.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || a.created - b.created);
  const sorts = ((view.query.sort ?? []) as { property: string; direction: string }[]).filter(s => c.schema[s.property]);
  if (sorts.length) rows.sort((a, b) => { for (const s of sorts) { const r = compare(a, b, s.property, c); if (Number.isNaN(r)) { const ea = isEmpty(safeValue(a, s.property, c)); return ea ? 1 : -1; } if (r) return s.direction === 'descending' ? -r : r; } return 0; });
  return rows;
}
export interface RowGroup { key: string; label: string; option?: Option; value?: RT; rows: Block[]; hidden?: boolean }
export const groupProp = (v: View): string | undefined => { const f = v.type === 'board' ? v.format.board_columns_by : v.format.collection_group_by; return f?.property ?? (v.type === 'board' ? v.query.group_by : undefined); };
export function groups(view: View, c: Collection, rows: Block[], pid: string): RowGroup[] {
  const p = c.schema[pid]; if (!p) return []; const map = new Map<string, RowGroup>(); const none = `No ${p.name}`;
  const stored = (view.format[view.type === 'board' ? 'board_columns' : 'collection_groups'] ?? view.format.board_groups2 ?? view.format.board_groups ?? []) as any[];
  const mk = (key: string, label: string, value?: RT, option?: Option) => { if (!map.has(key)) map.set(key, { key, label, value, option, rows: [] }); return map.get(key)!; };
  if (p.type === 'checkbox') { mk('No', 'Unchecked'); mk('Yes', 'Checked', [['Yes']]); }
  else if (['select', 'multi_select', 'status'].includes(p.type)) { mk('', none); p.options?.forEach(o => mk(o.value, o.value, [[o.value]], o)); }
  for (const r of rows) {
    let keys: [string, string, RT?][];
    if (p.type === 'person') keys = idsOf(r.props[pid], 'u').map(i => [i, userName(i), idsRT([i], 'u')]); else if (p.type === 'relation') keys = idsOf(r.props[pid], 'p').filter(i => block(i)?.alive).map(i => [i, title(block(i)) || 'Untitled', idsRT([i], 'p')]);
    else { const v = safeValue(r, pid, c); keys = typeof v === 'boolean' ? [[v ? 'Yes' : 'No', '']] : v instanceof DateVal ? [[isoDay(v.start).slice(0, 7), fmt(v.start, 'MMMM YYYY'), dateRT({ type: 'date', start_date: isoDay(v.start) })]] : isEmpty(v) ? [] : (Array.isArray(v) ? v : [v]).map(x => [show(x), typeof x === 'number' ? numText(x, p.number_format) : show(x), [[show(x)]]] as [string, string, RT]); }
    if (!keys.length) mk('', none).rows.push(r); else for (const k of keys) mk(k[0], k[1], k[2]).rows.push(r);
  }
  const out: RowGroup[] = [], seen = new Set<string>();
  for (const g of stored) { const raw = g.value && typeof g.value === 'object' ? g.value.value : g.value; const key = raw === undefined || raw === null ? (p.type === 'checkbox' ? 'No' : '') : typeof raw === 'boolean' ? raw ? 'Yes' : 'No' : typeof raw === 'object' ? raw.id ?? raw.value ?? '' : String(raw); if (g.property !== pid || seen.has(key) || !map.has(key)) continue; seen.add(key); out.push({ ...map.get(key)!, hidden: !!g.hidden }); }
  const rest = [...map.values()].filter(g => !seen.has(g.key)); if (p.type === 'date' || p.type.endsWith('_time')) rest.sort((a, b) => a.key.localeCompare(b.key)); out.push(...rest);
  return out.filter(g => g.rows.length || g.key !== '' || ['select', 'multi_select', 'status'].includes(p.type));
}
export const propsKey = (t: string) => ({ table: 'table_properties', board: 'board_properties', list: 'list_properties', gallery: 'gallery_properties', calendar: 'calendar_properties', timeline: 'timeline_properties' }[t] ?? 'table_properties');
export interface VProp { property: string; visible: boolean; width?: number }
export function viewProps(v: View, c: Collection): VProp[] {
  const s = ((v.format[propsKey(v.type)] ?? []) as VProp[]).filter(p => c.schema[p.property]); const have = new Set(s.map(p => p.property)); const out = [...s];
  if (!have.has('title')) out.unshift({ property: 'title', visible: true }); for (const k of Object.keys(c.schema)) if (!have.has(k) && k !== 'title') out.push({ property: k, visible: v.type === 'table' && !s.length && !c.schema[k].hide_in_property_list }); return out;
}
