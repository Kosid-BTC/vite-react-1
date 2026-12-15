// node --test stripe-acacia-adapter.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {newStripeQABoundary,STRIPE_QA_API_VERSION} from './stripe-acacia-adapter.mjs';
function fixture({account='acct_QA',inv={},pi={},charge={},key='sk_test_fixture'}={}) {
 const tax={tax_rate:'txr_QA',amount:10430,inclusive:false};
 const c={id:'ch_QA',object:'charge',livemode:false,paid:true,captured:true,payment_intent:'pi_QA',
 customer:'cus_A',currency:'thb',amount_captured:159430,refunded:false,amount_refunded:0,disputed:false,...charge};
 const i={id:'in_QA',livemode:false,paid:true,paid_out_of_band:false,amount_remaining:0,customer:'cus_A',subscription:'sub_A',
 payment_intent:'pi_QA',charge:c.id,status:'paid',collection_method:'charge_automatically',billing_reason:'subscription_cycle',
 currency:'thb',amount_due:159430,amount_paid:159430,lines:{has_more:false,data:[{id:'il_first',type:'subscription',proration:false,
 subscription:'sub_A',price:{id:'price_growth'},quantity:1,currency:'thb',amount:149000,tax_amounts:[tax],
 period:{start:1764547200,end:1767225600}}]},total_tax_amounts:[tax],total_discount_amounts:[],starting_balance:0,ending_balance:0,
 pre_payment_credit_notes_amount:0,post_payment_credit_notes_amount:0,...inv};
 let calls=[];
 function Stripe(k,opts){assert.equal(opts.apiVersion,STRIPE_QA_API_VERSION);return {
   webhooks:{constructEventAsync:async (...args)=>{calls.push(['verify',args]);return 'verified'}},
   accounts:{retrieve:async()=>({id:account})},
   invoices:{retrieve:async()=>{calls.push(['invoice']);return i}},
   paymentIntents:{retrieve:async()=>({id:'pi_QA',livemode:false,invoice:'in_QA',customer:'cus_A',currency:'thb',
   amount_received:159430,status:'succeeded',latest_charge:c,...pi})}
 }}
 return {calls,api:newStripeQABoundary({Stripe,apiKey:key,signingSecret:'whsec_fixture',expectedAccount:'acct_QA'})};
}
test('pin Acacia and preserve signed raw bytes', async()=>{const {calls,api}=fixture(); const raw=new Uint8Array([1,2,3]);
 assert.equal(await api.verifyWebhook(raw,'sig'), 'verified'); assert.equal(calls[0][1][0],raw);assert.equal(calls[0][1][1],'sig');});
test('normalize authoritative invoice and payment',async()=>{const v=await fixture().api.inspectInvoice('in_QA');assert.equal(v.amountReceived,159430);assert.equal(v.lines[0].tax,10430);assert.equal(v.refundedOrDisputed,false);});
test('wrong account blocks even invoice lookup',async()=>{const f=fixture({account:'acct_other'});await assert.rejects(f.api.inspectInvoice('in_QA'));assert.equal(f.calls.length,0)});
for(const [name,arg] of Object.entries({'live invoice':{inv:{livemode:true}},'out of band':{inv:{paid_out_of_band:true}},
 'Basil shape':{inv:{payment_intent:undefined,paid_out_of_band:undefined}},'wrong invoice PI':{pi:{invoice:'in_other'}},
 'wrong customer PI':{pi:{customer:'cus_other'}},'unmatched charge':{inv:{charge:'ch_other'}},'nonzero credit':{inv:{starting_balance:-1}},
 'paginated lines':{inv:{lines:{has_more:true,data:[]}}}}))
 test(name,async()=>assert.rejects(fixture(arg).api.inspectInvoice('in_QA')));
test('refund and disputes never normalized as clean',async()=>{for(const charge of [{amount_refunded:1},{disputed:true},{disputed:undefined}]){const r=await fixture({charge}).api.inspectInvoice('in_QA');assert.equal(r.refundedOrDisputed,true);}});
test('reject Live constructor credentials',()=>assert.throws(()=>fixture({key:'sk_live_fixture'})));
