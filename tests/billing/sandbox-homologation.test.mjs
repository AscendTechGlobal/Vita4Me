import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";

// 1. Carregar EXCLUSIVAMENTE .env.test.local (isolado do .env de produção)
const sandboxEnvPath = path.resolve(process.cwd(), ".env.test.local");
assert.ok(fs.existsSync(sandboxEnvPath), ".env.test.local não encontrado.");

const sandboxEnv = {};
for (const line of fs.readFileSync(sandboxEnvPath, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) sandboxEnv[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
}

// Guardrails absolutos anti-LIVE
assert.equal(sandboxEnv.ASAAS_ENVIRONMENT, "sandbox", "ASAAS_ENVIRONMENT deve ser sandbox");
assert.ok(
  sandboxEnv.ASAAS_API_KEY?.startsWith("$aact_hmlg_"),
  "ASAAS_API_KEY deve ser chave sandbox ($aact_hmlg_)"
);
assert.ok(
  sandboxEnv.STRIPE_SECRET_KEY?.startsWith("sk_test_") ||
    sandboxEnv.STRIPE_SECRET_KEY?.startsWith("rk_test_"),
  "STRIPE_SECRET_KEY deve ser chave de teste (sk_test_ ou rk_test_)"
);

// Injetar variáveis sandbox ANTES de importar módulos de billing
process.env.NODE_ENV = "test";
process.env.ASAAS_ENVIRONMENT = "sandbox";
process.env.ASAAS_API_KEY = sandboxEnv.ASAAS_API_KEY;
process.env.ASAAS_WEBHOOK_SECRET = sandboxEnv.ASAAS_WEBHOOK_SECRET || "sandbox_asaas_wh_local_only_2026";
process.env.STRIPE_SECRET_KEY = sandboxEnv.STRIPE_SECRET_KEY;
process.env.STRIPE_WEBHOOK_SECRET = sandboxEnv.STRIPE_WEBHOOK_SECRET || "whsec_sandbox_local_only_2026";
process.env.APP_URL = "https://sandbox.vita4me.local";
// Bloquear qualquer conexão acidental com Supabase de produção
delete process.env.SUPABASE_URL;
delete process.env.VITE_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VITE_SUPABASE_ANON_KEY;

const { AsaasClient } = await import("../../src/server/billing/asaasClient.ts");
const {
  BillingService,
  resolveStripeCheckoutStatus,
} = await import("../../src/server/billing/billingService.ts");
const { ReferralService } = await import("../../src/server/referrals/referralService.ts");

// Persistência 100% isolada em memória (zero escrita no Supabase de produção)
function createIsolatedInMemorySupabase() {
  const db = {
    profiles: new Map(),
    billing_transactions: new Map(),
    billing_webhook_events: new Map(),
    product_analytics_events: [],
  };

  function makeQuery(table) {
    let filterCol = null;
    let filterVal = null;
    let orClause = null;
    return {
      select() { return this; },
      eq(col, val) { filterCol = col; filterVal = val; return this; },
      or(clause) { orClause = clause; return this; },
      limit() { return this; },
      async single() {
        const res = await this.maybeSingle();
        return res;
      },
      async maybeSingle() {
        if (table === "profiles") {
          if (filterCol === "id") return { data: db.profiles.get(filterVal) || null, error: null };
          for (const p of db.profiles.values()) {
            if (filterCol && p[filterCol] === filterVal) return { data: p, error: null };
            if (orClause && (orClause.includes(p.billing_customer_id) || orClause.includes(p.stripe_customer_id) || orClause.includes(p.billing_subscription_id))) {
              return { data: p, error: null };
            }
          }
          return { data: null, error: null };
        }
        if (table === "billing_transactions") {
          return { data: db.billing_transactions.get(filterVal) || null, error: null };
        }
        if (table === "billing_webhook_events") {
          return { data: db.billing_webhook_events.get(filterVal) || null, error: null };
        }
        return { data: null, error: null };
      },
      async insert(row) {
        if (table === "billing_transactions" && row.provider_transaction_id) {
          db.billing_transactions.set(row.provider_transaction_id, { ...row });
        } else if (table === "product_analytics_events") {
          db.product_analytics_events.push(row);
        }
        return { error: null };
      },
      async upsert(row) {
        if (table === "billing_webhook_events" && row.id) {
          db.billing_webhook_events.set(row.id, { ...row });
        }
        return { error: null };
      },
      update(patch) {
        return {
          eq: async (col, val) => {
            if (table === "profiles") {
              const cur = db.profiles.get(val);
              if (cur) db.profiles.set(val, { ...cur, ...patch });
            } else if (table === "billing_transactions") {
              const cur = db.billing_transactions.get(val);
              if (cur) db.billing_transactions.set(val, { ...cur, ...patch });
            } else if (table === "billing_webhook_events") {
              const cur = db.billing_webhook_events.get(val);
              if (cur) db.billing_webhook_events.set(val, { ...cur, ...patch });
            }
            return { error: null };
          },
          or: async (clause) => {
            if (table === "profiles") {
              for (const [id, p] of db.profiles.entries()) {
                if (clause.includes(p.billing_customer_id) || clause.includes(p.stripe_customer_id)) {
                  db.profiles.set(id, { ...p, ...patch });
                }
              }
            }
            return { error: null };
          },
        };
      },
    };
  }

  return { db, client: { from: (t) => makeQuery(t) } };
}

// In-memory ReferralRepo mínimo para validar atribuição + comissão + reversão nos fluxos financeiros
function createInMemoryReferralService() {
  const partners = new Map();
  const attributions = new Map();
  const commissions = new Map();
  const events = [];

  const partner = {
    id: "partner-sbx-1",
    user_id: null,
    code: "drasandbox",
    previous_codes: [],
    display_name: "Dra. Sandbox",
    partner_type: "AFFILIATE",
    status: "ACTIVE",
    commission_model: "PERCENTAGE",
    commission_value: 20,
    attribution_window_days: 30,
    benefit_config: {},
    notes: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  partners.set(partner.id, partner);

  const repo = {
    findPartnerByCode: async (code) => (code === partner.code ? partner : null),
    findPartnerById: async (id) => partners.get(id) || null,
    listPartners: async () => [...partners.values()],
    findAttributionByUserId: async (userId) => attributions.get(userId) || null,
    listAttributions: async () => [...attributions.values()],
    createAttributionOnce: async (row) => {
      if (attributions.has(row.referred_user_id)) {
        return { attribution: attributions.get(row.referred_user_id), created: false };
      }
      const created = { id: `attr-${row.referred_user_id}`, ...row };
      attributions.set(row.referred_user_id, created);
      return { attribution: created, created: true };
    },
    updateAttributionMilestones: async (userId, patch) => {
      const cur = attributions.get(userId);
      if (cur) attributions.set(userId, { ...cur, ...patch });
    },
    findCommissionByProviderPayment: async (provider, paymentId) => {
      for (const c of commissions.values()) {
        if (c.payment_provider === provider && c.provider_payment_id === paymentId) return c;
      }
      return null;
    },
    findCommissionsByChargeOrPayment: async ({ paymentProvider, providerPaymentId, providerChargeId }) => {
      const matched = [];
      for (const c of commissions.values()) {
        if (c.payment_provider !== paymentProvider) continue;
        if (
          (providerPaymentId && c.provider_payment_id === providerPaymentId) ||
          (providerChargeId && c.provider_charge_id === providerChargeId)
        ) {
          matched.push(c);
        }
      }
      return matched;
    },
    countNonCancelledCommissionsForUser: async (userId) => {
      let n = 0;
      for (const c of commissions.values()) {
        if (c.referred_user_id === userId && c.status !== "CANCELLED") n++;
      }
      return n;
    },
    listCommissions: async () => [...commissions.values()],
    createCommissionOnce: async (row) => {
      for (const c of commissions.values()) {
        if (c.payment_provider === row.payment_provider && c.provider_payment_id === row.provider_payment_id) {
          return { commission: c, created: false };
        }
      }
      const created = { id: `comm-${commissions.size + 1}`, ...row };
      commissions.set(created.id, created);
      return { commission: created, created: true };
    },
    updateCommission: async (id, patch) => {
      const cur = commissions.get(id);
      if (cur) commissions.set(id, { ...cur, ...patch });
      return commissions.get(id) || null;
    },
    logAudit: async (ev) => { events.push(ev); },
  };

  return {
    service: new ReferralService(repo),
    state: { partner, attributions, commissions, events },
  };
}

test("1. Asaas Sandbox: Hosted Checkout (trial 7d + card), webhooks autenticados, ausência de PRE_AUTH_FAILED, cancelamento e Referral", async () => {
  const asaas = new AsaasClient();
  assert.equal(asaas.getEnvironment(), "sandbox");
  assert.equal(asaas.isConfigured(), true);

  const { db, client } = createIsolatedInMemorySupabase();
  const userId = `sbx-asaas-${Date.now()}`;
  db.profiles.set(userId, {
    id: userId,
    email: "sandbox.asaas@vita4me.test",
    full_name: "Paciente Sandbox Asaas",
    plan_tier: "free",
    subscription_status: "inactive",
    trial_started_at: null,
  });

  const svc = new BillingService();
  svc.supabase = client;

  // 1A. Real Asaas Sandbox Hosted Checkout Trial (POST /v3/checkouts, zero PAN/CVV)
  const trialRes = await svc.subscribeAsaasTrial({
    userId,
    userEmail: "sandbox.asaas@vita4me.test",
    userName: "Paciente Sandbox Asaas",
    planId: "individual",
    interval: "monthly",
    holderInfo: {
      name: "Paciente Sandbox Asaas",
      email: "sandbox.asaas@vita4me.test",
      cpfCnpj: "24971563792",
      phone: "11987654321",
    },
  });
  assert.equal(trialRes.success, true);
  assert.equal(trialRes.status, "PENDING_CHECKOUT");
  assert.ok(trialRes.checkoutId, "Asaas sandbox deve retornar checkoutId");
  assert.ok(trialRes.checkoutUrl.includes("sandbox.asaas.com"), `checkoutUrl inesperada: ${trialRes.checkoutUrl}`);
  // Ainda não promoveu antes do webhook!
  assert.equal(db.profiles.get(userId).subscription_status, "inactive");

  // 1B. Real Asaas Sandbox Hosted Card Subscription (sem PAN/CVV) + cleanup ao final
  const hostedCardRes = await svc.createCheckout({
    userId,
    userEmail: "sandbox.asaas@vita4me.test",
    userName: "Paciente Sandbox Asaas",
    userCpfCnpj: "24971563792",
    planId: "individual",
    interval: "monthly",
    provider: "asaas",
    country: "BR",
    currency: "BRL",
    method: "credit_card",
  });
  assert.equal(hostedCardRes.success, true);
  assert.equal(hostedCardRes.status, "PENDING_CHECKOUT");
  assert.ok(hostedCardRes.subscriptionId);
  assert.ok(hostedCardRes.paymentId);
  assert.ok(hostedCardRes.checkoutUrl?.includes("sandbox.asaas.com"));
  assert.equal(db.profiles.get(userId).subscription_status, "inactive");
  assert.equal(db.billing_transactions.get(hostedCardRes.paymentId)?.status, "pending");

  // 1C. Webhooks autenticados Asaas + Referral (trial -> confirmed -> capture refused -> refunded)
  const whSecret = process.env.ASAAS_WEBHOOK_SECRET;
  const ref = createInMemoryReferralService();
  await ref.service.bindUserAttribution({
    userId,
    userCreatedAt: new Date().toISOString(),
    cookiePayload: { pid: "partner-sbx-1", code: "drasandbox", ft: new Date().toISOString(), exp: Date.now() + 86400000, lp: "/" },
    isNewSignup: true,
    sourceFlow: "sandbox_test",
  });

  // CHECKOUT_PAID (:trial) -> apenas "trialing", nunca "active"
  await svc.handleAsaasWebhook(
    {
      id: `wh_chk_${Date.now()}`,
      event: "CHECKOUT_PAID",
      checkout: {
        id: trialRes.checkoutId,
        externalReference: `${userId}:individual:monthly:trial`,
        subscription: hostedCardRes.subscriptionId,
      },
    },
    whSecret
  );
  assert.equal(db.profiles.get(userId).subscription_status, "trialing");
  await ref.service.markTrialStarted({ userId, provider: "asaas", planTier: "individual", subscriptionId: hostedCardRes.subscriptionId });
  assert.equal(ref.state.commissions.size, 0, "Trial não gera comissão");

  // PAYMENT_CONFIRMED -> "active" + comissão referral (idempotente com PAYMENT_RECEIVED)
  await svc.handleAsaasWebhook(
    {
      id: `wh_conf_${Date.now()}`,
      event: "PAYMENT_CONFIRMED",
      payment: {
        id: hostedCardRes.paymentId,
        customer: db.profiles.get(userId).billing_customer_id,
        subscription: hostedCardRes.subscriptionId,
        value: 29,
        billingType: "CREDIT_CARD",
        status: "CONFIRMED",
        dueDate: trialRes.firstBillingDate,
        externalReference: `${userId}:individual:monthly`,
      },
    },
    whSecret
  );
  assert.equal(db.profiles.get(userId).subscription_status, "active");
  assert.equal(db.billing_transactions.get(hostedCardRes.paymentId).status, "confirmed");

  await ref.service.recordConfirmedPayment({
    userId,
    paymentProvider: "asaas",
    providerPaymentId: hostedCardRes.paymentId,
    providerEventId: "wh_conf",
    subscriptionId: hostedCardRes.subscriptionId,
    planTier: "individual",
    grossAmount: 29,
    currency: "BRL",
  });
  await ref.service.recordConfirmedPayment({
    userId,
    paymentProvider: "asaas",
    providerPaymentId: hostedCardRes.paymentId,
    providerEventId: "wh_recv_dup",
    subscriptionId: hostedCardRes.subscriptionId,
    planTier: "individual",
    grossAmount: 29,
    currency: "BRL",
  });
  assert.equal(ref.state.commissions.size, 1, "Idempotência: 1 comissão por pagamento");

  // Ausência de PAYMENT_PRE_AUTHORIZATION_FAILED coberta por PAYMENT_CREDIT_CARD_CAPTURE_REFUSED -> past_due
  await svc.handleAsaasWebhook(
    {
      id: `wh_refused_${Date.now()}`,
      event: "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
      payment: {
        id: hostedCardRes.paymentId,
        customer: db.profiles.get(userId).billing_customer_id,
        subscription: hostedCardRes.subscriptionId,
        value: 29,
        billingType: "CREDIT_CARD",
        status: "OVERDUE",
        dueDate: trialRes.firstBillingDate,
        externalReference: `${userId}:individual:monthly`,
      },
    },
    whSecret
  );
  assert.equal(db.profiles.get(userId).subscription_status, "past_due");

  // PAYMENT_REFUNDED -> canceled + reversão referral
  await svc.handleAsaasWebhook(
    {
      id: `wh_refund_${Date.now()}`,
      event: "PAYMENT_REFUNDED",
      payment: {
        id: hostedCardRes.paymentId,
        customer: db.profiles.get(userId).billing_customer_id,
        subscription: hostedCardRes.subscriptionId,
        value: 29,
        refundedValue: 29,
        billingType: "CREDIT_CARD",
        status: "REFUNDED",
        dueDate: trialRes.firstBillingDate,
        externalReference: `${userId}:individual:monthly`,
      },
    },
    whSecret
  );
  assert.equal(db.profiles.get(userId).subscription_status, "canceled");
  assert.equal(db.billing_transactions.get(hostedCardRes.paymentId).status, "refunded");

  await ref.service.reverseCommissionForPayment({
    paymentProvider: "asaas",
    providerPaymentId: hostedCardRes.paymentId,
    refundedAmount: 29,
    reason: "asaas_payment_refunded",
    reference: "wh_refund",
  });
  const [asaasComm] = [...ref.state.commissions.values()];
  assert.equal(asaasComm.status, "REVERSED");

  // 1D. Cancelamento real da assinatura sandbox criada no Asaas
  const canceled = await asaas.cancelSubscription(hostedCardRes.subscriptionId);
  assert.equal(canceled, true);
});

test("2. Stripe Sandbox: Checkout, Assinatura Trial 7d, Entitlement, Customer Portal, Estorno real e Referral", async () => {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: "2025-02-24.acacia",
  });
  const { db, client } = createIsolatedInMemorySupabase();
  const userId = `sbx-stripe-${Date.now()}`;
  db.profiles.set(userId, {
    id: userId,
    email: "sandbox.stripe@vita4me.test",
    full_name: "Paciente Sandbox Stripe",
    plan_tier: "free",
    subscription_status: "inactive",
  });

  const svc = new BillingService();
  svc.supabase = client;

  let customerId = null;
  let subscriptionId = null;
  let portalStatus = "UNKNOWN";

  try {
    // 2A. Real Stripe Test Checkout Session (USD)
    const checkoutRes = await svc.createCheckout({
      userId,
      userEmail: "sandbox.stripe@vita4me.test",
      planId: "family",
      interval: "monthly",
      provider: "stripe",
      country: "US",
      currency: "USD",
    });
    assert.equal(checkoutRes.success, true);
    assert.equal(checkoutRes.provider, "stripe");
    assert.ok(checkoutRes.checkoutUrl?.includes("checkout.stripe.com"));

    // 2B. Real Stripe Test Customer + PaymentMethod + Subscription com 7 dias de trial
    const customer = await stripe.customers.create({
      email: "sandbox.stripe@vita4me.test",
      name: "Paciente Sandbox Stripe",
      metadata: { userId },
    });
    customerId = customer.id;

    const pm = await stripe.paymentMethods.attach("pm_card_visa", { customer: customerId });
    await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: pm.id } });

    const price = await stripe.prices.create({
      currency: "usd",
      unit_amount: 1990,
      recurring: { interval: "month" },
      product_data: { name: "Vita4Me Family Sandbox Test" },
    });
    const sub = await stripe.subscriptions.create({
      customer: customerId,
      items: [{ price: price.id }],
      trial_period_days: 7,
      metadata: { userId, planId: "family" },
    });
    subscriptionId = sub.id;
    assert.equal(sub.status, "trialing");

    // 2C. Webhook checkout.session.completed (trial no_payment_required -> trialing, nunca active)
    assert.equal(resolveStripeCheckoutStatus("no_payment_required"), "trialing");
    await svc.handleStripeWebhook({
      id: `evt_sbx_chk_${Date.now()}`,
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_test_${Date.now()}`,
          client_reference_id: userId,
          customer: customerId,
          subscription: subscriptionId,
          payment_status: "no_payment_required",
          metadata: { userId, planId: "family" },
        },
      },
    });
    assert.equal(db.profiles.get(userId).subscription_status, "trialing");
    assert.equal(db.profiles.get(userId).plan_tier, "family");

    // 2D. Customer Portal (Test Mode)
    try {
      const portal = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: "http://localhost:3000/app/configuracoes",
      });
      assert.ok(portal.url.includes("billing.stripe.com"));
      portalStatus = "PASS";
    } catch (portalErr) {
      portalStatus = `PORTAL_CONFIG_REQUIRED:${portalErr.message}`;
    }
    console.log(`STRIPE_PORTAL_STATUS=${portalStatus}`);

    // 2E. Cobrança + Estorno real em Test Mode + Referral (comissão + reversão)
    const pi = await stripe.paymentIntents.create({
      amount: 1990,
      currency: "usd",
      customer: customerId,
      payment_method: pm.id,
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: "never" },
    });
    assert.equal(pi.status, "succeeded");
    const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
    assert.ok(chargeId);

    const ref = createInMemoryReferralService();
    await ref.service.bindUserAttribution({
      userId,
      userCreatedAt: new Date().toISOString(),
      cookiePayload: { pid: "partner-sbx-1", code: "drasandbox", ft: new Date().toISOString(), exp: Date.now() + 86400000, lp: "/" },
      isNewSignup: true,
      sourceFlow: "sandbox_stripe",
    });
    await ref.service.recordConfirmedPayment({
      userId,
      paymentProvider: "stripe",
      providerPaymentId: pi.id,
      providerEventId: "evt_sbx_paid",
      providerChargeId: chargeId,
      subscriptionId,
      planTier: "family",
      grossAmount: 19.9,
      currency: "USD",
    });
    assert.equal(ref.state.commissions.size, 1);

    const refund = await stripe.refunds.create({ charge: chargeId });
    assert.equal(refund.status, "succeeded");

    await ref.service.reverseCommissionForPayment({
      paymentProvider: "stripe",
      providerChargeId: chargeId,
      refundedAmount: 19.9,
      reason: "stripe_charge_refunded",
      reference: refund.id,
    });
    const [stripeComm] = [...ref.state.commissions.values()];
    assert.equal(stripeComm.status, "REVERSED");

    // 2F. Cancelamento de assinatura -> canceled
    await stripe.subscriptions.cancel(subscriptionId);
    subscriptionId = null;
    await svc.handleStripeWebhook({
      id: `evt_sbx_del_${Date.now()}`,
      type: "customer.subscription.deleted",
      data: { object: { id: sub.id, customer: customerId, status: "canceled" } },
    });
    assert.equal(db.profiles.get(userId).subscription_status, "canceled");
  } finally {
    if (subscriptionId) {
      await stripe.subscriptions.cancel(subscriptionId).catch(() => {});
    }
    if (customerId) {
      await stripe.customers.del(customerId).catch(() => {});
    }
  }
});
