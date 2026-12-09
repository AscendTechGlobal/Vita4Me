import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import { ReferralService } from "../../src/server/referrals/referralService.ts";
import { createReferralRouter } from "../../src/server/referrals/referralRoutes.ts";
import {
  EVENT_DESTINATION_MAP,
  isSensitiveAuthenticatedPath,
  sanitizeTrackingPayload,
} from "../../src/analytics/events.ts";
import {
  buildOfficialReferralUrl,
  generateReferralCodeCandidate,
  REFERRAL_COOKIE_NAME,
  signReferralCookieValue,
  validateCustomReferralCode,
  verifyReferralCookieValue,
} from "../../src/server/referrals/types.ts";
import { generateReferralQrForCode } from "../../src/lib/referralQr.ts";
import qrcode from "qrcode-generator";

class InMemoryReferralRepo {
  constructor() {
    this.partners = [];
    this.visits = [];
    this.attributions = [];
    this.commissions = [];
    this.payouts = [];
    this.profiles = new Map();
    this.auditLogs = [];
  }

  async findPartnerByCode(code) {
    return (
      this.partners.find(
        (p) => p.code === code || (Array.isArray(p.previous_codes) && p.previous_codes.includes(code))
      ) || null
    );
  }

  async findPartnerById(id) {
    return this.partners.find((p) => p.id === id) || null;
  }

  async listPartners() {
    return [...this.partners];
  }

  async createPartner(input) {
    if (this.partners.some((p) => p.code === input.code)) {
      const err = new Error("duplicate key");
      err.code = "23505";
      throw err;
    }
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      user_id: input.user_id || null,
      code: input.code,
      previous_codes: [],
      display_name: input.display_name,
      partner_type: input.partner_type,
      status: input.status || "ACTIVE",
      commission_model: input.commission_model || "NONE",
      commission_value: input.commission_value ?? 0,
      attribution_window_days: input.attribution_window_days ?? 30,
      benefit_config: input.benefit_config || {},
      notes: input.notes || null,
      created_at: now,
      updated_at: now,
    };
    this.partners.push(row);
    return row;
  }

  async updatePartner(partnerId, patch) {
    const idx = this.partners.findIndex((p) => p.id === partnerId);
    if (idx === -1) return null;
    this.partners[idx] = {
      ...this.partners[idx],
      ...patch,
      updated_at: new Date().toISOString(),
    };
    return this.partners[idx];
  }

  async recordVisit(input) {
    this.visits.push({
      id: crypto.randomUUID(),
      ...input,
      visited_at: new Date().toISOString(),
    });
  }

  async listVisits() {
    return [...this.visits];
  }

  async findAttributionByUserId(userId) {
    return this.attributions.find((a) => a.referred_user_id === userId) || null;
  }

  async listAttributions() {
    return [...this.attributions];
  }

  async createAttributionOnce(input) {
    const existing = this.attributions.find(
      (a) => a.referred_user_id === input.referred_user_id
    );
    if (existing) {
      return { attribution: existing, created: false };
    }
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      ...input,
      trial_started_at: null,
      checkout_started_at: null,
      first_paid_at: null,
      benefit_snapshot: {},
      metadata: input.metadata || {},
      created_at: now,
      updated_at: now,
    };
    this.attributions.push(row);
    return { attribution: row, created: true };
  }

  async updateAttributionMilestones(userId, patch) {
    const idx = this.attributions.findIndex((a) => a.referred_user_id === userId);
    if (idx === -1) return;
    this.attributions[idx] = {
      ...this.attributions[idx],
      ...patch,
      updated_at: new Date().toISOString(),
    };
  }

  async findCommissionByProviderPayment(provider, paymentId) {
    return (
      this.commissions.find(
        (c) => c.payment_provider === provider && c.provider_payment_id === paymentId
      ) || null
    );
  }

  async findCommissionsByChargeOrPayment({
    paymentProvider,
    providerPaymentId,
    providerChargeId,
  }) {
    return this.commissions.filter(
      (c) =>
        c.payment_provider === paymentProvider &&
        ((providerPaymentId && c.provider_payment_id === providerPaymentId) ||
          (providerChargeId && c.provider_charge_id === providerChargeId))
    );
  }

  async countNonCancelledCommissionsForUser(userId) {
    return this.commissions.filter(
      (c) => c.referred_user_id === userId && c.status !== "CANCELLED"
    ).length;
  }

  async listCommissions() {
    return [...this.commissions];
  }

  async createCommissionOnce(input) {
    const existing = await this.findCommissionByProviderPayment(
      input.payment_provider,
      input.provider_payment_id
    );
    if (existing) {
      return { commission: existing, created: false };
    }
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      ...input,
      payout_id: null,
      refunded_amount: 0,
      earned_at: now,
      paid_at: null,
      reversed_at: null,
      reversal_reason: null,
      reversal_reference: null,
      metadata: input.metadata || {},
      created_at: now,
      updated_at: now,
    };
    this.commissions.push(row);
    return { commission: row, created: true };
  }

  async updateCommission(commissionId, patch) {
    const idx = this.commissions.findIndex((c) => c.id === commissionId);
    if (idx === -1) return null;
    this.commissions[idx] = {
      ...this.commissions[idx],
      ...patch,
      updated_at: new Date().toISOString(),
    };
    return this.commissions[idx];
  }

  async findCommissionById(commissionId) {
    return this.commissions.find((c) => c.id === commissionId) || null;
  }

  async listPayouts() {
    return [...this.payouts];
  }

  async createPayout(input) {
    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      ...input,
      status: "PENDING",
      paid_at: null,
      payment_reference: null,
      notes: input.notes || null,
      created_by: input.created_by || null,
      created_at: now,
      updated_at: now,
    };
    this.payouts.push(row);
    return row;
  }

  async findPayoutById(payoutId) {
    return this.payouts.find((p) => p.id === payoutId) || null;
  }

  async updatePayout(payoutId, patch) {
    const idx = this.payouts.findIndex((p) => p.id === payoutId);
    if (idx === -1) return null;
    this.payouts[idx] = {
      ...this.payouts[idx],
      ...patch,
      updated_at: new Date().toISOString(),
    };
    return this.payouts[idx];
  }

  async getProfileLifecycleSnapshots(userIds) {
    const map = new Map();
    for (const id of userIds) {
      if (this.profiles.has(id)) map.set(id, this.profiles.get(id));
    }
    return map;
  }

  async logAudit(entry) {
    this.auditLogs.push({ ...entry, created_at: new Date().toISOString() });
  }
}

const TEST_COOKIE_SECRET = "test-referral-hmac-secret-at-least-32-chars";

function createTestHarness() {
  const repo = new InMemoryReferralRepo();
  const analyticsEvents = [];
  const service = new ReferralService(repo, {
    cookieSecret: TEST_COOKIE_SECRET,
    commissionHoldDays: 14,
    onAnalyticsEvent: async (ev) => {
      analyticsEvents.push(ev);
    },
  });
  return { repo, service, analyticsEvents };
}

test("1 & 2. Referral normal + First Referrer Wins + UTMs preservadas separadamente", async () => {
  const { repo, service } = createTestHarness();
  const weber = await service.createPartner("admin-1", {
    code: "WEBER",
    display_name: "Weber",
    partner_type: "influencer",
    commission_model: "PERCENTAGE",
    commission_value: 20,
    attribution_window_days: 30,
  });
  await service.createPartner("admin-1", {
    code: "ANA",
    display_name: "Ana",
    partner_type: "affiliate",
    commission_model: "PERCENTAGE",
    commission_value: 15,
    attribution_window_days: 30,
  });

  // Visita 1: /r/WEBER com UTMs
  const visit1 = await service.handleReferralVisit({
    rawCode: "weber",
    utms: { source: "instagram", medium: "creator", campaign: "lancamento", content: "reel1", term: "saude" },
    landingPage: "/r/WEBER",
    nowMs: 1_700_000_000_000,
  });
  assert.equal(visit1.valid, true);
  assert.equal(visit1.activeCode, "WEBER");
  assert.ok(visit1.setCookieValue);

  const cookieAfterWeber = verifyReferralCookieValue(visit1.setCookieValue, {
    secret: TEST_COOKIE_SECRET,
    nowMs: 1_700_000_001_000,
  });
  assert.equal(cookieAfterWeber?.code, "WEBER");
  assert.equal(cookieAfterWeber?.src, "instagram");

  // Visita 2: usuário clica depois em /r/ANA dentro da janela -> WEBER continua ativo!
  const visit2 = await service.handleReferralVisit({
    rawCode: "ANA",
    existingCookiePayload: cookieAfterWeber,
    utms: { source: "youtube", medium: "video", campaign: "comparativo" },
    landingPage: "/r/ANA",
    nowMs: 1_700_000_500_000,
  });
  assert.equal(visit2.keptExistingFirstReferrer, true);
  assert.equal(visit2.activeCode, "WEBER");
  assert.equal(visit2.setCookieValue, undefined);

  // Cadastro vincula WEBER e mantém UTMs separadas
  const bound = await service.bindUserAttribution({
    userId: "user-100",
    cookiePayload: cookieAfterWeber,
    isNewSignup: true,
    nowMs: 1_700_001_000_000,
  });
  assert.equal(bound.attributed, true);
  assert.equal(bound.attribution?.partner_id, weber.id);
  assert.equal(bound.attribution?.referral_code, "WEBER");
  assert.equal(bound.attribution?.source, "instagram");
  assert.equal(bound.attribution?.medium, "creator");
  assert.equal(bound.attribution?.campaign, "lancamento");
  assert.equal(bound.attribution?.content, "reel1");
  assert.equal(bound.attribution?.term, "saude");

  // Tentativa de alterar referrer após cadastro não sobrescreve WEBER
  const anaCookie = signReferralCookieValue(
    { pid: repo.partners[1].id, code: "ANA", ft: new Date(1_700_002_000_000).toISOString(), exp: 1_702_592_000_000 },
    TEST_COOKIE_SECRET
  );
  const rebind = await service.bindUserAttribution({
    userId: "user-100",
    cookiePayload: verifyReferralCookieValue(anaCookie, { secret: TEST_COOKIE_SECRET, nowMs: 1_700_002_000_000 }),
    isNewSignup: true,
    nowMs: 1_700_002_000_000,
  });
  assert.equal(rebind.alreadyBound, true);
  assert.equal(rebind.attribution?.referral_code, "WEBER");
});

test("3 & 4. Sem referral (zero atribuição falsa) e referral inválido/pausado não quebra nem atribui", async () => {
  const { repo, service } = createTestHarness();
  await service.createPartner("admin-1", {
    code: "PAUSED1",
    display_name: "Pausado",
    partner_type: "affiliate",
    status: "PAUSED",
    commission_model: "PERCENTAGE",
    commission_value: 10,
  });

  const invalidVisit = await service.handleReferralVisit({ rawCode: "NAOEXISTE" });
  assert.equal(invalidVisit.valid, false);
  assert.equal(invalidVisit.setCookieValue, undefined);

  const pausedVisit = await service.handleReferralVisit({ rawCode: "PAUSED1" });
  assert.equal(pausedVisit.valid, false);
  assert.equal(pausedVisit.setCookieValue, undefined);

  const normalSignup = await service.bindUserAttribution({
    userId: "organic-user",
    cookiePayload: null,
    isNewSignup: true,
  });
  assert.equal(normalSignup.attributed, false);
  assert.equal(repo.attributions.length, 0);
});

test("5. Google OAuth preserva referral após callback + conta antiga logando não recebe atribuição retroativa", async () => {
  const { service } = createTestHarness();
  await service.createPartner("admin-1", {
    code: "WEBER",
    display_name: "Weber",
    partner_type: "affiliate",
    commission_model: "FIXED",
    commission_value: 10,
  });

  const now = Date.now();
  const visit = await service.handleReferralVisit({ rawCode: "WEBER", nowMs: now });
  const cookie = verifyReferralCookieValue(visit.setCookieValue, { secret: TEST_COOKIE_SECRET, nowMs: now });

  // Novo usuário criado via Google OAuth há 2 minutos
  const oauthNewUser = await service.bindUserAttribution({
    userId: "oauth-new-user",
    userCreatedAt: new Date(now - 2 * 60 * 1000).toISOString(),
    cookiePayload: cookie,
    isNewSignup: false,
    sourceFlow: "oauth_bind",
    nowMs: now,
  });
  assert.equal(oauthNewUser.attributed, true);
  assert.equal(oauthNewUser.attribution?.referral_code, "WEBER");

  // Usuário orgânico criado há 45 dias apenas fazendo login após visitar /r/WEBER
  const oldUserLogin = await service.bindUserAttribution({
    userId: "old-organic-user",
    userCreatedAt: new Date(now - 45 * 24 * 60 * 60 * 1000).toISOString(),
    cookiePayload: cookie,
    isNewSignup: false,
    sourceFlow: "oauth_bind",
    nowMs: now,
  });
  assert.equal(oldUserLogin.attributed, false);
  assert.equal(oldUserLogin.reason, "EXISTING_ACCOUNT_OUTSIDE_SIGNUP_WINDOW");
});

test("6 & 7. Self-referral bloqueado + Tampering de cookie assinado rejeitado", async () => {
  const { repo, service } = createTestHarness();
  const partner = await service.createPartner("admin-1", {
    code: "SELF1",
    user_id: "user-partner-1",
    display_name: "Self Partner",
    partner_type: "user",
    commission_model: "PERCENTAGE",
    commission_value: 20,
  });

  const visit = await service.handleReferralVisit({ rawCode: "SELF1" });
  const cookie = verifyReferralCookieValue(visit.setCookieValue, { secret: TEST_COOKIE_SECRET });

  const selfBind = await service.bindUserAttribution({
    userId: "user-partner-1",
    cookiePayload: cookie,
    isNewSignup: true,
  });
  assert.equal(selfBind.attributed, false);
  assert.equal(selfBind.reason, "SELF_REFERRAL_BLOCKED");

  // Mesmo se houvesse linha manual forçada no banco, recordConfirmedPayment também bloqueia self-referral
  repo.attributions.push({
    id: crypto.randomUUID(),
    partner_id: partner.id,
    referred_user_id: "user-partner-1",
    referral_code: "SELF1",
    first_touch_at: new Date().toISOString(),
    signup_at: new Date().toISOString(),
    trial_started_at: null,
    checkout_started_at: null,
    first_paid_at: null,
    source: null,
    medium: null,
    campaign: null,
    content: null,
    term: null,
    landing_page: "/",
    benefit_snapshot: {},
    metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  const selfPay = await service.recordConfirmedPayment({
    userId: "user-partner-1",
    paymentProvider: "stripe",
    providerPaymentId: "in_self_1",
    grossAmount: 9.9,
    currency: "USD",
  });
  assert.equal(selfPay.created, false);
  assert.equal(selfPay.reason, "SELF_REFERRAL_BLOCKED");

  // Tampering de cookie: trocar payload base64 mantém assinatura inválida -> verify retorna null
  const [payloadB64, sig] = visit.setCookieValue.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({ pid: partner.id, code: "HACKED", ft: new Date().toISOString(), exp: Date.now() + 999999 })
  ).toString("base64url");
  assert.equal(verifyReferralCookieValue(`${tamperedPayload}.${sig}`, { secret: TEST_COOKIE_SECRET }), null);
  assert.equal(verifyReferralCookieValue(`${payloadB64}.wrongsig`, { secret: TEST_COOKIE_SECRET }), null);
});

test("8, 9 & 10. Stripe & Asaas idempotência (trial zero comissão, CONFIRMED+RECEIVED = 1, refund full/parcial = REVERSED)", async () => {
  const { repo, service, analyticsEvents } = createTestHarness();
  await service.createPartner("admin-1", {
    code: "INF15",
    display_name: "Influencer 15%",
    partner_type: "influencer",
    commission_model: "PERCENTAGE",
    commission_value: 15,
  });

  const visit = await service.handleReferralVisit({ rawCode: "INF15" });
  const cookie = verifyReferralCookieValue(visit.setCookieValue, { secret: TEST_COOKIE_SECRET });

  await service.bindUserAttribution({ userId: "usr-stripe", cookiePayload: cookie, isNewSignup: true });
  await service.bindUserAttribution({ userId: "usr-asaas", cookiePayload: cookie, isNewSignup: true });

  // Trial não gera comissão
  await service.markTrialStarted({ userId: "usr-stripe", provider: "stripe", planTier: "individual", subscriptionId: "sub_s1" });
  await service.markTrialStarted({ userId: "usr-asaas", provider: "asaas", planTier: "family", subscriptionId: "sub_a1" });
  assert.equal(repo.commissions.length, 0);

  // Zero / checkout sem pagamento não gera comissão
  const zeroPay = await service.recordConfirmedPayment({
    userId: "usr-stripe",
    paymentProvider: "stripe",
    providerPaymentId: "in_zero",
    grossAmount: 0,
    currency: "USD",
  });
  assert.equal(zeroPay.created, false);
  assert.equal(repo.commissions.length, 0);

  // Stripe pagamento confirmado + replay do webhook -> 1 comissão
  const stripe1 = await service.recordConfirmedPayment({
    userId: "usr-stripe",
    paymentProvider: "stripe",
    providerPaymentId: "in_stripe_001",
    providerChargeId: "ch_stripe_001",
    subscriptionId: "sub_s1",
    planTier: "individual",
    grossAmount: 9.9,
    currency: "USD",
  });
  const stripeReplay = await service.recordConfirmedPayment({
    userId: "usr-stripe",
    paymentProvider: "stripe",
    providerPaymentId: "in_stripe_001",
    providerChargeId: "ch_stripe_001",
    subscriptionId: "sub_s1",
    planTier: "individual",
    grossAmount: 9.9,
    currency: "USD",
  });
  assert.equal(stripe1.created, true);
  assert.equal(stripe1.commission?.commission_amount, 1.49); // 15% de 9.90 = 1.485 -> 1.49
  assert.equal(stripeReplay.created, false);
  assert.equal(stripeReplay.deduplicated, true);

  // Asaas PAYMENT_CONFIRMED + PAYMENT_RECEIVED para o mesmo pay_asaas_001 -> 1 comissão
  const asaasConfirmed = await service.recordConfirmedPayment({
    userId: "usr-asaas",
    paymentProvider: "asaas",
    providerPaymentId: "pay_asaas_001",
    providerEventId: "asaas_PAYMENT_CONFIRMED_pay_asaas_001",
    subscriptionId: "sub_a1",
    planTier: "family",
    grossAmount: 59,
    currency: "BRL",
  });
  const asaasReceived = await service.recordConfirmedPayment({
    userId: "usr-asaas",
    paymentProvider: "asaas",
    providerPaymentId: "pay_asaas_001",
    providerEventId: "asaas_PAYMENT_RECEIVED_pay_asaas_001",
    subscriptionId: "sub_a1",
    planTier: "family",
    grossAmount: 59,
    currency: "BRL",
  });
  assert.equal(asaasConfirmed.created, true);
  assert.equal(asaasConfirmed.commission?.commission_amount, 8.85); // 15% de 59.00 = 8.85
  assert.equal(asaasReceived.created, false);
  assert.equal(asaasReceived.deduplicated, true);

  // Refund parcial no Stripe + Refund total no Asaas -> status REVERSED sem apagar histórico
  const partialRev = await service.reverseCommissionForPayment({
    paymentProvider: "stripe",
    providerChargeId: "ch_stripe_001",
    refundedAmount: 4.95,
    reason: "stripe_partial_refund",
    reference: "evt_ref_1",
  });
  assert.equal(partialRev.reversedCount, 1);
  const updatedStripeComm = await repo.findCommissionById(stripe1.commission.id);
  assert.equal(updatedStripeComm?.status, "REVERSED");
  assert.equal(updatedStripeComm?.refunded_amount, 4.95);
  assert.equal(updatedStripeComm?.net_commission_amount, 0.75);

  const fullRev = await service.reverseCommissionForPayment({
    paymentProvider: "asaas",
    providerPaymentId: "pay_asaas_001",
    refundedAmount: 59,
    reason: "asaas_payment_refunded",
    reference: "evt_asaas_ref_1",
  });
  assert.equal(fullRev.reversedCount, 1);
  const updatedAsaasComm = await repo.findCommissionById(asaasConfirmed.commission.id);
  assert.equal(updatedAsaasComm?.status, "REVERSED");
  assert.equal(updatedAsaasComm?.net_commission_amount, 0);
  assert.ok(updatedAsaasComm?.reversed_at);
  assert.equal(repo.commissions.length, 2); // Histórico preservado!
  assert.ok(analyticsEvents.some((e) => e.eventName === "referral_conversion"));
});

test("11 & 12. HTTP Router E2E: /r/:code cookie HttpOnly, cross-tenant/admin 403, e Professional boundary (commission NONE + receita/pacientes derivados)", async () => {
  const { repo, service } = createTestHarness();
  await service.createPartner("admin-1", {
    code: "DRCARLOS",
    user_id: "user-dr-carlos",
    display_name: "Dr. Carlos Silva",
    partner_type: "professional",
    commission_model: "NONE",
    commission_value: 0,
  });

  const app = express();
  app.use(express.json());
  const mockAuth = (req, res, next) => {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "No auth" });
    const roleToken = auth.slice(7);
    if (roleToken === "admin-token") {
      req.user = {
        id: "admin-1",
        email: "admin@vita4me.com",
        app_metadata: { role: "admin" },
        created_at: new Date().toISOString(),
      };
    } else if (roleToken === "dr-token") {
      req.user = {
        id: "user-dr-carlos",
        email: "carlos@clinic.com",
        app_metadata: {},
        created_at: new Date().toISOString(),
      };
    } else {
      req.user = {
        id: "patient-b",
        email: "paciente@test.com",
        app_metadata: {},
        created_at: new Date().toISOString(),
      };
    }
    next();
  };

  app.use(
    createReferralRouter({
      referralService: service,
      supabaseAdmin: null,
      requireAuth: mockAuth,
      generalLimiter: rateLimit({ windowMs: 60_000, max: 500 }),
      isProd: false,
      cookieSecret: TEST_COOKIE_SECRET,
    })
  );

  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /r/DRCARLOS?utm_source=clinica retorna 302 com cookie HttpOnly assinado + UTMs preservadas
    const rRes = await fetch(`${baseUrl}/r/DRCARLOS?utm_source=clinica&utm_campaign=recepcao`, {
      redirect: "manual",
    });
    assert.equal(rRes.status, 302);
    assert.equal(rRes.headers.get("location"), "/?utm_source=clinica&utm_campaign=recepcao");
    const setCookie = rRes.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes(`${REFERRAL_COOKIE_NAME}=`));
    assert.ok(setCookie.toLowerCase().includes("httponly"));
    assert.ok(setCookie.toLowerCase().includes("samesite=lax"));
    const rawCookiePair = setCookie.split(";")[0];

    // 2. Callback OAuth / bind envia cookie assinado -> paciente atribuído ao profissional
    const bindRes = await fetch(`${baseUrl}/api/referrals/bind`, {
      method: "POST",
      headers: {
        Authorization: "Bearer patient-token",
        Cookie: rawCookiePair,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ partner_id: "tampered-id", referralCode: "TAMPERED" }),
    });
    const bindJson = await bindRes.json();
    assert.equal(bindRes.status, 200);
    assert.equal(bindJson.attributed, true);
    assert.equal(bindJson.referralCode, "DRCARLOS");

    // 3. Paciente paga R$ 29 -> receita atribuída sem comissão financeira (commission_model=NONE)
    repo.profiles.set("patient-b", {
      id: "patient-b",
      subscription_status: "active",
      plan_tier: "individual",
      trial_started_at: null,
      created_at: new Date().toISOString(),
    });
    await service.recordConfirmedPayment({
      userId: "patient-b",
      paymentProvider: "asaas",
      providerPaymentId: "pay_dr_01",
      planTier: "individual",
      grossAmount: 29,
      currency: "BRL",
    });

    // 4. Profissional/usuário comum tentando acessar painel admin ou alterar comissões -> 403 FORBIDDEN!
    const nonAdminRes = await fetch(`${baseUrl}/api/admin/referrals/partners`, {
      headers: { Authorization: "Bearer dr-token" },
    });
    assert.equal(nonAdminRes.status, 403);

    const patientAdminRes = await fetch(`${baseUrl}/api/admin/referrals/commissions`, {
      headers: { Authorization: "Bearer patient-token" },
    });
    assert.equal(patientAdminRes.status, 403);

    // 5. Admin autorizado consulta métricas de Vita4Me Professional (active_patients_by_partner & paid_patients_by_partner)
    const adminRes = await fetch(`${baseUrl}/api/admin/referrals/partners`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    assert.equal(adminRes.status, 200);
    const adminJson = await adminRes.json();
    const drMetrics = adminJson.partners.find((p) => p.partner.code === "DRCARLOS");
    assert.equal(drMetrics.visits_count, 1);
    assert.equal(drMetrics.registered_count, 1);
    assert.equal(drMetrics.active_patients_by_partner, 1);
    assert.equal(drMetrics.paid_patients_by_partner, 1);
    assert.equal(drMetrics.revenue_attributed_brl, 29);
    assert.equal(drMetrics.commission_pending, 0);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("13. Analytics de Referral: privacy-safe, zero PII/dados clínicos e destino correto", () => {
  assert.equal(EVENT_DESTINATION_MAP.referral_visit, "ANALYTICS_ALLOWED");
  assert.equal(EVENT_DESTINATION_MAP.referral_signup, "MARKETING_ALLOWED");
  assert.equal(EVENT_DESTINATION_MAP.referral_trial_started, "MARKETING_ALLOWED");
  assert.equal(EVENT_DESTINATION_MAP.referral_checkout_started, "MARKETING_ALLOWED");
  assert.equal(EVENT_DESTINATION_MAP.referral_conversion, "MARKETING_ALLOWED");

  const sanitized = sanitizeTrackingPayload(
    "referral_conversion",
    {
      referral_code: "WEBER",
      partner_type: "influencer",
      attribution_model: "first_referrer_wins",
      value: 29,
      currency: "BRL",
      // Campos proibidos que nunca devem vazar:
      email: "paciente@email.com",
      user_id: "123e4567-e89b-12d3-a456-426614174000",
      cpf: "123.456.789-00",
      diagnosis: "Diabetes",
      medication: "Metformina",
      exam_name: "Hemograma",
    },
    { externalDestination: true }
  );

  assert.equal(sanitized.referral_code, "WEBER");
  assert.equal(sanitized.partner_type, "influencer");
  assert.equal(sanitized.value, 29);
  assert.equal("email" in sanitized, false);
  assert.equal("user_id" in sanitized, false);
  assert.equal("cpf" in sanitized, false);
  assert.equal("diagnosis" in sanitized, false);
  assert.equal("medication" in sanitized, false);
  assert.equal("exam_name" in sanitized, false);
});

test("14. Migration SQL e isolamento clínico/financeiro: RLS estrito, idempotência DB e is_admin protegido", () => {
  const migrationPath = path.join(
    process.cwd(),
    "supabase/migrations/20261116_referral_affiliate_engine.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  for (const tbl of [
    "referral_partners",
    "referral_visits",
    "referral_attributions",
    "referral_commissions",
    "referral_payouts",
  ]) {
    assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS on ${tbl}`);
    assert.ok(
      sql.includes(`REVOKE ALL ON public.${tbl} FROM public, anon, authenticated`),
      `Missing REVOKE on ${tbl}`
    );
  }

  assert.ok(sql.includes("UNIQUE (payment_provider, provider_payment_id)"));
  assert.ok(sql.includes("referred_user_id UUID NOT NULL UNIQUE"));
  assert.ok(sql.includes("NEW.is_admin IS DISTINCT FROM OLD.is_admin"));
  assert.ok(sql.includes("active_patients_by_partner"));
  assert.ok(sql.includes("paid_patients_by_partner"));
  // Referral nunca cria policies em tabelas clínicas (lab_exams, health_records, medications)
  assert.equal(sql.includes("lab_exams"), false);
  assert.equal(sql.includes("medical-documents"), false);
});

test("15. Modelos de comissão (FIXED, PERCENTAGE, RECURRING_PERCENTAGE), Payouts manuais e proteção contra reativação de REVERSED", async () => {
  const { repo, service } = createTestHarness();
  const recurringPartner = await service.createPartner("admin-1", {
    code: "REC10",
    display_name: "Recorrente 10%",
    partner_type: "affiliate",
    commission_model: "RECURRING_PERCENTAGE",
    commission_value: 10,
  });

  const visit = await service.handleReferralVisit({ rawCode: "REC10" });
  const cookie = verifyReferralCookieValue(visit.setCookieValue, { secret: TEST_COOKIE_SECRET });
  await service.bindUserAttribution({ userId: "usr-rec", cookiePayload: cookie, isNewSignup: true });

  // 1º e 2º pagamentos geram comissão recorrente de 10%
  const p1 = await service.recordConfirmedPayment({
    userId: "usr-rec",
    paymentProvider: "asaas",
    providerPaymentId: "pay_rec_1",
    grossAmount: 59,
    currency: "BRL",
  });
  const p2 = await service.recordConfirmedPayment({
    userId: "usr-rec",
    paymentProvider: "asaas",
    providerPaymentId: "pay_rec_2",
    grossAmount: 59,
    currency: "BRL",
  });
  assert.equal(p1.commission?.commission_amount, 5.9);
  assert.equal(p2.commission?.commission_amount, 5.9);

  // Transições de comissão: PENDING -> APPROVED -> AVAILABLE -> PAID
  await service.updateCommissionStatus("admin-1", p1.commission.id, "APPROVED");
  await service.updateCommissionStatus("admin-1", p1.commission.id, "AVAILABLE");
  const paidComm = await service.updateCommissionStatus("admin-1", p1.commission.id, "PAID");
  assert.equal(paidComm?.status, "PAID");

  // Reversão em p2 + tentativa bloqueada de reativação
  await service.reverseCommissionForPayment({
    paymentProvider: "asaas",
    providerPaymentId: "pay_rec_2",
    refundedAmount: 59,
    reason: "asaas_payment_refunded",
  });
  await assert.rejects(
    () => service.updateCommissionStatus("admin-1", p2.commission.id, "APPROVED"),
    /não pode ser reativada/
  );

  // Payout manual
  const payout = await service.createManualPayout("admin-1", {
    partner_id: recurringPartner.id,
    amount: 5.9,
    currency: "BRL",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    notes: "Fechamento novembro",
  });
  assert.equal(payout.status, "PENDING");
  const paidPayout = await service.markPayoutPaid("admin-1", payout.id, "MANUAL-REF-001");
  assert.equal(paidPayout?.status, "PAID");
  assert.equal(paidPayout?.payment_reference, "MANUAL-REF-001");
  assert.ok(repo.auditLogs.some((l) => l.eventType === "PAYOUT_CREATED"));
  assert.ok(repo.auditLogs.some((l) => l.eventType === "PAYOUT_PAID"));
});

test("16. Geração automática de código, normalização, colisão, códigos inválidos/reservados, URL oficial e QR offline", async () => {
  const { repo, service } = createTestHarness();

  // 1. Geração automática baseada no display_name + sufixo aleatório curto
  const exampleCode = generateReferralCodeCandidate("João Fitness", () => "7K2");
  assert.equal(exampleCode, "JOAOFIT7K2");

  // Criação sem informar código gera código válido e único automaticamente
  const autoPartner = await service.createPartner("admin-1", {
    display_name: "João Fitness",
    partner_type: "influencer",
    commission_model: "PERCENTAGE",
    commission_value: 15,
  });
  assert.match(autoPartner.code, /^JOAOFIT[A-Z0-9]{3}$/);
  assert.equal(buildOfficialReferralUrl(autoPartner.code), `https://vita4me.com/r/${autoPartner.code}`);

  // 2. Normalização para uppercase e caracteres seguros [A-Z0-9_-]
  const normalized = await service.createPartner("admin-1", {
    code: "  joao_fit-1  ",
    display_name: "João Custom",
    partner_type: "affiliate",
  });
  assert.equal(normalized.code, "JOAO_FIT-1");
  assert.equal(buildOfficialReferralUrl(normalized.code), "https://vita4me.com/r/JOAO_FIT-1");

  // 3. Colisão de código na criação e fallback automático no suggestUniquePartnerCode
  await assert.rejects(
    () =>
      service.createPartner("admin-1", {
        code: "joao_fit-1",
        display_name: "Duplicado",
        partner_type: "affiliate",
      }),
    /já está em uso/
  );
  let calls = 0;
  const nonColliding = await service.suggestUniquePartnerCode("João Custom", () => {
    calls++;
    return calls === 1 ? "FIRST" : "Z9X";
  });
  assert.ok(nonColliding.code !== normalized.code);
  assert.equal(nonColliding.referralUrl, `https://vita4me.com/r/${nonColliding.code}`);

  // Preenche colisão exata com código gerado para provar retry automático quando primeiro candidato já existe
  await service.createPartner("admin-1", {
    code: "JOAOFIT7K2",
    display_name: "Colisor 1",
    partner_type: "affiliate",
  });
  const retryResult = await service.suggestUniquePartnerCode("João Fitness", () => "7K2");
  assert.notEqual(retryResult.code, "JOAOFIT7K2");
  assert.match(retryResult.code, /^JOAOFIT[A-Z0-9]{3}$/);

  // 4. Códigos inválidos rejeitados
  for (const bad of ["", "A", "JOAO FIT", "JOÃO", "../ADMIN", "<script>", "CODE!@#"]) {
    const check = validateCustomReferralCode(bad);
    assert.equal(check.valid, false, `Expected invalid code: ${bad}`);
    assert.equal(check.reason, "INVALID_FORMAT");
    await assert.rejects(
      () =>
        service.createPartner("admin-1", {
          code: bad || "!",
          display_name: "Invalido",
          partner_type: "affiliate",
        }),
      /Código inválido/
    );
  }

  // 5. Códigos reservados / enganosos rejeitados
  for (const reserved of [
    "ADMIN",
    "VITA4ME",
    "VITA4ME_OFICIAL",
    "OFICIAL",
    "SUPORTE",
    "LOGIN",
    "CADASTRO",
    "CHECKOUT",
    "API",
    "WEBHOOK",
    "EXAMES",
  ]) {
    const check = validateCustomReferralCode(reserved);
    assert.equal(check.valid, false, `Expected reserved rejection: ${reserved}`);
    assert.equal(check.reason, "RESERVED_CODE");
    await assert.rejects(
      () =>
        service.createPartner("admin-1", {
          code: reserved,
          display_name: "Reservado",
          partner_type: "affiliate",
        }),
      /reservado/
    );
  }

  // 6. Alteração de código exclusiva de ADMIN com auditoria e alias preservado + 403 para não-admin
  const app = express();
  app.use(express.json());
  const mockAuth = (req, res, next) => {
    const token = (req.headers.authorization || "").slice(7);
    if (token === "admin-token") {
      req.user = { id: "admin-1", app_metadata: { role: "admin" } };
    } else {
      req.user = { id: "regular-user", app_metadata: {} };
    }
    next();
  };
  app.use(
    createReferralRouter({
      referralService: service,
      supabaseAdmin: null,
      requireAuth: mockAuth,
      generalLimiter: rateLimit({ windowMs: 60_000, max: 500 }),
      isProd: false,
      cookieSecret: TEST_COOKIE_SECRET,
    })
  );

  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    // Usuário comum NÃO pode alterar código nem usar suggest/check-code admin
    const forbidRename = await fetch(`${baseUrl}/api/admin/referrals/partners/${autoPartner.id}`, {
      method: "PATCH",
      headers: { Authorization: "Bearer user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "JOAOFIT" }),
    });
    assert.equal(forbidRename.status, 403);

    const forbidSuggest = await fetch(`${baseUrl}/api/admin/referrals/partners/suggest-code?name=Teste`, {
      headers: { Authorization: "Bearer user-token" },
    });
    assert.equal(forbidSuggest.status, 403);

    // Admin altera código para JOAOFIT e link antigo continua funcionando via alias
    const oldCode = autoPartner.code;
    const renameRes = await fetch(`${baseUrl}/api/admin/referrals/partners/${autoPartner.id}`, {
      method: "PATCH",
      headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "joaofit" }),
    });
    assert.equal(renameRes.status, 200);
    const renameJson = await renameRes.json();
    assert.equal(renameJson.partner.code, "JOAOFIT");
    assert.equal(renameJson.referralUrl, "https://vita4me.com/r/JOAOFIT");
    assert.ok(renameJson.partner.previous_codes.includes(oldCode));
    assert.ok(repo.auditLogs.some((l) => l.eventType === "PARTNER_CODE_UPDATED"));

    // Acesso ao código antigo redireciona e atribui o código canônico atual JOAOFIT
    const aliasVisitRes = await fetch(`${baseUrl}/r/${oldCode}`, { redirect: "manual" });
    assert.equal(aliasVisitRes.status, 302);
    const cookiePair = (aliasVisitRes.headers.get("set-cookie") || "").split(";")[0];
    const parsedCookie = verifyReferralCookieValue(cookiePair.split("=").slice(1).join("="), {
      secret: TEST_COOKIE_SECRET,
    });
    assert.equal(parsedCookie?.code, "JOAOFIT");
  } finally {
    await new Promise((r) => server.close(r));
  }

  // 7. QR Code offline aponta exatamente para https://vita4me.com/r/JOAOFIT (sem serviço externo)
  const qr = generateReferralQrForCode("joaofit");
  assert.equal(qr.url, "https://vita4me.com/r/JOAOFIT");
  assert.ok(qr.size >= 21);
  assert.ok(qr.svgMarkup.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.equal(qr.svgMarkup.includes("<image"), false);
  assert.equal(qr.svgMarkup.includes("<script"), false);
  assert.equal(qr.svgMarkup.includes("qrserver"), false);
  assert.equal(qr.svgMarkup.includes("chart.googleapis"), false);

  const expectedQr = qrcode(0, "M");
  expectedQr.addData("https://vita4me.com/r/JOAOFIT", "Byte");
  expectedQr.make();
  assert.equal(qr.size, expectedQr.getModuleCount());
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      assert.equal(qr.modules[r][c], expectedQr.isDark(r, c));
    }
  }
});

test("17. Área administrativa mínima /admin/partners: proteção real server-side, sem PII/clínico e edição de comissões", async () => {
  const { repo, service } = createTestHarness();
  const partner = await service.createPartner("admin-1", {
    code: "CLINIC1",
    display_name: "Clínica Centro",
    partner_type: "clinic",
    commission_model: "NONE",
    commission_value: 0,
  });

  // Edição permitida pelo admin (alterar comissão/janela) + auditoria
  const updated = await service.updatePartner("admin-1", partner.id, {
    display_name: "Clínica Centro Sul",
    commission_model: "FIXED",
    commission_value: 20,
    attribution_window_days: 45,
  });
  assert.equal(updated?.display_name, "Clínica Centro Sul");
  assert.equal(updated?.commission_model, "FIXED");
  assert.equal(updated?.commission_value, 20);
  assert.equal(updated?.attribution_window_days, 45);
  assert.ok(repo.auditLogs.some((l) => l.eventType === "PARTNER_UPDATED"));

  // Verifica que /admin/partners é tratada como rota sensível no tracking (Clarity bloqueada) e robots.txt bloqueia /admin/
  assert.equal(isSensitiveAuthenticatedPath("/admin/partners"), true);
  const robots = fs.readFileSync(path.join(process.cwd(), "public/robots.txt"), "utf8");
  assert.ok(robots.includes("Disallow: /admin/"));

  // Verifica que App.tsx protege /admin/* via AdminProtectedRoute e aponta para /admin/partners
  const appSource = fs.readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
  assert.ok(appSource.includes('path="/admin"'));
  assert.ok(appSource.includes('path="partners"'));
  assert.ok(appSource.includes("<AdminProtectedRoute />"));
  assert.equal(appSource.includes('path="admin"'), false);

  // AdminProtectedRoute valida estritamente no backend (/api/admin/referrals/me) sem localStorage ou email hardcoded
  const guardSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/AdminProtectedRoute.tsx"),
    "utf8"
  );
  assert.ok(guardSource.includes("/api/admin/referrals/me"));
  assert.equal(guardSource.includes("localStorage."), false);
  assert.equal(guardSource.includes("sessionStorage."), false);
  assert.equal(guardSource.includes("service_role"), false);
});

test("18. Hardening REFERRAL_COOKIE_SECRET: zero fallback para SUPABASE_SERVICE_ROLE_KEY e fail-closed em produção", async () => {
  const prevSecret = process.env.REFERRAL_COOKIE_SECRET;
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevNodeEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    delete process.env.REFERRAL_COOKIE_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJfake-service-role-key-that-must-never-be-used-for-referral-signing";

    const samplePayload = {
      pid: "partner-1",
      code: "TESTSEC",
      ft: new Date().toISOString(),
      exp: Date.now() + 86_400_000,
    };

    assert.throws(() => signReferralCookieValue(samplePayload), /REFERRAL_COOKIE_SECRET/);

    // Legado derivado de SUPABASE_SERVICE_ROLE_KEY não pode ser aceito
    const legacyDerivedSecret = crypto
      .createHash("sha256")
      .update(`vita4me-referral-cookie:${process.env.SUPABASE_SERVICE_ROLE_KEY}`)
      .digest("hex");
    const legacySigned = signReferralCookieValue(samplePayload, legacyDerivedSecret);
    assert.equal(verifyReferralCookieValue(legacySigned), null);

    // Em rota Express em produção sem REFERRAL_COOKIE_SECRET, /r/:code redireciona sem emitir cookie
    const repo = new InMemoryReferralRepo();
    const svcNoSecret = new ReferralService(repo);
    await svcNoSecret.createPartner("admin-1", {
      code: "PRODFAIL",
      display_name: "Prod Fail Closed",
      partner_type: "affiliate",
    });

    const appNoSecret = express();
    appNoSecret.use(express.json());
    appNoSecret.use(
      createReferralRouter({
        referralService: svcNoSecret,
        supabaseAdmin: null,
        requireAuth: (_req, _res, next) => next(),
        generalLimiter: rateLimit({ windowMs: 60_000, max: 500 }),
        isProd: true,
      })
    );
    const srv1 = appNoSecret.listen(0);
    await new Promise((r) => srv1.once("listening", r));
    try {
      const p1 = srv1.address().port;
      const resNoCookie = await fetch(`http://127.0.0.1:${p1}/r/PRODFAIL`, { redirect: "manual" });
      assert.equal(resNoCookie.status, 302);
      assert.equal(resNoCookie.headers.get("set-cookie"), null);
    } finally {
      await new Promise((r) => srv1.close(r));
    }

    // Com REFERRAL_COOKIE_SECRET exclusivo de 64 bytes em produção: assina, aceita válido e rejeita adulterado
    const strongSecret = crypto.randomBytes(64).toString("base64url");
    process.env.REFERRAL_COOKIE_SECRET = strongSecret;

    const appWithSecret = express();
    appWithSecret.use(express.json());
    appWithSecret.use(
      createReferralRouter({
        referralService: svcNoSecret,
        supabaseAdmin: null,
        requireAuth: (req, _res, next) => {
          req.user = { id: "new-user-1", email: "user@test.com", created_at: new Date().toISOString() };
          next();
        },
        generalLimiter: rateLimit({ windowMs: 60_000, max: 500 }),
        isProd: true,
      })
    );
    const srv2 = appWithSecret.listen(0);
    await new Promise((r) => srv2.once("listening", r));
    try {
      const p2 = srv2.address().port;
      const rRes = await fetch(`http://127.0.0.1:${p2}/r/PRODFAIL`, { redirect: "manual" });
      assert.equal(rRes.status, 302);
      const setCookie = rRes.headers.get("set-cookie") || "";
      assert.ok(setCookie.includes(`${REFERRAL_COOKIE_NAME}=`));
      assert.equal(setCookie.includes(strongSecret), false);

      const cookiePair = setCookie.split(";")[0];
      const cookieVal = decodeURIComponent(cookiePair.split("=").slice(1).join("="));
      const verified = verifyReferralCookieValue(cookieVal);
      assert.equal(verified?.code, "PRODFAIL");

      // Adulterado + assinado com legacyDerivedSecret são rejeitados
      const [enc, sig] = cookieVal.split(".");
      const tampered = `${Buffer.from(JSON.stringify({ ...samplePayload, code: "FORGED" })).toString("base64url")}.${sig}`;
      assert.equal(verifyReferralCookieValue(tampered), null);
      assert.equal(verifyReferralCookieValue(`${enc}.invalidsig`), null);
      assert.equal(verifyReferralCookieValue(legacySigned), null);

      // Bind com cookie adulterado não cria atribuição
      const forgedBindRes = await fetch(`http://127.0.0.1:${p2}/api/referrals/bind`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: `${REFERRAL_COOKIE_NAME}=${tampered}` },
        body: JSON.stringify({}),
      });
      const forgedBindJson = await forgedBindRes.json();
      assert.equal(forgedBindJson.attributed, false);
    } finally {
      await new Promise((r) => srv2.close(r));
    }
  } finally {
    if (prevSecret === undefined) delete process.env.REFERRAL_COOKIE_SECRET;
    else process.env.REFERRAL_COOKIE_SECRET = prevSecret;
    if (prevServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});



