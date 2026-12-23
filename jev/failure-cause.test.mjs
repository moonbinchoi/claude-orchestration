import assert from 'node:assert/strict';
import { redact } from './failure-cause.mjs';

let failed = 0;
const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('redact: paths, url, email, key=value, hex, tokens, digits', () => {
  assert.equal(redact('open C:\\Users\\bob\\a.txt failed'), 'open <path> failed');
  assert.equal(redact('open \\\\srv\\share\\a failed'), 'open <path> failed');
  assert.equal(redact('see ~/work/x and /etc/hosts and src/app/main.js'), 'see <path> and <path> and <path>');
  assert.equal(redact('GET https://example.com/a?b=1 failed'), 'GET <url> failed');
  assert.equal(redact('mail bob@example.com now'), 'mail <email> now');
  assert.equal(redact('api_key=sk-abc123 and password: hunter2 and Authorization: Bearer xyz9'), 'api_key <redacted> and password <redacted> and Authorization <redacted>');
  assert.equal(redact('commit deadbeef1234 sha'), 'commit <hex> sha');
  assert.equal(redact('id Zk3jH8s9Dk2LmN7pQ4rT5v end'), 'id <token> end');
  assert.equal(redact('exit code 12345 at   line 7'), 'exit code <n> at line 7');
});
test('H4/L11: backslash paths are redacted; secrets without digits redacted', () => {
  const p1 = 'C:\\Users\\me\\My Documents\\acme-payroll\\salaries.xlsx', p2 = 'src\\acme\\billing\\Invoice.cs';
  assert.equal(redact(`cannot open ${p1} now`), 'cannot open <path> now');
  assert.equal(redact(`build failed in ${p2} again`), 'build failed in <path> again');
  assert.equal(redact('wrong password hunter and token expired'), 'wrong password <redacted> and token expired');
});

for (const [name, fn] of cases) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); }
}
console.log(`\n${cases.length - failed}/${cases.length} passed`);
if (failed) process.exit(1);
