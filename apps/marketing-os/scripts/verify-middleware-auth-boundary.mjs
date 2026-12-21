import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const ts = createRequire(import.meta.url)('typescript');
function load(path, dependencies, env) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports, process: { env }, console: { error() {} },
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `unexpected import: ${name}`);
      return dependencies[name];
    },
  });
  return exports;
}
const sha = 'a'.repeat(40);
const preview = {
  VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_SHA: sha, VISUAL_QA_COMMIT_SHA: sha,
  NEXT_PUBLIC_SUPABASE_URL: 'https://roprejhnhoaqlctltwfs.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_test', NEXT_PUBLIC_SUPABASE_SCHEMA: 'public',
};
async function check(path, user, env, expected) {
  let clients = 0;
  class Response {
    constructor(body, init) { this.status = init.status; this.headers = init.headers; }
    static next() { return { status: 200 }; }
    static redirect(url) { return { status: 307, url }; }
  }
  const bindings = load('../src/lib/supabase/preview-binding.ts', {}, env);
  const { middleware } = load('../src/middleware.ts', {
    '@/lib/supabase/preview-binding': bindings,
    '@supabase/ssr': { createServerClient() { clients++; return { auth: { getUser: async () => ({ data: { user } }) } }; } },
    'next/server': { NextResponse: Response },
  }, env);
  const nextUrl = new URL(path, 'https://example.invalid');
  nextUrl.clone = () => new URL(nextUrl.href);
  const result = await middleware({ nextUrl, cookies: { getAll: () => [] } });
  assert.equal(result.status, expected, path);
  if (expected === 307) assert.equal(result.url.pathname, '/login', path);
  if (expected === 503) {
    assert.equal(clients, 0, 'denial before client creation');
    assert.equal(result.headers['Cache-Control'], 'no-store');
  }
}
const originalCases = [
  ...['/visual-qa/home', '/tenant-a/feature/overview', '/tenant-a/campaigns', '/tenant-a/content/new', '/tenant-a/approvals'].map(path => [`${path}?visualQa=${sha}`, null, preview, 307]),
  ['/tenant-a/home', null, preview, 307],
  ['/tenant-a/home', { id: 'synthetic' }, preview, 200],
  [`/visual-qa/home?visualQa=${sha}`, { id: 'synthetic' }, preview, 200],
  ['/login', null, preview, 200],
  ['/auth/confirm', null, preview, 200],
  [`/tenant-a/home?visualQa=${sha}`, null, { ...preview, VERCEL_ENV: 'production' }, 307],
  ['/tenant-a/home', null, { ...preview, NEXT_PUBLIC_SUPABASE_URL: 'https://bjozpwdtqbpwcxnqguka.supabase.co' }, 503],
  ['/tenant-a/home', null, { VERCEL_ENV: 'development' }, 307],
  ['/login', null, { VERCEL_ENV: 'development' }, 200],
  ['/tenant-a/home', null, { ...preview, VERCEL_ENV: undefined, VERCEL: '1' }, 503],
  ['/tenant-a/home', null, { ...preview, VERCEL_ENV: undefined, VERCEL_TARGET_ENV: 'preview' }, 503],
  ['/tenant-a/home', null, { ...preview, VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'preview' }, 503],
  ['/tenant-a/home', null, { ...preview, VERCEL_TARGET_ENV: 'production' }, 503],
  ['/tenant-a/home', { id: 'synthetic' }, { ...preview, VERCEL: '1', VERCEL_TARGET_ENV: 'preview' }, 200],
];
// Keep existing denied configurations and repeat auth behavior locally, with synthetic credentials.
const cases = originalCases.flatMap(([path, user, env, expected]) => {
  if (env.VERCEL_ENV !== 'preview' || expected === 503) return [[path, user, env, expected]];
  const localEnv = { ...env, VERCEL_ENV: 'development' };
  delete localEnv.VERCEL;
  delete localEnv.VERCEL_TARGET_ENV;
  return [[path, user, env, 503], [path, user, localEnv, expected]];
});
let failures = 0;
for (const args of cases) {
  try { await check(...args); console.log('PASS', args[0], args[3]); }
  catch (error) { failures++; console.error('FAIL', args[0], error.message); }
}
console.log(`MIDDLEWARE_AUTH_BOUNDARY=${cases.length - failures}/${cases.length}`);
assert.equal(failures, 0);
