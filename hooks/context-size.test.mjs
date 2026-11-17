import assert from 'node:assert/strict';
import { contextSize } from './context-size.mjs';

const line = (o) => JSON.stringify(o);
const asst = (i, r, c, extra = {}) => line({ type: 'assistant', message: { usage: { input_tokens: i, cache_read_input_tokens: r, cache_creation_input_tokens: c } }, ...extra });

// last main line wins; sidechain and usage-less lines are skipped
const text = [asst(1, 2, 3), asst(10, 20, 30), asst(500, 500, 500, { isSidechain: true }), line({ type: 'assistant', message: {} }), line({ type: 'user' })].join('\n');
assert.equal(contextSize(text), 60);
// broken JSON lines are skipped
assert.equal(contextSize(`${asst(1, 1, 1)}\n{broken`), 3);
// zero-usage main lines (synthetic API errors) are skipped
assert.equal(contextSize([asst(5, 5, 5), asst(0, 0, 0, { isApiErrorMessage: true })].join('\n')), 15);
assert.equal(contextSize(asst(0, 0, 0)), null);
// empty, or no usable line
assert.equal(contextSize(''), null);
assert.equal(contextSize('{broken'), null);
assert.equal(contextSize(line({ type: 'user' })), null);
console.log('context-size ok');
