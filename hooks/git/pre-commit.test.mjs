import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const hooks = path.dirname(fileURLToPath(import.meta.url));
const base = { ...process.env }; delete base.CLAUDECODE;
const git = (cwd, args, env = base) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, env, encoding: 'utf8' });
const HEAD = '{\n  "model": "opus",\n  "theme": "light"\n}\n';

function attempt(name, staged, claude, headText = HEAD) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'precommit-'));
  git(d, ['init', '-q', '-b', 'main']); git(d, ['config', 'core.hooksPath', hooks]);
  fs.writeFileSync(path.join(d, 'other.txt'), '1');
  if (headText !== null) fs.writeFileSync(path.join(d, 'settings.json'), headText);
  git(d, ['add', '-A']); git(d, ['commit', '-q', '-m', 'base']);
  if (staged === null) fs.writeFileSync(path.join(d, 'other.txt'), '2');
  else fs.writeFileSync(path.join(d, 'settings.json'), staged);
  git(d, ['add', '-A']);
  const r = git(d, ['commit', '-q', '-m', name], claude ? { ...base, CLAUDECODE: '1' } : base);
  fs.rmSync(d, { recursive: true, force: true });
  return r.status;
}

assert.notEqual(attempt('R11', HEAD.replace('opus', 'sonnet'), true), 0);
assert.notEqual(attempt('effortLevel', HEAD.replace('}', '  ,"effortLevel": "low"\n}'), true), 0);
assert.notEqual(attempt('R11 new file', HEAD, true, null), 0);
assert.notEqual(attempt('R12', HEAD.replace('}', '  ,"enabledPlugins": { "SDLC@local": true }\n}'), true), 0);
assert.notEqual(attempt('bad json', '{ nope', true), 0);
assert.equal(attempt('other key', HEAD.replace('light', 'dark'), true), 0);
assert.equal(attempt('no settings change', null, true), 0);
assert.equal(attempt('R15 user', HEAD.replace('opus', 'sonnet'), false), 0);

// staged folders run their tests; every test logs its own path to ran.txt
const logs = (f, body = '') => `import fs from 'node:fs';\nfs.appendFileSync('ran.txt', '${f} ');\n${body}`;
const py = "open('ran.txt', 'a').write('tools/test_sift.py ')\n";
const TESTS = ['hooks/a.test.mjs', 'hooks/git/b.test.mjs', 'jev/c.test.mjs'];

// change: repo-relative path -> new text, or null to delete
function staged(change, bodies = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'precommit-'));
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), text); };
  git(d, ['init', '-q', '-b', 'main']); git(d, ['config', 'core.hooksPath', hooks]);
  for (const f of TESTS) put(f, logs(f, bodies[f]));
  put('tools/test_sift.py', py); put('jev/old.mjs', '1');
  git(d, ['add', '-A']); git(d, ['commit', '-q', '-m', 'base']);
  for (const [f, text] of Object.entries(change)) text === null ? fs.rmSync(path.join(d, f)) : put(f, text);
  git(d, ['add', '-A']);
  const r = git(d, ['commit', '-q', '-m', 'x'], { ...base, CLAUDECODE: '1', GIT_AUTHOR_NAME: 't' });
  let ran = [];
  try { ran = fs.readFileSync(path.join(d, 'ran.txt'), 'utf8').trim().split(' ').sort(); } catch {}
  fs.rmSync(d, { recursive: true, force: true });
  return { status: r.status, out: r.stdout + r.stderr, ran };
}

const HOOKS = ['hooks/a.test.mjs', 'hooks/git/b.test.mjs'];
let r = staged({ 'hooks/x.mjs': '1' });
assert.deepEqual([r.status, r.out, r.ran], [0, '', HOOKS]);
r = staged({ 'hooks/x.mjs': '1' }, { 'hooks/a.test.mjs': "console.log('OUT-LINE'); console.error('ERR-LINE'); process.exit(1);" });
assert.notEqual(r.status, 0);
for (const want of ['hooks/a.test.mjs', 'OUT-LINE', 'ERR-LINE']) assert.ok(r.out.includes(want), r.out);
r = staged({ 'other.txt': '1' }, { 'hooks/a.test.mjs': 'process.exit(1);' });
assert.deepEqual([r.status, r.ran], [0, []]);
r = staged({ 'hooks/x.mjs': '1' }, { 'hooks/a.test.mjs': 'const k = Object.keys(process.env).filter((n) => /^GIT_/i.test(n)); if (k.length) { console.log(k); process.exit(1); }' });
assert.equal(r.status, 0, r.out);
// jev changes run the hooks tests too; a deletion counts; each test runs once
assert.deepEqual(staged({ 'jev/old.mjs': null, 'hooks/x.mjs': '1' }).ran, [...HOOKS, 'jev/c.test.mjs']);
assert.deepEqual(staged({ 'tools/x.py': '1' }).ran, ['tools/test_sift.py']);
console.log('pre-commit: ok');
