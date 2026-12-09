import test from "node:test";
import assert from "node:assert/strict";
import {
  BillingService,
  BillingHttpError,
  validateCheckoutRouting,
  verifyAsaasWebhookToken,
  validateAsaasEnvironmentKey,
  validateStripeKeyEnvironment,
  resolveStripeCheckoutStatus,
  isStaleEventTimestamp,
} from "../../src/server/billing/billingService.ts";
import { BILLING_PLANS } from "../../src/server/billing/types.ts";

test("1. Backend routing validates BR->Asaas/BRL and INTL->Stripe/USD with canonical catalog prices", () => {
  const brMonthly = validateCheckoutRouting({
    planId: "individual",
    interval: "monthly",
    provider: "asaas",
    country: "BR",
    currency: "BRL",
  });
  assert.equal(brMonthly.provider, "asaas");
  assert.equal(brMonthly.currency, "BRL");
  assert.equal(brMonthly.amount, BILLING_PLANS.individual.monthlyBrl);

  const intlYearly = validateCheckoutRouting({
    planId: "family",
    interval: "yearly",
    provider: "stripe",
    country: "US",
    currency: "USD",
  });
  assert.equal(intlYearly.provider, "stripe");
  assert.equal(intlYearly.currency, "USD");
  assert.equal(intlYearly.amount, Number((BILLING_PLANS.family.yearlyMonthlyEquivalentUsd * 12).toFixed(2)));

  assert.throws(
    () => validateCheckoutRouting({ planId: "individual", interval: "monthly", provider: "stripe", country: "BR" }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
  assert.throws(
    () => validateCheckoutRouting({ planId: "individual", interval: "monthly", provider: "asaas", country: "US" }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
  assert.throws(
    () => validateCheckoutRouting({ planId: "individual", interval: "monthly", provider: "asaas", currency: "USD" }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
  assert.throws(
    () => validateCheckoutRouting({ planId: "individual", interval: "monthly", provider: "stripe", currency: "EUR" }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
  assert.throws(
    () => validateCheckoutRouting({ planId: "enterprise", interval: "monthly", provider: "asaas" }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
});

test("2. Asaas webhook authentication is fail-closed and rejects missing or invalid tokens", async () => {
  assert.equal(verifyAsaasWebhookToken("any-token", ""), false);
  assert.equal(verifyAsaasWebhookToken("", "valid-secret"), false);
  assert.equal(verifyAsaasWebhookToken("wrong-secret", "valid-secret"), false);
  assert.equal(verifyAsaasWebhookToken("valid-secret", "valid-secret"), true);

  const prevSecret = process.env.ASAAS_WEBHOOK_SECRET;
  delete process.env.ASAAS_WEBHOOK_SECRET;
  try {
    const svc = new BillingService();
    await assert.rejects(
      () => svc.handleAsaasWebhook({ event: "PAYMENT_CONFIRMED" }, "any"),
      (err) => err instanceof BillingHttpError && err.statusCode === 401
    );
  } finally {
    if (prevSecret !== undefined) process.env.ASAAS_WEBHOOK_SECRET = prevSecret;
  }
});

test("3. Simulated Pix payment is fail-closed in production and when ALLOW_BILLING_SIMULATION is not enabled", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSim = process.env.ALLOW_BILLING_SIMULATION;
  process.env.NODE_ENV = "production";
  delete process.env.ALLOW_BILLING_SIMULATION;
  try {
    const svc = new BillingService();
    await assert.rejects(
      () => svc.getPixStatus("sim_pay_1700000000000"),
      (err) => err instanceof BillingHttpError && err.statusCode === 403
    );
  } finally {
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
    if (prevSim !== undefined) process.env.ALLOW_BILLING_SIMULATION = prevSim;
    else delete process.env.ALLOW_BILLING_SIMULATION;
  }
});

test("4. Stripe checkout payment_status never grants paid access on unpaid and preserves 7-day trial", () => {
  assert.equal(resolveStripeCheckoutStatus("unpaid"), null);
  assert.equal(resolveStripeCheckoutStatus(undefined), null);
  assert.equal(resolveStripeCheckoutStatus("no_payment_required"), "trialing");
  assert.equal(resolveStripeCheckoutStatus("paid"), "active");
});

test("5. Out-of-order event timestamp guard detects stale events", () => {
  const newerIso = "2026-12-09T15:00:00.000Z";
  const olderEpochMs = Date.parse("2026-12-09T14:55:00.000Z");
  const newerEpochMs = Date.parse("2026-12-09T15:05:00.000Z");
  assert.equal(isStaleEventTimestamp(olderEpochMs, newerIso), true);
  assert.equal(isStaleEventTimestamp(newerEpochMs, newerIso), false);
});

test("6. Sandbox vs Production key separation blocks mismatched Asaas and Stripe keys", () => {
  assert.throws(
    () => validateAsaasEnvironmentKey("production", "$aact_hmlg_123456"),
    (err) => err instanceof BillingHttpError && err.statusCode === 503
  );
  assert.throws(
    () => validateAsaasEnvironmentKey("sandbox", "$aact_prod_123456"),
    (err) => err instanceof BillingHttpError && err.statusCode === 503
  );
  assert.doesNotThrow(() => validateAsaasEnvironmentKey("production", "$aact_prod_123456"));
  assert.doesNotThrow(() => validateAsaasEnvironmentKey("sandbox", "$aact_hmlg_123456"));

  assert.throws(
    () => validateStripeKeyEnvironment("sk_live_abc123", false),
    (err) => err instanceof BillingHttpError && err.statusCode === 503
  );
  assert.throws(
    () => validateStripeKeyEnvironment("rk_live_abc123", false),
    (err) => err instanceof BillingHttpError && err.statusCode === 503
  );
  assert.doesNotThrow(() => validateStripeKeyEnvironment("sk_test_abc123", false));
  assert.doesNotThrow(() => validateStripeKeyEnvironment("rk_test_abc123", false));
  assert.doesNotThrow(() => validateStripeKeyEnvironment("sk_live_abc123", true));
  assert.doesNotThrow(() => validateStripeKeyEnvironment("rk_live_abc123", true));
});

test("7. Asaas trial rejects raw creditCard PAN/CVV payload (hosted checkout only)", async () => {
  const svc = new BillingService();
  await assert.rejects(
    () =>
      svc.subscribeAsaasTrial({
        userId: "user-test-1",
        userEmail: "test@example.com",
        userName: "Test User",
        planId: "individual",
        interval: "monthly",
        creditCard: { number: "4111111111111111", ccv: "123" },
        holderInfo: { cpfCnpj: "12345678909" },
      }),
    (err) => err instanceof BillingHttpError && err.statusCode === 400
  );
});

test("8. Asaas CHECKOUT_PAID and SUBSCRIPTION_CREATED never promote trial or pending charge to paid active", async () => {
  const prevSecret = process.env.ASAAS_WEBHOOK_SECRET;
  process.env.ASAAS_WEBHOOK_SECRET = "test_wh_secret_12345";
  const updates = [];
  const fakeSupabase = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        or() { return this; },
        limit() { return this; },
        single: async () => ({ data: null, error: null }),
        maybeSingle: async () =>
          table === "profiles"
            ? { data: { subscription_status: "inactive", trial_started_at: null, email: null, full_name: "Test" }, error: null }
            : { data: null, error: null },
        upsert: async () => ({ error: null }),
        insert: async () => ({ error: null }),
        update(payload) {
          updates.push({ table, payload });
          return { eq: async () => ({ error: null }) };
        },
      };
    },
  };

  try {
    const svc = new BillingService();
    svc.supabase = fakeSupabase;

    // 1. CHECKOUT_PAID with :trial -> MUST set "trialing", NEVER "active"
    await svc.handleAsaasWebhook(
      {
        id: "evt_trial_1",
        event: "CHECKOUT_PAID",
        checkout: { id: "chk_1", externalReference: "user-1:individual:monthly:trial", customer: "cus_1", subscription: "sub_1" },
      },
      "test_wh_secret_12345"
    );
    const trialUpdates = updates.filter((u) => u.table === "profiles");
    assert.equal(trialUpdates.length, 1);
    assert.equal(trialUpdates[0].payload.subscription_status, "trialing");

    // 2. SUBSCRIPTION_CREATED without :trial -> MUST NOT update profiles to "active" or "trialing"
    updates.length = 0;
    await svc.handleAsaasWebhook(
      {
        id: "evt_sub_non_trial",
        event: "SUBSCRIPTION_CREATED",
        subscription: { id: "sub_2", customer: "cus_2", value: 29, nextDueDate: "2026-12-10", cycle: "MONTHLY", description: "Plano", status: "ACTIVE", externalReference: "user-2:individual:monthly" },
      },
      "test_wh_secret_12345"
    );
    assert.equal(updates.filter((u) => u.table === "profiles").length, 0);

    // 3. PAYMENT_CONFIRMED with payment.status = PENDING -> MUST NOT grant "active"
    updates.length = 0;
    await svc.handleAsaasWebhook(
      {
        id: "evt_pending_pay",
        event: "PAYMENT_CONFIRMED",
        payment: { id: "pay_pending_1", customer: "cus_3", value: 29, billingType: "PIX", status: "PENDING", dueDate: "2026-12-10", externalReference: "user-3:individual:monthly" },
      },
      "test_wh_secret_12345"
    );
    assert.equal(updates.filter((u) => u.table === "profiles").length, 0);
  } finally {
    if (prevSecret !== undefined) process.env.ASAAS_WEBHOOK_SECRET = prevSecret;
    else delete process.env.ASAAS_WEBHOOK_SECRET;
  }
});
