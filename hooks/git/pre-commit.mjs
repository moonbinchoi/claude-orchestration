import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

try {
  if (git('diff', '--cached', '--name-only', '--', 'settings.json').trim()) {
    const staged = JSON.parse(git('show', ':settings.json'));
    let head = {};
    try { head = JSON.parse(git('show', 'HEAD:settings.json')); } catch {}
    for (const key of ['model', 'effortLevel']) {
      if (staged[key] !== head[key]) throw new Error(`settings.json: top-level "${key}" differs from HEAD (user-owned value)`);
    }
    const lines = git('diff', '--cached', '-U0', '--', 'settings.json').split('\n')
      .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
    if (lines.some((l) => /sdlc/i.test(l))) throw new Error('settings.json: staged diff touches sdlc lines (user-owned)');
  }
} catch (e) {
  console.error(`pre-commit: ${e.message}\nSee ~/.claude/hooks/commit-procedure.md for how to stage without settings.json.`);
  process.exit(1);
}

// Tests of the staged folders, resolved from the committed repository's root (git's working directory for a hook).
// shortcut: tests run on the working tree, not the staged content; check the index out to a temp dir when a partly staged change slips through.
const changed = git('diff', '--cached', '--name-only', '--no-renames', '-z').split('\0');
const under = (dir) => changed.some((p) => p.startsWith(dir));
const testsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => `${dir}/${f}`) : []);
const tests = [];
if (under('hooks/') || under('jev/')) tests.push(...testsIn('hooks'), ...testsIn('hooks/git')); // hooks import jev modules
if (under('jev/')) tests.push(...testsIn('jev'));
if (under('tools/') && existsSync('tools/test_sift.py')) tests.push('tools/test_sift.py');

// git sets GIT_* for a hook; tests that create temporary repositories would act on this one instead
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
for (const file of tests) {
  const r = spawnSync(file.endsWith('.py') ? 'python' : process.execPath, [file], { env, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) {
    console.error(`pre-commit: ${file} failed\n${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}`);
    process.exit(1);
  }
}
