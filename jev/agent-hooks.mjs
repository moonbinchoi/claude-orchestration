// agent-hooks: hook entry for PreToolUse(Agent), PostToolUse(Agent), SubagentStop and UserPromptSubmit. Records events in the registry and
// runs router-guard (model downgrade); UserPromptSubmit runs stale-resume (blocks a resume that would rewrite an expired cache), then main-pick-trigger (first-prompt model hint). Each guard loads in its own try/catch so one broken module never stops the other
// or the recording. Fail-open, always exit 0.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { append } from './registry.mjs';
import { readReport } from './subagent-report.mjs';
import { readTail } from './transcript-read.mjs';
import { dispatchEvent } from './guard-common.mjs';

const defaultDir = () => join(homedir(), '.claude', 'jev');
// the host can write the SubagentHandback line while SubagentStop runs; re-read within this budget (entry self-exits at 4 s)
const WAIT_MAX_MS = 1500;
const POLL_MS = 100;

const attempt = async (fn) => { try { return await fn(); } catch { return null; } };

export async function evaluate(input, { fetchImpl = fetch, dir = defaultDir(), now = Date.now, transcriptReader = readTail, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), loader = (f) => import(`./${f}`), env = process.env } = {}) {
  if (!input || typeof input !== 'object') return { output: null };
  const ev = input.hook_event_name;
  const sid = input.session_id ?? null;
  const ts = () => new Date(now()).toISOString();
  const out = (o) => ({ output: o ? JSON.stringify(o) : null });

  if (ev === 'PreToolUse' && input.tool_name === 'Agent') {
    if (typeof input.tool_input?.prompt !== 'string') return { output: null };
    const ro = await attempt(async () => (await loader('router-guard.mjs')).onDispatch(input, { fetchImpl, dir, now }));
    const updated = ro?.hookSpecificOutput?.updatedInput;
    if (updated) input = { ...input, tool_input: updated }; // the registry sees the model actually dispatched
    // a denied dispatch is not registered
    if (ro?.hookSpecificOutput?.permissionDecision !== 'deny') append(dir, 'registry.jsonl', dispatchEvent(input, ts()));
    return out(ro);
  }

  if (ev === 'PostToolUse' && input.tool_name === 'Agent') {
    const r = input.tool_response ?? {};
    append(dir, 'registry.jsonl', { ts: ts(), event: 'link', session_id: sid, tool_use_id: input.tool_use_id ?? null, agent_id: r.agentId ?? null, resolved_model: r.resolvedModel ?? null, launch_status: r.status ?? null });
    return { output: null };
  }

  if (ev === 'UserPromptSubmit') {
    const stale = await attempt(async () => (await loader('stale-resume.mjs')).onPrompt(input, { dir, env, now }));
    if (stale) return out(stale);
    return out(await attempt(async () => (await loader('main-pick-trigger.mjs')).onPrompt(input, { dir, env, now })));
  }

  if (ev === 'SubagentStop') {
    const read = (p) => transcriptReader(p)?.text ?? ''; // readReport catches a failed read
    const t0 = now();
    let report = readReport(input, read);
    let polls = 0;
    // the CLI fills last_assistant_message, so a non-empty message only waits for the handback on the VS Code host
    const mayWait = !String(input.last_assistant_message ?? '').trim() || env.CLAUDE_CODE_ENTRYPOINT === 'claude-vscode';
    while (mayWait && report.pending && now() - t0 < WAIT_MAX_MS) { await sleep(POLL_MS); polls++; report = readReport(input, read); }
    const waited = polls ? now() - t0 : 0;
    const { status } = report;
    append(dir, 'registry.jsonl', { ts: ts(), event: 'stop', session_id: sid, agent_id: input.agent_id ?? null, status, ...(waited > 0 && { waited_ms: waited }) });
    return { output: null };
  }
  return { output: null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setTimeout(() => process.exit(0), 4000).unref(); // margin under the 5 s hook timeout for cold starts
  try {
    let raw = '';
    for await (const chunk of process.stdin) raw += chunk;
    let input = null;
    try { input = JSON.parse(raw); } catch { /* garbage stdin: silent exit */ }
    if (input && typeof input === 'object') {
      const { output } = await evaluate(input, { dir: process.env.JEV_DIR || defaultDir() });
      if (output) process.stdout.write(output);
    }
  } catch { /* fail-open */ }
  process.exitCode = 0;
}
