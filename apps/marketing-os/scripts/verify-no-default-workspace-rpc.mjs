// Static source guard: application code must never call the legacy first-workspace RPC.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
assert.ok(existsSync(root), 'Marketing OS application root does not exist');

const extensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const skippedDirectories = new Set([
  '.git',
  '.next',
  '.turbo',
  '.vercel',
  'build',
  'coverage',
  'dist',
  'e2e',
  'node_modules',
  'playwright-report',
  'scripts',
  'test',
  'tests',
  '__tests__',
]);
const forbidden = /\b(?:ensure_default_workspace|ensureDefaultWorkspace)\b/;
const violations = [];
// Reject direct table-query fallback as well as the legacy RPC.
// Bound the expression to a query chain (no semicolon crossing).
const firstWorkspace = /\.from\(\s*['"]workspaces['"]\s*\)[^;]*?\.limit\(\s*1\s*\)/;
assert.equal(firstWorkspace.test("db.from('workspaces').select('slug').order('created_at').limit(1).maybeSingle()"), true);
assert.equal(firstWorkspace.test("db.from('workspaces').select('slug').in('id', ids); db.from('other').limit(1)"), false);

// Prove the detector catches both RPC spellings and does not match a longer identifier.
assert.equal(forbidden.test("client.rpc('ensure_default_workspace')"), true);
assert.equal(forbidden.test('ensureDefaultWorkspace()'), true);
assert.equal(forbidden.test('ensure_default_workspace_v2'), false);

function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirectories.has(entry.name)) walk(join(directory, entry.name));
      continue;
    }
    if (!entry.isFile()) continue;
    if (!extensions.has(entry.name.slice(entry.name.lastIndexOf('.')))) continue;
    if (entry.name === 'database.types.ts' || entry.name.endsWith('.d.ts')) continue;
    const absolute = join(directory, entry.name);
    const source = readFileSync(absolute, 'utf8');
    if (forbidden.test(source) || firstWorkspace.test(source)) violations.push(relative(root, absolute));
  }
}

walk(root);

assert.deepEqual(
  violations,
  [],
  'Implicit first-workspace RPC or table query found in Marketing OS application source. Require explicit workspace selection instead.',
);
const index = readFileSync(join(root, 'src/app/page.tsx'), 'utf8');
assert.match(index, /\.from\('workspace_members'\)/);
assert.match(index, /\.eq\('user_id', user\.id\)/);
assert.match(index, /choices\.map\(/);
assert.match(index, /<Link key=/);
assert.doesNotMatch(index.replace("redirect('/login')", ''), /\bredirect\s*\(/, 'Index must not redirect after authentication');
const repository = readFileSync(join(root, 'src/server/repositories/marketing.repository.ts'), 'utf8');
const resolver = repository.split('async getWorkspaceBySlug')[1].split('async getStrategyOptions')[0];
assert.match(resolver, /auth\.getUser\(\)/);
assert.match(resolver, /\.eq\('slug', slug\)/);
assert.match(resolver, /\.eq\('workspace_id', data\.id\)/);
assert.match(resolver, /\.eq\('user_id', user\.id\)/);
assert.match(resolver, /if \(membershipError \|\| !membership\) throw/);
console.log('PASS: detector canaries passed and all scanned Marketing OS runtime source contains no first-workspace RPC call path');
