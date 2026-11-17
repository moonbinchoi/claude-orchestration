import assert from 'node:assert/strict';
import { diffSnapshots } from './snapshot-diff.mjs';

assert.deepEqual(diffSnapshots({ assets: { a: '1:1', b: '1:1' }, deleted: ['d'], refs: {} }, { assets: { a: '1:2', c: '1:1' }, deleted: ['d', 'e'], refs: {} }), ['a', 'b', 'c', 'e']);
assert.deepEqual(diffSnapshots({ assets: {}, deleted: [], refs: {} }, { assets: {}, deleted: [], refs: {} }), []);
// a failed repository in either snapshot makes the comparison unreliable: no changes reported
const a = { assets: { a: '1:1' }, deleted: [], refs: {} }, b = { assets: { a: '1:2' }, deleted: ['d'], refs: {}, failed: ['x'] };
assert.deepEqual(diffSnapshots(a, b), []);
assert.deepEqual(diffSnapshots(b, a), []);
console.log('snapshot-diff ok');
