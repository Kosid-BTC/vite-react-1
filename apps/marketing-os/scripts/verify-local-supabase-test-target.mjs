import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireLocalSupabaseUrl, localSupabaseFetch } from './local-supabase-test-target.mjs';
const origin = 'http://127.0.0.1:54321';
for (const value of [origin, `${origin}/`, 'http://localhost:54321', 'http://localhost:54321/']) {
  test(`canonical local endpoint: ${value}`, () => assert.equal(requireLocalSupabaseUrl(value), origin));
}
for (const value of [undefined, '', 'https://example.invalid', 'https://127.0.0.1:54321', 'http://127.0.0.1:54322', 'http://127.0.0.1:54321@remote.invalid', 'http://127.0.0.1:54321/path', `${origin}?query=x`, `${origin}#fragment`, 'http://127.1:54321', 'http://localhost.evil.invalid:54321', 'http://127.0.0.1:54321\\@remote.invalid']) {
  test(`reject unsafe endpoint: ${String(value)}`, () => assert.throws(() => requireLocalSupabaseUrl(value), /Refusing non-local/));
}
test('transport denies external requests and forces redirect error before network', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => { calls.push({input, init}); return {ok:true}; };
  try {
    for (const input of ['https://example.invalid/auth/v1/admin/users', `${origin}@remote.invalid`, 'http://127.0.0.1:54322/rest/v1/workspaces', 'http://u:p@127.0.0.1:54321/rest/v1/workspaces']) {
      assert.throws(() => localSupabaseFetch(input), /Refusing non-local/);
    }
    assert.equal(calls.length, 0);
    await localSupabaseFetch(`${origin}/auth/v1/admin/users`, {method:'POST',redirect:'follow'});
    assert.equal(calls.length,1);
    assert.equal(calls[0].init.redirect,'error');
    assert.equal(calls[0].init.method,'POST');
  } finally { globalThis.fetch = original; }
});
