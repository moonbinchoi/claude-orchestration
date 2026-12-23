// main-pick: CLI for the first prompt of a session. `node main-pick.mjs "<1-2 English sentences>"`; prints ONE line:
// Jev's pick of model and effort for the MAIN session (raw argmax, runner-up shown when unsure). Fail-open, always exit 0.
import { appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JevError, systemOne } from './jev-client.mjs';
import { GUARD, buildRequest, checkText } from './jev-request.mjs';
import { createBreaker } from './breaker.mjs';
import { loadConfig } from './guard-common.mjs';

const defaultDir = () => join(homedir(), '.claude', 'jev');
const P_MAX_LOW = 0.6;
const ATTEMPT_MS = 1500;
const DEADLINE_MS = 3000;

export const ROLE = 'This pick is for the MAIN session of a coding agent. The main session plans, makes the central judgments and does smaller work itself; it hands large, independent pieces to subagents and checks their results.';
export const QUESTIONS = {
  model: {
    type: 'choice',
    instructions: ROLE + ' Pick the model the main session needs to do its part of the described work well. Judge the decisions the work demands, not how much work there is.' + GUARD,
    criteria: {
      haiku: 'Little to decide: the work is simple and fully specified.',
      sonnet: 'Moderate judgment: a plan for a few related pieces, and routine judgment on the results.',
      opus: 'Heavy judgment: ambiguous scope, design decisions, many interacting parts, or risky or irreversible work.',
    },
  },
  effort: {
    type: 'choice',
    instructions: ROLE + ' Pick the reasoning effort the main session needs for the described work. Judge how hard the open decisions are, not the number of steps or the length of the description.' + GUARD,
    criteria: {
      low: 'Nothing to weigh: a lookup, a status report, or one small specified change.',
      medium: 'The path is clear or a plan is already approved, even when the work has many steps.',
      high: 'The path is open: the session must compare approaches, find an unknown cause, or design something.',
      xhigh: 'Several hard decisions that depend on each other, such as the architecture of a whole system.',
      max: 'A mistake would be very costly and the right answer is hard to check.',
    },
  },
};

// top two answers of one question, with the runner-up shown when p_max is weak; the margin is only logged
function show(a) {
  const [[c1, p1], [c2, p2]] = Object.entries(a.probabilities).sort((x, y) => y[1] - x[1]);
  return { margin: p1 - p2, text: `${c1} ${p1.toFixed(2)}${p1 < P_MAX_LOW ? ` (${c2} ${p2.toFixed(2)}, low confidence)` : ''}` };
}

export async function pick(input, { fetchImpl = fetch, now = Date.now, dir = defaultDir() } = {}) {
  const start = now();
  const rec = { ts: new Date(start).toISOString(), kind: 'pick', summary: input?.summary, probs: null, confidence: null, margin: null, line: null, fallback_reason: null, latency_ms: 0, jev_model_alias: null, jev_model_resolved: null };
  const fail = (reason) => { rec.fallback_reason = reason; rec.line = `Jev failed: ${reason}`; return rec.line; };
  let line;
  try {
    rec.jev_model_alias = loadConfig(dir, 'mainPick', []).alias;
    // first prompts are raw user text: also reject URLs, emails and paths guard() lets through
    const rule = input && typeof input === 'object' ? checkText(input.summary, { slash: true }) : null;
    if (!input || typeof input !== 'object') { delete rec.summary; line = fail('bad_input'); }
    else if (rule) { delete rec.summary; line = fail(`input_rejected: ${rule}`); }
    else {
      const br = createBreaker({ dir, now });
      if (br.open) line = fail('circuit_open');
      else {
        try {
          const body = buildRequest({ alias: rec.jev_model_alias, state: { summary: input.summary }, questions: QUESTIONS });
          const res = await systemOne({ body, fetchImpl, signal: AbortSignal.timeout(DEADLINE_MS), timeoutMs: ATTEMPT_MS });
          br.ok();
          const m = show(res.answers.model);
          const e = show(res.answers.effort);
          rec.probs = { model: res.answers.model.probabilities, effort: res.answers.effort.probabilities };
          rec.confidence = { model: res.answers.model.confidence, effort: res.answers.effort.confidence };
          rec.margin = { model: m.margin, effort: e.margin };
          rec.jev_model_resolved = res.model ?? null;
          rec.line = line = `Jev: ${m.text} / effort ${e.text}`;
        } catch (err) {
          br.fail();
          line = fail(err instanceof JevError ? err.reason : 'network');
        }
        br.save();
      }
    }
  } catch {
    line = fail('internal_error');
  }
  rec.latency_ms = now() - start;
  try { appendFileSync(join(dir, 'main-pick.jsonl'), JSON.stringify(rec) + '\n'); } catch { /* logging never breaks the run */ }
  return line;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let line = 'Jev failed: internal_error';
  try {
    // summary as argv (no stdin JSON: the Bash sandbox blocks brace-and-quote heredocs)
    const summary = process.argv.slice(2).join(' ').trim();
    line = await pick(summary ? { summary } : null, { dir: process.env.JEV_DIR || defaultDir() });
  } catch { /* fail-open */ }
  console.log(line);
  process.exitCode = 0;
}
