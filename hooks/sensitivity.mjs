import { homedir } from 'node:os';
import { win32 } from 'node:path';

// Rates Write/Edit targets only; shell commands are rated by before/after snapshots, not strings.
export function classify(toolName, toolInput, cwd, { home = homedir() } = {}) {
  const fp = toolInput?.file_path;
  if (!['Write', 'Edit'].includes(toolName) || typeof fp !== 'string' || !fp) return { level: 'S2', paths: [] };
  const abs = win32.resolve(typeof cwd === 'string' ? cwd : '', fp).replaceAll('\\', '/');
  const lower = abs.toLowerCase();
  const root = `${home.replaceAll('\\', '/')}/.claude/`.toLowerCase();
  // skills/synced is written by the harness's account skill sync
  const hit = ['claude.md', 'settings.json'].some((f) => lower === root + f)
    || (['rules/', 'agents/', 'hooks/', 'jev/', 'skills/'].some((d) => lower.startsWith(root + d)) && !lower.startsWith(`${root}skills/synced/`))
    || lower.startsWith('e:/claude/sdlc-plugin/');
  return hit ? { level: 'S3', paths: [abs] } : { level: 'S2', paths: [] };
}
