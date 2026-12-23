// PostToolUse + UserPromptSubmit hook: one-time notice when the main context crosses 100K and 200K tokens. Never blocks.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readTail } from '../jev/transcript-read.mjs';
import { contextSize } from './context-size.mjs';

const DELEGATE = 'From now on the "After that notice" paragraph under "Delegation is a standing request" in rules/orchestration.md applies, with its exceptions.';

// Marker files are never pruned except by dropping below the threshold; empty files, so cost is negligible.
export function onEvent(input, { recordDir, reader = readTail } = {}) {
  try {
    const sid = input?.session_id;
    if (input?.agent_id || typeof sid !== 'string' || !/^[A-Za-z0-9_-]+$/.test(sid) || typeof input.transcript_path !== 'string') return null;
    if (typeof input.hook_event_name !== 'string') return null;
    // shortcut: a tool result over 2 MB after the last assistant record hides it and the notice waits for the next call, raise the tail if notices arrive late
    const size = contextSize(reader(input.transcript_path, 2 * 1024 * 1024).text);
    if (size === null) return null;
    mkdirSync(recordDir, { recursive: true });
    const mark = (t) => {
      try { writeFileSync(path.join(recordDir, `${sid}-${t}`), '', { flag: 'wx' }); return true; } catch (e) { if (e?.code === 'EEXIST') return false; throw e; }
    };
    for (const t of [100, 200]) if (size <= t * 1000) rmSync(path.join(recordDir, `${sid}-${t}`), { force: true });
    const k = Math.round(size / 1000);
    let additionalContext = null;
    if (size > 200_000 && mark(200)) {
      // a session that jumped past 200K also gets the 100K advice, and its marker so 100K does not fire next call
      const first100 = mark(100);
      additionalContext = `Context notice: the main context is about ${k}K tokens (over 200K). As soon as the current phase ends, write a status file and suggest a new session to the user.${first100 ? ` ${DELEGATE}` : ''}`;
    } else if (size > 100_000 && size <= 200_000 && mark(100)) {
      additionalContext = `Context notice: the main context is about ${k}K tokens (over 100K). ${DELEGATE} When the current phase ends, write a status file and suggest a new session.`;
    }
    return additionalContext && { hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext } };
  } catch { return null; } // fail open
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  setTimeout(() => process.exit(0), 4000).unref();
  let raw = '';
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('error', () => process.exit(0));
  process.stdin.on('end', () => {
    try {
      const out = onEvent(JSON.parse(raw), { recordDir: process.env.CONTEXT_NOTICE_DIR || path.join(os.tmpdir(), 'claude-context-notice') });
      if (out) process.stdout.write(JSON.stringify(out));
    } catch { /* fail open */ }
  });
}
