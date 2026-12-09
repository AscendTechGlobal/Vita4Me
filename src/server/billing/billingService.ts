import crypto from "crypto";
import dotenv from "dotenv";
dotenv.config();
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import { asaasClient } from "./asaasClient.js";
import {
  BillingProvider,
  CreateCheckoutParams,
  CheckoutResult,
  AsaasWebhookEvent,
  BILLING_PLANS,
} from "./types.js";
import {
  sendWelcomeTrialEmail,
  sendSubscriptionConfirmedEmail,
  sendTrialWelcomeEmail,
} from "../../lib/emailService.js";
import { recordProductAnalyticsEvent } from "../analytics/analyticsService.js";
import { getServerReferralService } from "../referrals/referralFactory.js";

export class BillingHttpError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "BillingHttpError";
    this.statusCode = statusCode;
  }
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production" || Boolean(process.env.K_SERVICE);
}

export function verifyAsaasWebhookToken(
  providedToken?: string | null,
  expectedSecret?: string | null
): boolean {
  const secret = (expectedSecret || "").trim();
  const provided = (providedToken || "").trim();
  if (!secret || !provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function validateAsaasEnvironmentKey(
  environment: string,
  apiKey?: string | null
): void {
  const key = (apiKey || "").trim();
  if (!key) return;
  const isProd = environment.trim().toLowerCase() === "production";
  if (isProd && key.startsWith("$aact_hmlg_")) {
    throw new BillingHttpError(
      "Inconsistência de ambiente Asaas: chave sandbox configurada com ASAAS_ENVIRONMENT=production.",
      503
    );
  }
  if (!isProd && key.startsWith("$aact_prod_")) {
    throw new BillingHttpError(
      "Inconsistência de ambiente Asaas: chave de produção configurada fora de ASAAS_ENVIRONMENT=production.",
      503
    );
  }
}

export function validateStripeKeyEnvironment(
  apiKey?: string | null,
  isProdEnv = isProductionRuntime()
): void {
  const key = (apiKey || "").trim();
  if (!key) return;
  const isLiveKey = key.startsWith("sk_live_") || key.startsWith("rk_live_");
  if (!isProdEnv && isLiveKey && process.env.ALLOW_LIVE_STRIPE_IN_DEV !== "true") {
    throw new BillingHttpError(
      "Chave Stripe LIVE bloqueada fora de produção para evitar transações reais acidentais.",
      503
    );
  }
}

export function resolveStripeCheckoutStatus(
  paymentStatus?: string | null
): "active" | "trialing" | null {
  if (paymentStatus === "paid") return "active";
  if (paymentStatus === "no_payment_required") return "trialing";
  return null;
}

export function isStaleEventTimestamp(
  incomingEpochMs?: number | null,
  existingUpdatedAtIso?: string | null
): boolean {
  if (!incomingEpochMs || !existingUpdatedAtIso) return false;
  const existingMs = Date.parse(existingUpdatedAtIso);
  if (Number.isNaN(existingMs)) return false;
  return incomingEpochMs < existingMs - 1000;
}

export function validateCheckoutRouting(params: {
  planId: unknown;
  interval: unknown;
  provider: unknown;
  country?: unknown;
  currency?: unknown;
  method?: unknown;
}): {
  planId: "individual" | "family";
  interval: "monthly" | "yearly";
  provider: BillingProvider;
  currency: "BRL" | "USD";
  amount: number;
  planConfig: typeof BILLING_PLANS.individual;
} {
  if (params.planId !== "individual" && params.planId !== "family") {
    throw new BillingHttpError("Plano inválido. Use 'individual' ou 'family'.", 400);
  }
  if (params.interval !== "monthly" && params.interval !== "yearly") {
    throw new BillingHttpError("Intervalo inválido. Use 'monthly' ou 'yearly'.", 400);
  }
  if (params.provider !== "asaas" && params.provider !== "stripe") {
    throw new BillingHttpError("Provedor de pagamento inválido. Use 'asaas' ou 'stripe'.", 400);
  }

  const normalizedCountry =
    typeof params.country === "string" && params.country.trim()
      ? params.country.trim().toUpperCase()
      : undefined;
  const normalizedCurrency =
    typeof params.currency === "string" && params.currency.trim()
      ? params.currency.trim().toUpperCase()
      : undefined;

  if (normalizedCountry) {
    const isBrazil = normalizedCountry === "BR" || normalizedCountry === "BRA" || normalizedCountry === "BRASIL";
    if (isBrazil && params.provider !== "asaas") {
      throw new BillingHttpError("Pagamentos do Brasil devem utilizar o gateway Asaas em BRL.", 400);
    }
    if (!isBrazil && params.provider !== "stripe") {
      throw new BillingHttpError("Pagamentos internacionais devem utilizar o gateway Stripe em USD.", 400);
    }
  }

  if (normalizedCurrency) {
    if (normalizedCurrency !== "BRL" && normalizedCurrency !== "USD") {
      throw new BillingHttpError(`Moeda não suportada pelo catálogo atual: ${normalizedCurrency}.`, 400);
    }
    if (params.provider === "asaas" && normalizedCurrency !== "BRL") {
      throw new BillingHttpError("Gateway Asaas suporta apenas cobranças em BRL.", 400);
    }
    if (params.provider === "stripe" && normalizedCurrency !== "USD") {
      throw new BillingHttpError("Gateway Stripe internacional suporta apenas cobranças em USD.", 400);
    }
  }

  const planConfig = BILLING_PLANS[params.planId];
  const isYearly = params.interval === "yearly";
  const currency: "BRL" | "USD" = params.provider === "asaas" ? "BRL" : "USD";
  const amount =
    currency === "BRL"
      ? isYearly
        ? planConfig.yearlyMonthlyEquivalentBrl * 12
        : planConfig.monthlyBrl
      : isYearly
        ? planConfig.yearlyMonthlyEquivalentUsd * 12
        : planConfig.monthlyUsd;

  return {
    planId: params.planId,
    interval: params.interval,
    provider: params.provider,
    currency,
    amount: Number(amount.toFixed(2)),
    planConfig,
  };
}

export class BillingService {
  private supabase: SupabaseClient | null = null;
  private stripe: Stripe | null = null;
  private appUrl: string;

  constructor() {
    const isProdEnv =
      process.env.NODE_ENV === "production" ||
      Boolean(process.env.K_SERVICE);
    this.appUrl = process.env.APP_URL || (isProdEnv ? "https://vita4me.com" : "http://localhost:3000");
    this.initSupabase();
    this.initStripe();
  }

  private initSupabase() {
    const supabaseUrl =
      process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
    const supabaseServiceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      "";

    if (supabaseUrl && supabaseServiceKey) {
      this.supabase = createClient(supabaseUrl, supabaseServiceKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
  }

  private initStripe() {
    const apiKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (apiKey) {
      const isLiveKey = apiKey.startsWith("sk_live_") || apiKey.startsWith("rk_live_");
      if (!isProductionRuntime() && isLiveKey && process.env.ALLOW_LIVE_STRIPE_IN_DEV !== "true") {
        console.error("🚫 [Stripe] Chave LIVE detectada fora de produção — cliente Stripe bloqueado.");
        return;
      }
      this.stripe = new Stripe(apiKey, {
        apiVersion: "2025-02-24.acacia" as any,
      });
    }
  }

  /**
   * Ponto de entrada unificado para criação de checkout (Asaas ou Stripe)
   */
  public async createCheckout(
    params: CreateCheckoutParams
  ): Promise<CheckoutResult> {
    const validated = validateCheckoutRouting({
      planId: params.planId,
      interval: params.interval,
      provider: params.provider,
      country: params.country,
      currency: params.currency,
      method: params.method,
    });

    // ROTEAMENTO 1: BRASIL -> ASAAS (PIX OU CARTÃO NACIONAL)
    if (validated.provider === "asaas") {
      return await this.createAsaasCheckout(
        { ...params, planId: validated.planId, interval: validated.interval, provider: "asaas" },
        validated.planConfig
      );
    }

    // ROTEAMENTO 2: EXTERIOR / GLOBAL -> STRIPE (CARTÃO / MÉTODOS INTERNACIONAIS)
    return await this.createStripeCheckout(
      { ...params, planId: validated.planId, interval: validated.interval, provider: "stripe" },
      validated.planConfig
    );
  }

  /**
   * Criação de Checkout no Asaas (Brasil)
   */
  private async createAsaasCheckout(
    params: CreateCheckoutParams,
    planConfig: typeof BILLING_PLANS.individual
  ): Promise<CheckoutResult> {
    asaasClient.assertEnvironmentConsistency();

    if (!asaasClient.isConfigured()) {
      if (isProductionRuntime() || process.env.ALLOW_BILLING_SIMULATION !== "true") {
        throw new BillingHttpError(
          "Gateway de pagamento Brasil (Asaas) não configurado no servidor.",
          503
        );
      }
      console.warn("⚠️ [Asaas] ASAAS_API_KEY não configurada (ALLOW_BILLING_SIMULATION=true em dev). Modo de simulação ativo.");
      const isYearly = params.interval === "yearly";
      const amount = isYearly
        ? planConfig.yearlyMonthlyEquivalentBrl * 12
        : planConfig.monthlyBrl;
      const simPaymentId = `sim_pay_${Date.now()}`;
      const simSubId = `sim_sub_${Date.now()}`;

      const simCopyPaste = `00020101021226580014br.gov.bcb.pix0136vita4me-pix-teste-${params.userId.slice(0, 8)}5204000053039865405${amount.toFixed(2)}5802BR5913VITA4ME SAAS6009SAO PAULO62070503***6304`;
      const simSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><rect width="200" height="200" fill="#ffffff"/><rect x="20" y="20" width="40" height="40" fill="#0A3B2E"/><rect x="30" y="30" width="20" height="20" fill="#ffffff"/><rect x="140" y="20" width="40" height="40" fill="#0A3B2E"/><rect x="150" y="30" width="20" height="20" fill="#ffffff"/><rect x="20" y="140" width="40" height="40" fill="#0A3B2E"/><rect x="30" y="150" width="20" height="20" fill="#ffffff"/><rect x="80" y="20" width="40" height="20" fill="#7AC943"/><rect x="70" y="50" width="20" height="30" fill="#0A3B2E"/><rect x="100" y="70" width="30" height="30" fill="#7AC943"/><rect x="30" y="80" width="30" height="20" fill="#0A3B2E"/><rect x="140" y="80" width="40" height="20" fill="#0A3B2E"/><rect x="80" y="110" width="40" height="30" fill="#0A3B2E"/><rect x="130" y="120" width="40" height="20" fill="#7AC943"/><rect x="70" y="150" width="30" height="30" fill="#0A3B2E"/><rect x="120" y="150" width="30" height="30" fill="#0A3B2E"/><rect x="160" y="160" width="20" height="20" fill="#7AC943"/><text x="100" y="105" font-family="sans-serif" font-size="12" font-weight="bold" fill="#0A3B2E" text-anchor="middle">PIX TESTE</text></svg>`;
      const simEncodedImage = Buffer.from(simSvg).toString("base64");

      if (this.supabase) {
        try {
          await this.supabase.from("billing_transactions").insert({
            user_id: params.userId,
            provider: "asaas",
            provider_transaction_id: simPaymentId,
            provider_subscription_id: simSubId,
            amount,
            currency: "BRL",
            status: "pending",
            payment_method: "pix",
            plan_tier: params.planId,
            pix_qr_code: simEncodedImage,
            pix_copy_paste: simCopyPaste,
            pix_expiration: new Date(Date.now() + 86400000).toISOString(),
            invoice_url: "http://localhost:3000",
          });
        } catch (e) {
          console.warn("Aviso ao salvar transação simulada:", e);
        }
      }

      return {
        success: true,
        provider: "asaas",
        paymentId: simPaymentId,
        subscriptionId: simSubId,
        checkoutUrl: "http://localhost:3000",
        pix: {
          encodedImage: simEncodedImage,
          payload: simCopyPaste,
          expirationDate: new Date(Date.now() + 86400000).toISOString(),
          paymentId: simPaymentId,
        },
        status: "PENDING_PIX",
      };
    }

    // 1. Obter ou registrar cliente no Asaas
    const customer = await asaasClient.getOrCreateCustomer({
      name: params.userName || params.userEmail.split("@")[0],
      email: params.userEmail,
      cpfCnpj: params.userCpfCnpj,
      phone: params.userPhone,
      externalReference: params.userId,
    });

    const isYearly = params.interval === "yearly";
    const amount = isYearly
      ? planConfig.yearlyMonthlyEquivalentBrl * 12
      : planConfig.monthlyBrl;
    const cycle = isYearly ? "YEARLY" : "MONTHLY";
    const externalRef = `${params.userId}:${params.planId}:${params.interval}`;

    // 2. Método PIX
    if (params.method === "pix" || !params.method) {
      const pixSub = await asaasClient.createPixSubscription({
        customerId: customer.id,
        value: amount,
        cycle,
        description: `Vita4Me - Plano ${planConfig.name} (${isYearly ? "Anual" : "Mensal"})`,
        externalReference: externalRef,
      });

      // Salvar transação pendente no Supabase para reconciliação
      if (this.supabase) {
        await this.supabase.from("billing_transactions").insert({
          user_id: params.userId,
          provider: "asaas",
          provider_transaction_id: pixSub.paymentId,
          provider_subscription_id: pixSub.subscriptionId,
          amount,
          currency: "BRL",
          status: "pending",
          payment_method: "pix",
          plan_tier: params.planId,
          pix_qr_code: pixSub.pix.encodedImage,
          pix_copy_paste: pixSub.pix.payload,
          pix_expiration: pixSub.pix.expirationDate,
          invoice_url: pixSub.invoiceUrl,
        });

        // Atualizar perfil com o ID do cliente Asaas
        await this.supabase
          .from("profiles")
          .update({
            billing_provider: "asaas",
            billing_customer_id: customer.id,
            billing_subscription_id: pixSub.subscriptionId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", params.userId);
      }

      return {
        success: true,
        provider: "asaas",
        paymentId: pixSub.paymentId,
        subscriptionId: pixSub.subscriptionId,
        checkoutUrl: pixSub.invoiceUrl,
        pix: {
          encodedImage: pixSub.pix.encodedImage,
          payload: pixSub.pix.payload,
          expirationDate: pixSub.pix.expirationDate,
          paymentId: pixSub.paymentId,
        },
        status: "PENDING_PIX",
      };
    }

    // 3. Método Cartão de Crédito Nacional (Checkout Hospedado Asaas — sem PAN/CVV no backend e sem ativação prematura)
    if (params.method === "credit_card") {
      if (params.creditCard) {
        throw new BillingHttpError(
          "Dados diretos de cartão (PAN/CVV) não são aceitos neste endpoint. Utilize o checkout hospedado do Asaas.",
          400
        );
      }

      const hostedSub = await asaasClient.createHostedCreditCardSubscription({
        customerId: customer.id,
        value: amount,
        cycle,
        description: `Vita4Me - Plano ${planConfig.name} (${isYearly ? "Anual" : "Mensal"})`,
        externalReference: externalRef,
      });

      if (this.supabase) {
        await this.supabase.from("billing_transactions").insert({
          user_id: params.userId,
          provider: "asaas",
          provider_transaction_id: hostedSub.paymentId,
          provider_subscription_id: hostedSub.subscriptionId,
          amount,
          currency: "BRL",
          status: "pending",
          payment_method: "credit_card",
          plan_tier: params.planId,
          invoice_url: hostedSub.invoiceUrl,
        });

        await this.supabase
          .from("profiles")
          .update({
            billing_provider: "asaas",
            billing_customer_id: customer.id,
            billing_subscription_id: hostedSub.subscriptionId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", params.userId);
      }

      return {
        success: true,
        provider: "asaas",
        paymentId: hostedSub.paymentId,
        subscriptionId: hostedSub.subscriptionId,
        checkoutUrl: hostedSub.invoiceUrl,
        status: "PENDING_CHECKOUT",
        message: "Checkout hospedado gerado. O acesso pago será liberado após confirmação financeira do Asaas.",
      };
    }

    throw new BillingHttpError(`Método de pagamento não suportado: ${params.method}`, 400);
  }

  /**
   * Cria sessão de Checkout Hospedado Asaas para Trial de 7 Dias (1ª cobrança agendada no 8º dia)
   * Sem trânsito de PAN/CVV pelo backend; ativação do trial ocorre apenas via webhook autenticado (CHECKOUT_PAID / SUBSCRIPTION_CREATED).
   */
  public async subscribeAsaasTrial(params: {
    userId: string;
    userEmail: string;
    userName: string;
    planId: "individual" | "family";
    interval: "monthly" | "yearly";
    creditCard?: unknown;
    holderInfo: {
      name?: string;
      email?: string;
      cpfCnpj: string;
      phone?: string;
      postalCode?: string;
      addressNumber?: string;
    };
  }): Promise<{
    success: boolean;
    provider: "asaas";
    checkoutId: string;
    checkoutUrl: string;
    trialEndsAt: string;
    firstBillingDate: string;
    status: "PENDING_CHECKOUT";
  }> {
    if (params.creditCard) {
      throw new BillingHttpError(
        "Dados diretos de cartão (PAN/CVV) não são aceitos pelo backend. Utilize o checkout hospedado do Asaas.",
        400
      );
    }

    if (!this.supabase) {
      throw new BillingHttpError("Supabase não inicializado no servidor.", 503);
    }

    asaasClient.assertEnvironmentConsistency();
    if (!asaasClient.isConfigured()) {
      throw new BillingHttpError("Gateway de pagamento Brasil (Asaas) não configurado no servidor.", 503);
    }

    if (params.planId !== "individual" && params.planId !== "family") {
      throw new BillingHttpError("Plano inválido para trial.", 400);
    }
    if (params.interval !== "monthly" && params.interval !== "yearly") {
      throw new BillingHttpError("Intervalo inválido para trial.", 400);
    }

    const { data: existingProfile } = await this.supabase
      .from("profiles")
      .select("subscription_status, trial_started_at")
      .eq("id", params.userId)
      .maybeSingle();

    if (existingProfile?.subscription_status === "active") {
      throw new BillingHttpError("Esta conta já possui assinatura ativa.", 409);
    }
    if (existingProfile?.trial_started_at) {
      throw new BillingHttpError("O período de teste grátis de 7 dias já foi utilizado por esta conta.", 409);
    }

    const planConfig = BILLING_PLANS[params.planId];
    const value =
      params.interval === "yearly"
        ? planConfig.yearlyMonthlyEquivalentBrl * 12
        : planConfig.monthlyBrl;

    // 7 dias de teste completo, 1ª cobrança agendada para o 8º dia
    const now = new Date();
    const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const firstBilling = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);
    const firstBillingDateStr = firstBilling.toISOString().split("T")[0];
    const nextDueDateFormatted = `${firstBillingDateStr} 12:00:00`;

    const hosted = await asaasClient.createHostedTrialCheckout({
      planName: `${planConfig.name} - 7 Dias Grátis`,
      description: `Assinatura ${planConfig.name} (${params.interval === "yearly" ? "Anual" : "Mensal"}) com 7 dias de teste grátis; 1ª cobrança em ${firstBillingDateStr}`,
      value,
      cycle: params.interval === "yearly" ? "YEARLY" : "MONTHLY",
      nextDueDate: nextDueDateFormatted,
      externalReference: `${params.userId}:${params.planId}:${params.interval}:trial`,
      successUrl: `${this.appUrl}/?checkout_success=true&plan=${params.planId}&trial=true`,
      cancelUrl: `${this.appUrl}/?checkout_canceled=true`,
      expiredUrl: `${this.appUrl}/?checkout_canceled=true`,
      customerData: {
        name: params.holderInfo.name || params.userName,
        email: params.holderInfo.email || params.userEmail,
        cpfCnpj: params.holderInfo.cpfCnpj,
        phone: params.holderInfo.phone,
      },
    });

    await this.supabase
      .from("profiles")
      .update({
        billing_provider: "asaas",
        updated_at: now.toISOString(),
      })
      .eq("id", params.userId);

    return {
      success: true,
      provider: "asaas",
      checkoutId: hosted.checkoutId,
      checkoutUrl: hosted.checkoutUrl,
      trialEndsAt: trialEnd.toISOString(),
      firstBillingDate: firstBillingDateStr,
      status: "PENDING_CHECKOUT",
    };
  }

  /**
   * Criação de Checkout no Stripe (Exterior / Global)
   */
  private async createStripeCheckout(
    params: CreateCheckoutParams,
    planConfig: typeof BILLING_PLANS.individual
  ): Promise<CheckoutResult> {
    validateStripeKeyEnvironment(process.env.STRIPE_SECRET_KEY);
    if (!this.stripe) {
      throw new BillingHttpError("Stripe não configurada no servidor.", 503);
    }

    const isYearly = params.interval === "yearly";
    // Preço internacional fixo em USD (Dólar americano) para o Stripe
    const amountUsd = isYearly
      ? planConfig.yearlyMonthlyEquivalentUsd * 12
      : planConfig.monthlyUsd;

    // Buscar se usuário já possui stripe_customer_id ou billing_customer_id
    let customerId: string | undefined = undefined;
    if (this.supabase && params.userId) {
      const { data: profile } = await this.supabase
        .from("profiles")
        .select("stripe_customer_id, billing_customer_id, billing_provider")
        .eq("id", params.userId)
        .single();

      if (profile?.billing_provider === "stripe" && profile?.billing_customer_id) {
        customerId = profile.billing_customer_id;
      } else if (profile?.stripe_customer_id) {
        customerId = profile.stripe_customer_id;
      }
    }

    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: planConfig.name,
              description: `Acesso completo com Inteligência Artificial e Prontuário Vita4Me (${isYearly ? "Cobrança Anual em Dólar" : "Cobrança Mensal em Dólar"})`,
            },
            unit_amount: Math.round(amountUsd * 100),
            recurring: {
              interval: isYearly ? "year" : "month",
            },
          },
          quantity: 1,
        },
      ],
      mode: "subscription",
      subscription_data: {
        trial_period_days: 7,
        metadata: {
          userId: params.userId,
          planId: params.planId,
          interval: params.interval,
        },
      },
      client_reference_id: params.userId,
      customer_email: customerId ? undefined : params.userEmail,
      customer: customerId,
      metadata: {
        userId: params.userId,
        planId: params.planId,
        interval: params.interval,
      },
      success_url: `${this.appUrl}/?checkout_success=true&plan=${params.planId}`,
      cancel_url: `${this.appUrl}/?checkout_canceled=true`,
    };

    const session = await this.stripe.checkout.sessions.create(sessionParams);

    return {
      success: true,
      provider: "stripe",
      checkoutUrl: session.url || undefined,
      status: "CHECKOUT_REDIRECT",
    };
  }

  /**
   * Consulta status de pagamento Pix diretamente no Asaas
   */
  public async getPixStatus(paymentId: string): Promise<{
    status: string;
    isPaid: boolean;
    payment?: any;
  }> {
    if (paymentId.startsWith("sim_pay_")) {
      if (isProductionRuntime() || process.env.ALLOW_BILLING_SIMULATION !== "true") {
        throw new BillingHttpError("Pagamento simulado não permitido neste ambiente.", 403);
      }
      const timestamp = parseInt(paymentId.replace("sim_pay_", ""), 10) || Date.now();
      const elapsed = Date.now() - timestamp;
      const isPaid = elapsed >= 5000;

      if (isPaid && this.supabase) {
        try {
          const { data: tx } = await this.supabase
            .from("billing_transactions")
            .select("user_id, plan_tier")
            .eq("provider_transaction_id", paymentId)
            .single();

          if (tx?.user_id) {
            await this.supabase
              .from("profiles")
              .update({
                plan_tier: tx.plan_tier || "individual",
                subscription_status: "active",
                billing_provider: "asaas",
                ai_credits: tx.plan_tier === "family" ? 9999 : 500,
                updated_at: new Date().toISOString(),
              })
              .eq("id", tx.user_id);
          }

          await this.supabase
            .from("billing_transactions")
            .update({
              status: "confirmed",
              updated_at: new Date().toISOString(),
            })
            .eq("provider_transaction_id", paymentId);
        } catch (e) {
          console.warn("Erro ao conciliar transação simulada:", e);
        }
      }

      return {
        status: isPaid ? "RECEIVED" : "PENDING",
        isPaid,
        payment: { id: paymentId, status: isPaid ? "RECEIVED" : "PENDING" },
      };
    }

    const payment = await asaasClient.getPayment(paymentId);
    const isPaid = payment.status === "CONFIRMED" || payment.status === "RECEIVED";

    // Se confirmou e Supabase estiver conectado, atualizar status da transação
    if (isPaid && this.supabase) {
      await this.supabase
        .from("billing_transactions")
        .update({
          status: "confirmed",
          updated_at: new Date().toISOString(),
        })
        .eq("provider_transaction_id", paymentId);
    }

    return {
      status: payment.status,
      isPaid,
      payment,
    };
  }

  /**
   * Processamento central de Webhooks do Asaas
   */
  public async handleAsaasWebhook(
    event: AsaasWebhookEvent,
    authTokenHeader?: string
  ): Promise<{ processed: boolean; message: string }> {
    // 1. Validação fail-closed de autenticidade (sempre exigir ASAAS_WEBHOOK_SECRET com timingSafeEqual)
    const webhookSecret = process.env.ASAAS_WEBHOOK_SECRET;
    if (!verifyAsaasWebhookToken(authTokenHeader, webhookSecret)) {
      console.warn("⚠️ [Asaas Webhook] Token de autenticação ausente ou inválido.");
      throw new BillingHttpError("Não autorizado: token do webhook Asaas ausente ou inválido.", 401);
    }

    if (!event || typeof event.event !== "string" || !event.event.trim()) {
      throw new BillingHttpError("Payload de webhook Asaas inválido.", 400);
    }

    const eventId = event.id
      ? `asaas_${event.id}`
      : `asaas_${event.event}_${event.payment?.id || event.subscription?.id || event.checkout?.id || "no_ref"}`;

    // 2. Idempotência no Supabase
    if (this.supabase) {
      const { data: existing } = await this.supabase
        .from("billing_webhook_events")
        .select("id, status")
        .eq("id", eventId)
        .single();

      if (existing && existing.status === "processed") {
        return { processed: true, message: "Evento Asaas já processado previamente." };
      }

      await this.supabase.from("billing_webhook_events").upsert({
        id: eventId,
        provider: "asaas",
        event_type: event.event,
        status: "processing",
        payload: event as any,
      });
    }

    console.log(`🔔 [Asaas Webhook] Processando evento: ${event.event} para payment/sub: ${event.payment?.id || event.subscription?.id}`);

    try {
      const payment = event.payment;
      const externalRef =
        payment?.externalReference ||
        event.subscription?.externalReference ||
        event.checkout?.externalReference;
      const refParts = (externalRef || "").split(":");
      let [userId, planId] = refParts;
      const refInterval = refParts[2] === "yearly" ? "yearly" : "monthly";
      const isTrialRef = refParts[3] === "trial";

      // Resiliência: se userId não estiver no externalReference, buscar no banco pelo customer ou subscription
      if (!userId && this.supabase) {
        const customerId = payment?.customer;
        const subId = payment?.subscription || event.subscription?.id;
        if (customerId || subId) {
          const { data: matchedProfile } = await this.supabase
            .from("profiles")
            .select("id, plan_tier")
            .or(`billing_customer_id.eq.${customerId},asaas_customer_id.eq.${customerId},billing_subscription_id.eq.${subId},asaas_subscription_id.eq.${subId}`)
            .limit(1)
            .maybeSingle();

          if (matchedProfile) {
            userId = matchedProfile.id;
            planId = matchedProfile.plan_tier;
          }
        }
      }

      switch (event.event) {
        case "CHECKOUT_PAID":
        case "SUBSCRIPTION_CREATED": {
          if (isTrialRef && userId && this.supabase) {
            const { data: currentProf } = await this.supabase
              .from("profiles")
              .select("subscription_status, trial_started_at, email, full_name")
              .eq("id", userId)
              .maybeSingle();

            if (currentProf?.subscription_status !== "active" && !currentProf?.trial_started_at) {
              const resolvedPlan = planId === "family" ? "family" : "individual";
              const now = new Date();
              const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
              const firstBilling = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);
              const subId = event.subscription?.id || event.checkout?.subscription || null;
              const custId = event.subscription?.customer || event.checkout?.customer || null;

              await this.supabase
                .from("profiles")
                .update({
                  subscription_status: "trialing",
                  plan_tier: resolvedPlan,
                  billing_provider: "asaas",
                  ...(custId ? { billing_customer_id: custId, asaas_customer_id: custId } : {}),
                  ...(subId ? { billing_subscription_id: subId, asaas_subscription_id: subId } : {}),
                  trial_started_at: now.toISOString(),
                  trial_ends_at: trialEnd.toISOString(),
                  reminder_5_sent: false,
                  reminder_6_sent: false,
                  updated_at: now.toISOString(),
                })
                .eq("id", userId);

              const trialRefId = subId || event.checkout?.id || eventId;
              await recordProductAnalyticsEvent(this.supabase, {
                userId,
                eventName: "trial_started",
                properties: {
                  plan_tier: resolvedPlan,
                  billing_interval: refInterval,
                  provider: "asaas",
                  transaction_id: trialRefId,
                  event_id: `asaas_trial:${trialRefId}`,
                },
                eventId: `asaas_trial:${trialRefId}`,
                source: "asaas_webhook",
              });

              const referralService = getServerReferralService(this.supabase);
              if (referralService) {
                await referralService.markTrialStarted({
                  userId,
                  provider: "asaas",
                  planTier: resolvedPlan,
                  subscriptionId: subId,
                }).catch((e) => console.warn("⚠️ [Referrals] Aviso em markTrialStarted Asaas:", e));
              }

              if (currentProf?.email) {
                const planConfig = BILLING_PLANS[resolvedPlan];
                const valueBrl =
                  refInterval === "yearly"
                    ? planConfig.yearlyMonthlyEquivalentBrl * 12
                    : planConfig.monthlyBrl;
                sendTrialWelcomeEmail({
                  email: currentProf.email,
                  name: currentProf.full_name || "Paciente",
                  planName: planConfig.name,
                  trialEndsAt: trialEnd.toLocaleDateString("pt-BR"),
                  firstBillingDate: firstBilling.toLocaleDateString("pt-BR"),
                  amountBrl: valueBrl,
                  cardLastDigits: "****",
                }).catch((err) => console.error("⚠️ [Resend] Erro ao enviar boas-vindas do trial:", err));
              }
            }
          }
          break;
        }

        case "PAYMENT_CONFIRMED":
        case "PAYMENT_RECEIVED": {
          // Nunca conceder acesso pago se status do pagamento for PENDING/OVERDUE/REFUNDED
          if (
            payment?.status &&
            payment.status !== "CONFIRMED" &&
            payment.status !== "RECEIVED" &&
            payment.status !== "RECEIVED_IN_CASH"
          ) {
            console.warn(`⚠️ [Asaas] Ignorando ${event.event} com status não confirmado: ${payment.status}`);
            break;
          }

          if (userId && this.supabase) {
            // Proteção contra evento fora de ordem: não reativar pagamento já estornado/chargeback
            if (payment?.id) {
              const { data: existingTx } = await this.supabase
                .from("billing_transactions")
                .select("status")
                .eq("provider_transaction_id", payment.id)
                .maybeSingle();
              if (existingTx?.status === "refunded" || existingTx?.status === "chargeback") {
                console.warn(`⚠️ [Asaas] Ignorando ${event.event} fora de ordem para pagamento já ${existingTx.status}: ${payment.id}`);
                break;
              }
            }

            const resolvedPlan = planId === "family" ? "family" : "individual";
            console.log(`✅ [Asaas] Pagamento confirmado para usuário ${userId}. Ativando plano: ${resolvedPlan}`);

            await this.supabase
              .from("profiles")
              .update({
                plan_tier: resolvedPlan,
                subscription_status: "active",
                billing_provider: "asaas",
                billing_customer_id: payment?.customer,
                billing_subscription_id: payment?.subscription || null,
                asaas_customer_id: payment?.customer,
                asaas_subscription_id: payment?.subscription || null,
                ai_credits: resolvedPlan === "family" ? 9999 : 500,
                updated_at: new Date().toISOString(),
              })
              .eq("id", userId);

            // Atualizar transação
            if (payment?.id) {
              await this.supabase
                .from("billing_transactions")
                .update({
                  status: "confirmed",
                  updated_at: new Date().toISOString(),
                })
                .eq("provider_transaction_id", payment.id);
            }

            await recordProductAnalyticsEvent(this.supabase, {
              userId,
              eventName: "subscription_started",
              properties: {
                plan_tier: resolvedPlan === "family" ? "family" : "individual",
                provider: "asaas",
                transaction_id: payment?.id || eventId,
                event_id: `asaas_pay:${payment?.id || eventId}`,
                value: typeof payment?.value === "number" ? payment.value : 0,
                currency: "BRL",
              },
              eventId: `asaas_pay:${payment?.id || eventId}`,
              source: "asaas_webhook",
            });

            if (payment?.id && typeof payment?.value === "number" && payment.value > 0) {
              const referralService = getServerReferralService(this.supabase);
              if (referralService) {
                await referralService.recordConfirmedPayment({
                  userId,
                  paymentProvider: "asaas",
                  providerPaymentId: payment.id,
                  providerEventId: eventId,
                  subscriptionId: payment.subscription || null,
                  planTier: resolvedPlan,
                  grossAmount: payment.value,
                  currency: "BRL",
                }).catch((e) => console.warn("⚠️ [Referrals] Aviso em recordConfirmedPayment Asaas:", e));
              }
            }

            // Disparar e-mail de confirmação
            const { data: userProfile } = await this.supabase
              .from("profiles")
              .select("email, full_name")
              .eq("id", userId)
              .single();

            if (userProfile?.email) {
              sendSubscriptionConfirmedEmail({
                to: userProfile.email,
                name: userProfile.full_name || "Paciente",
                planName: resolvedPlan === "family" ? "Família" : "Individual",
                amount: `R$ ${payment?.value?.toFixed(2) || "29,00"}`,
              }).catch((e) => console.error("Erro ao enviar email confirmação:", e));
            }
          }
          break;
        }

        case "PAYMENT_OVERDUE":
        case "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED":
        case "PAYMENT_PRE_AUTHORIZATION_FAILED": {
          if (userId && this.supabase) {
            console.log(`⚠️ [Asaas] Falha/atraso de pagamento (${event.event}) para usuário ${userId}`);
            const { data: currentProf } = await this.supabase
              .from("profiles")
              .select("subscription_status")
              .eq("id", userId)
              .maybeSingle();
            if (currentProf?.subscription_status !== "canceled") {
              await this.supabase
                .from("profiles")
                .update({
                  subscription_status: "past_due",
                  updated_at: new Date().toISOString(),
                })
                .eq("id", userId);
            }
          }
          break;
        }

        case "PAYMENT_PARTIALLY_REFUNDED": {
          if (this.supabase && payment?.id) {
            const referralService = getServerReferralService(this.supabase);
            if (referralService) {
              await referralService.reverseCommissionForPayment({
                paymentProvider: "asaas",
                providerPaymentId: payment.id,
                refundedAmount: typeof payment.refundedValue === "number" ? payment.refundedValue : payment.value,
                reason: "asaas_partial_refund",
                reference: eventId,
              }).catch((e) => console.warn("⚠️ [Referrals] Aviso em estorno parcial Asaas:", e));
            }
          }
          break;
        }

        case "PAYMENT_REFUNDED":
        case "PAYMENT_CHARGEBACK_REQUESTED":
        case "PAYMENT_CHARGEBACK_DISPUTE":
        case "SUBSCRIPTION_DELETED":
        case "SUBSCRIPTION_INACTIVATED": {
          if (this.supabase && payment?.id && (
            event.event === "PAYMENT_REFUNDED" ||
            event.event === "PAYMENT_CHARGEBACK_REQUESTED" ||
            event.event === "PAYMENT_CHARGEBACK_DISPUTE"
          )) {
            const txFinalStatus = event.event === "PAYMENT_REFUNDED" ? "refunded" : "chargeback";
            await this.supabase
              .from("billing_transactions")
              .update({
                status: txFinalStatus,
                updated_at: new Date().toISOString(),
              })
              .eq("provider_transaction_id", payment.id);

            const referralService = getServerReferralService(this.supabase);
            if (referralService) {
              await referralService.reverseCommissionForPayment({
                paymentProvider: "asaas",
                providerPaymentId: payment.id,
                refundedAmount: typeof payment.refundedValue === "number" ? payment.refundedValue : payment.value,
                reason: `asaas_${event.event.toLowerCase()}`,
                reference: eventId,
              }).catch((e) => console.warn("⚠️ [Referrals] Aviso em reversão Asaas:", e));
            }
          }

          if (userId && this.supabase) {
            console.log(`❌ [Asaas] Assinatura cancelada/reembolsada para usuário ${userId}`);
            await this.supabase
              .from("profiles")
              .update({
                subscription_status: "canceled",
                updated_at: new Date().toISOString(),
              })
              .eq("id", userId);

            await recordProductAnalyticsEvent(this.supabase, {
              userId,
              eventName: "subscription_cancelled",
              properties: {
                provider: "asaas",
                event_id: `asaas_cancel:${eventId}`,
              },
              eventId: `asaas_cancel:${eventId}`,
              source: "asaas_webhook",
            });
          }
          break;
        }

        default:
          console.log(`ℹ️ [Asaas] Evento ${event.event} recebido sem ação necessária.`);
      }

      if (this.supabase) {
        await this.supabase
          .from("billing_webhook_events")
          .update({
            status: "processed",
            processed_at: new Date().toISOString(),
          })
          .eq("id", eventId);
      }

      return { processed: true, message: "Evento Asaas processado com sucesso." };
    } catch (err: any) {
      if (this.supabase) {
        await this.supabase
          .from("billing_webhook_events")
          .update({
            status: "failed",
            last_error: err.message,
          })
          .eq("id", eventId);
      }
      throw err;
    }
  }

  /**
   * Processamento central de Webhooks da Stripe (Exterior)
   */
  public async handleStripeWebhook(event: Stripe.Event): Promise<{ processed: boolean }> {
    const eventId = `stripe_${event.id}`;

    if (this.supabase) {
      const { data: existing } = await this.supabase
        .from("billing_webhook_events")
        .select("id, status")
        .eq("id", eventId)
        .single();

      if (existing && existing.status === "processed") {
        return { processed: true };
      }

      await this.supabase.from("billing_webhook_events").upsert({
        id: eventId,
        provider: "stripe",
        event_type: event.type,
        status: "processing",
        payload: event.data.object as any,
      });
    }

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object as Stripe.Checkout.Session;
          const userId = session.client_reference_id || session.metadata?.userId;
          const planId = (session.metadata?.planId as "individual" | "family") || "individual";
          const resolvedStatus = resolveStripeCheckoutStatus(session.payment_status);

          if (userId && this.supabase) {
            if (!resolvedStatus) {
              console.warn(`⚠️ [Stripe] Checkout ${session.id} com payment_status=${session.payment_status}; acesso pago não liberado.`);
              await this.supabase
                .from("profiles")
                .update({
                  billing_provider: "stripe",
                  billing_customer_id: typeof session.customer === "string" ? session.customer : null,
                  billing_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
                  stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
                  stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", userId);
            } else {
              console.log(`✅ [Stripe] Checkout concluído (${resolvedStatus}) para usuário ${userId}. Plano: ${planId}`);
              await this.supabase
                .from("profiles")
                .update({
                  plan_tier: planId,
                  subscription_status: resolvedStatus,
                  billing_provider: "stripe",
                  billing_customer_id: typeof session.customer === "string" ? session.customer : null,
                  billing_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
                  stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
                  stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
                  ai_credits: planId === "family" ? 9999 : 500,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", userId);
            }
          }

          const customerEmail = session.customer_details?.email || session.customer_email;
          const customerName = session.customer_details?.name || "Paciente";
          if (customerEmail) {
            sendWelcomeTrialEmail({
              to: customerEmail,
              name: customerName,
              planName: planId === "family" ? "Família" : "Individual",
            }).catch((e) => console.error("Erro Resend welcome trial:", e));
          }
          break;
        }

        case "customer.subscription.updated": {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === "string" ? subscription.customer : null;
          const status = subscription.status;

          let subscriptionStatus: "active" | "inactive" | "past_due" | "canceled" | "trialing" = "active";
          if (status === "trialing") subscriptionStatus = "trialing";
          else if (status === "past_due" || status === "unpaid") subscriptionStatus = "past_due";
          else if (status === "canceled") subscriptionStatus = "canceled";
          else if (status === "active") subscriptionStatus = "active";
          else subscriptionStatus = "inactive";

          if (customerId && this.supabase) {
            const updatePayload: Record<string, any> = {
              subscription_status: subscriptionStatus,
              billing_subscription_id: subscription.id,
              stripe_subscription_id: subscription.id,
              updated_at: new Date().toISOString(),
            };
            if (subscription.metadata?.planId && ["individual", "family"].includes(subscription.metadata.planId)) {
              updatePayload.plan_tier = subscription.metadata.planId;
            }

            await this.supabase
              .from("profiles")
              .update(updatePayload)
              .or(`billing_customer_id.eq.${customerId},stripe_customer_id.eq.${customerId}`);
          }
          break;
        }

        case "customer.subscription.deleted": {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === "string" ? subscription.customer : null;

          if (customerId && this.supabase) {
            await this.supabase
              .from("profiles")
              .update({
                subscription_status: "canceled",
                updated_at: new Date().toISOString(),
              })
              .or(`billing_customer_id.eq.${customerId},stripe_customer_id.eq.${customerId}`);
          }
          break;
        }
      }

      if (this.supabase) {
        await this.supabase
          .from("billing_webhook_events")
          .update({
            status: "processed",
            processed_at: new Date().toISOString(),
          })
          .eq("id", eventId);
      }

      return { processed: true };
    } catch (err: any) {
      if (this.supabase) {
        await this.supabase
          .from("billing_webhook_events")
          .update({
            status: "failed",
            last_error: err.message,
          })
          .eq("id", eventId);
      }
      throw err;
    }
  }

  /**
   * Cancelar Assinatura no Provedor Ativo
   */
  public async cancelSubscription(userId: string): Promise<boolean> {
    if (!this.supabase) return false;

    const { data: profile } = await this.supabase
      .from("profiles")
      .select("billing_provider, billing_subscription_id, stripe_subscription_id")
      .eq("id", userId)
      .single();

    if (!profile) throw new Error("Usuário não encontrado.");

    if (profile.billing_provider === "asaas" && profile.billing_subscription_id) {
      await asaasClient.cancelSubscription(profile.billing_subscription_id);
    } else if (this.stripe && (profile.billing_subscription_id || profile.stripe_subscription_id)) {
      const subId = profile.billing_subscription_id || profile.stripe_subscription_id;
      await this.stripe.subscriptions.cancel(subId);
    }

    await this.supabase
      .from("profiles")
      .update({
        subscription_status: "canceled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId);

    return true;
  }
}

export const billingService = new BillingService();
