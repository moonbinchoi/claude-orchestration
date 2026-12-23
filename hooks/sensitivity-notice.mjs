// PreToolUse/PostToolUse/PostToolUseFailure/UserPromptSubmit hook: notice when the main or a finished subagent wrote to protected files (S3). Never blocks.
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRegistry } from '../jev/registry.mjs';
import { snapshot } from './asset-snapshot.mjs';
import { lostHistory } from './lost-history.mjs';
import { classify } from './sensitivity.mjs';
import { diffSnapshots } from './snapshot-diff.mjs';

const TAIL = 'Before reporting completion, run the test or check commands for the changed files. If the work is D1 on the Model scale, check the write yourself and send no reviewer; from D2, dispatch one independent `reviewer` review. One review, sent after the last write, covers every notice of the same work. Its brief has this on its own line, without backticks: Model-lock: opus';
const ID = /^[A-Za-z0-9_-]+$/;
const isId = (s) => typeof s === 'string' && ID.test(s);
const SHELL = ['Bash', 'PowerShell'];

const list = (paths) => {
  const u = [...new Set(paths)];
  return u.slice(0, 5).join(', ') + (u.length > 5 ? ` and ${u.length - 5} more` : '');
};

export function onEvent(input, { recordDir, jevDir, now = Date.now, rate = classify, snap = snapshot, lost = lostHistory } = {}) {
  try {
    const ev = input?.hook_event_name;
    if (typeof ev !== 'string') return null;
    const { session_id: sid, agent_id: aid, tool_name: tool, tool_use_id: tuid, cwd } = input;
    mkdirSync(recordDir, { recursive: true });
    const notices = [];

    const handleS3 = (paths) => {
      if (!paths.length) return;
      if (aid) { if (isId(aid)) appendFileSync(path.join(recordDir, `sub-${aid}`), paths.map((p) => `${p}\n`).join('')); return; }
      if (!isId(sid)) return;
      try { writeFileSync(path.join(recordDir, `main-${sid}`), '', { flag: 'wx' }); } catch (e) { if (e?.code === 'EEXIST') return; throw e; }
      notices.push(`Sensitivity notice (S3): this session wrote to ${list(paths)}. ${TAIL}`);
    };

    if (ev === 'PreToolUse' && (tool === 'Write' || tool === 'Edit')) {
      const r = rate(tool, input.tool_input, cwd);
      if (r?.level === 'S3') handleS3(r.paths ?? []);
    } else if (SHELL.includes(tool) && isId(tuid)) {
      const file = path.join(recordDir, `snap-${tuid}.json`);
      if (ev === 'PreToolUse') {
        // shortcut: snapshots of calls that never reach PostToolUse stay in the temp dir, prune by age if they pile up
        writeFileSync(file, JSON.stringify(snap(cwd)));
      } else if (ev === 'PostToolUse' || ev === 'PostToolUseFailure') {
        let before;
        try { before = JSON.parse(readFileSync(file, 'utf8')); } catch { before = null; }
        if (before) {
          rmSync(file, { force: true });
          const after = snap(cwd);
          handleS3([...diffSnapshots(before, after), ...lost(before, after)]);
        }
      }
    }

    if (!aid && isId(sid) && (ev === 'PostToolUse' || ev === 'UserPromptSubmit')) {
      for (const d of readRegistry(jevDir, now(), sid)) {
        if (!isId(d.agent_id) || d.status === 'running') continue;
        const f = path.join(recordDir, `sub-${d.agent_id}`);
        let paths;
        try { paths = readFileSync(f, 'utf8').split('\n').filter(Boolean); renameSync(f, `${f}.delivered`); } catch { continue; }
        if (paths.length) notices.push(`Sensitivity notice (S3): subagent "${d.description}" wrote to ${list(paths)}. ${TAIL}`);
      }
    }

    return notices.length ? { hookSpecificOutput: { hookEventName: ev, additionalContext: notices.join('\n') } } : null;
  } catch { return null; } // fail open
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  setTimeout(() => process.exit(0), 4000).unref();
  let raw = '';
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try {
      const out = onEvent(JSON.parse(raw), {
        recordDir: process.env.SENSITIVITY_NOTICE_DIR || path.join(os.tmpdir(), 'claude-sensitivity-notice'),
        jevDir: process.env.JEV_DIR || path.join(os.homedir(), '.claude', 'jev'),
      });
      if (out) process.stdout.write(JSON.stringify(out));
    } catch { /* fail open */ }
  });
}
