// BTC-SEC-001: sandbox-only checkout candidate. Never deploy to production before acceptance.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@17.7.0?target=deno";

const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plans = { growth: 149000, scale: 590000 } as const;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const allowedOrigin = Deno.env.get("BILLING_QA_ORIGIN") ?? "";
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), {
    status, headers: { "Content-Type": "application/json", ...cors(allowedOrigin) },
  });
  if (!allowedOrigin || origin !== allowedOrigin) return json({ error: "origin_denied" }, 403);
  let app: URL;
  try { app = new URL(allowedOrigin); } catch { return json({ error: "not_configured" }, 503); }
  if (app.protocol !== "https:" || app.origin !== allowedOrigin || /(^|\.)ceoaithailand\.org$/i.test(app.hostname)) {
    return json({ error: "qa_origin_required" }, 503);
  }
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(allowedOrigin) });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  const db = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const qaRef = Deno.env.get("BILLING_QA_PROJECT_REF") ?? "";
  if (!key.startsWith("sk_test_") || !service || !qaRef ||
      db !== `https://${qaRef}.supabase.co` || qaRef === "waigsnxhrlwtiotspaim" ||
      qaRef === "bjozpwdtqbpwcxnqguka" || Deno.env.get("BILLING_QA_ENABLED") !== "true") {
    return json({ error: "sandbox_not_configured" }, 503);
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(auth)) return json({ error: "unauthorized" }, 401);
  const admin = createClient(db, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: authErr } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (authErr || !userData?.user) return json({ error: "unauthorized" }, 401);
  const user = userData.user;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad body");
  } catch { return json({ error: "bad_json" }, 400); }
  const plan = body.plan === "advanced" ? "scale" : body.plan;
  const ws = body.workspaceId;
  const requestId = body.requestId;
  if ((plan !== "growth" && plan !== "scale") || body.cycle !== "monthly" ||
      typeof ws !== "string" || !uuid.test(ws) || typeof requestId !== "string" || !uuid.test(requestId)) {
    return json({ error: "invalid_checkout_request" }, 400);
  }
  const { data: workspace, error: ownerError } = await admin.from("workspaces")
    .select("id").eq("id", ws).eq("owner_id", user.id).maybeSingle();
  const { data: member, error: memberError } = await admin.from("workspace_members")
    .select("workspace_id").eq("workspace_id", ws).eq("user_id", user.id).maybeSingle();
  if (ownerError || memberError) return json({ error: "authorization_unavailable" }, 503);
  if (!workspace || !member) return json({ error: "forbidden" }, 403);
  const priceId = Deno.env.get(plan === "growth" ? "STRIPE_GROWTH_MONTHLY_PRICE_ID" : "STRIPE_ADVANCED_MONTHLY_PRICE_ID") ?? "";
  if (!priceId.startsWith("price_")) return json({ error: "price_not_configured" }, 503);
  const expectedAccount = Deno.env.get("STRIPE_QA_ACCOUNT_ID") ?? "";
  const taxId = Deno.env.get("STRIPE_QA_TH_VAT_RATE_ID") ?? "";
  if (!/^acct_[A-Za-z0-9]+$/.test(expectedAccount) || !/^txr_[A-Za-z0-9]+$/.test(taxId)) {
    return json({ error: "sandbox_catalog_not_configured" }, 503);
  }
  const stripe = new Stripe(key, { apiVersion: "2025-01-27.acacia" });
  try {
    const account = await stripe.accounts.retrieve();
    if (account.id !== expectedAccount) return json({ error: "sandbox_account_mismatch" }, 503);
    const price = await stripe.prices.retrieve(priceId);
    if (price.id !== priceId || price.active !== true || price.livemode !== false || price.currency !== "thb" ||
        price.tax_behavior !== "exclusive" || price.unit_amount !== plans[plan] || price.recurring?.interval !== "month" ||
        price.recurring?.interval_count !== 1 || price.recurring?.usage_type !== "licensed") {
      return json({ error: "price_mismatch" }, 503);
    }
    const tax = await stripe.taxRates.retrieve(taxId);
    if (tax.id !== taxId || !tax.active || tax.livemode !== false || tax.inclusive !== false ||
        tax.country !== "TH" || tax.percentage !== 7) {
      return json({ error: "vat_mismatch" }, 503);
    }
    const meta = { workspace_id: ws, plan_id: plan, cycle: "monthly", initiated_by: user.id };
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      client_reference_id: ws,
      customer_email: user.email ?? undefined,
      line_items: [{ price: priceId, quantity: 1, tax_rates: [taxId] }],
      metadata: meta,
      subscription_data: { metadata: meta },
      success_url: `${app.origin}/?paid=1`,
      cancel_url: `${app.origin}/?paid=0`,
    }, { idempotencyKey: `btc-qa:${ws}:${user.id}:${requestId}` });
    // This verifies the open QA redirect, not payment or entitlement.
    const expectedTax = plans[plan] * 7 / 100;
    let redirect: URL | null = null;
    try { if (typeof session.url === "string") redirect = new URL(session.url); } catch { /* fail closed below */ }
    if (typeof session.id !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(session.id) ||
        session.livemode !== false || session.mode !== "subscription" || session.status !== "open" ||
        session.payment_status !== "unpaid" || session.client_reference_id !== ws ||
        session.currency !== "thb" || session.amount_subtotal !== plans[plan] ||
        session.total_details?.amount_tax !== expectedTax ||
        session.total_details?.amount_discount !== 0 || session.amount_total !== plans[plan] + expectedTax ||
        !redirect || redirect.origin !== "https://checkout.stripe.com" ||
        redirect.username || redirect.password || redirect.pathname !== `/c/pay/${session.id}`) {
      return json({ error: "sandbox_checkout_mismatch" }, 502);
    }
    return json({ checkout_url: session.url });
  } catch { return json({ error: "stripe_error" }, 502); }
});
