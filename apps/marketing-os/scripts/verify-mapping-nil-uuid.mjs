// Offline pure-contract regression. Node 22.16+: node --experimental-strip-types scripts/verify-mapping-nil-uuid.mjs
import assert from 'node:assert/strict';
import { isMappingAttested, buildMarketingIntelligenceSnapshot } from '../src/lib/marketing-intelligence/ceo-backoffice-contract.ts';
const P = '11111111-1111-4111-8111-111111111111';
const S = '22222222-2222-4222-8222-222222222222';
const NIL = '00000000-0000-0000-0000-000000000000';
const now = new Date('2026-12-02T12:00:00Z');
const mk = (p, s) => ({
  primary: { projectRef: 'roprejhnhoaqlctltwfs', workspaceId: p, consentEventId: 'mock-consent-a', evidenceSha256: 'a'.repeat(64), verifiedAt: '2026-12-01T00:00:00Z' },
  supplementary: { projectRef: 'tdeuyycqbbktacmxgktn', workspaceId: s, consentEventId: 'mock-consent-b', evidenceSha256: 'b'.repeat(64), verifiedAt: '2026-12-01T01:00:00Z' },
  reviewEventId: 'mock-review-event', reviewEvidenceSha256: 'c'.repeat(64), expiresAt: '2026-12-03T00:00:00Z', revokedAt: null, revocationReason: null,
});
const cases = [
  ['valid', P,S,true], ['primary nil',NIL,S,false], ['supplementary nil',P,NIL,false], ['both nil',NIL,NIL,false],
  ['primary malformed','invalid',S,false], ['supplementary empty',P,'',false], ['primary null',null,S,false],
];
let failed=0, total=0;
function check(label, actual, expected){ total++; try { assert.equal(actual,expected); console.log('PASS',label); } catch { failed++; console.log('FAIL',label,'expected',expected,'actual',actual); } }
for(const [label,p,s,expected] of cases){
  const mapping=mk(p,s);
  check(label+' / attestation',isMappingAttested(mapping,p,s,now),expected);
  check(label+' / snapshot',buildMarketingIntelligenceSnapshot({primaryWorkspaceId:p,supplementaryWorkspaceId:s,audience:{segmentCode:'seller',onboardingStage:'post_onboarding',hasVerifiedBusinessSignals:true},mapping,now,signals:[]})!==null,expected);
}
const m=mk(P,S);
check('revoked',isMappingAttested({...m,revokedAt:now.toISOString(),revocationReason:'mock revocation'},P,S,now),false);
check('expired',isMappingAttested({...m,expiresAt:now.toISOString()},P,S,now),false);
check('workspace mismatch',isMappingAttested(m,S,S,now),false);
check('wrong project',isMappingAttested({...m,primary:{...m.primary,projectRef:'wrong'}},P,S,now),false);
// Runtime JSON must not be accepted through implicit coercion or throw during validation.
const malformedCases = [
  ['primary digest array', x => { x.primary.evidenceSha256 = [x.primary.evidenceSha256]; }],
  ['supplementary digest array', x => { x.supplementary.evidenceSha256 = [x.supplementary.evidenceSha256]; }],
  ['primary digest object', x => { x.primary.evidenceSha256 = {toString:null}; }],
  ['supplementary digest object', x => { x.supplementary.evidenceSha256 = {toString:null}; }],
  ['primary verifiedAt array', x => { x.primary.verifiedAt = [x.primary.verifiedAt]; }],
  ['supplementary verifiedAt array', x => { x.supplementary.verifiedAt = [x.supplementary.verifiedAt]; }],
  ['primary verifiedAt number', x => { x.primary.verifiedAt = 2025; }],
  ['supplementary verifiedAt number', x => { x.supplementary.verifiedAt = 2025; }],
  ['primary verifiedAt object', x => { x.primary.verifiedAt = {toString:null}; }],
  ['supplementary verifiedAt object', x => { x.supplementary.verifiedAt = {toString:null}; }],
  ['expiry array', x => { x.expiresAt = [x.expiresAt]; }],
  ['expiry object', x => { x.expiresAt = {toString:null}; }],
];
function safely(fn){ try { return fn(); } catch(e) { return `THREW ${e.name}`; } }
for(const [label,mutate] of malformedCases){
  const mapping=mk(P,S); mutate(mapping);
  check(label+' / attestation',safely(()=>isMappingAttested(mapping,P,S,now)),false);
  check(label+' / snapshot',safely(()=>buildMarketingIntelligenceSnapshot({primaryWorkspaceId:P,supplementaryWorkspaceId:S,audience:{segmentCode:'seller',onboardingStage:'post_onboarding',hasVerifiedBusinessSignals:true},mapping,now,signals:[]})!==null),false);
}
// Merge regression: retain Recovery branch own-data-property protection.
const snapshot = mapping => buildMarketingIntelligenceSnapshot({primaryWorkspaceId:P,supplementaryWorkspaceId:S,audience:{segmentCode:'seller',onboardingStage:'post_onboarding',hasVerifiedBusinessSignals:true},mapping,now,signals:[]});
for (const [label, mutate] of [
  ['inherited envelope', x => Object.create(x)],
  ['inherited owner', x => ({...x, primary:Object.create(x.primary)})],
  ['legacy primary identity', x => ({...x, primary:{...x.primary,ownerUserId:'forbidden-mock-id'}})],
  ['legacy reviewer identity', x => ({...x,reviewedByUserId:'forbidden-mock-id'})],
  ['unknown nested identity', x => ({...x, supplementary:{...x.supplementary,email:'forbidden@example.invalid'}})],
  ['invalid review evidence', x => ({...x, reviewEvidenceSha256:'bad'})],
  ['missing consent', x => ({...x, primary:{...x.primary,consentEventId:''}})],
  ['future verification', x => ({...x, primary:{...x.primary,verifiedAt:'2026-12-03T00:00:00Z'}})],
]) {
  const mapping=mutate(mk(P,S));
  check(label+' / attestation',safely(()=>isMappingAttested(mapping,P,S,now)),false);
  check(label+' / snapshot',safely(()=>snapshot(mapping)!==null),false);
}
let getterCalls=0;
const getterMapping=mk(P,S);
Object.defineProperty(getterMapping.primary,'evidenceSha256',{get(){getterCalls++;return 'a'.repeat(64);}});
check('digest accessor rejected',safely(()=>isMappingAttested(getterMapping,P,S,now)),false);
check('digest accessor snapshot rejected',safely(()=>snapshot(getterMapping)!==null),false);
check('getter never invoked',getterCalls,0);
check('seller alias preserved', snapshot(mk(P,S))?.audienceAlias, 'seller');
console.log(JSON.stringify({total,passed:total-failed,failed}));
process.exitCode=failed?1:0;
