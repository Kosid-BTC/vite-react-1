import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const scripts = ['verify-phase1-rls.mjs', 'verify-release-security-boundaries-local.mjs'];
const envFor = url => ({
  ...process.env, SUPABASE_URL: url,
  SUPABASE_ANON_KEY: 'fake-local-test-key',
  SUPABASE_SERVICE_ROLE_KEY: 'fake-local-test-key',
});

for (const name of scripts) {
const script = fileURLToPath(new URL('./' + name, import.meta.url));
test(name + ': canonical RLS verifier blocks non-loopback and malformed URL inputs before any network access', () => {
  for (const url of [
    '', 'https://example.invalid', 'https://127.0.0.1:54321',
    'http://127.0.0.1:54321/path', 'http://127.0.0.1:54321?x=1',
    'http://example.invalid:54321', 'http://127.0.0.1:54321@remote.invalid:54321',
    'http://127.0.0.1', 'http://0.0.0.0:54321', 'http://localhost:54321',
  ]) {
    const result = spawnSync(process.execPath, [script], { env: envFor(url), encoding: 'utf8', timeout: 5000 });
    assert.notEqual(result.status, 0, url);
    assert.match(result.stderr, /remote targets are forbidden/, url);
  }
});

test(name + ': local verifier accepts a loopback literal but never forwards credentials on redirect', async t => {
  let first = 0;
  let redirected = 0;
  const target = createServer((_req, res) => { redirected++; res.end(); });
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  t.after(() => target.close());
  const local = createServer((req, res) => {
    first++;
    assert.equal(req.url, '/auth/v1/admin/users');
    res.writeHead(302, { Location: 'http://127.0.0.1:' + target.address().port + '/redirect' });
    res.end();
  });
  local.listen(0, '127.0.0.1');
  await once(local, 'listening');
  t.after(() => local.close());
  const child = spawn(process.execPath, [script], {
    env: envFor('http://127.0.0.1:' + local.address().port), stdio: 'ignore',
  });
  t.after(() => child.kill());
  const [code] = await once(child, 'close');
  assert.notEqual(code, 0);
  assert.equal(first, 1);
  assert.equal(redirected, 0);
});
}
