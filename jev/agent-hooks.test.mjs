import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { evaluate } from './agent-hooks.mjs';
import { dispatchEvent } from './guard-common.mjs';

process.env.TYPESAFE_API_KEY = 'test-key-not-real';

const tmp = () => mkdtempSync(join(tmpdir(), 'ah-test-'));
const lines = (dir, f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const reg = (dir) => lines(dir, 'registry.jsonl');

let n = 0;
const base = { session_id: 's1' };
const pre = (dir, prompt, over = {}) => {
  const id = `toolu_${++n}`;
  return evaluate({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `desc ${id}`, prompt, subagent_type: 'worker', ...over } }, { dir }).then((r) => ({ ...r, id }));
};
const link = (dir, tool_use_id, agentId, resolvedModel = 'claude-haiku-5-5') =>
  evaluate({ ...base, hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id, tool_input: {}, tool_response: { status: 'completed', agentId, resolvedModel } }, { dir });
const stop = (dir, agent_id, last_assistant_message) => evaluate({ ...base, hook_event_name: 'SubagentStop', agent_id, last_assistant_message }, { dir });

const P = 'Fix the flaky   test in the billing module and report.';
let failed = 0;
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('registry events have the specified shape; no output from any of them', async () => {
  const dir = tmp();
  const r = await pre(dir, P, { model: 'haiku' });
  assert.equal(r.output, null);
  assert.equal((await link(dir, r.id, 'aZ')).output, null);
  assert.equal((await stop(dir, 'aZ', 'DONE')).output, null);
  const [d, l, s] = reg(dir);
  assert.deepEqual(Object.keys(d), ['ts', 'event', 'session_id', 'tool_use_id', 'subagent_type', 'model', 'effort', 'description', 'summary', 'prompt_sha256', 'prompt']);
  assert.equal(d.prompt, 'fix the flaky test in the billing module and report.'); assert.equal(d.prompt_sha256.length, 64);
  assert.deepEqual([d.tool_use_id, d.description, d.summary], [r.id, `desc ${r.id}`, null]);
  assert.deepEqual(Object.keys(l), ['ts', 'event', 'session_id', 'tool_use_id', 'agent_id', 'resolved_model', 'launch_status']);
  assert.deepEqual([l.agent_id, l.resolved_model, l.launch_status], ['aZ', 'claude-haiku-5-5', 'completed']);
  assert.deepEqual(Object.keys(s), ['ts', 'event', 'session_id', 'agent_id', 'status']); assert.equal(s.status, 'DONE');
});
test('dispatchEvent takes the summary from the first line only', () => {
  const summaryOf = (prompt) => dispatchEvent({ tool_input: { prompt } }, 'ts').summary;
  assert.equal(summaryOf('Summary: Fix one test.\nGoal: x'), 'Fix one test.');
  assert.equal(summaryOf('Goal: x\nSummary: Fix one test.'), null);
});
test('stop status regex variants', async () => {
  for (const [first, want] of [['> DONE', 'DONE'], ['# PARTIAL', 'PARTIAL'], ['DONEX', 'unknown'], ['\n\n  BLOCKED - x', 'BLOCKED']]) {
    const dir = tmp(); await stop(dir, 'z', first); assert.equal(reg(dir)[0].status, want, first);
  }
});
test('stop status falls back to the last SubagentHandback in the transcript', async () => {
  const t = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: 'PARTIAL\nold' } }] } },
    { type: 'assistant', message: { content: [{ type: 'thinking' }, { type: 'tool_use', name: 'SubagentHandback', input: { message: 'BLOCKED\nwhy' } }] } },
  ].map((e) => JSON.stringify(e)).join('\n');
  const dir = tmp();
  await evaluate({ session_id: 's1', hook_event_name: 'SubagentStop', agent_id: 'h1', last_assistant_message: '', agent_transcript_path: 'x' }, { dir, transcriptReader: () => ({ text: t }) });
  await evaluate({ session_id: 's1', hook_event_name: 'SubagentStop', agent_id: 'h2', agent_transcript_path: 'x' }, { dir, transcriptReader: () => { throw new Error('gone'); } });
  assert.deepEqual(reg(dir).map((e) => e.status), ['BLOCKED', 'unknown']);
});
test('garbage and non-Agent input -> no output, no throw, no files', async () => {
  const dir = tmp();
  for (const i of [null, undefined, 42, 'str', [], {}, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } },
    { hook_event_name: 'PreToolUse', tool_name: 'Agent' }, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { prompt: 5 } },
    { hook_event_name: 'PostToolUse', tool_name: 'Bash' }, { hook_event_name: 'Stop' }]) {
    const r = await evaluate(i, { dir }); assert.equal(r.output, null);
  }
  assert.equal(reg(dir).length, 0);
});
test('unwritable dir never throws', async () => {
  const r = await pre(join(tmp(), 'missing', 'sub'), P); assert.equal(r.output, null);
});

test('H1: non-empty last_assistant_message without a status line falls back to the handback status', async () => {
  const t = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: 'BLOCKED\nwhy' } }] } });
  const dir = tmp();
  await evaluate({ session_id: 's1', hook_event_name: 'SubagentStop', agent_id: 'h1', last_assistant_message: 'Final summary text', agent_transcript_path: 'x' }, { dir, transcriptReader: () => ({ text: t }) });
  assert.equal(reg(dir)[0].status, 'BLOCKED');
});

const script = join(dirname(fileURLToPath(import.meta.url)), 'agent-hooks.mjs');
const cli = (input, dir) => spawnSync('node', [script], { input, env: { ...process.env, JEV_DIR: dir }, encoding: 'utf8', timeout: 3000 });
test('CLI: garbage stdin exits 0 silently; deny prints JSON', () => {
  const dir = tmp();
  for (const input of ['not json', '', '[]', 'null']) { const r = cli(input, dir); assert.equal(r.status, 0); assert.equal(r.stdout, ''); }
  const ev = JSON.stringify({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_cli1', tool_input: { description: 'd', prompt: 'Model-lock: why', subagent_type: 'worker' } });
  const r = cli(ev, dir);
  assert.equal(r.status, 0); assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

// handback race: the host may write the SubagentHandback line while the hook runs
const hbLine = (m) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'SubagentHandback', input: { message: m } }] } });
const userLine = (s) => JSON.stringify({ type: 'user', message: { role: 'user', content: s } });
const stopRun = async (texts, { lam = '', step = 0, env = {} } = {}) => {
  const dir = tmp(); let reads = 0; let t = 1000;
  const transcriptReader = () => ({ text: texts[Math.min(reads++, texts.length - 1)] });
  await evaluate({ session_id: 's1', hook_event_name: 'SubagentStop', agent_id: 'w1', last_assistant_message: lam, agent_transcript_path: 'x' },
    { dir, env, transcriptReader, now: () => (t += step), sleep: async () => {} });
  return { stop: reg(dir).at(-1), reads };
};
test('SubagentStop: handback not yet written -> re-reads until it lands', async () => {
  const { stop, reads } = await stopRun(['', hbLine('PARTIAL\nwhy')], { step: 10 });
  assert.deepEqual([stop.status, reads], ['PARTIAL', 2]); assert.ok(stop.waited_ms > 0);
});
test('SubagentStop: handback never lands -> unknown after the wait cap', async () => {
  const { stop, reads } = await stopRun([''], { step: 200 });
  assert.equal(stop.status, 'unknown'); assert.ok(reads > 1 && reads <= 10, String(reads)); assert.ok(stop.waited_ms >= 1500);
});
test('SubagentStop: a current handback without a status line, or a status in last_assistant_message -> no wait', async () => {
  const a = await stopRun([hbLine('ISSUES 23')], { step: 10 });
  assert.deepEqual([a.stop.status, a.reads, a.stop.waited_ms], ['unknown', 1, undefined]);
  const b = await stopRun([''], { lam: 'DONE\nAll 3 tests pass.', step: 10 });
  assert.deepEqual([b.stop.status, b.reads, b.stop.waited_ms], ['DONE', 0, undefined]);
});
test('SubagentStop: non-empty last_assistant_message without status waits only on the VS Code host', async () => {
  const cli = await stopRun(['', hbLine('PARTIAL\nwhy')], { lam: 'summary text', step: 10, env: { CLAUDE_CODE_ENTRYPOINT: 'cli' } });
  assert.deepEqual([cli.stop.status, cli.reads], ['unknown', 1]);
  const vs = await stopRun(['', hbLine('PARTIAL\nwhy')], { lam: 'summary text', step: 10, env: { CLAUDE_CODE_ENTRYPOINT: 'claude-vscode' } });
  assert.deepEqual([vs.stop.status, vs.reads], ['PARTIAL', 2]);
});
test('SubagentStop: resumed agent waits for the new round, not the old handback', async () => {
  const old = [hbLine('DONE\nold'), userLine('resume')].join('\n');
  const { stop } = await stopRun([old, old + '\n' + hbLine('BLOCKED\nnew')], { step: 10 });
  assert.equal(stop.status, 'BLOCKED');
});
test('UserPromptSubmit: first prompt fires through the loader, second does not; other entrypoint skips', async () => {
  const dir = tmp();
  const input = { session_id: 'up1', hook_event_name: 'UserPromptSubmit', prompt: 'hello' };
  const cliEnv = { CLAUDE_CODE_ENTRYPOINT: 'cli' };
  const h = JSON.parse((await evaluate(input, { dir, env: cliEnv })).output).hookSpecificOutput;
  assert.equal(h.hookEventName, 'UserPromptSubmit');
  assert.ok(h.additionalContext.includes('main-pick.mjs'));
  assert.equal((await evaluate(input, { dir, env: cliEnv })).output, null);
  assert.equal((await evaluate({ ...input, session_id: 'up2' }, { dir, env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } })).output, null);
});
test('UserPromptSubmit: broken trigger module -> null (fail-open)', async () => {
  const r = await evaluate({ session_id: 'up3', hook_event_name: 'UserPromptSubmit' }, { dir: tmp(), loader: () => { throw new Error('x'); } });
  assert.equal(r.output, null);
});

for (const [name, fn] of cases) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
