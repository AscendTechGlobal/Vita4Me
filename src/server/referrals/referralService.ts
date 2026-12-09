import crypto from "crypto";
import type { ReferralRepo } from "./referralRepo.js";
import {
  buildOfficialReferralUrl,
  calculateCommissionAmount,
  calculateRefundCommissionAdjustment,
  COMMISSION_MODELS,
  DEFAULT_COMMISSION_HOLD_DAYS,
  deriveReferralLifecycleStage,
  generateReferralCodeCandidate,
  getConfiguredDefaultWindowDays,
  maskIdentifierForAdmin,
  NEW_USER_OAUTH_ATTRIBUTION_GRACE_MS,
  normalizeReferralCode,
  PARTNER_STATUSES,
  PARTNER_TYPES,
  roundCurrency,
  sanitizeLandingPath,
  sanitizeUtmField,
  signReferralCookieValue,
  validateCustomReferralCode,
  type CommissionModel,
  type CommissionStatus,
  type PartnerFunnelMetrics,
  type PartnerStatus,
  type PartnerType,
  type ReferralAttribution,
  type ReferralCommission,
  type ReferralLifecycleStage,
  type ReferralPartner,
  type ReferralPayout,
  type SignedReferralCookiePayload,
  type UtmContextInput,
} from "./types.js";

export type AnalyticsHook = (params: {
  userId: string;
  eventName: "referral_trial_started" | "referral_conversion";
  properties: Record<string, unknown>;
  eventId: string;
  source: "stripe_webhook" | "asaas_webhook" | "server";
}) => Promise<void>;

export interface ReferralServiceOptions {
  cookieSecret?: string;
  commissionHoldDays?: number;
  onAnalyticsEvent?: AnalyticsHook;
}

export class ReferralService {
  private readonly cookieSecret?: string;
  private readonly commissionHoldDays: number;
  private readonly onAnalyticsEvent?: AnalyticsHook;

  constructor(
    private readonly repo: ReferralRepo,
    options?: ReferralServiceOptions
  ) {
    this.cookieSecret = options?.cookieSecret;
    this.commissionHoldDays =
      options?.commissionHoldDays ?? DEFAULT_COMMISSION_HOLD_DAYS;
    this.onAnalyticsEvent = options?.onAnalyticsEvent;
  }

  public async handleReferralVisit(params: {
    rawCode: unknown;
    existingCookiePayload?: SignedReferralCookiePayload | null;
    utms?: UtmContextInput;
    landingPage?: unknown;
    nowMs?: number;
  }): Promise<{
    valid: boolean;
    activeCode: string | null;
    partnerType: PartnerType | null;
    keptExistingFirstReferrer: boolean;
    setCookieValue?: string;
    maxAgeSeconds?: number;
  }> {
    const code = normalizeReferralCode(params.rawCode);
    const nowMs = params.nowMs ?? Date.now();
    const landingPage = sanitizeLandingPath(params.landingPage);
    const src = sanitizeUtmField(params.utms?.source);
    const med = sanitizeUtmField(params.utms?.medium);
    const cmp = sanitizeUtmField(params.utms?.campaign);
    const cnt = sanitizeUtmField(params.utms?.content);
    const trm = sanitizeUtmField(params.utms?.term);

    if (!code) {
      if (params.existingCookiePayload && params.existingCookiePayload.exp > nowMs) {
        return {
          valid: false,
          activeCode: params.existingCookiePayload.code,
          partnerType: null,
          keptExistingFirstReferrer: true,
        };
      }
      return { valid: false, activeCode: null, partnerType: null, keptExistingFirstReferrer: false };
    }

    const partner = await this.repo.findPartnerByCode(code);
    if (!partner || partner.status !== "ACTIVE") {
      if (params.existingCookiePayload && params.existingCookiePayload.exp > nowMs) {
        return {
          valid: false,
          activeCode: params.existingCookiePayload.code,
          partnerType: null,
          keptExistingFirstReferrer: true,
        };
      }
      return { valid: false, activeCode: null, partnerType: null, keptExistingFirstReferrer: false };
    }

    const visitToken = crypto.randomBytes(12).toString("hex");
    await this.repo.recordVisit({
      partner_id: partner.id,
      referral_code: partner.code,
      visit_token: visitToken,
      source: src,
      medium: med,
      campaign: cmp,
      content: cnt,
      term: trm,
      landing_page: landingPage,
    });

    // FIRST REFERRER WINS: nunca sobrescrever um cookie de indicação ainda válido dentro da janela
    const existing = params.existingCookiePayload;
    if (existing && existing.exp > nowMs) {
      const existingPartner = await this.repo.findPartnerById(existing.pid);
      if (existingPartner && existingPartner.status !== "DISABLED") {
        return {
          valid: true,
          activeCode: existingPartner.code,
          partnerType: existingPartner.partner_type,
          keptExistingFirstReferrer: true,
        };
      }
    }

    const windowDays =
      partner.attribution_window_days || getConfiguredDefaultWindowDays();
    const maxAgeSeconds = windowDays * 24 * 60 * 60;
    const payload: SignedReferralCookiePayload = {
      pid: partner.id,
      code: partner.code,
      ft: new Date(nowMs).toISOString(),
      exp: nowMs + maxAgeSeconds * 1000,
      src: src ?? undefined,
      med: med ?? undefined,
      cmp: cmp ?? undefined,
      cnt: cnt ?? undefined,
      trm: trm ?? undefined,
      lp: landingPage,
      vt: visitToken,
    };

    const setCookieValue = signReferralCookieValue(payload, this.cookieSecret);

    return {
      valid: true,
      activeCode: partner.code,
      partnerType: partner.partner_type,
      keptExistingFirstReferrer: false,
      setCookieValue,
      maxAgeSeconds,
    };
  }

  public async bindUserAttribution(params: {
    userId: string;
    userCreatedAt?: string | null;
    cookiePayload?: SignedReferralCookiePayload | null;
    utms?: UtmContextInput;
    isNewSignup?: boolean;
    sourceFlow?: "email_register" | "oauth_bind";
    nowMs?: number;
  }): Promise<{
    attributed: boolean;
    alreadyBound?: boolean;
    reason?: string;
    attribution?: ReferralAttribution;
  }> {
    const { userId, cookiePayload } = params;
    const nowMs = params.nowMs ?? Date.now();
    if (!userId) return { attributed: false, reason: "MISSING_USER_ID" };

    // First Referrer Wins permanente pós-cadastro: nunca alterar ou sobrescrever atribuição existente
    const existing = await this.repo.findAttributionByUserId(userId);
    if (existing) {
      if (!existing.signup_at) {
        const nowIso = new Date(nowMs).toISOString();
        await this.repo.updateAttributionMilestones(userId, { signup_at: nowIso });
        existing.signup_at = nowIso;
      }
      return { attributed: true, alreadyBound: true, attribution: existing };
    }

    if (!cookiePayload) {
      return { attributed: false, reason: "NO_REFERRAL_COOKIE" };
    }

    // Contas pré-existentes fazendo login após clicar num link não recebem atribuição retroativa
    if (!params.isNewSignup && params.userCreatedAt) {
      const createdMs = Date.parse(params.userCreatedAt);
      if (Number.isFinite(createdMs) && nowMs - createdMs > NEW_USER_OAUTH_ATTRIBUTION_GRACE_MS) {
        return { attributed: false, reason: "EXISTING_ACCOUNT_OUTSIDE_SIGNUP_WINDOW" };
      }
    }

    const partner =
      (await this.repo.findPartnerById(cookiePayload.pid)) ||
      (await this.repo.findPartnerByCode(cookiePayload.code));

    if (!partner || partner.status !== "ACTIVE") {
      return { attributed: false, reason: "PARTNER_INACTIVE" };
    }

    // Bloqueio explícito de self-referral
    if (partner.user_id && partner.user_id === userId) {
      return { attributed: false, reason: "SELF_REFERRAL_BLOCKED" };
    }

    const firstTouchMs = Date.parse(cookiePayload.ft);
    const maxWindowMs =
      (partner.attribution_window_days || getConfiguredDefaultWindowDays()) *
      24 *
      60 *
      60 *
      1000;
    if (!Number.isFinite(firstTouchMs) || nowMs - firstTouchMs > maxWindowMs || nowMs > cookiePayload.exp) {
      return { attributed: false, reason: "ATTRIBUTION_WINDOW_EXPIRED" };
    }

    const signupAt = new Date(nowMs).toISOString();
    const { attribution, created } = await this.repo.createAttributionOnce({
      partner_id: partner.id,
      referred_user_id: userId,
      referral_code: partner.code,
      first_touch_at: new Date(firstTouchMs).toISOString(),
      signup_at: signupAt,
      source: sanitizeUtmField(params.utms?.source) || cookiePayload.src || null,
      medium: sanitizeUtmField(params.utms?.medium) || cookiePayload.med || null,
      campaign: sanitizeUtmField(params.utms?.campaign) || cookiePayload.cmp || null,
      content: sanitizeUtmField(params.utms?.content) || cookiePayload.cnt || null,
      term: sanitizeUtmField(params.utms?.term) || cookiePayload.trm || null,
      landing_page: cookiePayload.lp || sanitizeLandingPath(params.utms?.landing_page),
      metadata: {
        attribution_model: "first_referrer_wins",
        window_days: partner.attribution_window_days,
        source_flow: params.sourceFlow || "email_register",
      },
    });

    if (created) {
      await this.repo.logAudit({
        userId,
        eventType: "REFERRAL_ATTRIBUTED",
        resourceType: "referral_attribution",
        resourceId: attribution.id,
        metadata: {
          partner_id: partner.id,
          referral_code: partner.code,
          partner_type: partner.partner_type,
        },
      });
      await this.repo.logAudit({
        userId,
        eventType: "REFERRAL_REGISTERED",
        resourceType: "referral_attribution",
        resourceId: attribution.id,
        metadata: {
          partner_id: partner.id,
          referral_code: partner.code,
          source_flow: params.sourceFlow || "email_register",
        },
      });
    }

    return { attributed: true, alreadyBound: !created, attribution };
  }

  public async markTrialStarted(params: {
    userId: string;
    provider: "stripe" | "asaas";
    planTier?: "individual" | "family";
    subscriptionId?: string | null;
    nowMs?: number;
  }): Promise<{ updated: boolean }> {
    if (!params.userId) return { updated: false };
    const attribution = await this.repo.findAttributionByUserId(params.userId);
    if (!attribution) return { updated: false };

    const partner = await this.repo.findPartnerById(attribution.partner_id);
    if (!partner) return { updated: false };

    const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
    if (!attribution.trial_started_at) {
      await this.repo.updateAttributionMilestones(params.userId, {
        trial_started_at: nowIso,
      });

      await this.repo.logAudit({
        userId: params.userId,
        eventType: "REFERRAL_TRIAL_STARTED",
        resourceType: "referral_attribution",
        resourceId: attribution.id,
        metadata: {
          partner_id: partner.id,
          referral_code: partner.code,
          provider: params.provider,
          plan_tier: params.planTier || "individual",
        },
      });

      if (this.onAnalyticsEvent) {
        const eventId = `ref_trial:${params.provider}:${params.subscriptionId || params.userId}`;
        await this.onAnalyticsEvent({
          userId: params.userId,
          eventName: "referral_trial_started",
          properties: {
            referral_code: partner.code,
            partner_type: partner.partner_type,
            attribution_model: "first_referrer_wins",
            plan_tier: params.planTier || "individual",
            provider: params.provider,
          },
          eventId,
          source: params.provider === "stripe" ? "stripe_webhook" : "asaas_webhook",
        });
      }
      return { updated: true };
    }
    return { updated: false };
  }

  public async markCheckoutStarted(userId: string, nowMs?: number): Promise<{
    hasReferral: boolean;
    referralCode?: string;
    partnerType?: PartnerType;
  }> {
    if (!userId) return { hasReferral: false };
    const attribution = await this.repo.findAttributionByUserId(userId);
    if (!attribution) return { hasReferral: false };

    const partner = await this.repo.findPartnerById(attribution.partner_id);
    if (!attribution.checkout_started_at) {
      await this.repo.updateAttributionMilestones(userId, {
        checkout_started_at: new Date(nowMs ?? Date.now()).toISOString(),
      });
    }
    return {
      hasReferral: true,
      referralCode: attribution.referral_code,
      partnerType: partner?.partner_type,
    };
  }

  public async recordConfirmedPayment(params: {
    userId: string;
    paymentProvider: "stripe" | "asaas";
    providerPaymentId: string;
    providerEventId?: string | null;
    providerChargeId?: string | null;
    subscriptionId?: string | null;
    planTier?: "individual" | "family" | null;
    grossAmount: number;
    currency: "BRL" | "USD";
    nowMs?: number;
  }): Promise<{
    created: boolean;
    deduplicated?: boolean;
    reason?: string;
    commission?: ReferralCommission;
  }> {
    const nowMs = params.nowMs ?? Date.now();
    const gross = roundCurrency(params.grossAmount);
    if (!params.userId || !params.providerPaymentId || !Number.isFinite(gross) || gross <= 0) {
      return { created: false, reason: "INVALID_OR_ZERO_AMOUNT" };
    }

    // 1. Checagem rápida de idempotência antes de calcular
    const existing = await this.repo.findCommissionByProviderPayment(
      params.paymentProvider,
      params.providerPaymentId
    );
    if (existing) {
      return { created: false, deduplicated: true, commission: existing };
    }

    // 2. Localizar atribuição do usuário pagante
    const attribution = await this.repo.findAttributionByUserId(params.userId);
    if (!attribution) {
      return { created: false, reason: "NO_REFERRAL_ATTRIBUTION" };
    }

    const partner = await this.repo.findPartnerById(attribution.partner_id);
    if (!partner || partner.status === "DISABLED") {
      return { created: false, reason: "PARTNER_DISABLED" };
    }

    // 3. Guard de self-referral antes de gerar comissão financeira
    if (partner.user_id && partner.user_id === params.userId) {
      return { created: false, reason: "SELF_REFERRAL_BLOCKED" };
    }

    const previousCount = await this.repo.countNonCancelledCommissionsForUser(params.userId);
    const isFirstPaidPaymentForUser = previousCount === 0;

    const commissionAmount = calculateCommissionAmount({
      commissionModel: partner.commission_model,
      commissionValue: partner.commission_value,
      grossAmount: gross,
      isFirstPaidPaymentForUser,
    });

    const initialStatus: CommissionStatus =
      partner.commission_model === "NONE" ? "APPROVED" : "PENDING";
    const availableAt =
      commissionAmount > 0
        ? new Date(nowMs + this.commissionHoldDays * 24 * 60 * 60 * 1000).toISOString()
        : null;

    const { commission, created } = await this.repo.createCommissionOnce({
      partner_id: partner.id,
      referred_user_id: params.userId,
      attribution_id: attribution.id,
      subscription_id: params.subscriptionId || null,
      payment_provider: params.paymentProvider,
      provider_payment_id: params.providerPaymentId,
      provider_event_id: params.providerEventId || null,
      provider_charge_id: params.providerChargeId || null,
      plan_tier: params.planTier || null,
      gross_amount: gross,
      commission_model: partner.commission_model,
      commission_rate: partner.commission_model === "NONE" ? 0 : partner.commission_value,
      commission_amount: commissionAmount,
      net_commission_amount: commissionAmount,
      currency: params.currency,
      status: initialStatus,
      available_at: availableAt,
      metadata: {
        is_first_paid_payment: isFirstPaidPaymentForUser,
        partner_type: partner.partner_type,
        referral_code: partner.code,
      },
    });

    if (!created) {
      return { created: false, deduplicated: true, commission };
    }

    if (!attribution.first_paid_at) {
      await this.repo.updateAttributionMilestones(params.userId, {
        first_paid_at: new Date(nowMs).toISOString(),
      });
      await this.repo.logAudit({
        userId: params.userId,
        eventType: "REFERRAL_CONVERTED",
        resourceType: "referral_attribution",
        resourceId: attribution.id,
        metadata: {
          partner_id: partner.id,
          referral_code: partner.code,
          payment_provider: params.paymentProvider,
          gross_amount: gross,
          currency: params.currency,
        },
      });
    }

    await this.repo.logAudit({
      userId: params.userId,
      eventType: "COMMISSION_CREATED",
      resourceType: "referral_commission",
      resourceId: commission.id,
      metadata: {
        partner_id: partner.id,
        referral_code: partner.code,
        payment_provider: params.paymentProvider,
        provider_payment_id: params.providerPaymentId,
        gross_amount: gross,
        commission_amount: commissionAmount,
        currency: params.currency,
      },
    });

    if (this.onAnalyticsEvent) {
      await this.onAnalyticsEvent({
        userId: params.userId,
        eventName: "referral_conversion",
        properties: {
          referral_code: partner.code,
          partner_type: partner.partner_type,
          attribution_model: "first_referrer_wins",
          plan_tier: params.planTier || "individual",
          provider: params.paymentProvider,
          value: gross,
          currency: params.currency,
          transaction_id: params.providerPaymentId,
        },
        eventId: `ref_conv:${params.paymentProvider}:${params.providerPaymentId}`,
        source: params.paymentProvider === "stripe" ? "stripe_webhook" : "asaas_webhook",
      });
    }

    return { created: true, commission };
  }

  public async reverseCommissionForPayment(params: {
    paymentProvider: "stripe" | "asaas";
    providerPaymentId?: string | null;
    providerChargeId?: string | null;
    refundedAmount?: number;
    reason: string;
    reference?: string | null;
    nowMs?: number;
  }): Promise<{ reversedCount: number }> {
    const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
    const matches = await this.repo.findCommissionsByChargeOrPayment({
      paymentProvider: params.paymentProvider,
      providerPaymentId: params.providerPaymentId,
      providerChargeId: params.providerChargeId,
    });

    let reversedCount = 0;
    for (const comm of matches) {
      const targetRefundAmount =
        typeof params.refundedAmount === "number" && params.refundedAmount > 0
          ? params.refundedAmount
          : comm.gross_amount;

      const calc = calculateRefundCommissionAdjustment({
        grossAmount: comm.gross_amount,
        originalCommissionAmount: comm.commission_amount,
        refundedAmount: targetRefundAmount,
      });

      if (comm.status === "REVERSED" && comm.refunded_amount >= calc.refundedAmount) {
        continue;
      }

      const updated = await this.repo.updateCommission(comm.id, {
        status: "REVERSED",
        refunded_amount: calc.refundedAmount,
        net_commission_amount: calc.netCommissionAmount,
        reversed_at: nowIso,
        reversal_reason: params.reason.slice(0, 120),
        reversal_reference: params.reference ? params.reference.slice(0, 120) : null,
        metadata: {
          ...comm.metadata,
          is_partial_refund: !calc.isFullRefund,
          reversed_commission_delta: roundCurrency(comm.commission_amount - calc.netCommissionAmount),
        },
      });

      if (updated) {
        reversedCount++;
        await this.repo.logAudit({
          userId: comm.referred_user_id,
          eventType: "COMMISSION_REVERSED",
          resourceType: "referral_commission",
          resourceId: comm.id,
          metadata: {
            partner_id: comm.partner_id,
            payment_provider: comm.payment_provider,
            provider_payment_id: comm.provider_payment_id,
            refunded_amount: calc.refundedAmount,
            net_commission_amount: calc.netCommissionAmount,
            is_partial_refund: !calc.isFullRefund,
            reason: params.reason,
            reference: params.reference || null,
          },
        });
      }
    }

    return { reversedCount };
  }

  // ============================================================================
  // ADMIN OPERATIONS (SEM EXPOR DADOS MÉDICOS • AUDITADO)
  // ============================================================================
  public async checkCodeAvailability(
    rawCode: unknown,
    excludePartnerId?: string
  ): Promise<{
    valid: boolean;
    available: boolean;
    code: string | null;
    referralUrl?: string;
    reason?: "INVALID_FORMAT" | "RESERVED_CODE" | "CODE_ALREADY_IN_USE";
    error?: string;
  }> {
    const check = validateCustomReferralCode(rawCode);
    if (!check.valid || !check.code) {
      return {
        valid: false,
        available: false,
        code: check.code,
        reason: check.reason,
        error: check.error,
      };
    }

    const existing = await this.repo.findPartnerByCode(check.code);
    if (existing && existing.id !== excludePartnerId) {
      return {
        valid: true,
        available: false,
        code: check.code,
        reason: "CODE_ALREADY_IN_USE",
        error: `O código "${check.code}" já está em uso por outro parceiro.`,
      };
    }

    return {
      valid: true,
      available: true,
      code: check.code,
      referralUrl: buildOfficialReferralUrl(check.code),
    };
  }

  public async suggestUniquePartnerCode(
    displayName: string,
    suffixGenerator?: () => string
  ): Promise<{ code: string; referralUrl: string }> {
    const maxAttempts = 12;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidate = generateReferralCodeCandidate(
        displayName,
        attempt === 0 && suffixGenerator ? suffixGenerator : undefined
      );
      const check = await this.checkCodeAvailability(candidate);
      if (check.valid && check.available && check.code) {
        return {
          code: check.code,
          referralUrl: buildOfficialReferralUrl(check.code),
        };
      }
    }
    throw new Error("Não foi possível gerar um código único automaticamente. Tente personalizar manualmente.");
  }

  public async createPartner(
    adminUserId: string,
    input: {
      user_id?: string | null;
      code?: string | null;
      display_name: string;
      partner_type: PartnerType;
      status?: PartnerStatus;
      commission_model?: CommissionModel;
      commission_value?: number;
      attribution_window_days?: number;
      benefit_config?: Record<string, unknown>;
      notes?: string | null;
    }
  ): Promise<ReferralPartner> {
    const displayName = (input.display_name || "").trim();
    if (displayName.length < 2 || displayName.length > 120) {
      throw new Error("Nome do parceiro deve ter entre 2 e 120 caracteres.");
    }

    let resolvedCode: string;
    const rawCode = typeof input.code === "string" ? input.code.trim() : "";
    if (rawCode.length > 0) {
      const availability = await this.checkCodeAvailability(rawCode);
      if (!availability.valid || !availability.code) {
        throw new Error(availability.error || "Código de parceiro inválido.");
      }
      if (!availability.available) {
        const err = new Error(availability.error || "Código já está em uso.");
        (err as any).code = "23505";
        throw err;
      }
      resolvedCode = availability.code;
    } else {
      const suggested = await this.suggestUniquePartnerCode(displayName);
      resolvedCode = suggested.code;
    }

    if (!PARTNER_TYPES.includes(input.partner_type)) {
      throw new Error("Tipo de parceiro inválido.");
    }
    const status: PartnerStatus = input.status && PARTNER_STATUSES.includes(input.status) ? input.status : "ACTIVE";
    const commissionModel: CommissionModel =
      input.commission_model && COMMISSION_MODELS.includes(input.commission_model)
        ? input.commission_model
        : "NONE";
    const commissionValue =
      commissionModel === "NONE" ? 0 : roundCurrency(Math.max(0, Number(input.commission_value || 0)));
    if (
      (commissionModel === "PERCENTAGE" || commissionModel === "RECURRING_PERCENTAGE") &&
      (commissionValue < 0 || commissionValue > 100)
    ) {
      throw new Error("Percentual de comissão deve estar entre 0 e 100.");
    }

    const windowDays = Math.min(
      365,
      Math.max(1, Math.floor(Number(input.attribution_window_days || getConfiguredDefaultWindowDays())))
    );

    const created = await this.repo.createPartner({
      user_id: input.user_id || null,
      code: resolvedCode,
      display_name: displayName,
      partner_type: input.partner_type,
      status,
      commission_model: commissionModel,
      commission_value: commissionValue,
      attribution_window_days: windowDays,
      benefit_config: input.benefit_config || {},
      notes: input.notes ? input.notes.trim().slice(0, 500) : null,
    });

    await this.repo.logAudit({
      userId: adminUserId,
      eventType: "PARTNER_CREATED",
      resourceType: "referral_partner",
      resourceId: created.id,
      metadata: {
        code: created.code,
        partner_type: created.partner_type,
        commission_model: created.commission_model,
      },
    });

    return created;
  }

  public async updatePartner(
    adminUserId: string,
    partnerId: string,
    patch: {
      code?: string;
      display_name?: string;
      partner_type?: PartnerType;
      status?: PartnerStatus;
      commission_model?: CommissionModel;
      commission_value?: number;
      attribution_window_days?: number;
      user_id?: string | null;
      notes?: string | null;
    }
  ): Promise<ReferralPartner | null> {
    const existing = await this.repo.findPartnerById(partnerId);
    if (!existing) return null;

    const cleanPatch: Record<string, unknown> = {};
    let codeChanged = false;
    if (typeof patch.code === "string" && patch.code.trim().length > 0) {
      const normalizedTarget = normalizeReferralCode(patch.code);
      if (!normalizedTarget || normalizedTarget !== existing.code) {
        const availability = await this.checkCodeAvailability(patch.code, partnerId);
        if (!availability.valid || !availability.code) {
          throw new Error(availability.error || "Código de parceiro inválido.");
        }
        if (!availability.available) {
          const err = new Error(availability.error || "Código já está em uso.");
          (err as any).code = "23505";
          throw err;
        }
        cleanPatch.code = availability.code;
        cleanPatch.previous_codes = Array.from(
          new Set([...(existing.previous_codes || []), existing.code].filter((c) => c !== availability.code))
        );
        codeChanged = true;
      }
    }
    if (typeof patch.display_name === "string" && patch.display_name.trim().length >= 2) {
      cleanPatch.display_name = patch.display_name.trim().slice(0, 120);
    }
    if (patch.partner_type && PARTNER_TYPES.includes(patch.partner_type)) {
      cleanPatch.partner_type = patch.partner_type;
    }
    if (patch.status && PARTNER_STATUSES.includes(patch.status)) {
      cleanPatch.status = patch.status;
    }
    if (patch.commission_model && COMMISSION_MODELS.includes(patch.commission_model)) {
      cleanPatch.commission_model = patch.commission_model;
    }
    const targetModel = (cleanPatch.commission_model as CommissionModel) || existing.commission_model;
    if (typeof patch.commission_value === "number" && Number.isFinite(patch.commission_value)) {
      if (
        (targetModel === "PERCENTAGE" || targetModel === "RECURRING_PERCENTAGE") &&
        (patch.commission_value < 0 || patch.commission_value > 100)
      ) {
        throw new Error("Percentual de comissão deve estar entre 0 e 100.");
      }
      cleanPatch.commission_value = targetModel === "NONE" ? 0 : Math.max(0, patch.commission_value);
    } else if (cleanPatch.commission_model === "NONE") {
      cleanPatch.commission_value = 0;
    }
    if (typeof patch.attribution_window_days === "number") {
      cleanPatch.attribution_window_days = Math.min(365, Math.max(1, Math.floor(patch.attribution_window_days)));
    }
    if (patch.user_id !== undefined) cleanPatch.user_id = patch.user_id;
    if (patch.notes !== undefined) cleanPatch.notes = patch.notes ? patch.notes.slice(0, 500) : null;

    const updated = await this.repo.updatePartner(partnerId, cleanPatch as any);
    if (!updated) return null;

    if (codeChanged) {
      await this.repo.logAudit({
        userId: adminUserId,
        eventType: "PARTNER_CODE_UPDATED",
        resourceType: "referral_partner",
        resourceId: partnerId,
        metadata: {
          old_code: existing.code,
          new_code: updated.code,
          preserved_alias: true,
        },
      });
    }

    const isPausedEvent = existing.status !== "PAUSED" && updated.status === "PAUSED";
    await this.repo.logAudit({
      userId: adminUserId,
      eventType: isPausedEvent ? "PARTNER_PAUSED" : "PARTNER_UPDATED",
      resourceType: "referral_partner",
      resourceId: partnerId,
      metadata: {
        code: updated.code,
        status: updated.status,
      },
    });

    return updated;
  }

  public async listPartnersWithMetrics(): Promise<PartnerFunnelMetrics[]> {
    const [partners, visits, attributions, commissions] = await Promise.all([
      this.repo.listPartners(),
      this.repo.listVisits(),
      this.repo.listAttributions(),
      this.repo.listCommissions(),
    ]);

    const userIds = attributions.map((a) => a.referred_user_id);
    const profilesMap = await this.repo.getProfileLifecycleSnapshots(userIds);

    return partners.map((partner) => {
      const pVisits = visits.filter((v) => v.partner_id === partner.id);
      const pAttrs = attributions.filter((a) => a.partner_id === partner.id);
      const pComms = commissions.filter((c) => c.partner_id === partner.id);

      let registered = 0;
      let trials = 0;
      let activePatients = 0;
      let paidPatients = 0;

      for (const attr of pAttrs) {
        if (attr.signup_at) registered++;
        const profile = profilesMap.get(attr.referred_user_id);
        const subStatus = (profile?.subscription_status || "").toLowerCase();
        const userPaidComm = pComms.some(
          (c) =>
            c.referred_user_id === attr.referred_user_id &&
            c.status !== "REVERSED" &&
            c.status !== "CANCELLED" &&
            c.gross_amount - c.refunded_amount > 0
        );

        if (subStatus === "trialing" || attr.trial_started_at) trials++;
        if (subStatus === "active" || subStatus === "trialing") activePatients++;
        if (userPaidComm || attr.first_paid_at || subStatus === "active") paidPatients++;
      }

      let revBrl = 0;
      let revUsd = 0;
      let commPending = 0;
      let commApproved = 0;
      let commAvailable = 0;
      let commPaid = 0;
      let commReversed = 0;

      for (const c of pComms) {
        if (c.status !== "CANCELLED") {
          const netGross = Math.max(0, c.gross_amount - c.refunded_amount);
          if (c.currency === "BRL") revBrl += netGross;
          if (c.currency === "USD") revUsd += netGross;
        }
        if (c.status === "PENDING") commPending += c.net_commission_amount;
        else if (c.status === "APPROVED") commApproved += c.net_commission_amount;
        else if (c.status === "AVAILABLE") commAvailable += c.net_commission_amount;
        else if (c.status === "PAID") commPaid += c.net_commission_amount;
        if (c.status === "REVERSED" || c.refunded_amount > 0) {
          commReversed += Math.max(0, c.commission_amount - c.net_commission_amount);
        }
      }

      return {
        partner,
        visits_count: pVisits.length,
        referred_count: pAttrs.length,
        registered_count: registered,
        trial_count: trials,
        active_patients_by_partner: activePatients,
        paid_patients_by_partner: paidPatients,
        revenue_attributed_brl: roundCurrency(revBrl),
        revenue_attributed_usd: roundCurrency(revUsd),
        commission_pending: roundCurrency(commPending),
        commission_approved: roundCurrency(commApproved),
        commission_available: roundCurrency(commAvailable),
        commission_paid: roundCurrency(commPaid),
        commission_reversed: roundCurrency(commReversed),
      };
    });
  }

  public async listAttributionsForAdmin(): Promise<
    Array<{
      id: string;
      partner_id: string;
      partner_name: string;
      referral_code: string;
      user_ref: string;
      source: string | null;
      medium: string | null;
      campaign: string | null;
      signup_at: string | null;
      trial: boolean;
      active: boolean;
      paid: boolean;
      lifecycle_stage: ReferralLifecycleStage;
      first_touch_at: string;
    }>
  > {
    const [partners, attributions, commissions] = await Promise.all([
      this.repo.listPartners(),
      this.repo.listAttributions(),
      this.repo.listCommissions(),
    ]);

    const partnerMap = new Map(partners.map((p) => [p.id, p]));
    const profilesMap = await this.repo.getProfileLifecycleSnapshots(
      attributions.map((a) => a.referred_user_id)
    );

    return attributions.map((attr) => {
      const partner = partnerMap.get(attr.partner_id);
      const profile = profilesMap.get(attr.referred_user_id);
      const subStatus = (profile?.subscription_status || "").toLowerCase();
      const hasPaidComm = commissions.some(
        (c) =>
          c.referred_user_id === attr.referred_user_id &&
          c.status !== "REVERSED" &&
          c.status !== "CANCELLED" &&
          c.gross_amount - c.refunded_amount > 0
      );
      const stage = deriveReferralLifecycleStage({
        attribution: attr,
        subscriptionStatus: profile?.subscription_status,
        hasConfirmedPaidCommission: hasPaidComm,
      });

      return {
        id: attr.id,
        partner_id: attr.partner_id,
        partner_name: partner?.display_name || attr.referral_code,
        referral_code: attr.referral_code,
        user_ref: maskIdentifierForAdmin(attr.referred_user_id),
        source: attr.source,
        medium: attr.medium,
        campaign: attr.campaign,
        signup_at: attr.signup_at,
        trial: subStatus === "trialing" || Boolean(attr.trial_started_at),
        active: subStatus === "active" || subStatus === "trialing",
        paid: stage === "PAID",
        lifecycle_stage: stage,
        first_touch_at: attr.first_touch_at,
      };
    });
  }

  public async listCommissionsForAdmin(): Promise<
    Array<{
      id: string;
      partner_id: string;
      partner_name: string;
      referral_code: string;
      user_ref: string;
      payment_provider: "stripe" | "asaas";
      provider_payment_id: string;
      gross_amount: number;
      refunded_amount: number;
      commission_amount: number;
      net_commission_amount: number;
      currency: "BRL" | "USD";
      status: CommissionStatus;
      earned_at: string;
      paid_at: string | null;
      reversed_at: string | null;
      reversal_reason: string | null;
    }>
  > {
    const [partners, commissions] = await Promise.all([
      this.repo.listPartners(),
      this.repo.listCommissions(),
    ]);
    const partnerMap = new Map(partners.map((p) => [p.id, p]));

    return commissions.map((c) => {
      const partner = partnerMap.get(c.partner_id);
      return {
        id: c.id,
        partner_id: c.partner_id,
        partner_name: partner?.display_name || "Parceiro",
        referral_code: partner?.code || String(c.metadata?.referral_code || "-"),
        user_ref: maskIdentifierForAdmin(c.referred_user_id),
        payment_provider: c.payment_provider,
        provider_payment_id: c.provider_payment_id,
        gross_amount: c.gross_amount,
        refunded_amount: c.refunded_amount,
        commission_amount: c.commission_amount,
        net_commission_amount: c.net_commission_amount,
        currency: c.currency,
        status: c.status,
        earned_at: c.earned_at,
        paid_at: c.paid_at,
        reversed_at: c.reversed_at,
        reversal_reason: c.reversal_reason,
      };
    });
  }

  public async updateCommissionStatus(
    adminUserId: string,
    commissionId: string,
    nextStatus: "APPROVED" | "AVAILABLE" | "PAID" | "CANCELLED"
  ): Promise<ReferralCommission | null> {
    const current = await this.repo.findCommissionById(commissionId);
    if (!current) return null;

    if (current.status === "REVERSED") {
      throw new Error("Comissão já revertida por reembolso/chargeback não pode ser reativada.");
    }
    if (current.status === "PAID" && nextStatus !== "PAID") {
      throw new Error("Comissão já paga não pode voltar para status anterior manualmente.");
    }

    const nowIso = new Date().toISOString();
    const updated = await this.repo.updateCommission(commissionId, {
      status: nextStatus,
      paid_at: nextStatus === "PAID" ? nowIso : current.paid_at,
    });
    if (!updated) return null;

    if (nextStatus === "APPROVED" || nextStatus === "AVAILABLE") {
      await this.repo.logAudit({
        userId: adminUserId,
        eventType: "COMMISSION_APPROVED",
        resourceType: "referral_commission",
        resourceId: commissionId,
        metadata: { partner_id: updated.partner_id, status: nextStatus },
      });
    } else if (nextStatus === "PAID") {
      await this.repo.logAudit({
        userId: adminUserId,
        eventType: "COMMISSION_PAID",
        resourceType: "referral_commission",
        resourceId: commissionId,
        metadata: {
          partner_id: updated.partner_id,
          net_commission_amount: updated.net_commission_amount,
          currency: updated.currency,
        },
      });
    }

    return updated;
  }

  public async listPayoutsForAdmin(): Promise<ReferralPayout[]> {
    return this.repo.listPayouts();
  }

  public async createManualPayout(
    adminUserId: string,
    input: {
      partner_id: string;
      amount: number;
      currency: "BRL" | "USD";
      period_start: string;
      period_end: string;
      notes?: string | null;
    }
  ): Promise<ReferralPayout> {
    const partner = await this.repo.findPartnerById(input.partner_id);
    if (!partner) {
      throw new Error("Parceiro não encontrado.");
    }
    const amount = roundCurrency(Number(input.amount));
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Valor do payout inválido.");
    }
    const created = await this.repo.createPayout({
      partner_id: partner.id,
      amount,
      currency: input.currency === "USD" ? "USD" : "BRL",
      period_start: input.period_start,
      period_end: input.period_end,
      notes: input.notes || null,
      created_by: adminUserId,
    });

    await this.repo.logAudit({
      userId: adminUserId,
      eventType: "PAYOUT_CREATED",
      resourceType: "referral_payout",
      resourceId: created.id,
      metadata: {
        partner_id: partner.id,
        amount: created.amount,
        currency: created.currency,
      },
    });

    return created;
  }

  public async markPayoutPaid(
    adminUserId: string,
    payoutId: string,
    paymentReference?: string | null
  ): Promise<ReferralPayout | null> {
    const current = await this.repo.findPayoutById(payoutId);
    if (!current) return null;
    if (current.status === "CANCELLED") {
      throw new Error("Payout cancelado não pode ser marcado como pago.");
    }
    if (current.status === "PAID") {
      return current;
    }

    const updated = await this.repo.updatePayout(payoutId, {
      status: "PAID",
      paid_at: new Date().toISOString(),
      payment_reference: paymentReference ? paymentReference.trim().slice(0, 160) : null,
    });
    if (!updated) return null;

    await this.repo.logAudit({
      userId: adminUserId,
      eventType: "PAYOUT_PAID",
      resourceType: "referral_payout",
      resourceId: payoutId,
      metadata: {
        partner_id: updated.partner_id,
        amount: updated.amount,
        currency: updated.currency,
        payment_reference: updated.payment_reference,
      },
    });

    return updated;
  }
}
