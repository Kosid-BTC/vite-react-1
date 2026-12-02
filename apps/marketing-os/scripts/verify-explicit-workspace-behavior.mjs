// Offline behavioral regression: actual application source, mocked I/O only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
const require = createRequire(import.meta.url);
const ts = require(process.env.M01_TYPESCRIPT_MODULE || 'typescript');
const root = new URL('../', import.meta.url);
const jsx = (type, props, key) => ({ type, props, key });
const redirect = (path) => { throw new Error('REDIRECT:' + path); };
const unexpected = (name) => { throw new Error('Unexpected import or operation: ' + name); };
function load(path, mocks = {}) {
  const source = readFileSync(new URL(path, root), 'utf8');
  const result = ts.transpileModule(source, {
    fileName: path, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  assert.equal((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const exports = {};
  runInNewContext(result.outputText, {
    exports, require: name => Object.hasOwn(mocks, name) ? mocks[name] : unexpected(name),
  }, { filename: path, timeout: 1000 });
  return exports;
}
const workspaces = [
  { id: 'a1', slug: 'alpha', name: 'Alpha', owner_id: 'A' },
  { id: 'a2', slug: 'alpha two', name: 'Alpha Two', owner_id: 'A' },
  { id: 'b1', slug: 'beta', name: 'Beta', owner_id: 'B' },
  { id: 'invalid', slug: '', name: 'Invalid', owner_id: 'A' },
];
const memberships = [
  { workspace_id: 'a1', user_id: 'A' },
  { workspace_id: 'a2', user_id: 'A' },
  { workspace_id: 'b1', user_id: 'B' },
];
function fixture({ user = 'A', authError = false, failTable, members = memberships, spaces = workspaces } = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: user ? { id: user } : null }, error: authError ? new Error('auth error') : null }) },
    from(table) {
      const rows = table === 'workspaces' ? spaces : table === 'workspace_members' ? members : unexpected(table);
      const call = { table, filters: [] }; calls.push(call);
      let selected = rows.slice();
      function result(single = false) {
        return { data: failTable === table ? null : single ? selected[0] || null : selected, error: failTable === table ? new Error('query error') : null };
      }
      const chain = {
        select() { return chain; },
        eq(key, value) { call.filters.push(['eq', key, value]); selected = selected.filter(row => row[key] === value); return chain; },
        in(key, values) { call.filters.push(['in', key, Array.from(values)]); selected = selected.filter(row => values.includes(row[key])); return chain; },
        order() { return chain; },
        single() { assert.ok(selected.length <= 1); return Promise.resolve(result(true)); },
        maybeSingle() { assert.ok(selected.length <= 1); return Promise.resolve(result(true)); },
        then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
      };
      return chain;
    },
  };
  return { client, calls };
}
async function render(f) {
  const page = load('src/app/page.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/link': 'Link',
    'next/navigation': { redirect },
    '@/lib/supabase/server': { createSupabaseServerClient: async () => f.client },
    './login/actions': { signOut: () => unexpected('signOut') },
  });
  const links = [];
  function walk(node) {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Link') links.push(node.props.href);
    walk(node.props?.children);
  }
  walk(await page.default());
  return links;
}
const { MarketingRepository } = load('src/server/repositories/marketing.repository.ts');
const resolve = (f, slug) => new MarketingRepository(f.client).getWorkspaceBySlug(slug);
const denied = async (f, slug) => assert.rejects(resolve(f, slug), /Workspace access denied/);
test('selector: zero membership, no workspace query', async () => {
  const f = fixture({ user: 'Z' }); assert.deepEqual(await render(f), []); assert.equal(f.calls.length, 1);
});
test('selector: one workspace still requires click', async () => assert.deepEqual(await render(fixture({ user: 'B' })), ['/beta/home']));
test('selector: multiple workspaces and encoded slug', async () => assert.deepEqual(await render(fixture()), ['/alpha/home', '/alpha%20two/home']));
test('selector: duplicate memberships deduplicated', async () => {
  const f = fixture({ members: [...memberships, memberships[0]] });
  assert.deepEqual(await render(f), ['/alpha/home', '/alpha%20two/home']);
  assert.deepEqual(f.calls[1].filters[0], ['in', 'id', ['a1','a2']]);
});
test('selector: invalid slug omitted', async () => assert.deepEqual(await render(fixture({ members: [...memberships, { workspace_id: 'invalid', user_id: 'A' }] })), ['/alpha/home', '/alpha%20two/home']));
test('selector: no user redirects before querying', async () => {
  const f = fixture({ user: null }); await assert.rejects(render(f), /REDIRECT:\/login/); assert.equal(f.calls.length, 0);
});
test('selector: auth error even with user fails closed', async () => {
  const f = fixture({ authError: true }); await assert.rejects(render(f), /REDIRECT:\/login/); assert.equal(f.calls.length, 0);
});
test('selector: membership error fails closed', async () => assert.rejects(render(fixture({ failTable: 'workspace_members' })), /query error/));
test('selector: workspace error fails closed', async () => assert.rejects(render(fixture({ failTable: 'workspaces' })), /query error/));
for (const [user, slug, id] of [['A','alpha','a1'],['A','alpha two','a2'],['B','beta','b1']]) {
  test('resolver: explicit own workspace ' + id, async () => {
    const f = fixture({ user }); assert.equal((await resolve(f, slug)).id, id);
    assert.deepEqual(f.calls[1].filters, [['eq','workspace_id',id],['eq','user_id',user]]);
  });
}
test('resolver: A cannot select B', async () => denied(fixture(), 'beta'));
test('resolver: B cannot select A', async () => denied(fixture({ user: 'B' }), 'alpha'));
test('resolver: A multiple memberships without selection', async () => denied(fixture(), ''));
test('resolver: B single membership without selection', async () => denied(fixture({ user: 'B' }), ''));
test('resolver: missing identity', async () => denied(fixture({ user: null }), 'alpha'));
test('resolver: auth error', async () => denied(fixture({ authError: true }), 'alpha'));
test('resolver: unknown slug', async () => denied(fixture(), 'missing'));
test('resolver: workspace query error', async () => denied(fixture({ failTable: 'workspaces' }), 'alpha'));
test('resolver: membership query error', async () => denied(fixture({ failTable: 'workspace_members' }), 'alpha'));
test('resolver: revoked membership', async () => denied(fixture({ members: memberships.filter(m => m.workspace_id !== 'a1') }), 'alpha'));
test('resolver: no membership', async () => denied(fixture({ user: 'Z' }), 'alpha'));
