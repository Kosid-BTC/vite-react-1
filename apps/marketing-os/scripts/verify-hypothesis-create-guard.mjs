// Runs offline: node --experimental-transform-types scripts/verify-hypothesis-create-guard.mjs
import assert from 'node:assert/strict';
import { MarketingRepository } from '../src/server/repositories/marketing.repository.ts';
const base = { workspace_id: 'workspace-a', campaign_id: 'campaign-a', hypothesis: 'test', expected_signal: 'signal', decision_rule: 'rule' };
function mock() {
  const calls = [];
  const output = { id: 'fixture-only' };
  const db = { from(table) { calls.push(['from', table]); return { insert(input) { calls.push(['insert', JSON.parse(JSON.stringify(input))]); return { select(projection) { calls.push(['select', projection]); return { async single() { return {data: output,error:null}; } }; } }; } }; } };
  return { calls, output, repo: new MarketingRepository(db) };
}
const cases = [];
function allows(name, input) { cases.push([name, async () => { const {calls, output,repo} = mock(); assert.deepEqual(await repo.createHypothesis(input),output); assert.equal(calls[0][1],'marketing_campaign_hypotheses'); const payload=calls[1][1]; assert.equal(payload.evidence_status,'hypothesis'); assert.equal(payload.workspace_id,base.workspace_id); assert.equal(payload.campaign_id,base.campaign_id); assert.equal(payload.hypothesis,base.hypothesis); assert.equal(payload.expected_signal,input.expected_signal); assert.equal(payload.decision_rule,input.decision_rule); assert.equal(calls[2][1],'*'); }]); }
function denies(name, input, extra=()=>{}) { cases.push([name, async () => { const {calls,repo}=mock(); await assert.rejects(()=>repo.createHypothesis(input)); assert.equal(calls.length,0,'No database call on rejected input'); extra(); }]); }
allows('omitted status defaults to hypothesis', {...base});
allows('explicit hypothesis', {...base,evidence_status:'hypothesis'});
allows('undefined status defaults to hypothesis', {...base,evidence_status:undefined});
allows('nullable optional fields preserved', {...base,expected_signal:null,decision_rule:null});
for (const evidence_status of ['research','observed','validated',null,42,['hypothesis'],'Hypothesis','']) denies(`invalid status ${JSON.stringify(evidence_status)}`,{...base,evidence_status});
denies('inherited status',Object.assign(Object.create({evidence_status:'validated'}),base));
let getters=0;
denies('status getter rejected without invocation',Object.defineProperty({...base},'evidence_status',{enumerable:true,get(){getters++;return 'hypothesis';}}),()=>assert.equal(getters,0));
denies('custom serialization rejected', {...base,evidence_status:'hypothesis',toJSON(){return {...base,evidence_status:'validated'};}});
denies('client-supplied id rejected', {...base,id:'client-id'});
denies('client-supplied created_at rejected', {...base,created_at:'2026-12-05T00:00:00Z'});
let passed=0;
for (const [name, test] of cases) {try {await test();console.log('PASS '+name);passed++;}catch(e){console.log('FAIL '+name+': '+e.message.split('\n')[0]);}}
console.log(`${passed}/${cases.length} PASS`);
if (passed!==cases.length) process.exitCode=1;
