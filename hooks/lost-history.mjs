import { execFileSync } from 'node:child_process';

// Commits in before.refs that changed or vanished in after and are now unreachable from every ref.
export function lostHistory(before, after) {
  if (before.failed?.length || after.failed?.length) return [];
  const lost = [];
  for (const [dir, refs] of Object.entries(before.refs)) {
    for (const [ref, commit] of Object.entries(refs)) {
      if (ref === 'refs/stash' || after.refs[dir]?.[ref] === commit) continue; // stash push/pop moves this ref routinely
      try {
        const out = execFileSync('git', ['--no-optional-locks', '-C', dir, 'rev-list', '-n', '1', commit, '--not', '--all'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (out) lost.push(`${dir} ${ref} (history rewritten)`);
      } catch { /* git failed: skip */ }
    }
  }
  return lost;
}
