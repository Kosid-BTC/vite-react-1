import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual server client with stubbed imports, no credentials/network.
const source = readFileSync(new URL('../src/lib/supabase/server.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const target = 'https://waigsnxhrlwtiotspaim.supabase.co';
const valid = { VERCEL_ENV: 'preview', NEXT_PUBLIC_SUPABASE_URL: target, NEXT_PUBLIC_SUPABASE_SCHEMA: 'marketing_os' };
const mismatch = 'MARKETING_OS_PREVIEW_TARGET_MISMATCH';
const unreconciled = 'MARKETING_OS_TARGET_CLIENT_NOT_RECONCILED';
const cases = [
  ['correct target', valid, unreconciled],
  ['trailing slash', { ...valid, NEXT_PUBLIC_SUPABASE_URL: target + '/' }, unreconciled],
  ['legacy production', { ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://bjozpwdtqbpwcxnqguka.supabase.co' }, mismatch],
  ['legacy development', { ...valid, NEXT_PUBLIC_SUPABASE_URL: 'https://roprejhnhoaqlctltwfs.supabase.co' }, mismatch],
  ['missing schema', { ...valid, NEXT_PUBLIC_SUPABASE_SCHEMA: undefined }, mismatch],
  ['public schema', { ...valid, NEXT_PUBLIC_SUPABASE_SCHEMA: 'public' }, mismatch],
  ['missing URL', { ...valid, NEXT_PUBLIC_SUPABASE_URL: undefined }, mismatch],
  ['spoofed host', { ...valid, NEXT_PUBLIC_SUPABASE_URL: target + '.example.org' }, mismatch],
  ['local', { VERCEL_ENV: 'development' }, null],
  ['production branch behavior (mock only)', { VERCEL_ENV: 'production' }, null],
  ['unset environment', {}, null],
];
for (const [name, env, error] of cases) {
  let cookieCalls = 0;
  let clientCalls = 0;
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    process: { env },
    require(id) {
      if (id === 'next/headers') return { cookies: async () => { cookieCalls++; return {}; } };
      if (id === '@supabase/ssr') return { createServerClient() { clientCalls++; return 'mock'; } };
      throw new Error('Unexpected import in runtime denial test: ' + id);
    },
  }, { timeout: 1000 });
  if (error) {
    await assert.rejects(exports.createSupabaseServerClient(), { message: error }, name);
    assert.equal(cookieCalls, 0, name);
    assert.equal(clientCalls, 0, name);
  } else {
    assert.equal(await exports.createSupabaseServerClient(), 'mock', name);
    assert.equal(cookieCalls, 1, name);
    assert.equal(clientCalls, 1, name);
  }
}
console.log('Preview runtime denial: ' + cases.length + '/' + cases.length + ' PASS (mock-only)');
