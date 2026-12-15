// Run with Node 22.13+: node --test docs/security/qa/ceo-recurring-billing/checkout-qa.mjs
// Executes the Edge handler with mocked dependencies; no Stripe or Supabase calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = stripTypeScriptTypes(readFileSync(new URL('../../../../supabase/functions/stripe-create-checkout/index.ts', import.meta.url), 'utf8').replace(/^import .*;$/gm, ''));
const ws = '11111111-1111-4111-8111-111111111111';
const reqid = '22222222-2222-4222-8222-222222222222';
const origin = 'https://approved-qa.example';
const amounts = { growth: 149000, advanced: 590000 };
const id = 'cs_test_Fixture123';
const checkout = 'https://checkout.stripe.com/c/pay/' + id;
async function run({plan='growth', session={}, price={}, member=true, requestId=reqid}={}) {
  const net = amounts[plan];
  const cfg = {BILLING_QA_ORIGIN:origin,STRIPE_SECRET_KEY:'sk_test_fixture',SUPABASE_URL:'https://qafixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fixture',BILLING_QA_PROJECT_REF:'qafixture',BILLING_QA_ENABLED:'true',STRIPE_GROWTH_MONTHLY_PRICE_ID:'price_growth',STRIPE_ADVANCED_MONTHLY_PRICE_ID:'price_advanced',STRIPE_QA_ACCOUNT_ID:'acct_QA',STRIPE_QA_TH_VAT_RATE_ID:'txr_QA'};
  let handler, calls=[];
  const stripe={
    accounts:{retrieve:async()=>({id:'acct_QA'})},
    prices:{retrieve:async id=>({id,active:true,livemode:false,currency:'thb',tax_behavior:'exclusive',unit_amount:net,recurring:{interval:'month',interval_count:1,usage_type:'licensed'},...price})},
    taxRates:{retrieve:async()=>({id:'txr_QA',active:true,livemode:false,inclusive:false,country:'TH',percentage:7})},
    checkout:{sessions:{create:async(payload, options)=>{calls.push({payload,options});return {id,url:checkout,livemode:false,mode:'subscription',status:'open',payment_status:'unpaid',client_reference_id:ws,currency:'thb',amount_subtotal:net,amount_total:net+net*7/100,total_details:{amount_tax:net*7/100,amount_discount:0},...session}}}}
  };
  function Stripe(){return stripe}
  const createClient=()=>({auth:{getUser:async()=>({data:{user:{id:'fixture-owner'}}})},from:(table)=>({select(){return this},eq(){return this},async maybeSingle(){return {data:table==='workspaces'||member?{id:ws}:null}}})});
  runInNewContext(source,{URL,Response,Deno:{env:{get:k=>cfg[k]},serve:f=>handler=f},Stripe,createClient});
  const res=await handler(new Request(origin,{method:'POST',headers:{origin,authorization:'Bearer fixture'},body:JSON.stringify({plan,cycle:'monthly',workspaceId:ws,requestId})}));
  return {status:res.status, body:await res.json(), calls};
}
for(const plan of Object.keys(amounts))test(plan + ' verified gross and expected redirect',async()=>{const r=await run({plan});assert.equal(r.status,200);assert.equal(r.body.checkout_url,checkout);assert.equal(r.calls[0].payload.client_reference_id,ws);assert.deepEqual(Array.from(r.calls[0].payload.line_items[0].tax_rates),['txr_QA']);});
for(const [label,session] of Object.entries({
  'live mode':{livemode:true},'missing mode':{livemode:undefined},'wrong workspace':{client_reference_id:'other'},
  'already complete':{status:'complete'},'payment mode':{mode:'payment'},'already paid':{payment_status:'paid'},
  'wrong VAT':{total_details:{amount_tax:0,amount_discount:0}},'discount':{total_details:{amount_tax:10430,amount_discount:1}},
  'wrong total':{amount_total:159429},'wrong currency':{currency:'usd'},'wrong Stripe session URL':{url:'https://checkout.stripe.com/c/pay/cs_test_other'},
  'wrong host':{url:'https://example.org/c/pay/'+id},'unsafe URL':{url:'not a URL'},'credentials in URL':{url:'https://user@checkout.stripe.com/c/pay/'+id}
}))test(label,async()=>{const r=await run({session});assert.equal(r.status,502);assert.deepEqual(r.body,{error:'sandbox_checkout_mismatch'});});
for(const price of [{id:'price_other'},{livemode:undefined}])test('mismatched price rejected before create',async()=>{const r=await run({price});assert.equal(r.status,503);assert.equal(r.calls.length,0);});
test('non-member rejected before Stripe create',async()=>{const r=await run({member:false});assert.equal(r.status,403);assert.equal(r.calls.length,0)});
test('same retry preserves provider idempotency key',async()=>{const a=await run(),b=await run();assert.equal(a.calls[0].options.idempotencyKey,b.calls[0].options.idempotencyKey);});
