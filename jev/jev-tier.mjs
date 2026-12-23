// jev-tier: model-tier question (used by router-guard). Fail-open, always exit 0.
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JevError, systemOne } from './jev-client.mjs';
import { createBreaker } from './breaker.mjs';
import { TYPE } from './guard-common.mjs';
import { GUARD, buildRequest, checkText, guard } from './jev-request.mjs';

export { guard }; // ask-check.mjs imports it from here

const DEFAULTS = {
  confidenceFloor: 0.6,
  attemptTimeoutMs: 1500,
  deadlineMs: 3000,
  breakerFailures: 3,
  breakerOpenMs: 30000,
  cacheTtlMs: 86400000,
  modelAlias: 'jev-latest',
};
const TIERS = ['haiku', 'sonnet', 'opus'];
// Q15: minimum tier per agent type; other types have no floor
export const FLOOR = { analyst: 'sonnet', reviewer: 'sonnet' };
const defaultDir = () => join(homedir(), '.claude', 'jev');

export const MODEL_Q = {
  type: 'choice',
  instructions:
    'Pick the lowest tier that can complete the described work well on the first attempt. Judge the judgment the work needs, not how much material it reads or edits.' + GUARD,
  criteria: {
    haiku: 'Covers: running commands, exact edits fully specified in the brief, file operations, collecting matches into a fixed format. Does not cover: choosing between approaches, or writing for a reader.',
    sonnet: 'Covers: judgment inside one module or one document, review against a given checklist, research with a clear question, summarising known material. Does not cover: design across modules, or decisions that are hard to reverse.',
    opus: 'Covers: design or root-cause reasoning across modules, open-ended correctness review, risky or hard-to-reverse decisions. Does not cover: work that follows a given checklist or exact instructions.',
  },
};

// the agent description stays out: the form carrying it failed validation
function buildBody(summary, alias, agentType) {
  const facts = typeof agentType === 'string' && TYPE.test(agentType) ? { agent: { type: agentType } } : undefined;
  return buildRequest({ alias, state: { summary, facts }, questions: { model: MODEL_Q } });
}

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const writeJson = (f, v) => { try { writeFileSync(f, JSON.stringify(v)); } catch { /* state IO never breaks the run */ } };

export function decide(model, cfg) {
  const p = model.probabilities;
  const ranked = TIERS.map((t) => [t, p[t]]).sort((a, b) => b[1] - a[1]);
  const margin = ranked[0][1] - ranked[1][1];
  let idx = TIERS.indexOf(ranked[0][0]);
  if (model.confidence < cfg.confidenceFloor) idx = Math.min(idx + 1, TIERS.length - 1);
  return { model: TIERS[idx], margin };
}

function loadConfig(dir) {
  const user = readJson(join(dir, 'config.json'));
  const cfg = { ...DEFAULTS };
  if (user && typeof user === 'object') {
    for (const k of Object.keys(DEFAULTS)) {
      if (typeof user[k] === typeof DEFAULTS[k] && (typeof user[k] !== 'number' || Number.isFinite(user[k])) && user[k] !== '') cfg[k] = user[k];
    }
  }
  return cfg;
}

export async function run(input, { fetchImpl = fetch, now = Date.now, dir = defaultDir(), deadlineMs } = {}) {
  const cfg = loadConfig(dir);
  // ponytail: cache dir grows unbounded; prune expired files on read if it matters
  try { mkdirSync(join(dir, 'cache'), { recursive: true }); } catch { /* ignore */ }
  const br = createBreaker({ dir, now, failures: cfg.breakerFailures, openMs: cfg.breakerOpenMs });
  const signal = AbortSignal.timeout(deadlineMs ?? cfg.deadlineMs);
  const logFile = join(dir, 'shadow.jsonl');
  const log = (rec) => { try { appendFileSync(logFile, JSON.stringify(rec) + '\n'); } catch { /* ignore */ } };
  const tasks = Array.isArray(input?.tasks) ? input.tasks : [];

  const one = async (t) => {
    const start = now();
    const base = { id: t?.id ?? null, agent_type: t?.agent_type ?? null };
    const out = { id: base.id, model: null, probs: null, margin: null, fallback_reason: null, latency_ms: 0 };
    const finish = (extra = {}) => {
      out.latency_ms = extra.cached ? 0 : now() - start;
      log({
        ts: new Date(start).toISOString(), ...base, summary: t.summary, rule_model: t.rule_model ?? null,
        probs: out.probs, model: out.model, margin: out.margin, confidence: extra.confidence ?? null,
        latency_ms: out.latency_ms, fallback_reason: out.fallback_reason, cached: extra.cached ?? false,
        jev_raw: extra.raw ?? null, floor_applied: extra.floor_applied ?? false, jev_model_alias: cfg.modelAlias, jev_model_resolved: extra.resolved ?? null,
        fallback_detail: extra.detail ?? null,
      });
      return out;
    };
    const fail = (reason, extra) => { out.fallback_reason = reason; return finish(extra); };

    const rule = checkText(t?.summary);
    if (rule) {
      out.fallback_reason = `input_rejected: ${rule}`;
      log({ ts: new Date(start).toISOString(), ...base, fallback_reason: out.fallback_reason });
      return out;
    }

    const body = buildBody(t.summary, cfg.modelAlias, t.agent_type);
    const cacheFile = join(dir, 'cache', createHash('sha1').update(JSON.stringify(body)).digest('hex') + '.json');
    let res = null;
    let cached = false;
    const derive = (r) => ({
      d: decide(r.answers.model, cfg),
      probs: { model: r.answers.model.probabilities },
    });
    let derived = null;
    const c = readJson(cacheFile);
    if (c && typeof c.ts === 'number' && now() - c.ts < cfg.cacheTtlMs && c.response) {
      try { derived = derive(c.response); res = c.response; cached = true; } catch { derived = null; res = null; }
    }

    if (!res) {
      if (br.open) return fail('circuit_open');
      try {
        res = await systemOne({ body, fetchImpl, signal, timeoutMs: cfg.attemptTimeoutMs });
      } catch (e) {
        br.fail();
        // JevError messages name the failed check only (never bodies or headers)
        return e instanceof JevError ? fail(e.reason, { detail: e.message }) : fail('network');
      }
      br.ok();
      derived = derive(res);
      writeJson(cacheFile, { ts: now(), response: res });
    }

    const raw = derived.d.model;
    const floor = FLOOR[base.agent_type];
    const floorApplied = !!floor && TIERS.indexOf(raw) < TIERS.indexOf(floor);
    out.model = floorApplied ? floor : raw;
    out.margin = derived.d.margin;
    out.probs = derived.probs;
    return finish({ raw, floor_applied: floorApplied, cached, confidence: res.answers.model.confidence, resolved: res.model });
  };

  const results = await Promise.all(tasks.map((t) => one(t).catch(() => ({ id: t?.id ?? null, model: null, probs: null, margin: null, fallback_reason: 'internal_error', latency_ms: 0 }))));
  br.save();
  return results;
}

export async function doctor({ fetchImpl = fetch, dir = defaultDir() } = {}) {
  const lines = [];
  const check = (name, ok, note = '') => lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}${note ? ': ' + note : ''}`);
  const cfg = loadConfig(dir);
  check('credentials present', !!process.env.TYPESAFE_API_KEY);
  if (process.env.TYPESAFE_API_KEY) {
    const t0 = Date.now();
    try {
      const res = await systemOne({ body: buildBody('Rename one variable in a single file as instructed.', cfg.modelAlias, 'worker'), fetchImpl, signal: AbortSignal.timeout(cfg.deadlineMs), timeoutMs: cfg.attemptTimeoutMs });
      check('round trip + validation', true, `${Date.now() - t0} ms, resolved model ${res.model}`);
      if (cfg.modelAlias !== 'jev-latest') {
        // one extra call: tells the user when the stable alias has moved away from the pinned version
        try {
          const latest = await systemOne({ body: buildBody('Rename one variable in a single file as instructed.', 'jev-latest', 'worker'), fetchImpl, signal: AbortSignal.timeout(cfg.deadlineMs), timeoutMs: cfg.attemptTimeoutMs });
          const seenFile = join(dir, 'latest.json');
          const seen = readJson(seenFile)?.resolved;
          writeJson(seenFile, { resolved: latest.model });
          if (seen && seen !== latest.model) lines.push(`NOTICE jev-latest moved from ${seen} to ${latest.model} (pinned: ${res.model}); review, then update modelAlias in config.json`);
          else lines.push(`OK jev-latest resolves to ${latest.model} (pinned: ${res.model})${seen ? '' : ', recorded as baseline'}`);
        } catch { lines.push('SKIP jev-latest check failed'); }
      }
    } catch (e) {
      check('round trip + validation', false, e instanceof JevError ? e.reason : 'error');
    }
  }
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'doctor') {
      console.log((await doctor()).join('\n'));
    } else {
      let raw = '';
      for await (const chunk of process.stdin) raw += chunk;
      let input = null;
      try { input = JSON.parse(raw); } catch { /* fail-open below */ }
      console.log(JSON.stringify(await run(input)));
    }
  } catch {
    console.log('[]');
  }
  process.exitCode = 0;
}
