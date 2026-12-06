import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Offline regression only: never invokes a real Supabase or Auth endpoint.
const source = readFileSync(new URL('../src/lib/supabase/server.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const target = 'https://tdcamkqnwyktowedxhhi.supabase.co';
const oldTarget = 'https://waigsnxhrlwtiotspaim.supabase.co';
const mismatch = 'MARKETING_OS_PREVIEW_BINDING_DENIED';
const denied = 'MARKETING_OS_PREVIEW_BINDING_DENIED';
const cases = [
  ['recovery public', 'preview', target, 'public', denied],
  ['recovery public trailing slash', 'preview', target+'/', 'public', denied],
  ['old target marketing_os', 'preview', oldTarget, 'marketing_os', mismatch],
  ['old target public', 'preview', oldTarget, 'public', mismatch],
  ['recovery wrong schema', 'preview', target, 'marketing_os', mismatch],
  ['missing schema', 'preview', target, undefined, mismatch],
  ['missing URL', 'preview', undefined, 'public', mismatch],
  ['URL suffix attack', 'preview', target+'.example.invalid', 'public', mismatch],
  ['URL credentials attack', 'preview', target+'@example.invalid', 'public', mismatch],
  ['production behavior unchanged (mock)', 'production', oldTarget, 'public', null],
  ['development behavior unchanged (mock)', 'development', target, 'public', null],
];
let passed = 0;
for (const [label, env, url, schema, expected] of cases) {
  let calls = 0, cookieCalls = 0;
  const exports = {};
  const sentinel = {};
  const bindingExports = {};
  const bindingSource = readFileSync(new URL('../src/lib/supabase/preview-binding.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(bindingSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: bindingExports });
  vm.runInNewContext(code, { exports, process: { env: { VERCEL_ENV: env, NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_SCHEMA: schema, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'mock-not-a-key' } }, require(id) {
    if (id === '@/lib/supabase/preview-binding') return bindingExports;
    if (id === '@supabase/ssr') return { createServerClient: (...args) => { calls++; assert.equal(args[0], url); assert.equal(args[1], 'mock-not-a-key'); return sentinel; } };
    if (id === 'next/headers') return { cookies: async () => { cookieCalls++; return { getAll: () => [], set: () => {} }; } };
    throw new Error(`Unexpected import ${id}`);
  }});
  try {
    if (expected) {
      await assert.rejects(exports.createSupabaseServerClient(), e => e.message === expected);
      assert.equal(calls, 0); assert.equal(cookieCalls, 0);
    } else {
      assert.equal(await exports.createSupabaseServerClient(), sentinel);
      assert.equal(calls, 1); assert.equal(cookieCalls, 1);
    }
    console.log(`PASS ${label}`); passed++;
  } catch(e) { console.log(`FAIL ${label}: ${e.message}`); }
}
console.log(`${passed}/${cases.length} PASS`);
if (passed !== cases.length) process.exitCode = 1;
