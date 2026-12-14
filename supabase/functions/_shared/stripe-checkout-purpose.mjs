// Keep Checkout event types distinct across subscription and Skill Stripe destinations.
export const CEO_SKILL_PURCHASE_KIND = 'ceo_skill_purchase';

/**
 * @param {{metadata?: Record<string,string|null|undefined>|null, payment_status?: string|null}|null|undefined} session
 * @returns {'skill_purchase_ignored'|'checkout_payment_unconfirmed'|null}
 */
export function legacyCheckoutSkipReason(session) {
  if (session?.metadata?.purchase_kind === CEO_SKILL_PURCHASE_KIND) return 'skill_purchase_ignored';
  if (session?.payment_status !== 'paid') return 'checkout_payment_unconfirmed';
  return null;
}
