import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRenewal as decide} from './renewal-policy.mjs';
const map={livemode:false,workspace:'workspace_A',account:'acct_QA',customer:'cus_A',subscription:'sub_A',price:'price_Growth',taxRate:'txr_TH',plan:'growth'};
const line={id:'il_first',kind:'subscription',proration:false,price:map.price,taxRate:map.taxRate,quantity:1,currency:'thb',net:149000,tax:10430,start:1764547200,end:1767225600};
const paid={livemode:false,workspace:map.workspace,account:map.account,customer:map.customer,subscription:map.subscription,event:'invoice.paid',status:'paid',outOfBand:false,refundedOrDisputed:false,collectionMethod:'charge_automatically',allocationCount:1,paymentStatus:'succeeded',invoice:'in_first',payment:'pi_first',billingReason:'subscription_create',currency:'thb',amountDue:159430,amountPaid:159430,amountReceived:159430,discount:0,creditApplied:0,lines:[line]};
const first=decide(map,paid);
const next={...paid,invoice:'in_second',payment:'pi_second',billingReason:'subscription_cycle',lines:[{...line,id:'il_second',start:line.end,end:1769904000}]};
test('first verified paid period',()=>{assert.equal(first.action,'record_paid_period');assert.equal(first.total,159430);assert.equal(first.paidThrough,line.end);assert.equal(first.expectedPreviousPaidThrough,null);});
test('next paid period extends once',()=>{const p=decide(map,next,first);assert.equal(p.action,'record_paid_period');assert.equal(p.paidThrough,1769904000);assert.equal(p.expectedPreviousPaidThrough,line.end);assert.equal(decide(map,next,p).reason,'duplicate');assert.equal(decide(map,paid,p).reason,'stale');});
test('advanced gross and correct VAT',()=>{const m={...map,plan:'scale',price:'price_Advanced'};const i={...paid,amountDue:631300,amountPaid:631300,amountReceived:631300,lines:[{...line,price:m.price,net:590000,tax:41300}]};assert.equal(decide(m,i).total,631300);});
for (const [name, patch, reason] of [
 ['wrong account',{account:'acct_other'},'scope_mismatch'],['wrong customer',{customer:'cus_B'},'scope_mismatch'],
 ['wrong subscription',{subscription:'sub_B'},'scope_mismatch'],['wrong workspace',{workspace:'workspace_B'},'scope_mismatch'],
 ['live',{livemode:true},'sandbox_only'],['Checkout not invoice',{event:'checkout.session.completed'},'payment_not_verified'],
 ['failed payment',{event:'invoice.payment_failed',paymentStatus:'requires_payment_method'},'payment_not_verified'],
 ['out of band',{outOfBand:true},'payment_not_verified'],['refund or dispute',{refundedOrDisputed:true},'payment_not_verified'],
 ['unknown refund',{refundedOrDisputed:undefined},'payment_not_verified'],['split payment',{allocationCount:2},'payment_not_verified'],
 ['credit',{creditApplied:1},'amount_mismatch'],['underpaid',{amountReceived:159429},'amount_mismatch'],
 ['wrong tax',{lines:[{...line,tax:0}]},'amount_mismatch'],['prorated',{lines:[{...line,proration:true}]},'line_mismatch'],
 ['extra line',{lines:[line,line]},'line_mismatch'],['wrong price',{lines:[{...line,price:'price_other'}]},'line_mismatch'],
 ['no initial invoice',{billingReason:'subscription_cycle'},'missing_initial_invoice'],['reversed interval',{lines:[{...line,end:line.start-1}]},'period_invalid']
]) test(name,()=>assert.deepEqual(decide(map,{...paid,...patch}),{action:'no_change',reason}));
test('gap fails closed until previous invoice reconciled',()=>assert.equal(decide(map,{...next,lines:[{...next.lines[0],start:line.end+1}]},first).reason,'period_gap_or_overlap'));
test('other or legacy rights not overwritten',()=>assert.equal(decide(map,next,{...first,plan:'legacy-starter'}).reason,'existing_rights_require_review'));
test('same payment cannot be reused on the next period',()=>assert.equal(decide(map,{...next,payment:paid.payment},first).reason,'duplicate'));
