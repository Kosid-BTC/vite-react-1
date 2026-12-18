import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { signRevenueEvidence, verifyRevenueEvidence } from './stripe-revenue-evidence.mjs';
const key = randomBytes(32);
const workspaceId = '8a4f5a34-8a1f-4d31-9e43-5b8c8e1f4c10';
const trust = { workspaceId, accountId:'acct_Synthetic', catalogDigest:'a'.repeat(64),
  year:2027, targetMinor:10_000_000 };
const now = new Date('2027-02-02T05:00:00.000Z');
const month = { month:'2027-01', collectedMinor:107000, vatMinor:7000, refundedMinor:10700,
  refundedVatMinor:700, disputeLossExVatMinor:1000, disputeHeldMinor:5000, paidInvoiceCount:2 };
const fixture = { schema:'ceo-stripe-revenue-v1', source:'stripe-reconciled-payments', project:'ceo-ai-thailand',
  workspaceId, accountId:trust.accountId, mode:'live', currency:'THB', catalogDigest:trust.catalogDigest,
  year:2027, coverageEndExclusive:'2027-02-01', generatedAt:'2027-02-02T00:00:00.000Z',
  reconciled:true, months:[month] };
let cases=0;
const verify = (f=fixture, t=trust, at=now) => {
  const {raw,signature}=signRevenueEvidence(f,key);
  return verifyRevenueEvidence(raw,signature,key,t,at);
};
function check(name, fn) { fn(); cases++; console.log('PASS: '+name); }
check('exact reconciled cash net of VAT, refunds, dispute loss',()=>{
  const r=verify(); assert.equal(r.status,'VERIFIED_EXPORT'); assert.equal(r.actualMinor,89000);
  assert.equal(r.remainingMinor,9911000); assert.equal(r.progressPct,0.89);
  assert.equal(r.disputeHeldMinor,5000);
});
check('zero is only shown after complete signed reconciliation',()=>{
  const zero=Object.fromEntries(Object.entries(month).map(([k,v])=>[k,typeof v==='number'?0:v]));
  assert.equal(verify({...fixture,months:[zero]}).actualMinor,0);
  assert.equal(verify({...fixture,months:[]}).actualMinor,null);
});
check('negative cash sales remain negative for refunds of prior period',()=>{
  assert.equal(verify({...fixture,months:[{...month,collectedMinor:0,vatMinor:0}]}).actualMinor,-11000);
});
const bad=[
 ['wrong workspace',{workspaceId:'2a4f5a34-8a1f-4d31-9e43-5b8c8e1f4c10'}],
 ['wrong account',{accountId:'acct_Other'}], ['sandbox',{mode:'test'}],
 ['mixed currency',{currency:'USD'}], ['mixed product catalog',{catalogDigest:'b'.repeat(64)}],
 ['unreconciled',{reconciled:false}], ['missing month',{months:[]}],
 ['duplicate month',{months:[month,month]}], ['future coverage',{coverageEndExclusive:'2027-03-01'}],
 ['stale',{generatedAt:'2027-02-01T00:00:00.000Z'}], // still fresh at configured now; overridden below
 ['raw identity data',{customer_email:'synthetic@example.invalid'}],
 ['invalid satang',{months:[{...month,collectedMinor:1.5}]}],
 ['tax exceeds gross',{months:[{...month,vatMinor:999999}]}],
 ['invalid date',{coverageEndExclusive:'2027-02-31'}]
];
for (const [name,patch] of bad) if(name!=='stale') check(name,()=> {
  const r=verify({...fixture,...patch}); assert.equal(r.status,'UNVERIFIED'); assert.equal(r.actualMinor,null);
});
check('stale export rejected',()=>assert.equal(verify(fixture,trust,new Date('2027-02-05T00:00:00.000Z')).status,'UNVERIFIED'));
check('missing trust scope rejected',()=>assert.equal(verify(fixture,{...trust,targetMinor:0}).actualMinor,null));
check('future year must not return fake zero',()=>assert.equal(verify(fixture,trust,new Date('2026-12-18T00:00:00.000Z')).actualMinor,null));
check('tampered signed amount rejected',()=>{
  const {raw,signature}=signRevenueEvidence(fixture,key);
  assert.equal(verifyRevenueEvidence(raw.replace('107000','207000'),signature,key,trust,now).actualMinor,null);
});
check('wrong key denied',()=>{
  const {raw,signature}=signRevenueEvidence(fixture,key);
  assert.equal(verifyRevenueEvidence(raw,signature,randomBytes(32),trust,now).actualMinor,null);
});
check('new partial month requires explicit reconciled bucket',()=>{
  const partial={...fixture,coverageEndExclusive:'2027-02-02'};
  assert.equal(verify(partial).actualMinor,null);
  assert.equal(verify({...partial,months:[month,{...month,month:'2027-02'}]}).actualMinor,178000);
});
console.log('PASS '+cases+'/'+cases+' offline cases; no Stripe, DB, or user network access');
