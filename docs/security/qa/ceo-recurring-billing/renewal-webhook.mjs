// QA-only entry point. No provider/network call until the injected boundary verifies
// untouched bytes with the dedicated Stripe destination's signing secret.
import { evaluateRenewal } from './renewal-policy.mjs';

const id = (v,p) => typeof v === 'string' && v.startsWith(p) && /^[A-Za-z0-9_]{1,200}$/.test(v.slice(p.length));
const response = (status, code) => new Response(JSON.stringify({code}), {
  status, headers:{'Content-Type':'application/json','Cache-Control':'no-store'},
});
export function buildRenewalHandler({ config, stripe, loadContext, persist }) {
  return async function handle(req) {
    if (config?.sandboxEnabled !== true || !id(config.account,'acct_') ||
        !/^[a-z]{20}$/.test(config.projectRef??'') || config.projectRef !== config.expectedIsolatedProjectRef ||
        ['bjozpwdtqbpwcxnqguka','waigsnxhrlwtiotspaim'].includes(config.projectRef) ||
        typeof stripe?.verifyWebhook !== 'function' || typeof stripe?.inspectInvoice !== 'function' ||
        typeof loadContext !== 'function' || typeof persist !== 'function')
      return response(503,'sandbox_not_ready');
    if (req.method !== 'POST') return response(405,'method_not_allowed');
    const signature = req.headers.get('stripe-signature');
    if (!signature) return response(400,'missing_signature');
    // Bound decoded body bytes independently of the client Content-Length.
    const reader = req.body?.getReader();
    if (!reader) return response(400,'missing_body');
    let bytes;
    try {
      const chunks = []; let total=0;
      for (;;) {
        const {value,done}=await reader.read();
        if(done) break;
        total+=value.byteLength;
        if(total>262144) { void reader.cancel().catch(()=>{}); return response(413,'body_too_large'); }
        chunks.push(value);
      }
      bytes = new Uint8Array(total); let offset=0;
      for(const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
    } catch { return response(400,'body_unreadable'); }
    let event;
    try { event = await stripe.verifyWebhook(bytes,signature); }
    catch { return response(400,'signature_invalid'); }
    if (!id(event?.id,'evt_') || event.livemode !== false ||
        (event.account != null && event.account !== config.account)) return response(400,'event_scope_mismatch');
    if (event.type !== 'invoice.paid') return response(200,'ignored_event');
    const invoiceId=event.data?.object?.id;
    if(!id(invoiceId,'in_')) return response(400,'invoice_id_missing');
    try {
      // This dependency must read Stripe using a dedicated Sandbox credential. No
      // tenant identity or payment evidence may come from webhook/client metadata.
      const evidence=await stripe.inspectInvoice(invoiceId);
      if(evidence?.invoice!==invoiceId || evidence.livemode!==false || evidence.account!==config.account ||
         !id(evidence.subscription,'sub_') || !id(evidence.customer,'cus_')) return response(503,'readback_unverified');
      const {mapping,previous}=await loadContext({account:config.account,livemode:false,subscription:evidence.subscription});
      if(!mapping || mapping.account!==config.account || mapping.livemode!==false ||
         mapping.subscription!==evidence.subscription) return response(503,'mapping_unverified');
      const decision=evaluateRenewal(mapping,{...evidence,workspace:mapping.workspace,event:event.type},previous);
      if(decision.action!=='record_paid_period')
        return ['stale','duplicate'].includes(decision.reason) ? response(200,decision.reason) :
          response(409,decision.reason);
      const result=await persist({eventId:event.id,mapping,decision});
      // persist must authenticate the caller, pin mapping and check expected previous
      // period atomically; on CAS conflict Stripe retries and the policy is recomputed.
      if(['applied','duplicate'].includes(result)) return response(200,result);
      return response(503,'write_not_confirmed');
    } catch { return response(503,'retry_required'); }
  };
}
