import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onEvent } from './context-notice.mjs';

const recordDir = mkdtempSync(join(tmpdir(), 'ctx-notice-'));
const at = (ctx) => ({ reader: () => ({ text: JSON.stringify({ type: 'assistant', timestamp: 't', message: { usage: { input_tokens: 10, cache_read_input_tokens: ctx - 10, cache_creation_input_tokens: 0 } } }) }), recordDir });
const input = { hook_event_name: 'PostToolUse', session_id: 's1', transcript_path: 'x' };
// 100K 이하: 알림 없음
assert.equal(onEvent(input, at(100_000)), null);
// 100K를 넘으면 한 번 알리고, 같은 문턱에서는 다시 알리지 않는다 (병렬 호출 포함)
assert.match(onEvent(input, at(120_000)).hookSpecificOutput.additionalContext, /about 120K tokens \(over 100K\).*the delegation list for after this notice/);
assert.equal(onEvent(input, at(130_000)), null);
// 200K: 현재 크기와 새 세션 제안, 100K 문구는 다시 붙지 않는다
const t200 = onEvent(input, at(210_000)).hookSpecificOutput.additionalContext;
assert.match(t200, /over 200K/); assert.doesNotMatch(t200, /the delegation list for after this notice/);
// 100K 알림 없이 200K를 넘으면 R5의 내용도 담는다
assert.match(onEvent({ ...input, session_id: 's2' }, at(205_000)).hookSpecificOutput.additionalContext, /over 200K.*the delegation list for after this notice/s);
// both markers written: the 100K notice does not fire afterwards
assert.equal(onEvent({ ...input, session_id: 's2' }, at(206_000)), null);
// /compact로 문턱 아래로 내려가면 기록이 지워지고, 다시 넘으면 다시 알린다
assert.equal(onEvent(input, at(60_000)), null);
assert.match(onEvent(input, at(101_000)).hookSpecificOutput.additionalContext, /over 100K/);
// 서브에이전트의 호출, 기록 없음, 읽기 실패, assistant 기록 없음: null이고 던지지 않는다
assert.equal(onEvent({ ...input, agent_id: 'a1' }, at(300_000)), null);
assert.equal(onEvent({ ...input, transcript_path: undefined }, at(300_000)), null);
assert.equal(onEvent(input, { recordDir, reader: () => { throw new Error('x'); } }), null);
assert.equal(onEvent(input, { recordDir, reader: () => ({ text: '' }) }), null);
// unsafe session_id is ignored
assert.equal(onEvent({ ...input, session_id: '../x' }, at(300_000)), null);
// zero-usage tail record: no notice, markers kept, next event at the same size stays silent
const zero = JSON.stringify({ type: 'assistant', isApiErrorMessage: true, message: { usage: { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
const withZero = (ctx) => ({ recordDir, reader: () => ({ text: `${at(ctx).reader().text}\n${zero}` }) });
const z = { ...input, session_id: 's4' };
assert.match(onEvent(z, at(120_000)).hookSpecificOutput.additionalContext, /over 100K/);
assert.equal(onEvent(z, withZero(120_000)), null);
assert.equal(onEvent(z, at(120_000)), null);
// non-string hook_event_name: null
assert.equal(onEvent({ ...input, session_id: 's5', hook_event_name: undefined }, at(150_000)), null);
// UserPromptSubmit에서는 hookEventName이 UserPromptSubmit이다
assert.equal(onEvent({ ...input, session_id: 's3', hook_event_name: 'UserPromptSubmit' }, at(150_000)).hookSpecificOutput.hookEventName, 'UserPromptSubmit');

// entry: broken stdin gives empty stdout and exit 0
const r = spawnSync(process.execPath, [fileURLToPath(new URL('./context-notice.mjs', import.meta.url))], { input: '{broken', encoding: 'utf8' });
assert.equal(r.status, 0);
assert.equal(r.stdout, '');
console.log('context-notice ok');
