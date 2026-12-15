// QA-only adapter. The connection must already be verified as the isolated QA
// database; never expose either operation directly through a public RPC/HTTP route.
export function bindRenewalDatabase({query}) {
  if (typeof query !== 'function') throw new TypeError('query_required');
  return {
    async loadContext({account,livemode,subscription}) {
      if(livemode!==false) throw new Error('sandbox_only');
      const {rows}=await query(
        `select m.workspace,m.account,m.livemode,m.customer,m.subscription,m.plan,
                m.price,m.tax_rate as "taxRate",e.paid_through as "paidThrough",
                e.account as "priorAccount",e.customer as "priorCustomer",e.subscription as "priorSubscription",
                e.plan as "priorPlan",p.invoice,p.payment
         from ceo_recurring_billing_qa.checkout_mapping m
         left join ceo_recurring_billing_qa.entitlement e on e.workspace=m.workspace
         left join ceo_recurring_billing_qa.paid_period p on p.id=e.period_id
         where m.account=$1 and m.livemode=false and m.subscription=$2`,[account,subscription]);
      if(rows.length!==1) return {mapping:null,previous:null};
      const {paidThrough,priorAccount,priorCustomer,priorSubscription,priorPlan,invoice,payment,...mapping}=rows[0];
      const previous=paidThrough==null?null:{workspace:mapping.workspace,
        account:priorAccount,customer:priorCustomer,subscription:priorSubscription,plan:priorPlan,
        paidThrough:Number(paidThrough),invoice,payment};
      return {mapping,previous};
    },
    async persist({eventId,mapping,decision}) {
      const {rows}=await query(
        'select ceo_recurring_billing_qa.apply_paid_period($1,$2,$3,$4::jsonb) as result',
        [eventId,mapping.price,mapping.taxRate,JSON.stringify(decision)]);
      return rows.length===1 ? rows[0].result?.status : 'conflict';
    },
  };
}
