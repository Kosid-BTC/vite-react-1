// Development-only access decision for one explicitly scoped workspace and Skill.
// Provider evidence is normalized by the dedicated signed/read-back adapter.
export function skillAccess({workspaceId,skillId,planIncludes,records,accountId,livemode}) {
 if (!workspaceId||!skillId||!/^acct_[A-Za-z0-9]+$/.test(accountId??'')||typeof livemode!=='boolean'||typeof planIncludes!=='boolean'||!Array.isArray(records))throw Error('scope_unverified');
 const seen=new Map();
 for (const e of records) {
  if(e.workspaceId!==workspaceId||e.skillId!==skillId)continue;
  if(typeof e.accountId!=='string'||!/^acct_[A-Za-z0-9]+$/.test(e.accountId)||typeof e.livemode!=='boolean'
    ||!/^pi_[A-Za-z0-9_]+$/.test(e.paymentId??'')||!['paid','conclusively_reversed'].includes(e.kind))throw Error('evidence_invalid');
  if(e.accountId!==accountId||e.livemode!==livemode)continue;
  const key=JSON.stringify([e.accountId,e.livemode,e.paymentId]);
  if (e.kind==='conclusively_reversed'||!seen.has(key))seen.set(key,e.kind);
 }
 const standalone=[...seen.values()].includes('paid');
 return {allowed:planIncludes||standalone,standalone,plan:planIncludes};
}
