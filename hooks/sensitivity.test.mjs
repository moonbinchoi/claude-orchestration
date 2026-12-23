import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { classify } from './sensitivity.mjs';

const H = 'C:\\Users\\skyra';
const c = (name, input, cwd = 'E:\\work') => classify(name, input, cwd, { home: H }).level;
for (const p of ['C:\\Users\\skyra\\.claude\\rules\\orchestration.md', 'C:/Users/skyra/.claude/settings.json', 'c:/users/skyra/.claude/CLAUDE.md', 'C:/Users/skyra/.claude/agents/worker.md', 'C:/Users/skyra/.claude/jev/x.mjs', 'C:/Users/skyra/.claude/skills/jev/SKILL.md', 'E:\\Claude\\sdlc-plugin\\skills\\a\\SKILL.md'])
  assert.equal(c('Write', { file_path: p }), 'S3', p);
assert.equal(c('Edit', { file_path: 'rules/orchestration.md' }, 'C:\\Users\\skyra\\.claude'), 'S3');           // relative path
assert.equal(c('Write', { file_path: 'C:/Users/skyra/.claude/projects/e--x/memory/a.md' }), 'S2');             // memory folder
assert.equal(c('Write', { file_path: 'E:/work/src/a.js' }), 'S2');
assert.equal(c('Write', { file_path: undefined }), 'S2');
// account skill sync: the harness writes skills/synced itself; other skill folders still count
assert.equal(c('Write', { file_path: 'C:/Users/skyra/.claude/skills/synced/b/manifest.json' }), 'S2');
assert.equal(c('Write', { file_path: 'C:/Users/skyra/.claude/skills/synced-x/SKILL.md' }), 'S3');
// shell commands are never rated by string: always S2
for (const cmd of ['git reset --hard HEAD~1', 'cp a.md ~/.claude/rules/x.md', 'rm tracked.txt', 'node -e "x"', 'cp "unterminated'])
  assert.equal(c('Bash', { command: cmd }), 'S2', cmd);
assert.equal(c('Bash', { command: undefined }), 'S2');
assert.deepEqual(classify('Write', { file_path: 'C:/Users/skyra/.claude/CLAUDE.md' }, 'E:\\work', { home: H }).paths, ['C:/Users/skyra/.claude/CLAUDE.md']);
process.chdir(tmpdir()); // undefined cwd falls back to process.cwd(); keep it outside the S3 roots
assert.equal(classify('Write', { file_path: 'a' }, undefined, { home: H }).level, 'S2'); // non-string cwd does not throw
console.log('sensitivity ok');
