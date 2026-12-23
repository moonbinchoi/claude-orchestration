import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// --no-optional-locks: status must not take index.lock and race another agent's git add/commit.
const git = (dir, ...args) => execFileSync('git', ['--no-optional-locks', '-C', dir, ...args], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });

const defaultRepos = (home) => [
  { dir: `${home}/.claude`, paths: ['CLAUDE.md', 'settings.json', 'rules', 'agents', 'hooks', 'jev', 'skills'], walk: ['skills'] },
  { dir: 'E:/Claude/sdlc-plugin', paths: ['.'], walk: [] },
];

// Script runs rewrite these (.pyc, FETCH_HEAD), so they must not count as asset changes.
const SKIP_DIRS = new Set(['.git', '__pycache__', 'node_modules']);
function walkFiles(dir, out, skip) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name) || join(dir, e.name) === skip) continue;
    if (e.isDirectory()) walkFiles(join(dir, e.name), out, skip);
    else if (e.isFile()) out.add(join(dir, e.name));
  }
}

export function snapshot(cwd, { repos = defaultRepos(homedir()) } = {}) {
  const out = { assets: {}, deleted: [], refs: {} };
  const failed = [];
  const seen = new Set();
  for (const { dir, paths, walk } of [...repos, { dir: cwd, paths: [], walk: [] }]) {
    let head, root;
    try {
      const [cdup, h] = git(dir, 'rev-parse', '--show-cdup', 'HEAD').split('\n'); // status paths are relative to the repo root
      head = h; root = resolve(dir, cdup);
    } catch (e) {
      if (e.code === 'ETIMEDOUT') failed.push(dir); // else: missing dir, not a repo, or no commit: stable skip
      continue;
    }
    if (seen.has(root.toLowerCase())) continue; // case-insensitive: cwd may spell the drive letter differently
    seen.add(root.toLowerCase());
    try {
      const assets = {}, deleted = [], files = new Set();
      if (paths.length) for (const f of git(dir, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...paths).split('\0')) if (f) files.add(join(dir, f));
      for (const w of walk) if (existsSync(join(dir, w))) walkFiles(join(dir, w), files, join(dir, 'skills', 'synced')); // a walk error fails the whole repo; skills/synced is the harness's account skill sync
      for (const f of files) try { const s = statSync(f); assets[f] = `${s.size}:${s.mtimeMs}`; } catch { /* file gone */ }
      for (const e of git(dir, 'status', '--porcelain', '-z', '--no-renames', '-uno').split('\0'))
        if (e.length > 3 && (e[0] === 'D' || e[1] === 'D')) deleted.push(join(root, e.slice(3)));
      const refs = { HEAD: head };
      for (const l of git(dir, 'for-each-ref', '--format=%(refname) %(objectname)').split('\n')) if (l) refs[l.split(' ')[0]] = l.split(' ')[1];
      Object.assign(out.assets, assets); out.deleted.push(...deleted); out.refs[root] = refs;
    } catch { failed.push(dir); }
  }
  if (failed.length) out.failed = failed;
  return out;
}
