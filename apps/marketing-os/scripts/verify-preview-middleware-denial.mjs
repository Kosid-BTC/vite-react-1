import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('../src/middleware.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const recovery = 'https://tdcamkqnwyktowedxhhi.supabase.co';
const oldTarget = 'https://waigsnxhrlwtiotspaim.supabase.co';
const configured = { NEXT_PUBLIC_SUPABASE_URL: recovery, NEXT_PUBLIC_SUPABASE_SCHEMA: 'public', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'mock-only' };
const preview = { ...configured, VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_SHA: 'mock-sha' };
const cases = [];
for (const [label, overrides] of [
  ['recovery/public', {}],
  ['legacy target', { NEXT_PUBLIC_SUPABASE_URL: oldTarget, NEXT_PUBLIC_SUPABASE_SCHEMA: 'marketing_os' }],
  ['wrong project', { NEXT_PUBLIC_SUPABASE_URL: 'https://invalid.example' }],
  ['missing URL', { NEXT_PUBLIC_SUPABASE_URL: undefined }],
  ['missing key', { NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined }],
  ['missing schema', { NEXT_PUBLIC_SUPABASE_SCHEMA: undefined }],
]) {
  for (const path of ['/login', '/auth/confirm', '/alpha/home?visualQa=mock-sha']) {
    cases.push([`${label} ${path}`, { ...preview, ...overrides }, path, false, 503, 0]);
  }
}
cases.push(
  ['production authenticated', { ...configured, VERCEL_ENV: 'production' }, '/alpha/home', true, 200, 1],
  ['production unauthenticated', { ...configured, VERCEL_ENV: 'production' }, '/alpha/home?visualQa=mock-sha', false, 307, 1],
  ['production login', { ...configured, VERCEL_ENV: 'production' }, '/login', false, 200, 1],
  ['production missing config', { VERCEL_ENV: 'production' }, '/alpha/home', false, 307, 0],
  ['development authenticated', { ...configured, VERCEL_ENV: 'development' }, '/alpha/home', true, 200, 1],
);
let passed = 0;
for (const [name, env, path, authenticated, expectedStatus, expectedCalls] of cases) {
  let clients = 0, authCalls = 0;
  class NextResponse {
    constructor(body, init = {}) { this.body = body; this.status = init.status ?? 200; this.headers = init.headers ?? {}; }
    static next() { return new NextResponse(null); }
    static redirect(url) { return new NextResponse(String(url), { status: 307 }); }
  }
  const exports = {};
  const bindingExports = {};
  const bindingSource = readFileSync(new URL('../src/lib/supabase/preview-binding.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(bindingSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: bindingExports });
  vm.runInNewContext(outputText, {
    exports, process: { env }, console: { error() {} }, Boolean,
    require(id) {
      if (id === '@/lib/supabase/preview-binding') return bindingExports;
      if (id === 'next/server') return { NextResponse };
      if (id === '@supabase/ssr') return { createServerClient() {
        clients++;
        return { auth: { async getUser() { authCalls++; return { data: { user: authenticated ? { id: 'mock' } : null } }; } } };
      } };
      throw new Error('Unexpected import: ' + id);
    },
  }, { timeout: 1000 });
  const nextUrl = new URL(path, 'https://preview.example');
  nextUrl.clone = () => new URL(nextUrl.href);
  const response = await exports.middleware({ nextUrl, cookies: { getAll: () => [] } });
  try {
    assert.equal(response.status, expectedStatus);
    assert.equal(clients, expectedCalls);
    assert.equal(authCalls, expectedCalls);
    if (expectedStatus === 503) assert.equal(response.headers['Cache-Control'], 'no-store');
    passed++;
  } catch (e) {
    console.error(`FAIL ${name}: status=${response.status}; clientCalls=${clients}; authCalls=${authCalls}; expected=${expectedStatus}/${expectedCalls}/${expectedCalls}`);
  }
}
console.log(`Preview middleware denial: ${passed}/${cases.length} PASS (mock-only)`);
assert.equal(passed, cases.length);
