// Development-only orchestration. Not an Edge Function or a transport endpoint.
import { CEO_SKILL_PURCHASE_KIND } from '../../../../supabase/functions/_shared/stripe-checkout-purpose.mjs';
export const PURCHASE_KIND = CEO_SKILL_PURCHASE_KIND;
const money = value => Number.isSafeInteger(value) && value > 0;
const id = (value, prefix) => typeof value === 'string' && new RegExp('^' + prefix + '[A-Za-z0-9_]{1,200}$').test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const sku = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
const response = (status, code, extra = {}) => ({ status, code, ...extra });
const entropy = value => typeof value === 'string' && /^[a-z]{8}$/.test(value);
const isOffer = offer => offer?.enabled === true && offer.currency === 'thb' &&
  id(offer.priceId, 'price_') && id(offer.productId, 'prod_') && money(offer.unitAmount) &&
  money(offer.totalAmount) && offer.totalAmount >= offer.unitAmount &&
  ['inclusive', 'exclusive'].includes(offer.taxBehavior) &&
  (offer.taxBehavior !== 'inclusive' || offer.totalAmount === offer.unitAmount) &&
  id(offer.taxRateId, 'txr_');
const eventTypes = new Set(['checkout.session.completed','checkout.session.async_payment_succeeded']);
const objectId = (value) => typeof value === 'string' ? value : value?.id;
const sessionMatches = (session, intent) => session?.metadata?.purchase_kind === PURCHASE_KIND &&
  session.metadata.purchase_intent === intent.id && session.client_reference_id === intent.id &&
  objectId(session.customer) === intent.customerId && session.mode === 'payment' &&
  session.livemode === false && session.currency === intent.currency &&
  session.amount_subtotal === intent.unitAmount && session.amount_total === intent.totalAmount;

// route builders only run with validated HTTPS Preview configuration (no production domain).
function configOK(config) {
  if (config?.sandboxEnabled !== true || !id(config.accountId, 'acct_') ||
      !entropy(config.integrationSuffix)) return false;
  try {
    const uri = new URL(config.origin);
    return uri.origin === config.origin && uri.protocol === 'https:' &&
      !/(^|\.)ceoaithailand\.org$/i.test(uri.hostname) &&
      config.projectRef === config.expectedIsolatedProjectRef &&
      /^[a-z]{20}$/.test(config.projectRef) &&
      !['waigsnxhrlwtiotspaim','bjozpwdtqbpwcxnqguka'].includes(config.projectRef);
  } catch { return false; }
}
function safeHostedURL(value) {
  try { const uri = new URL(value);return uri.origin === 'https://checkout.stripe.com' &&
    uri.pathname.startsWith('/c/pay/') && !uri.username && !uri.password; } catch { return false; }
}
const sameIntent = (r, o) => uuid(r?.id) && r.workspaceId === o.workspaceId &&
  r.skillId === o.skillId && r.accountId === o.accountId && r.livemode === false &&
  r.customerId === o.customerId && r.priceId === o.priceId && r.productId === o.productId &&
  r.taxRateId === o.taxRateId && r.taxBehavior === o.taxBehavior &&
  r.currency === o.currency && r.unitAmount === o.unitAmount && r.totalAmount === o.totalAmount;

export function makeSkillBilling({ config, stripe, store }) {
  return {
    // Route adapter must not accept provider IDs, prices, emails or identities from the client.
    async checkout({ sessionToken, workspaceId, skillId }) {
      if (!configOK(config)) return response(503,'sandbox_disabled');
      if (!uuid(workspaceId) || !sku(skillId)) return response(400,'invalid_request');
      const actor = sessionToken ? await store.resolveActor(sessionToken) : null;
      if (!uuid(actor?.userId)) return response(401,'sign_in_required');
      const membership = await store.getOwnerMembership(workspaceId,actor.userId);
      if (membership?.workspaceId !== workspaceId || membership.userId !== actor.userId ||
          membership.role !== 'owner') return response(403,'owner_required');
      const offer = await store.getApprovedOffer(skillId);
      if (!isOffer(offer)) return response(503,'skill_not_for_sale');
      if (await store.hasEffectiveSkill(workspaceId,skillId)) return response(409,'already_available');
      if ((await stripe.accountId()) !== config.accountId) return response(503,'stripe_account_mismatch');
      const customerId = await store.stripeCustomer(workspaceId,config.accountId,false);
      if (!id(customerId,'cus_')) return response(503,'customer_not_linked');
      const price = await stripe.retrievePrice(offer.priceId);
      if (price?.id !== offer.priceId || price.active !== true || price.livemode !== false ||
          price.type !== 'one_time' || price.recurring != null || price.currency !== offer.currency ||
          price.unit_amount !== offer.unitAmount || objectId(price.product) !== offer.productId ||
          price.tax_behavior !== offer.taxBehavior) return response(503,'catalog_mismatch');
      const tax = await stripe.retrieveTaxRate(offer.taxRateId);
      if (tax?.id !== offer.taxRateId || tax.active !== true || tax.livemode !== false ||
          tax.inclusive !== (offer.taxBehavior === 'inclusive') ||
          tax.country !== 'TH') return response(503,'tax_mismatch');

      // Atomic: one open intent per purchase slot and reject an existing effective entitlement.
      // Repository may close a slot only after confirmed provider state; never rely on age alone.
      const order = { workspaceId, skillId, accountId: config.accountId, livemode:false, customerId,
        priceId:offer.priceId, productId:offer.productId, currency:offer.currency, unitAmount:offer.unitAmount,
        totalAmount:offer.totalAmount, taxRateId:offer.taxRateId, taxBehavior:offer.taxBehavior };
      let intent = await store.reserveIntent(order);
      if (!sameIntent(intent,order)) return response(409,'intent_conflict');
      // One explicit recovery per request. An unknown, paid, or processing payment
      // keeps the slot; neither browser cancel nor a local clock can release it.
      let hosted;
      if (intent.sessionId) {
        const prior = intent;
        hosted = await stripe.retrieveSession(prior.sessionId);
        if (!id(prior.sessionId,'cs_test_') || hosted?.id !== prior.sessionId || !sessionMatches(hosted,prior)) {
          return response(502,'unexpected_checkout');
        }
        if (hosted.status === 'complete') return response(409,'checkout_pending_confirmation');
        if (hosted.status === 'expired') {
          if (hosted.payment_status !== 'unpaid' || hosted.payment_intent !== null ||
              !(hosted.after_expiration === null || hosted.after_expiration?.recovery?.enabled === false)) {
            return response(409,'checkout_review_required');
          }
          // Atomic compare-and-swap on exact account/mode/intent/session. Keep the
          // old record for replay/audit; never reactivate it or erase grant evidence.
          const released = typeof store.releaseExpiredIntent === 'function' &&
            await store.releaseExpiredIntent({ intentId:prior.id, sessionId:prior.sessionId,
              workspaceId, skillId, accountId:config.accountId, livemode:false });
          if (!['released','already_released'].includes(released)) return response(503,'expiry_release_not_confirmed');
          intent = await store.reserveIntent(order);
          if (!sameIntent(intent,order) || intent.id === prior.id) return response(409,'intent_conflict');
          hosted = intent.sessionId ? await stripe.retrieveSession(intent.sessionId) : null;
          if (intent.sessionId && hosted?.id !== intent.sessionId) return response(502,'unexpected_checkout');
        }
      }
      if (!intent.sessionId) {
        // Stripe retries idempotent mutations for up to 24h minimum. The durable store's
        // create guard must close well before that and may never silently issue a new key.
        if (intent.canCreateSession !== true) return response(409,'checkout_review_required');
        hosted = await stripe.createSession({
          mode:'payment', customer:customerId,
          line_items:[{price:offer.priceId,quantity:1,tax_rates:[offer.taxRateId]}],
          allow_promotion_codes:false,
          metadata:{purchase_kind:PURCHASE_KIND,purchase_intent:intent.id},
          integration_identifier:'ceo-skill-' + config.integrationSuffix,
          client_reference_id:intent.id,
          success_url:config.origin + '/skills?checkout=received',
          cancel_url:config.origin + '/skills?checkout=cancelled',
        }, {idempotencyKey:'ceo-skill-qa:' + config.accountId + ':' + intent.id});
      }
      if (!id(hosted?.id,'cs_test_') || !sessionMatches(hosted,intent)) return response(502,'unexpected_checkout');
      if (hosted.status === 'complete') return response(409,'checkout_pending_confirmation');
      if (hosted.status !== 'open') return response(409,'checkout_not_open');
      if (!safeHostedURL(hosted.url)) return response(502,'unexpected_checkout');
      const bound = await store.bindSession(intent.id,hosted.id);
      if (bound !== true) return response(503,'intent_binding_unavailable');
      return response(200,'checkout_ready',{url:hosted.url});
    },

    // The Stripe adapter must validate the raw body + Stripe-Signature using the dedicated
    // destination secret (and tolerate retries); never accept parsed client-supplied events.
    async webhook({ rawBody, signature }) {
      if (!configOK(config)) return response(503,'sandbox_disabled');
      let event;
      try { event = await stripe.verifyWebhook(rawBody,signature); }
      catch { return response(401,'bad_signature'); }
      if (event?.livemode !== false || (event.account && event.account !== config.accountId) ||
          !id(event.id,'evt_')) return response(400,'event_scope_mismatch');
      if (!eventTypes.has(event.type)) return response(200,'ignored_event_type');
      const snapshot = event.data?.object;
      if (snapshot?.metadata?.purchase_kind !== PURCHASE_KIND) return response(200,'not_skill_purchase');
      const sessionId = snapshot.id;
      const intentId = snapshot.metadata.purchase_intent;
      if (!id(sessionId,'cs_test_') || !uuid(intentId)) return response(400,'malformed_skill_event');
      const intent = await store.findIntent(intentId);
      if (!intent || !intent.sessionId) return response(503,'intent_not_bound');
      if (intent.id !== intentId || intent.accountId !== config.accountId || intent.livemode !== false ||
          intent.sessionId !== sessionId || !uuid(intent.workspaceId) || !sku(intent.skillId) ||
          !id(intent.customerId,'cus_')) return response(409,'intent_scope_mismatch');
      if ((await stripe.accountId()) !== config.accountId) return response(503,'stripe_account_mismatch');

      const paid = await stripe.retrieveSession(sessionId,{expand:['line_items','payment_intent.latest_charge']});
      if (paid?.id !== sessionId || !sessionMatches(paid,intent)) return response(409,'checkout_readback_mismatch');
      if (paid.status !== 'complete' || paid.payment_status !== 'paid') {
        return event.type === 'checkout.session.async_payment_succeeded'
          ? response(503,'payment_readback_not_ready') : response(200,'payment_not_confirmed');
      }
      const payments = paid.payment_intent;
      const charge = payments?.latest_charge;
      const lines = paid.line_items;
      const line = lines?.data?.[0];
      const tax = line?.taxes?.[0];
      if (lines?.has_more !== false || lines?.data?.length !== 1 || line.quantity !== 1 ||
          line.currency !== intent.currency || line.amount_subtotal !== intent.unitAmount ||
          line.amount_total !== intent.totalAmount || line.amount_discount !== 0 ||
          line.price?.id !== intent.priceId || objectId(line.price?.product) !== intent.productId ||
          line.taxes?.length !== 1 || objectId(tax?.rate) !== intent.taxRateId ||
          !id(payments?.id,'pi_') || payments.status !== 'succeeded' ||
          payments.livemode !== false || payments.currency !== intent.currency ||
          payments.amount_received !== intent.totalAmount || objectId(payments.customer) !== intent.customerId ||
          !id(charge?.id,'ch_') || charge.paid !== true || charge.captured !== true ||
          charge.refunded !== false || charge.disputed !== false || charge.amount_refunded !== 0 ||
          charge.livemode !== false || charge.currency !== intent.currency ||
          charge.amount_captured !== intent.totalAmount || objectId(charge.payment_intent) !== payments.id) {
        return response(409,'payment_evidence_mismatch');
      }
      // Repository must atomically record event AND grant by (account, mode, intent/session/payment).
      // The grant resolves only to the pinned workspace/skill and never changes workspace_plan.
      const applied = await store.grantSkillOnce({intentId,sessionId,eventId:event.id,paymentId:payments.id,
        workspaceId:intent.workspaceId,skillId:intent.skillId,accountId:config.accountId,livemode:false});
      if (!['granted','duplicate'].includes(applied)) return response(503,'grant_not_confirmed');
      return response(200,applied);
    },
  };
}
