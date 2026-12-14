// Development evidence checker, never sends Stripe events or stores customer data.
function assertHostedSkillEvidence(e) {
  const must = (ok, why) => { if (!ok) throw Error(why); };
  const sha = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
  must(e?.livemode === false && e.account === e.approvedAccount && /^acct_[A-Za-z0-9]+$/.test(e.account), 'sandbox_account_unverified');
  must(e.inventoryComplete === true && typeof e.isolatedProject === 'string' && /^[a-z]{20}$/.test(e.isolatedProject)
    && !['waigsnxhrlwtiotspaim','bjozpwdtqbpwcxnqguka'].includes(e.isolatedProject), 'inventory_or_isolation_unverified');
  must(e.catalog?.approved === true && /^price_[A-Za-z0-9]+$/.test(e.catalog.priceId)
    && e.catalog.currency === 'thb' && Number.isSafeInteger(e.catalog.unitAmount) && e.catalog.unitAmount > 0 && Number.isSafeInteger(e.catalog.expectedTotal) && e.catalog.expectedTotal >= e.catalog.unitAmount, 'catalog_unapproved');
  const configured = e.destinations?.filter(d => d.enabled && d.checkoutEvents?.length);
  must(Array.isArray(configured) && configured.length === 2 && new Set(configured.map(d => d.id)).size === 2, 'unexpected_destinations');
  const one = role => configured.find(d => d.role === role);
  const kinds = ['checkout.session.completed','checkout.session.async_payment_succeeded'];
  for (const role of ['legacy_plan','standalone_skill']) {
    const d = one(role);
    must(d && typeof d.id === 'string' && d.id.length > 0 && d.projectRef === e.isolatedProject && d.account === e.account && d.livemode === false
      && /^\d{4}-\d{2}-\d{2}(?:\.[a-z]+)?$/.test(d.eventApiVersion) && typeof d.deploymentVersion === 'string' && d.deploymentVersion.length>0
      && sha(d.expectedDeploymentHash) && d.observedDeploymentHash === d.expectedDeploymentHash
      && d.checkoutEvents.includes(kinds[0]), 'receiver_not_attested_'+role);
  }
  must(one('standalone_skill').checkoutEvents.includes(kinds[1]),'async_skill_route_missing');
  const receipt = (run,id) => run?.deliveries?.find(d => d.destination === id && /^evt_[A-Za-z0-9_]+$/.test(d.eventId)
    && d.status >= 200 && d.status < 300);
  const both = run => configured.every(d => receipt(run,d.id));
  const effect = (run, expected) => run && ['skillGrants','planChanges','planMessages'].every((k,i)=>run[k]===expected[i]);
  const paid=e.runs?.samePriceSkill, replay=e.runs?.samePriceReplay, pending=e.runs?.unpaidSkill, legacy=e.runs?.legacyPlan;
  must(both(paid) && both(replay) && both(pending) && both(legacy), 'hosted_deliveries_missing');
  must(paid.paymentStatus==='paid' && paid.priceId===e.catalog.priceId && paid.currency==='thb' && paid.amount===legacy.amount
    && legacy.paymentStatus==='paid' && pending.paymentStatus==='unpaid' && paid.amount===e.catalog.expectedTotal, 'same_price_fixture_invalid');
  must(/^pi_[A-Za-z0-9_]+$/.test(paid.paymentId) && paid.paymentId===replay.paymentId
    && configured.every(d=>receipt(paid,d.id).eventId!==receipt(replay,d.id).eventId), 'replay_not_independent_delivery');
  must(effect(paid,[1,0,0]) && effect(replay,[0,0,0]) && effect(pending,[0,0,0]) && effect(legacy,[0,1,1]),'entitlement_regression');
  return {verified:'hosted_sandbox_evidence_only',account:e.account};
}
export { assertHostedSkillEvidence };
