// Pure domain calculation. Callers must authenticate and verify evidence upstream.
// No database, Meta API, or advertising budget mutations.
export type VerifiedPurchase = Readonly<{
  orderId: string;
  evidenceId: string;
  revenueMinor: number;
  variableCostMinor: number;
}>;
export type ConversionInput = Readonly<{
  currency: string;
  spendMinor: number;
  conversations: number;
  purchases: readonly VerifiedPurchase[];
  evidenceComplete: boolean;
}>;
const nonnegativeInteger = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function evaluateConversion(input: ConversionInput) {
  const unavailable = { status: "UNVERIFIED", recommendation: "HOLD" } as const;
  if (!input.evidenceComplete || !/^[A-Z]{3}$/.test(input.currency) ||
      !nonnegativeInteger(input.spendMinor) || !nonnegativeInteger(input.conversations)) return unavailable;
  const orders = new Set<string>();
  const evidence = new Set<string>();
  let revenue = 0;
  let variableCost = 0;
  for (const p of input.purchases) {
    if (!p.orderId.trim() || !p.evidenceId.trim() || orders.has(p.orderId) ||
        evidence.has(p.evidenceId) || !nonnegativeInteger(p.revenueMinor) ||
        !nonnegativeInteger(p.variableCostMinor)) return unavailable;
    orders.add(p.orderId);
    evidence.add(p.evidenceId);
    revenue += p.revenueMinor;
    variableCost += p.variableCostMinor;
  }
  if (!Number.isSafeInteger(revenue) || !Number.isSafeInteger(variableCost)) return unavailable;
  const purchases = orders.size;
  const contribution = revenue - variableCost;
  return {
    status: "CALCULATED" as const,
    currency: input.currency,
    purchases,
    revenueMinor: revenue,
    contributionAfterAdsMinor: contribution - input.spendMinor,
    costPerPurchaseMinor: purchases ? input.spendMinor / purchases : null,
    roas: input.spendMinor ? revenue / input.spendMinor : null,
    breakEvenRoas: contribution > 0 ? revenue / contribution : null,
    maxBreakEvenCostPerPurchaseMinor: purchases && contribution > 0 ? contribution / purchases : null,
    // Chat-to-purchase requires cohort linkage; aggregate counts cannot establish it.
    recommendation: "HOLD" as const,
    requiresHumanApproval: true as const,
  };
}
