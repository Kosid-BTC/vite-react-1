// Static source invariant only; not database contention or migration evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sql = readFileSync(new URL('./seller-seed-recovery-insert-only.sql', import.meta.url), 'utf8');
const verify = (s)=>{const p=s.replace(/--[^\n]*/g,"");const pattern=/\bbegin\s+if not pg_try_advisory_xact_lock\(2061206, 40117\) then\s+raise exception '[^']+' using errcode = '55P03';\s+end if;\s+attested_workspace_id :=/i;return pattern.test(p)&&p.indexOf("pg_try_advisory_xact_lock")<p.indexOf("insert into public.marketing_audience_segments")&&!/\b(commit|rollback)\s*;/i.test(p)&&/on conflict \(brand_id, code\) do nothing;/i.test(p)&&/target_workspace_id is distinct from attested_workspace_id or target_brand_id is distinct from attested_brand_id/i.test(p)&&/['"]hypothesis['"]/.test(p)};
assert.ok(verify(sql), 'seller recovery must lock and abort before mutation');
assert.ok(!verify(sql.replace('40117','40118')), 'wrong lock key');
assert.ok(!verify(sql.replace('55P03','42501')), 'wrong SQLSTATE');
assert.ok(!verify(sql.replace("raise exception 'Marketing OS recovery writer already active' using errcode = '55P03';",'null;')), 'missing abort');
assert.ok(!verify(sql.replace('  attested_workspace_id :=','  commit;\n  attested_workspace_id :=')), 'transaction boundary');
assert.ok(!verify(sql.replace('do nothing;','do update set active = true;')), 'overwrite');
console.log('Seller recovery source guard: 6 static assertions passed; remote contention UNVERIFIED');
