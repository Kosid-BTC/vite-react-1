import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const ts = createRequire(import.meta.url)('typescript');
const base = 'https://marketing.invalid';
const source = readFileSync(new URL('../src/lib/auth/safe-internal-path.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, URL });
const { safeInternalPath } = exports;
const cases = [
  ['root', '/', '/'],
  ['workspace', '/tenant-a/home', '/tenant-a/home'],
  ['query and fragment', '/tenant-a/campaigns?filter=active#top', '/tenant-a/campaigns?filter=active#top'],
  ['password recovery', '/account/update-password', '/account/update-password'],
  ['confirmation', '/login?confirmed=1', '/login?confirmed=1'],
  ['encoded query', '/tenant-a/home?next=https%3A%2F%2Fexample.invalid', '/tenant-a/home?next=https%3A%2F%2Fexample.invalid'],
  ['unicode path', '/ทดสอบ/home', '/%E0%B8%97%E0%B8%94%E0%B8%AA%E0%B8%AD%E0%B8%9A/home'],
  ['dot segment normalization', '/tenant-a/../tenant-b/home', '/tenant-b/home'],
  ['null', null, '/'],
  ['undefined', undefined, '/'],
  ['non-string', {}, '/'],
  ['empty', '', '/'],
  ['relative', 'tenant-a/home', '/'],
  ['external HTTPS', 'https://example.invalid/', '/'],
  ['protocol relative', '//example.invalid/', '/'],
  ['backslash', '/\\example.invalid/', '/'],
  ['tab slash', '/\t/example.invalid/', '/'],
  ['newline slash', '/\n/example.invalid/', '/'],
  ['carriage return slash', '/\r/example.invalid/', '/'],
  ['NUL', '/\u0000example.invalid/', '/'],
  ['DEL', '/\u007fexample.invalid/', '/'],
  ['normalized double slash', '/a/..//example.invalid/', '/'],
  ['encoded dot segment double slash', '/a/%2e%2e//example.invalid/', '/'],
  ['javascript scheme', 'javascript:alert(1)', '/'],
];
for (const [name, value, expected] of cases) {
  const actual = safeInternalPath(value);
  assert.equal(actual, expected, name);
  assert.equal(new URL(actual, base).origin, base, name + ': same origin');
  assert.ok(actual.startsWith('/') && !actual.startsWith('//'), name + ': root-relative');
  console.log('PASS', name);
}
for (const path of ['../src/app/login/actions.ts', '../src/app/auth/confirm/route.ts']) {
  const caller = readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.ok(caller.includes("import { safeInternalPath } from '@/lib/auth/safe-internal-path';"), path);
  assert.ok(!caller.includes('function safeInternalPath('), path + ': no shadowing validator');
  assert.ok(caller.includes('const next = safeInternalPath('), path + ': uses validator');
  console.log('PASS shared validator integration', path);
}
console.log(`AUTH_REDIRECT_CONTRACT=${cases.length + 2}/${cases.length + 2}`);
