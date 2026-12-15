// Run from an isolated checkout with development dependencies:
// npm install --no-save --ignore-scripts @electric-sql/pglite@0.6.3 stripe@17.7.0
// node --test docs/security/qa/ceo-recurring-billing/renewal-integrated.test.mjs
// Stripe signature verification and PostgreSQL execution are real. Stripe network reads are fixtures.
import {PGlite} from '@electric-sql/pglite';
import StripeSDK from 'stripe';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRenewalHandler} from './renewal-webhook.mjs';
import {newStripeQABoundary,STRIPE_QA_API_VERSION} from './stripe-acacia-adapter.mjs';
import {bindRenewalDatabase} from './renewal-db-adapter.mjs';

test('signed paid invoice -> single paid period, renewal, and mutually isolated workspaces',async()=>{
 const db=new PGlite();
 try {
 const signingSecret='whsec_integration_fixture';
 const client=new StripeSDK('sk_test_integration_fixture',{apiVersion:STRIPE_QA_API_VERSION});
 const state={invoiceCalls:0};
 const tax={tax_rate:'txr_QA',amount:10430,inclusive:false};
 const fixtures=new Map();
 function fixture(key,{tenant='A',renew=false,live=false,badPrice=false}={}) {
   const start=renew?1767225600:1764547200,end=renew?1769904000:1767225600;
   const id='in_'+key, payment='pi_'+key, ch='ch_'+key;
   const base={livemode:live,customer:'cus_'+tenant,currency:'thb'};
   const i={...base,id,paid:true,paid_out_of_band:false,status:'paid',amount_remaining:0,collection_method:'charge_automatically',
      subscription:'sub_'+tenant,payment_intent:payment,charge:ch,billing_reason:renew?'subscription_cycle':'subscription_create',
      amount_due:159430,amount_paid:159430,lines:{has_more:false,data:[{id:'il_'+key,type:'subscription',proration:false,subscription:'sub_'+tenant,
        price:{id:badPrice?'price_wrong':'price_growth'},currency:'thb',quantity:1,amount:149000,tax_amounts:[tax],period:{start,end}}]},
      total_tax_amounts:[tax],total_discount_amounts:[],starting_balance:0,ending_balance:0,
      pre_payment_credit_notes_amount:0,post_payment_credit_notes_amount:0};
   const p={...base,id:payment,invoice:id,amount_received:159430,status:'succeeded',
      latest_charge:{...base,id:ch,object:'charge',paid:true,captured:true,payment_intent:payment,
      amount_captured:159430,amount_refunded:0,refunded:false,disputed:false}};
   fixtures.set(id,{i,p}); fixtures.set(payment,{i,p}); return {id,end};
 }
 function SDK(_key,opts) {
   assert.equal(opts.apiVersion,STRIPE_QA_API_VERSION);
   return {webhooks:client.webhooks,accounts:{retrieve:async()=>({id:'acct_QA'})},
     invoices:{retrieve:async id=>{state.invoiceCalls++;return fixtures.get(id)?.i}},
     paymentIntents:{retrieve:async id=>fixtures.get(id)?.p}};
 }
 await db.exec(await readFile(new URL('./db/setup.sql',import.meta.url),'utf8'));
 for(const tenant of ['A','B']) await db.query('insert into ceo_recurring_billing_qa.checkout_mapping(workspace,account,livemode,customer,subscription,plan,price,tax_rate) values ($1,$2,false,$3,$4,$5,$6,$7)',
   ['workspace_'+tenant,'acct_QA','cus_'+tenant,'sub_'+tenant,'growth','price_growth','txr_QA']);
 const qaProject='abcdefghijklmnopqrst';
 const h=buildRenewalHandler({config:{sandboxEnabled:true,account:'acct_QA',projectRef:qaProject,expectedIsolatedProjectRef:qaProject},
   stripe:newStripeQABoundary({Stripe:SDK,apiKey:'sk_test_integration_fixture',signingSecret,expectedAccount:'acct_QA'}),
   ...bindRenewalDatabase({query:db.query.bind(db)})});
 async function event(evt,inv,{invalid=false, spoof='workspace_B',type='invoice.paid'}={}) {
   const body=JSON.stringify({id:'evt_'+evt,type,livemode:false,data:{object:{id:inv.id,metadata:{workspace:spoof}}}});
   const sig=client.webhooks.generateTestHeaderString({payload:body,secret:invalid?'whsec_wrong':signingSecret});
   const res=await h(new Request('https://fixtures.example/stripe',{method:'POST',headers:{'stripe-signature':sig},body}));
   return {status:res.status,code:(await res.json()).code};
 }
 const first=fixture('initialA');
 const second=fixture('renewalA',{renew:true});
 assert.deepEqual(await event('bad',first,{invalid:true}),{status:400,code:'signature_invalid'});
 assert.equal(state.invoiceCalls,0);
 assert.deepEqual(await event('ordered_late',second),{status:409,code:'missing_initial_invoice'});
 assert.deepEqual(await event('initial',first),{status:200,code:'applied'});
 assert.deepEqual(await event('initial',first),{status:200,code:'duplicate'});
 assert.deepEqual(await event('second_copy',first),{status:200,code:'duplicate'});
 assert.equal((await db.query("select count(*)::int as n from ceo_recurring_billing_qa.entitlement where workspace='workspace_B'")).rows[0].n,0);
 assert.deepEqual(await event('ordered_late',second),{status:200,code:'applied'});
 assert.deepEqual(await event('old',first),{status:200,code:'stale'});
 assert.deepEqual(await event('bad_price',fixture('badPriceB',{tenant:'B',badPrice:true})),{status:409,code:'line_mismatch'});
 assert.deepEqual(await event('newB',fixture('initialB',{tenant:'B'}),{spoof:'workspace_A'}),{status:200,code:'applied'});
 const {rows}=await db.query('select workspace,paid_through from ceo_recurring_billing_qa.entitlement order by workspace');
 assert.deepEqual(rows.map(x=>[x.workspace,Number(x.paid_through)]),[['workspace_A',second.end],['workspace_B',first.end]]);
 assert.equal((await db.query('select count(*)::int as n from ceo_recurring_billing_qa.paid_period')).rows[0].n,3);
 } finally { await db.close(); }
});
