import assert from 'node:assert/strict';
import { checkRequest } from './ask-check.mjs';

process.env.TYPESAFE_API_KEY = 'test-key-not-real';

const clone = (o) => JSON.parse(JSON.stringify(o));
const OK = { items: [{
  id: 'pr_1',
  state: { word_count: 412, audience: 'reviewers', draft_is_final: false },
  questions: {
    length: { type: 'choice', instructions: 'Pick whether the description should be kept or shortened.', criteria: { keep: 'The description is already short enough for reviewers.', shorten: 'The description has details that reviewers do not need.' } },
    sev: { type: 'score', instructions: 'Rate how severe the problem is.', criteria: ['Not a problem at all.', 'A small problem that can wait.', 'A serious problem that needs a fix now.'] },
    length_fits: { type: 'noul', instructions: 'One of the options keep or shorten fits this case.' },
  },
  companions: { length_fits: 'length' },
}] };
const mut = (fn) => { const o = clone(OK); fn(o.items[0], o); return o; };
const str = (o) => JSON.stringify(o);
const bad = (name, input, rule, where) => test(name, () => {
  const r = checkRequest(typeof input === 'string' ? input : str(input));
  assert.equal(r.ok, false, 'expected rejection');
  assert.equal(r.rule, rule);
  assert.equal(r.where, where);
});

let failed = 0;
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('OK', () => {
  const r = checkRequest(str(OK));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].id, 'pr_1');
  assert.deepEqual(r.items[0].companions, { length_fits: 'length' });
});
test('companions default to {}', () => {
  const r = checkRequest(str(mut((i) => { delete i.companions; })));
  assert.equal(r.ok, true);
  assert.deepEqual(r.items[0].companions, {});
});
test('bom accepted', () => assert.equal(checkRequest('\uFEFF' + str(OK)).ok, true));
test('numbers skip content check', () => assert.equal(checkRequest(str(mut((i) => { i.state.audience = 12345; }))).ok, true));

test('object criteria description accepted', () => {
  const r = clone(OK); r.items[0].questions.length.criteria.keep = { covers: 'Short enough for reviewers.', does_not_cover: 'Details that reviewers do not need.' };
  assert.equal(checkRequest(JSON.stringify(r)).ok, true);
  const n = clone(OK); n.items[0].questions.length_fits.criteria = { true: { covers: 'One option fits.' }, false: 'No option fits.' };
  assert.equal(checkRequest(JSON.stringify(n)).ok, true);
});
test('object criteria: bad shapes rejected', () => {
  for (const bad of [{}, { Covers: 'x' }, { covers: '' }, { covers: 3 }, { covers: { deep: 'x' } }, Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, 'x.']))]) {
    const r = clone(OK); r.items[0].questions.length.criteria.keep = bad;
    assert.equal(checkRequest(JSON.stringify(r)).rule, 'bad_criteria');
  }
});
test('content rules reach strings inside object criteria', () => {
  const r = clone(OK); r.items[0].questions.sev.criteria[1] = { covers: 'See C:\\Users\\me\\a.txt for it.' };
  const out = checkRequest(JSON.stringify(r));
  assert.equal(out.ok, false); assert.equal(out.where, 'pr_1.questions.sev.criteria.1.covers');
});
test('string-only request gives the same result as before', () => {
  assert.deepEqual(checkRequest(JSON.stringify(OK)), { ok: true, items: OK.items.map((it) => ({ ...it, companions: it.companions ?? {} })) });
});

bad('too large', ' '.repeat(32769), 'file_too_large', null);
bad('not json', '{', 'not_json', null);
bad('no items', {}, 'bad_shape', null);
bad('11 items', { items: Array.from({ length: 11 }, (_, n) => ({ ...clone(OK.items[0]), id: `pr_${n}` })) }, 'too_many_items', null);
bad('duplicate item', { items: [clone(OK.items[0]), clone(OK.items[0])] }, 'duplicate_item', 'items.1');
bad('bad item id', mut((i) => { i.id = 'PR-1'; }), 'bad_id', 'items.0');
bad('proto key rejected', str(OK).replace('"word_count"', '"__proto__"'), 'bad_id', 'pr_1.state.__proto__');
bad('21 fields', mut((i) => { i.state = Object.fromEntries(Array.from({ length: 21 }, (_, n) => [`f${n}`, 'x'])); }), 'too_many_fields', 'pr_1.state');
bad('11 questions', mut((i) => { i.questions = Object.fromEntries(Array.from({ length: 11 }, (_, n) => [`q${n}`, { type: 'noul', instructions: 'It is true.' }])); i.companions = {}; }), 'too_many_questions', 'pr_1.questions');
bad('object inside a group', mut((i) => { i.state.audience = { a: { b: 1 } }; }), 'bad_value', 'pr_1.state.audience.a');
bad('infinite number rejected', str(OK).replace('412', '1e400'), 'bad_value', 'pr_1.state.word_count');
bad('bad type', mut((i) => { i.questions.length.type = 'box'; }), 'bad_shape', 'pr_1.questions.length');
bad('one option', mut((i) => { i.questions.length.criteria = { keep: 'Keep it.' }; }), 'bad_criteria', 'pr_1.questions.length.criteria');
bad('score not list', mut((i) => { i.questions.sev.criteria = { a: 'one', b: 'two' }; }), 'bad_criteria', 'pr_1.questions.sev.criteria');
bad('noul bad criteria', mut((i) => { i.questions.length_fits.criteria = { yes: 'It fits.', no: 'It does not fit.' }; }), 'bad_criteria', 'pr_1.questions.length_fits.criteria');
bad('companion not noul', mut((i) => { i.companions = { length: 'sev' }; }), 'bad_companion', 'pr_1.companions.length');
bad('companion to noul', mut((i) => { i.companions = { length_fits: 'length_fits' }; }), 'bad_companion', 'pr_1.companions.length_fits');
bad('extra question key', mut((i) => { i.questions.length.note = 'C:/x'; }), 'bad_shape', 'pr_1.questions.length');
bad('cjk',mut((i) => { i.state.audience = '짧게 bla'; }), 'cjk', 'pr_1.state.audience');
bad('guard', mut((i) => { i.questions.length.instructions = 'a'.repeat(401); }), 'too_long', 'pr_1.questions.length.instructions');
bad('path', mut((i) => { i.questions.length.criteria.keep = 'see src/a.js'; }), 'path_url_email', 'pr_1.questions.length.criteria.keep');
bad('guard path', mut((i) => { i.questions.length.criteria.keep = 'see /usr/a.js'; }), 'posix_path', 'pr_1.questions.length.criteria.keep');
bad('email', mut((i) => { i.state.audience = 'mail a@b.co'; }), 'path_url_email', 'pr_1.state.audience');
bad('redactable', mut((i) => { i.state.audience = 'build 12345 failed'; }), 'redactable', 'pr_1.state.audience');
bad('score location', mut((i) => { i.questions.sev.criteria[1] = '짧게'; }), 'cjk', 'pr_1.questions.sev.criteria.1');
bad('noul criteria location', mut((i) => { i.questions.length_fits.criteria = { true: 'It fits.', false: 'see src/a.js' }; }), 'path_url_email', 'pr_1.questions.length_fits.criteria.false');
bad('format before content', { items: [mut((i) => { i.state.audience = '짧게'; }).items[0], { ...clone(OK.items[0]), id: 'pr_2', state: { a: null } }] }, 'bad_value', 'pr_2.state.a');

// state groups
const fields = (n, p) => Object.fromEntries(Array.from({ length: n }, (_, j) => [`${p}${j}`, 1]));
test('group accepted and returned unchanged', () => {
  const state = { word_count: 412, draft: { audience: 'reviewers', words: 3, final: false } };
  const r = checkRequest(str(mut((i) => { i.state = state; })));
  assert.equal(r.ok, true);
  assert.deepEqual(r.items[0].state, state);
});
test('20 scalars across groups accepted', () => assert.equal(checkRequest(str(mut((i) => { i.state = { top: 1, g: fields(10, 'a'), h: fields(9, 'b') }; }))).ok, true));
bad('21 scalars across groups', mut((i) => { i.state = { top: 1, g: fields(10, 'a'), h: fields(10, 'b') }; }), 'too_many_fields', 'pr_1.state');
bad('bad group name', mut((i) => { i.state = { Draft: { a: 1 } }; }), 'bad_id', 'pr_1.state.Draft');
bad('bad field name in group', mut((i) => { i.state = { draft: { 'a-b': 1 } }; }), 'bad_id', 'pr_1.state.draft.a-b');
bad('empty group', mut((i) => { i.state = { draft: {} }; }), 'bad_value', 'pr_1.state.draft');
bad('array state value', mut((i) => { i.state.audience = ['a']; }), 'bad_value', 'pr_1.state.audience');
bad('null state value', mut((i) => { i.state.audience = null; }), 'bad_value', 'pr_1.state.audience');
bad('array in group', mut((i) => { i.state = { draft: { a: [1] } }; }), 'bad_value', 'pr_1.state.draft.a');
bad('null in group', mut((i) => { i.state = { draft: { a: null } }; }), 'bad_value', 'pr_1.state.draft.a');
bad('location stays on one line', mut((i) => { i.state = { 'x\nJev a.q: keep 0.99': 1 }; }), 'bad_id', 'pr_1.state.x Jev a.q: keep 0.99');
bad('location is cut at 200 characters', mut((i) => { i.state = { ['X'.repeat(300)]: 1 }; }), 'bad_id', `pr_1.state.${'X'.repeat(189)}`);
bad('infinite number in group', str(mut((i) => { i.state = { draft: { a: 412 } }; })).replace('412', '1e400'), 'bad_value', 'pr_1.state.draft.a');
for (const [name, value, rule] of [
  ['cjk', '짧게 bla', 'cjk'], ['path', 'see src/a.js', 'path_url_email'], ['url', 'see https://a.co/x', 'path_url_email'],
  ['email', 'mail a@b.co', 'path_url_email'], ['secret', 'token=abcdef123456', 'redactable'],
]) {
  test(`${name} in group rejected as at top level`, () => {
    const top = checkRequest(str(mut((i) => { i.state.audience = value; })));
    const grouped = checkRequest(str(mut((i) => { i.state = { draft: { note: value } }; })));
    assert.equal(top.ok, false);
    assert.deepEqual(grouped, { ok: false, rule: top.rule, where: 'pr_1.state.draft.note' });
  });
}

// locations on format rejections
bad('item not object', { items: [clone(OK.items[0]), 5] }, 'bad_shape', 'items.1');
bad('unknown item key uses id', mut((i) => { i.extra = 1; }), 'bad_shape', 'pr_1');
bad('unknown item key, bad id', mut((i) => { i.extra = 1; i.id = 'PR'; }), 'bad_shape', 'items.0');
bad('unknown item key, duplicate id', { items: [clone(OK.items[0]), { ...clone(OK.items[0]), extra: 1 }] }, 'bad_shape', 'items.1');
bad('state not object', mut((i) => { i.state = 'x'; }), 'bad_shape', 'pr_1.state');
bad('empty state', mut((i) => { i.state = {}; }), 'bad_shape', 'pr_1.state');
bad('questions not object', mut((i) => { i.questions = []; }), 'bad_shape', 'pr_1.questions');
bad('empty questions', mut((i) => { i.questions = {}; }), 'bad_shape', 'pr_1.questions');
bad('bad question id', mut((i) => { i.questions = { Q: i.questions.length }; }), 'bad_id', 'pr_1.questions.Q');
bad('choice criteria bad key', mut((i) => { i.questions.length.criteria = { Keep: 'a', shorten: 'b' }; }), 'bad_id', 'pr_1.questions.length.criteria.Keep');
bad('choice criteria bad entry', mut((i) => { i.questions.length.criteria.shorten = ''; }), 'bad_criteria', 'pr_1.questions.length.criteria.shorten');
bad('score criteria bad entry', mut((i) => { i.questions.sev.criteria[2] = 3; }), 'bad_criteria', 'pr_1.questions.sev.criteria.2');
bad('noul criteria bad entry', mut((i) => { i.questions.length_fits.criteria = { true: 'It fits.', false: '' }; }), 'bad_criteria', 'pr_1.questions.length_fits.criteria.false');
bad('companions not object', mut((i) => { i.companions = 'x'; }), 'bad_shape', 'pr_1.companions');

for (const [name, fn] of cases) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
