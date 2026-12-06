// Static source invariant only; not database contention or migration evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const sqlBytes = readFileSync(new URL('./seller-seed-recovery-insert-only.sql', import.meta.url));
const sql = sqlBytes.toString('utf8');
// Pin the reviewed insert-only source. A changed SQL file requires independent re-review.
// This is not authorization to execute SQL or evidence of RLS or concurrent isolation.
const APPROVED_SQL_SHA256 = 'b4ef81060a3b9d073fbe4e98c15b18a064b7a1bfda0a14aca30f439a26ecab73';
const digest = (value) => createHash('sha256').update(value).digest('hex');
const verifyStructure = (s)=>{const p=s.replace(/--[^\n]*/g,"");const pattern=/\bbegin\s+if not pg_try_advisory_xact_lock\(2061206, 40117\) then\s+raise exception '[^']+' using errcode = '55P03';\s+end if;\s+attested_workspace_id :=/i;return pattern.test(p)&&p.indexOf("pg_try_advisory_xact_lock")<p.indexOf("insert into public.marketing_audience_segments")&&!/\b(commit|rollback)\s*;/i.test(p)&&/on conflict \(brand_id, code\) do nothing;/i.test(p)&&/target_workspace_id is distinct from attested_workspace_id or target_brand_id is distinct from attested_brand_id/i.test(p)&&/['"]hypothesis['"]/.test(p)};
const verify = (s) => digest(s) === APPROVED_SQL_SHA256 && verifyStructure(s);
assert.ok(digest(sqlBytes) === APPROVED_SQL_SHA256 && verify(sql), 'seller recovery must match reviewed source and lock and abort before mutation');
assert.ok(!verify(sql.replace('40117','40118')), 'wrong lock key');
assert.ok(!verify(sql.replace('55P03','42501')), 'wrong SQLSTATE');
assert.ok(!verify(sql.replace("raise exception 'Marketing OS recovery writer already active' using errcode = '55P03';",'null;')), 'missing abort');
assert.ok(!verify(sql.replace('  attested_workspace_id :=','  commit;\n  attested_workspace_id :=')), 'transaction boundary');
assert.ok(!verify(sql.replace('do nothing;','do update set active = true;')), 'overwrite');
assert.ok(!verify(sql + "\nupdate public.marketing_audience_segments set active = false;\n"), 'additional UPDATE');
assert.ok(!verify(sql.replace("'seller',", "'growth',")), 'incorrect seller code');
assert.ok(!verify(sql.replace("'hypothesis',", "'verified',")), 'incorrect evidence status');
assert.ok(!verify(sql.replace("'ceo-ai-thailand'", "'other-workspace'")), 'incorrect workspace slug');
assert.ok(!verify(sql.replace("target_brand_id is distinct from attested_brand_id", "false")), 'missing brand attestation');
assert.ok(!verify(sql + '\n-- unreviewed source change\n'), 'unreviewed byte changes');
console.log('Seller recovery source guard: 12 static assertions passed; remote contention UNVERIFIED');
