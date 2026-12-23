// guard-common: small helpers shared by the Jev modules and the hook entry.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// slash path, url, email or backslash path left in text that would go to Jev
export const PATH_URL_EMAIL = /\w\/\w|:\/\/|@[\w-]+\.|\w\\\w/;
// one CJK character (Hangul, Han, Hiragana, Katakana), to detect text that is not English
export const CJK = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

// first line of a report: DONE | PARTIAL | BLOCKED, optionally after a `Status:` or `STATUS:` label
export const STATUS = /^[\s*#_>`-]*(?:(?:[Ss]tatus|STATUS)\s*:[\s*_`]*)?(DONE|PARTIAL|BLOCKED)\b/;

// agent type name: no dot or slash, so a type can never name a file outside the agents folder
export const TYPE = /^[A-Za-z][\w:-]{0,63}$/;

export const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

// config.json[key].mode when it is one of `modes`, else 'log'; the Jev model alias.
export function loadConfig(dir, key, modes) {
  const c = readJson(join(dir, 'config.json'));
  const mode = c?.[key]?.mode;
  return {
    mode: modes.includes(mode) ? mode : 'log',
    alias: typeof c?.modelAlias === 'string' && c.modelAlias ? c.modelAlias : 'jev-latest',
  };
}

export const normalize = (p) => p.trim().replace(/\s+/g, ' ').toLowerCase();

// The registry dispatch event for one Agent call.
export function dispatchEvent(input, ts) {
  const ti = input.tool_input;
  const norm = normalize(ti.prompt);
  const firstLine = ti.prompt.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return {
    ts, event: 'dispatch', session_id: input.session_id ?? null, tool_use_id: input.tool_use_id ?? null, subagent_type: ti.subagent_type ?? null,
    model: ti.model ?? null, effort: ti.effort ?? null, description: ti.description ?? null, summary: firstLine.match(/^Summary:\s*(.+)$/i)?.[1] ?? null,
    prompt_sha256: createHash('sha256').update(norm).digest('hex'), prompt: norm,
  };
}
