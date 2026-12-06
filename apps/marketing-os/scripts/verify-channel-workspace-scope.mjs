import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/app/[workspaceSlug]/feature/[featureKey]/page.tsx', import.meta.url), 'utf8');
const types = readFileSync(new URL('../src/types/database.types.ts', import.meta.url), 'utf8');
const start = source.indexOf("  if (featureKey === 'channels') {");
const end = source.indexOf("\n  if (featureKey === 'publishing') {", start);
const block = source.slice(start, end);
test('channel query must filter the selected workspace explicitly', () => {
  assert.ok(start >= 0 && end > start);
  assert.match(block, /\.from\('channels'\)\s*\.select\('id,workspace_id,name,niche,youtube_channel_id,created_at'\)\s*\.eq\('workspace_id', workspaceId\)/);
});
test('unexpected channel ownership must fail closed before rows are mapped', () => {
  const guard = block.indexOf("item.workspace_id !== workspaceId");
  const map = block.indexOf("const rows =");
  assert.ok(guard >= 0 && map > guard);
  assert.match(block.slice(guard, map), /status: 'UNAVAILABLE'.*rows: \[\]/s);
});
test('curated channel type follows workspace contract, not legacy org identity', () => {
  const row = types.match(/^type ChannelRow = .*;$/m)?.[0] ?? '';
  assert.match(row, /workspace_id:string/);
  assert.doesNotMatch(row, /org_id:/);
});
