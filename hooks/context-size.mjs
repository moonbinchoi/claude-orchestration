// shortcut: duplicates lastAssistant in jev/stale-resume.mjs, merge when that file is next edited
// Context size of the last main-conversation assistant record in a transcript tail, or null.
export function contextSize(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let r;
    try { r = JSON.parse(lines[i]); } catch { continue; }
    const u = r?.message?.usage;
    if (r?.type === 'assistant' && r.isSidechain !== true && u) {
      // zero-sum records (synthetic API-error lines) are skipped, as in stale-resume
      const sum = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      if (sum > 0) return sum;
    }
  }
  return null;
}
