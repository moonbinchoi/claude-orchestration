import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshot } from './asset-snapshot.mjs';
import { diffSnapshots } from './snapshot-diff.mjs';
import { lostHistory } from './lost-history.mjs';

const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' });
const commitIn = (dir, name) => { writeFileSync(join(dir, name), name); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', name); };
const mk = () => { const d = mkdtempSync(join(tmpdir(), 'snap-')); git(d, 'init', '-q'); return d; };

const R = mk(), C = mk();
mkdirSync(join(R, 'rules')); mkdirSync(join(R, 'logs')); mkdirSync(join(R, 'skills/other'), { recursive: true });
writeFileSync(join(R, '.gitignore'), 'logs/\nskills/*\n');
writeFileSync(join(R, 'rules/a.md'), 'a'); writeFileSync(join(R, 'keep.txt'), 'k');
git(R, 'add', '-A'); git(R, 'commit', '-q', '-m', 'init');
commitIn(C, 't.txt');

mkdirSync(join(R, 'skills/x/.git'), { recursive: true }); mkdirSync(join(R, 'skills/x/__pycache__'));
writeFileSync(join(R, 'skills/x/.git/FETCH_HEAD'), '1'); writeFileSync(join(R, 'skills/x/__pycache__/a.pyc'), '1');
mkdirSync(join(R, 'skills/synced/b'), { recursive: true }); writeFileSync(join(R, 'skills/synced/b/manifest.json'), '1');
const repos = [{ dir: R, paths: ['rules', 'logs', 'skills'], walk: ['skills'] }];
const s0 = snapshot(C, { repos });
assert.deepEqual(Object.keys(s0.assets).filter((p) => /\.git|__pycache__/.test(p)), []);   // walk skips .git and __pycache__
assert.equal(s0.failed, undefined);
assert.equal(s0.assets[join(R, 'skills/synced/b/manifest.json')], undefined);        // account skill sync is not watched
assert.equal(Object.keys(snapshot(R.toLowerCase(), { repos }).refs).length, 1);             // cwd in another letter case: still one repo
assert.deepEqual(snapshot(C, { repos: [{ dir: R, paths: [], walk: ['rules/a.md'] }] }).failed, [R]); // walk error (not a directory) fails the repo
assert.equal(Object.keys(snapshot(R, { repos: [...repos, ...repos] }).refs).length, 1);     // one repo scanned once, however spelled
writeFileSync(join(R, 'skills/x/.git/FETCH_HEAD'), '22'); writeFileSync(join(R, 'skills/x/__pycache__/a.pyc'), '22');
assert.ok(s0.assets[join(R, 'rules/a.md')]);                       // tracked file
assert.equal(s0.assets[join(R, 'keep.txt')], undefined);           // outside paths
writeFileSync(join(R, 'rules/a.md'), 'changed!');                  // modified
writeFileSync(join(R, 'rules/new.md'), 'x');                       // untracked new file
writeFileSync(join(R, 'logs/x.jsonl'), 'x');                       // git-ignored file
writeFileSync(join(R, 'skills/other/SKILL.md'), 'x');              // ignored but walked
rmSync(join(C, 't.txt'));                                          // tracked file deleted in work repo
const s1 = snapshot(C, { repos });
assert.deepEqual(diffSnapshots(s0, s1), [join(C, 't.txt'), join(R, 'rules/a.md'), join(R, 'rules/new.md'), join(R, 'skills/other/SKILL.md')].sort());
// git commit and git add do not change working files
const s2 = snapshot(C, { repos }); git(R, 'add', '-A'); git(R, 'commit', '-q', '-m', 'x');
assert.deepEqual(diffSnapshots(s2, snapshot(C, { repos })), []);
// git rm shows as deletion
git(R, 'rm', '-q', 'rules/a.md');
assert.ok(diffSnapshots(s2, snapshot(C, { repos })).includes(join(R, 'rules/a.md')));
// non-repo cwd and missing repo: skipped, never thrown
assert.deepEqual(snapshot(tmpdir(), { repos: [{ dir: 'Z:/missing', paths: ['.'], walk: [] }] }), { assets: {}, deleted: [], refs: {} });
// history: new commit and deleting a merged branch lose no commits
const only = { repos: [] };
git(C, 'checkout', '-q', '--', '.');
const h0 = snapshot(C, only); commitIn(C, 'two'); git(C, 'branch', 'side'); git(C, 'branch', '-d', 'side');
assert.deepEqual(lostHistory(h0, snapshot(C, only)), []);
// history: reset --hard that drops a commit and commit --amend are caught
const h1 = snapshot(C, only); git(C, 'reset', '-q', '--hard', 'HEAD~1');
assert.match(lostHistory(h1, snapshot(C, only)).join('\n'), /\(history rewritten\)/);
const h2 = snapshot(C, only); git(C, 'commit', '-q', '--amend', '-m', 'amended');
assert.match(lostHistory(h2, snapshot(C, only)).join('\n'), /\(history rewritten\)/);
// reset --hard that only discards working changes loses no history
const h3 = snapshot(C, only); git(C, 'reset', '-q', '--hard');
assert.deepEqual(lostHistory(h3, snapshot(C, only)), []);
// stash push/pop moves refs/stash but loses no history
writeFileSync(join(C, 't.txt'), 'a'); git(C, 'stash', '-q'); writeFileSync(join(C, 't.txt'), 'b');
git(C, 'stash', '-q'); writeFileSync(join(C, 't.txt'), 'c'); git(C, 'stash', '-q');
const st0 = snapshot(C, only); git(C, 'stash', 'pop', '-q');
assert.deepEqual(lostHistory(st0, snapshot(C, only)), []);
// transient git failure (corrupt index): repo reported in failed, and both consumers return []
const F = mk(); commitIn(F, 'f'); const f0 = snapshot(F, only);
writeFileSync(join(F, '.git/index'), 'garbage');
const f1 = snapshot(F, { repos: [{ dir: F, paths: ['.'], walk: [] }] });
assert.deepEqual(f1.failed, [F]); assert.deepEqual(f1.refs, {});
assert.deepEqual(diffSnapshots(f0, f1), []);
rmSync(F, { recursive: true, force: true });
// failed snapshots make lostHistory return []
assert.deepEqual(lostHistory({ refs: { [C]: { HEAD: 'deadbeef' } } }, { refs: {}, failed: ['x'] }), []);
assert.deepEqual(lostHistory({ refs: { [C]: { HEAD: 'deadbeef' } }, failed: ['x'] }, { refs: {} }), []);
rmSync(R, { recursive: true, force: true }); rmSync(C, { recursive: true, force: true });
console.log('asset-snapshot ok');
