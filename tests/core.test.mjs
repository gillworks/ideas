import test from 'node:test';
import assert from 'node:assert/strict';
const commits = []; globalThis.api = { commit: async ops => { commits.push(...ops); }, snapshot: async () => {} }; globalThis.window ??= globalThis; globalThis.requestAnimationFrame ??= f => setTimeout(f, 0);
const S = await import('../src/renderer/store.ts'), R = await import('../src/renderer/richtext.ts'), D = await import('../src/renderer/dbmodel.ts'), F = await import('../src/renderer/formula.ts');
const eq = assert.deepEqual;
const B = (id, type, parent, extra = {}, table = 'block') => ({ id, type, parent_id: parent, parent_table: table, content: [], props: {}, format: {}, alive: true, created: 1, edited: 1, ...extra });
const load = recs => S.ingest(recs.map(([kind, r]) => ({ kind, json: JSON.stringify(r) })));
load([['workspace', { id: 'workspace', name: 'W', me: 'u1', pages: ['p1', 'p2'], favorites: [], recents: [], settings: {} }], ['user', { id: 'u1', name: 'Me' }],
  ['block', B('p1', 'page', 'workspace', { content: ['a', 'b', 'c'], props: { title: [['Page one']] } }, 'space')], ['block', B('p2', 'page', 'workspace', {}, 'space')],
  ['block', B('a', 'text', 'p1', { props: { title: [['Alpha']] } })], ['block', B('b', 'toggle', 'p1', { content: ['b1'], props: { title: [['Beta']] } })], ['block', B('b1', 'text', 'b')], ['block', B('c', 'text', 'p1')],
  ['collection', { id: 'col', name: [['Tasks']], parent_id: 'p2', templates: [], alive: true, format: {}, schema: { title: { name: 'Name', type: 'title' }, st: { name: 'Status', type: 'select', options: [{ id: '1', value: 'Todo', color: 'red' }, { id: '2', value: 'Done', color: 'green' }] }, n: { name: 'Cost', type: 'number', number_format: 'dollar' }, d: { name: 'Due', type: 'date' }, ck: { name: 'Ok', type: 'checkbox' }, fx: { name: 'Double', type: 'formula', formula_text: 'prop("Cost") * 2' }, tg: { name: 'Tags', type: 'multi_select', options: [] } } }],
  ...[['r1', 'One', 'Todo', '10', '2021-05-03', 'x,y'], ['r2', 'Two', 'Done', '30', '2021-06-01', 'y'], ['r3', 'Three', '', '', '', '']].map(([id, t, s, n, d, tg], i) => ['block', B(id, 'page', 'col', { created: i, props: { title: [[t]], ...(s && { st: [[s]] }), ...(n && { n: [[n]] }), ...(d && { d: [['‣', [['d', { type: 'date', start_date: d }]]]] }), ...(tg && { tg: [[tg]] }) } }, 'collection')])]);
const col = () => S.get('collection', 'col'), view = (o = {}) => ({ id: 'v', type: 'table', name: '', parent_id: 'p2', collection_id: 'col', format: {}, query: {}, page_sort: [], alive: true, ...o }), names = v => D.query(v, col()).map(D.title);

test('rich text: slice, splice and formatting keep segments tidy', () => {
  const t = [['Hello '], ['big', [['b']]], [' world']]; eq(R.slice(t, 4, 8), [['o '], ['bi', [['b']]]]); eq(R.splice(t, 6, 9, [['x']]), [['Hello x world']]); eq(R.applyDeco([['abc']], 1, 2, ['i'], true), [['a'], ['b', [['i']]], ['c']]); eq(R.applyDeco(t, 0, 99, ['b'], false), [['Hello big world']]);
  const a = [['see '], ['‣', [['p', 'p1']]], [' ok']]; assert.equal(R.size(a), 8); eq(R.slice(a, 4, 5), [['‣', [['p', 'p1']]]]);
});
test('rich text: markdown shortcuts', () => {
  eq(R.inlineMarkdown([['a **b**']], 7), { rt: [['a '], ['b', [['b']]]], caret: 3, style: 'b' }); eq(R.inlineMarkdown([['`x`']], 3).rt, [['x', [['c']]]]); eq(R.inlineMarkdown([['[t](https://e.co)']], 17).rt, [['t', [['a', 'https://e.co']]]]); assert.equal(R.inlineMarkdown([['snake_case_']], 11), null); assert.equal(R.inlineMarkdown([['2 * 3 *']], 7), null);
});
test('rich text: html output is escaped', () => { const h = R.toHTML([['<img src=x onerror=alert(1)>'], ['l', [['a', 'https://x.co/"><script>']]]]); assert.ok(!h.includes('<img') && !h.includes('<script>')); });
test('formulas', () => {
  const run = (s, p = {}) => F.evaluate(F.parseFormula(s), n => p[n]); assert.equal(run('1 + 2 * 3'), 7); assert.equal(run('if(prop("A") > 2, "big", "small")', { A: 3 }), 'big'); assert.equal(run('concat("a", "b")'), 'ab'); assert.equal(run('round(10 / 4)'), 3); assert.equal(run('(1 + 2) * 3 == 9 and not false'), true); assert.throws(() => F.parseFormula('1 + (')); assert.equal(run('length("abc") + 1'), 4);
});
test('formula columns read other columns', () => { assert.equal(D.value(S.block('r1'), 'fx', col()), 20); assert.equal(D.value(S.block('r2'), 'fx', col()), 60); });
test('views: sort, filter, date range, tags, deleted column', () => {
  eq(names(view({ query: { sort: [{ property: 'n', direction: 'descending' }] } })).slice(0, 2), ['Two', 'One']);
  const f = (property, operator, value) => view({ query: { filter: { operator: 'and', filters: [{ property, filter: { operator, value } }] } } }), ex = value => ({ type: 'exact', value });
  eq(names(f('st', 'enum_is', ex('Done'))), ['Two']); eq(names(f('st', 'is_empty')), ['Three']); eq(names(f('tg', 'enum_contains', ex('y'))), ['One', 'Two']); eq(names(f('n', 'number_greater_than', ex(10))), ['Two']); eq(names(f('gone', 'enum_is', ex('Epic'))).length, 3);
  eq(names(view({ query: { filter: { operator: 'and', filters: [{ property: 'd', filter: { operator: 'date_is_on_or_after', value: ex({ type: 'date', start_date: '2021-05-01' }) } }, { property: 'd', filter: { operator: 'date_is_on_or_before', value: ex({ type: 'date', start_date: '2021-05-31' }) } }] } } })), ['One']);
});
test('views: manual order, groups and totals', () => {
  eq(names(view({ page_sort: ['r3', 'r1', 'r2'] })), ['Three', 'One', 'Two']); const v = view({ type: 'board', query: { group_by: 'st' } }), g = D.groups(v, col(), D.query(v, col()), 'st'); eq(Object.fromEntries(g.map(x => [x.label, x.rows.length])), { [g.find(x => x.rows.some(r => r.id === 'r3')).label]: 1, Todo: 1, Done: 1 });
  const rows = D.query(view(), col()); assert.match(String(D.calc('sum', rows, 'n', col())), /40/); assert.equal(D.numText(1234.5, 'dollar'), '$1,234.50');
});
test('edits can be undone and redone, and are saved', async () => {
  commits.length = 0; S.tx(() => S.setProp('a', 'title', [['Changed']])); assert.equal(R.plain(S.block('a').props.title), 'Changed'); S.undo(); assert.equal(R.plain(S.block('a').props.title), 'Alpha'); S.redo(); assert.equal(R.plain(S.block('a').props.title), 'Changed'); S.undo(); await S.flushed(); assert.equal(JSON.parse(commits.filter(c => c.id === 'a').at(-1).json).props.title[0][0], 'Alpha');
});
test('moving, removing and restoring keeps the tree consistent', () => {
  const ok = () => { for (const b of S.all('block')) if (b.alive) for (const c of b.content) if (S.block(c)?.alive) assert.equal(S.block(c).parent_id, b.id); };
  S.tx(() => S.moveBlocks(['a'], 'b', 0)); eq(S.block('b').content, ['a', 'b1']); assert.equal(S.block('a').parent_id, 'b'); ok(); S.undo(); eq(S.block('p1').content, ['a', 'b', 'c']); ok();
  S.tx(() => S.moveBlocks(['b'], 'b1', 0)); assert.equal(S.block('b').parent_id, 'p1', 'a block cannot move inside itself'); ok();
  S.tx(() => S.removeBlock('b')); assert.equal(S.block('b').alive, false); S.undo(); assert.equal(S.block('b').alive, true); eq(S.block('p1').content, ['a', 'b', 'c']); ok();
  const n = S.tx(() => S.cloneTree('p1', 'workspace', 'space')); const x = S.block(n); assert.equal(x.content.length, 3); assert.ok(!x.content.includes('a')); assert.equal(R.plain(S.block(x.content[0]).props.title), 'Alpha'); ok();
});
