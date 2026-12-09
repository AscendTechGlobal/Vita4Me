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
  assert.doesNotThrow(() => validateStripeKeyEnvironment("sk_test_abc123", false));
  assert.doesNotThrow(() => validateStripeKeyEnvironment("sk_live_abc123", true));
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
