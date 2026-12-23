import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { append } from '../jev/registry.mjs';
import { onEvent } from './sensitivity-notice.mjs';

const recordDir = mkdtempSync(join(tmpdir(), 'sn-rec-'));
const jevDir = mkdtempSync(join(tmpdir(), 'sn-jev-'));
// calls the given fns in order; the last one repeats
const seq = (...fns) => { let i = 0; return (...a) => fns[Math.min(i++, fns.length - 1)](...a); };
const writeRegistry = (dir, sid, agent, description) => {
  const ts = new Date().toISOString(), tool_use_id = `tu-${agent}`;
  append(dir, 'registry.jsonl', { ts, event: 'dispatch', session_id: sid, tool_use_id, prompt: 'p', description });
  append(dir, 'registry.jsonl', { ts, event: 'link', session_id: sid, tool_use_id, agent_id: agent, resolved_model: 'm', launch_status: 'completed' });
  append(dir, 'registry.jsonl', { ts, event: 'stop', session_id: sid, agent_id: agent, status: 'DONE' });
};

const S3 = () => ({ level: 'S3', paths: ['~/.claude/rules/x.md'] });
const S2 = () => ({ level: 'S2', paths: [] });
const same = () => ({ assets: { a: '1:1' }, deleted: [], refs: {} });
const ev = (name, tool, extra = {}) => ({ hook_event_name: name, session_id: 's1', tool_name: tool, tool_input: {}, tool_use_id: 't1', cwd: '.', ...extra });
const o = (extra = {}) => ({ recordDir, jevDir, rate: S2, snap: same, lost: () => [], ...extra });
const text = (r) => r.hookSpecificOutput.additionalContext;
// Write/Edit: the main's first S3 call is announced on the spot, once per session, and never blocks the call
const first = onEvent(ev('PreToolUse', 'Edit'), o({ rate: S3 }));
assert.match(text(first), /^Sensitivity notice \(S3\): this session wrote to ~\/\.claude\/rules\/x\.md\..*reviewer.*Model-lock/s);
assert.ok(text(first).endsWith('Before reporting completion, run the test or check commands for the changed files. If the work is D1 on the Model scale, check the write yourself and send no reviewer; from D2, dispatch one independent `reviewer` review. One review, sent after the last write, covers every notice of the same work. Its brief has this on its own line, without backticks: Model-lock: opus'));
assert.equal(first.hookSpecificOutput.permissionDecision, undefined);
assert.equal(onEvent(ev('PreToolUse', 'Edit'), o({ rate: S3 })), null);
// shell: silent before the run, announces changed paths after it
const changed = seq(same, () => ({ assets: { a: '1:2' }, deleted: [], refs: {} }));
assert.equal(onEvent(ev('PreToolUse', 'Bash', { session_id: 's2' }), o({ snap: changed })), null);
assert.match(text(onEvent(ev('PostToolUse', 'Bash', { session_id: 's2' }), o({ snap: changed }))), /this session wrote to a\./);
// shell: same state stays silent
onEvent(ev('PreToolUse', 'Bash', { session_id: 's3', tool_use_id: 't3' }), o());
assert.equal(onEvent(ev('PostToolUse', 'Bash', { session_id: 's3', tool_use_id: 't3' }), o()), null);
// shell: failed commands are compared too
const changed2 = seq(same, () => ({ assets: {}, deleted: ['gone.txt'], refs: {} }));
onEvent(ev('PreToolUse', 'PowerShell', { session_id: 's4', tool_use_id: 't4' }), o({ snap: changed2 }));
assert.match(text(onEvent(ev('PostToolUseFailure', 'PowerShell', { session_id: 's4', tool_use_id: 't4' }), o({ snap: changed2 }))), /gone\.txt/);
// shell: lost history is announced after the run
onEvent(ev('PreToolUse', 'Bash', { session_id: 's5', tool_use_id: 't5' }), o());
assert.match(text(onEvent(ev('PostToolUse', 'Bash', { session_id: 's5', tool_use_id: 't5' }), o({ lost: () => ['E:/work HEAD (history rewritten)'] }))), /E:\/work HEAD \(history rewritten\)/);
// PostToolUse without a pre-record does nothing
assert.equal(onEvent(ev('PostToolUse', 'Bash', { session_id: 's6', tool_use_id: 'none' }), o()), null);
// subagent S3: record only; with no stop record nothing is delivered on main events
assert.equal(onEvent(ev('PreToolUse', 'Edit', { agent_id: 'a1' }), o({ rate: S3 })), null);
assert.equal(onEvent(ev('PostToolUse', 'Read'), o()), null);
// after dispatch, link and stop reach the registry, the main's first event delivers once
writeRegistry(jevDir, 's1', 'a1', 'edit rules');
assert.match(text(onEvent(ev('PostToolUse', 'Read'), o())), /subagent "edit rules" wrote to ~\/\.claude\/rules\/x\.md/);
assert.equal(onEvent(ev('UserPromptSubmit', undefined), o()), null);
// a2 (still running) keeps its record and does not block a3's delivery
onEvent(ev('PreToolUse', 'Edit', { agent_id: 'a2' }), o({ rate: S3 })); onEvent(ev('PreToolUse', 'Edit', { agent_id: 'a3' }), o({ rate: S3 }));
writeRegistry(jevDir, 's1', 'a3', 'edit hooks');
assert.match(text(onEvent(ev('UserPromptSubmit', undefined), o())), /edit hooks/);
// events inside a subagent deliver nothing
assert.equal(onEvent(ev('PostToolUse', 'Read', { agent_id: 'a2' }), o()), null);
// a throwing rate or snap, or an unreadable registry, gives null
assert.equal(onEvent(ev('PreToolUse', 'Edit', { session_id: 's7' }), o({ rate: () => { throw new Error('x'); } })), null);
assert.equal(onEvent(ev('PreToolUse', 'Bash', { session_id: 's8' }), o({ snap: () => { throw new Error('x'); } })), null);
assert.equal(onEvent(ev('PostToolUse', 'Read'), o({ jevDir: 'Z:/missing' })), null);
// paths: deduped, capped at 5 with "and N more"
const many = () => ({ level: 'S3', paths: ['p1', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'] });
assert.match(text(onEvent(ev('PreToolUse', 'Write', { session_id: 's9' }), o({ rate: many }))), /wrote to p1, p2, p3, p4, p5 and 2 more\./);
// non-string event name
assert.equal(onEvent({ session_id: 's1' }, o()), null);

// process entry
const script = fileURLToPath(new URL('./sensitivity-notice.mjs', import.meta.url));
const run = (stdin) => spawnSync(process.execPath, [script], { input: stdin, encoding: 'utf8', env: { ...process.env, SENSITIVITY_NOTICE_DIR: mkdtempSync(join(tmpdir(), 'sn-proc-')), JEV_DIR: jevDir } });
const bad = run('not json{');
assert.equal(bad.status, 0); assert.equal(bad.stdout, '');
const good = run(JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'e1', tool_name: 'Edit', tool_input: { file_path: 'C:/Users/skyra/.claude/rules/orchestration.md' }, cwd: '.' }));
assert.equal(good.status, 0);
assert.ok(JSON.parse(good.stdout).hookSpecificOutput.additionalContext.startsWith('Sensitivity notice (S3)'));
console.log('ok');
