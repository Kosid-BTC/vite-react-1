import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRenewalHandler} from './renewal-webhook.mjs';
const ref='aaaaaaaaaaaaaaaaaaaa';
function fixture(){
 const mapping={account:'acct_qa',customer:'cus_ok',subscription:'sub_ok',workspace:'ws_a',plan:'growth',price:'price_ok',taxRate:'txr_ok',livemode:false};
 const invoice={...mapping,workspace:'ignore_untrusted',invoice:'in_ok',payment:'pi_ok',status:'paid',outOfBand:false,refundedOrDisputed:false,collectionMethod:'charge_automatically',allocationCount:1,paymentStatus:'succeeded',currency:'thb',amountDue:159430,amountPaid:159430,amountReceived:159430,discount:0,creditApplied:0,billingReason:'subscription_create',
 lines:[{id:'il_ok',kind:'subscription',proration:false,price:mapping.price,taxRate:mapping.taxRate,quantity:1,currency:'thb',net:149000,tax:10430,start:100,end:200}]};
 const event={id:'evt_ok',livemode:false,type:'invoice.paid',data:{object:{id:invoice.invoice}}};
 let reads=0,writes=0,writeStatus='applied',previous=null;
 const handler=buildRenewalHandler({config:{sandboxEnabled:true,account:mapping.account,projectRef:ref,expectedIsolatedProjectRef:ref},stripe:{
 verifyWebhook:async(bytes,sig)=>{if(new TextDecoder().decode(bytes)!=='raw' || sig!=='ok')throw Error();return event;},
 inspectInvoice:async()=>{reads++;return invoice;}
 },loadContext:async()=>({mapping,previous}),persist:async({decision})=>{writes++;assert.equal(decision.workspace,'ws_a');assert.equal(decision.expectedPreviousPaidThrough,previous?.paidThrough??null);return writeStatus;}});
 return {handler,event,invoice,counts:()=>[reads,writes],setWriteStatus:v=>writeStatus=v,setPrevious:v=>previous=v,mapping};
}
const request=(f,sig='ok',body='raw')=>f.handler(new Request('https://qa.example',{method:'POST',headers:{'stripe-signature':sig},body}));
export function register(test){
test('signature fails before reads or writes',async()=>{const f=fixture();assert.equal((await request(f,'no')).status,400);assert.deepEqual(f.counts(),[0,0]);});
test('Live event blocks read and write',async()=>{const f=fixture();f.event.livemode=true;assert.equal((await request(f)).status,400);assert.deepEqual(f.counts(),[0,0]);});
test('wrong Stripe account blocks writes',async()=>{const f=fixture();f.invoice.account='acct_other';assert.equal((await request(f)).status,503);assert.deepEqual(f.counts(),[1,0]);});
test('reads authoritative workspace and records verified initial invoice',async()=>{const f=fixture();assert.equal((await request(f)).status,200);assert.deepEqual(f.counts(),[1,1]);});
test('renewal propagates compare-and-swap value; unconfirmed write is retriable',async()=>{const f=fixture();f.setPrevious({...f.mapping,paidThrough:99,invoice:'in_previous',payment:'pi_previous'});f.invoice.lines[0].start=99;f.invoice.billingReason='subscription_cycle';f.setWriteStatus('conflict');assert.equal((await request(f)).status,503);assert.deepEqual(f.counts(),[1,1]);});
test('wrong amount never reaches persist',async()=>{const f=fixture();f.invoice.amountReceived=1;assert.equal((await request(f)).status,409);assert.deepEqual(f.counts(),[1,0]);});
}
register(test);
