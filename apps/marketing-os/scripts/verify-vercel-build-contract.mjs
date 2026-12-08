// Offline source configuration check only; does not qualify Vercel project settings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const expected = { '$schema': 'https://openapi.vercel.sh/vercel.json', framework: 'nextjs', buildCommand: 'npm run build', outputDirectory: null };
function verify(config, pkg) {
  assert.deepEqual(config, expected, 'Marketing OS must explicitly select Next.js default output; no static output or SPA rewrites');
  assert.equal(pkg.name, '@ceo-ai/marketing-os');
  assert.equal(pkg.scripts.build, 'next build');
  assert.equal(typeof pkg.dependencies.next, 'string');
}
const pkg = read('../package.json');
test('app-scoped Vercel build contract', () => verify(read('../vercel.json'), pkg));
test('root Vite configuration is not valid for Marketing OS', () => assert.throws(() => verify(read('../../../vercel.json'), pkg)));
const { outputDirectory: omittedOutput, ...implicitOutput } = expected;
for (const [label, config] of [
  ['Vite framework', { ...expected, framework: 'vite' }],
  ['dist override', { ...expected, outputDirectory: 'dist' }],
  ['implicit output selection', implicitOutput],
  ['empty output override', { ...expected, outputDirectory: '' }],
  ['forced .next output', { ...expected, outputDirectory: '.next' }],
  ['SPA rewrite', { ...expected, rewrites: [{source:'/(.*)',destination:'/index.html'}] }],
  ['forced export command', { ...expected, buildCommand: 'next build && next export' }],
  ['unexpected project root setting', { ...expected, rootDirectory: 'apps/marketing-os' }],
  ['environment injection', { ...expected, env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.invalid' } }],
]) test(`reject ${label}`, () => assert.throws(() => verify(config, pkg)));
test('reject wrong application package', () => assert.throws(() => verify(expected, {...pkg, name:'wrong-app'})));
test('reject non-Next build script', () => assert.throws(() => verify(expected, {...pkg, scripts:{build:'vite build'}})));
