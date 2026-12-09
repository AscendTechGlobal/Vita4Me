import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CommissionModel,
  CommissionStatus,
  PartnerStatus,
  PartnerType,
  PayoutStatus,
  ReferralAttribution,
  ReferralAuditEventType,
  ReferralCommission,
  ReferralPartner,
  ReferralPayout,
  ReferralVisit,
} from "./types.js";

export interface ProfileLifecycleSnapshot {
  id: string;
  subscription_status: string | null;
  plan_tier: string | null;
  trial_started_at: string | null;
  created_at: string | null;
}

export interface ReferralRepo {
  findPartnerByCode(code: string): Promise<ReferralPartner | null>;
  findPartnerById(id: string): Promise<ReferralPartner | null>;
  listPartners(): Promise<ReferralPartner[]>;
  createPartner(input: {
    user_id?: string | null;
    code: string;
    display_name: string;
    partner_type: PartnerType;
    status: PartnerStatus;
    commission_model: CommissionModel;
    commission_value: number;
    attribution_window_days: number;
    benefit_config?: Record<string, unknown>;
    notes?: string | null;
  }): Promise<ReferralPartner>;
  updatePartner(
    partnerId: string,
    patch: Partial<{
      user_id: string | null;
      code: string;
      previous_codes: string[];
      display_name: string;
      partner_type: PartnerType;
      status: PartnerStatus;
      commission_model: CommissionModel;
      commission_value: number;
      attribution_window_days: number;
      benefit_config: Record<string, unknown>;
      notes: string | null;
    }>
  ): Promise<ReferralPartner | null>;

  recordVisit(input: {
    partner_id: string;
    referral_code: string;
    visit_token: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    content: string | null;
    term: string | null;
    landing_page: string | null;
  }): Promise<void>;
  listVisits(): Promise<ReferralVisit[]>;

  findAttributionByUserId(userId: string): Promise<ReferralAttribution | null>;
  listAttributions(): Promise<ReferralAttribution[]>;
  createAttributionOnce(input: {
    partner_id: string;
    referred_user_id: string;
    referral_code: string;
    first_touch_at: string;
    signup_at: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    content: string | null;
    term: string | null;
    landing_page: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ attribution: ReferralAttribution; created: boolean }>;
  updateAttributionMilestones(
    userId: string,
    patch: Partial<{
      signup_at: string;
      trial_started_at: string;
      checkout_started_at: string;
      first_paid_at: string;
      metadata: Record<string, unknown>;
    }>
  ): Promise<void>;

  findCommissionByProviderPayment(
    paymentProvider: "stripe" | "asaas",
    providerPaymentId: string
  ): Promise<ReferralCommission | null>;
  findCommissionsByChargeOrPayment(params: {
    paymentProvider: "stripe" | "asaas";
    providerPaymentId?: string | null;
    providerChargeId?: string | null;
  }): Promise<ReferralCommission[]>;
  countNonCancelledCommissionsForUser(userId: string): Promise<number>;
  listCommissions(): Promise<ReferralCommission[]>;
  createCommissionOnce(input: {
    partner_id: string;
    referred_user_id: string | null;
    attribution_id: string | null;
    subscription_id: string | null;
    payment_provider: "stripe" | "asaas";
    provider_payment_id: string;
    provider_event_id: string | null;
    provider_charge_id: string | null;
    plan_tier: "individual" | "family" | null;
    gross_amount: number;
    commission_model: CommissionModel;
    commission_rate: number;
    commission_amount: number;
    net_commission_amount: number;
    currency: "BRL" | "USD";
    status: CommissionStatus;
    available_at: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ commission: ReferralCommission; created: boolean }>;
  updateCommission(
    commissionId: string,
    patch: Partial<{
      status: CommissionStatus;
      refunded_amount: number;
      net_commission_amount: number;
      paid_at: string | null;
      reversed_at: string | null;
      reversal_reason: string | null;
      reversal_reference: string | null;
      payout_id: string | null;
      metadata: Record<string, unknown>;
    }>
  ): Promise<ReferralCommission | null>;
  findCommissionById(commissionId: string): Promise<ReferralCommission | null>;

  listPayouts(): Promise<ReferralPayout[]>;
  createPayout(input: {
    partner_id: string;
    amount: number;
    currency: "BRL" | "USD";
    period_start: string;
    period_end: string;
    notes?: string | null;
    created_by?: string | null;
  }): Promise<ReferralPayout>;
  findPayoutById(payoutId: string): Promise<ReferralPayout | null>;
  updatePayout(
    payoutId: string,
    patch: Partial<{
      status: PayoutStatus;
      paid_at: string | null;
      payment_reference: string | null;
      notes: string | null;
    }>
  ): Promise<ReferralPayout | null>;

  getProfileLifecycleSnapshots(userIds: string[]): Promise<Map<string, ProfileLifecycleSnapshot>>;
  logAudit(entry: {
    userId: string | null;
    eventType: ReferralAuditEventType;
    resourceType: string;
    resourceId: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
}

function normalizeNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function mapPartnerRow(row: Record<string, any>): ReferralPartner {
  return {
    id: row.id,
    user_id: row.user_id || null,
    code: row.code,
    previous_codes: Array.isArray(row.previous_codes) ? row.previous_codes : [],
    display_name: row.display_name,
    partner_type: row.partner_type,
    status: row.status,
    commission_model: row.commission_model,
    commission_value: normalizeNumber(row.commission_value, 0),
    attribution_window_days: normalizeNumber(row.attribution_window_days, 30),
    benefit_config: (row.benefit_config as Record<string, unknown>) || {},
    notes: row.notes || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapCommissionRow(row: Record<string, any>): ReferralCommission {
  return {
    id: row.id,
    partner_id: row.partner_id,
    referred_user_id: row.referred_user_id || null,
    attribution_id: row.attribution_id || null,
    payout_id: row.payout_id || null,
    subscription_id: row.subscription_id || null,
    payment_provider: row.payment_provider,
    provider_payment_id: row.provider_payment_id,
    provider_event_id: row.provider_event_id || null,
    provider_charge_id: row.provider_charge_id || null,
    plan_tier: row.plan_tier || null,
    gross_amount: normalizeNumber(row.gross_amount, 0),
    refunded_amount: normalizeNumber(row.refunded_amount, 0),
    commission_model: row.commission_model,
    commission_rate: normalizeNumber(row.commission_rate, 0),
    commission_amount: normalizeNumber(row.commission_amount, 0),
    net_commission_amount: normalizeNumber(row.net_commission_amount, 0),
    currency: row.currency,
    status: row.status,
    earned_at: row.earned_at,
    available_at: row.available_at || null,
    paid_at: row.paid_at || null,
    reversed_at: row.reversed_at || null,
    reversal_reason: row.reversal_reason || null,
    reversal_reference: row.reversal_reference || null,
    metadata: (row.metadata as Record<string, unknown>) || {},
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export class SupabaseReferralRepo implements ReferralRepo {
  constructor(private readonly supabase: SupabaseClient) {}

  async findPartnerByCode(code: string): Promise<ReferralPartner | null> {
    const { data, error } = await this.supabase
      .from("referral_partners")
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (!error && data) return mapPartnerRow(data);

    // Preserva alias de códigos anteriores alterados por admin (sem quebrar links distribuídos)
    const { data: aliasData, error: aliasErr } = await this.supabase
      .from("referral_partners")
      .select("*")
      .contains("previous_codes", [code])
      .maybeSingle();
    if (aliasErr || !aliasData) return null;
    return mapPartnerRow(aliasData);
  }

  async findPartnerById(id: string): Promise<ReferralPartner | null> {
    const { data, error } = await this.supabase
      .from("referral_partners")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return null;
    return mapPartnerRow(data);
  }

  async listPartners(): Promise<ReferralPartner[]> {
    const { data, error } = await this.supabase
      .from("referral_partners")
      .select("*")
      .order("created_at", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map(mapPartnerRow);
  }

  async createPartner(input: {
    user_id?: string | null;
    code: string;
    display_name: string;
    partner_type: PartnerType;
    status: PartnerStatus;
    commission_model: CommissionModel;
    commission_value: number;
    attribution_window_days: number;
    benefit_config?: Record<string, unknown>;
    notes?: string | null;
  }): Promise<ReferralPartner> {
    const { data, error } = await this.supabase
      .from("referral_partners")
      .insert({
        user_id: input.user_id || null,
        code: input.code,
        display_name: input.display_name,
        partner_type: input.partner_type,
        status: input.status,
        commission_model: input.commission_model,
        commission_value: input.commission_value,
        attribution_window_days: input.attribution_window_days,
        benefit_config: input.benefit_config || {},
        notes: input.notes || null,
      })
      .select("*")
      .single();
    if (error || !data) {
      const err = new Error(error?.message || "Falha ao criar parceiro.");
      (err as any).code = error?.code;
      throw err;
    }
    return mapPartnerRow(data);
  }

  async updatePartner(
    partnerId: string,
    patch: Partial<{
      user_id: string | null;
      code: string;
      previous_codes: string[];
      display_name: string;
      partner_type: PartnerType;
      status: PartnerStatus;
      commission_model: CommissionModel;
      commission_value: number;
      attribution_window_days: number;
      benefit_config: Record<string, unknown>;
      notes: string | null;
    }>
  ): Promise<ReferralPartner | null> {
    const { data, error } = await this.supabase
      .from("referral_partners")
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq("id", partnerId)
      .select("*")
      .maybeSingle();
    if (error || !data) return null;
    return mapPartnerRow(data);
  }

  async recordVisit(input: {
    partner_id: string;
    referral_code: string;
    visit_token: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    content: string | null;
    term: string | null;
    landing_page: string | null;
  }): Promise<void> {
    await this.supabase.from("referral_visits").insert(input);
  }

  async listVisits(): Promise<ReferralVisit[]> {
    const { data, error } = await this.supabase
      .from("referral_visits")
      .select("*")
      .order("visited_at", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data as ReferralVisit[];
  }

  async findAttributionByUserId(userId: string): Promise<ReferralAttribution | null> {
    const { data, error } = await this.supabase
      .from("referral_attributions")
      .select("*")
      .eq("referred_user_id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return data as ReferralAttribution;
  }

  async listAttributions(): Promise<ReferralAttribution[]> {
    const { data, error } = await this.supabase
      .from("referral_attributions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data as ReferralAttribution[];
  }

  async createAttributionOnce(input: {
    partner_id: string;
    referred_user_id: string;
    referral_code: string;
    first_touch_at: string;
    signup_at: string | null;
    source: string | null;
    medium: string | null;
    campaign: string | null;
    content: string | null;
    term: string | null;
    landing_page: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ attribution: ReferralAttribution; created: boolean }> {
    const { data: inserted, error } = await this.supabase
      .from("referral_attributions")
      .insert({
        partner_id: input.partner_id,
        referred_user_id: input.referred_user_id,
        referral_code: input.referral_code,
        first_touch_at: input.first_touch_at,
        signup_at: input.signup_at,
        source: input.source,
        medium: input.medium,
        campaign: input.campaign,
        content: input.content,
        term: input.term,
        landing_page: input.landing_page,
        metadata: input.metadata || {},
      })
      .select("*")
      .single();

    if (!error && inserted) {
      return { attribution: inserted as ReferralAttribution, created: true };
    }

    // 23505 = UNIQUE(referred_user_id) -> First Referrer Wins preservado atomicamente no banco
    if (error?.code === "23505") {
      const existing = await this.findAttributionByUserId(input.referred_user_id);
      if (existing) {
        return { attribution: existing, created: false };
      }
    }

    throw new Error(error?.message || "Erro ao gravar atribuição de referral.");
  }

  async updateAttributionMilestones(
    userId: string,
    patch: Partial<{
      signup_at: string;
      trial_started_at: string;
      checkout_started_at: string;
      first_paid_at: string;
      metadata: Record<string, unknown>;
    }>
  ): Promise<void> {
    await this.supabase
      .from("referral_attributions")
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq("referred_user_id", userId);
  }

  async findCommissionByProviderPayment(
    paymentProvider: "stripe" | "asaas",
    providerPaymentId: string
  ): Promise<ReferralCommission | null> {
    const { data, error } = await this.supabase
      .from("referral_commissions")
      .select("*")
      .eq("payment_provider", paymentProvider)
      .eq("provider_payment_id", providerPaymentId)
      .maybeSingle();
    if (error || !data) return null;
    return mapCommissionRow(data);
  }

  async findCommissionsByChargeOrPayment(params: {
    paymentProvider: "stripe" | "asaas";
    providerPaymentId?: string | null;
    providerChargeId?: string | null;
  }): Promise<ReferralCommission[]> {
    const results: ReferralCommission[] = [];
    const seen = new Set<string>();

    if (params.providerPaymentId) {
      const exact = await this.findCommissionByProviderPayment(
        params.paymentProvider,
        params.providerPaymentId
      );
      if (exact) {
        results.push(exact);
        seen.add(exact.id);
      }
    }

    if (params.providerChargeId) {
      const { data } = await this.supabase
        .from("referral_commissions")
        .select("*")
        .eq("payment_provider", params.paymentProvider)
        .eq("provider_charge_id", params.providerChargeId);
      if (Array.isArray(data)) {
        for (const row of data) {
          if (!seen.has(row.id)) {
            seen.add(row.id);
            results.push(mapCommissionRow(row));
          }
        }
      }
    }

    return results;
  }

  async countNonCancelledCommissionsForUser(userId: string): Promise<number> {
    const { count, error } = await this.supabase
      .from("referral_commissions")
      .select("id", { count: "exact", head: true })
      .eq("referred_user_id", userId)
      .neq("status", "CANCELLED");
    if (error) return 0;
    return count || 0;
  }

  async listCommissions(): Promise<ReferralCommission[]> {
    const { data, error } = await this.supabase
      .from("referral_commissions")
      .select("*")
      .order("earned_at", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map(mapCommissionRow);
  }

  async createCommissionOnce(input: {
    partner_id: string;
    referred_user_id: string | null;
    attribution_id: string | null;
    subscription_id: string | null;
    payment_provider: "stripe" | "asaas";
    provider_payment_id: string;
    provider_event_id: string | null;
    provider_charge_id: string | null;
    plan_tier: "individual" | "family" | null;
    gross_amount: number;
    commission_model: CommissionModel;
    commission_rate: number;
    commission_amount: number;
    net_commission_amount: number;
    currency: "BRL" | "USD";
    status: CommissionStatus;
    available_at: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ commission: ReferralCommission; created: boolean }> {
    const { data: inserted, error } = await this.supabase
      .from("referral_commissions")
      .insert({
        ...input,
        metadata: input.metadata || {},
      })
      .select("*")
      .single();

    if (!error && inserted) {
      return { commission: mapCommissionRow(inserted), created: true };
    }

    if (error?.code === "23505") {
      const existing = await this.findCommissionByProviderPayment(
        input.payment_provider,
        input.provider_payment_id
      );
      if (existing) {
        return { commission: existing, created: false };
      }
    }

    throw new Error(error?.message || "Erro ao registrar comissão de referral.");
  }

  async updateCommission(
    commissionId: string,
    patch: Partial<{
      status: CommissionStatus;
      refunded_amount: number;
      net_commission_amount: number;
      paid_at: string | null;
      reversed_at: string | null;
      reversal_reason: string | null;
      reversal_reference: string | null;
      payout_id: string | null;
      metadata: Record<string, unknown>;
    }>
  ): Promise<ReferralCommission | null> {
    const { data, error } = await this.supabase
      .from("referral_commissions")
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq("id", commissionId)
      .select("*")
      .maybeSingle();
    if (error || !data) return null;
    return mapCommissionRow(data);
  }

  async findCommissionById(commissionId: string): Promise<ReferralCommission | null> {
    const { data, error } = await this.supabase
      .from("referral_commissions")
      .select("*")
      .eq("id", commissionId)
      .maybeSingle();
    if (error || !data) return null;
    return mapCommissionRow(data);
  }

  async listPayouts(): Promise<ReferralPayout[]> {
    const { data, error } = await this.supabase
      .from("referral_payouts")
      .select("*")
      .order("created_at", { ascending: false });
    if (error || !Array.isArray(data)) return [];
    return data.map((row: Record<string, any>) => ({
      id: row.id,
      partner_id: row.partner_id,
      amount: normalizeNumber(row.amount, 0),
      currency: row.currency,
      status: row.status,
      period_start: row.period_start,
      period_end: row.period_end,
      paid_at: row.paid_at || null,
      payment_reference: row.payment_reference || null,
      notes: row.notes || null,
      created_by: row.created_by || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  }

  async createPayout(input: {
    partner_id: string;
    amount: number;
    currency: "BRL" | "USD";
    period_start: string;
    period_end: string;
    notes?: string | null;
    created_by?: string | null;
  }): Promise<ReferralPayout> {
    const { data, error } = await this.supabase
      .from("referral_payouts")
      .insert({
        partner_id: input.partner_id,
        amount: input.amount,
        currency: input.currency,
        status: "PENDING",
        period_start: input.period_start,
        period_end: input.period_end,
        notes: input.notes || null,
        created_by: input.created_by || null,
      })
      .select("*")
      .single();
    if (error || !data) {
      throw new Error(error?.message || "Erro ao criar payout de referral.");
    }
    return {
      ...data,
      amount: normalizeNumber(data.amount, 0),
    } as ReferralPayout;
  }

  async findPayoutById(payoutId: string): Promise<ReferralPayout | null> {
    const { data, error } = await this.supabase
      .from("referral_payouts")
      .select("*")
      .eq("id", payoutId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      ...data,
      amount: normalizeNumber(data.amount, 0),
    } as ReferralPayout;
  }

  async updatePayout(
    payoutId: string,
    patch: Partial<{
      status: PayoutStatus;
      paid_at: string | null;
      payment_reference: string | null;
      notes: string | null;
    }>
  ): Promise<ReferralPayout | null> {
    const { data, error } = await this.supabase
      .from("referral_payouts")
      .update({
        ...patch,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payoutId)
      .select("*")
      .maybeSingle();
    if (error || !data) return null;
    return {
      ...data,
      amount: normalizeNumber(data.amount, 0),
    } as ReferralPayout;
  }

  async getProfileLifecycleSnapshots(
    userIds: string[]
  ): Promise<Map<string, ProfileLifecycleSnapshot>> {
    const map = new Map<string, ProfileLifecycleSnapshot>();
    if (!userIds.length) return map;

    const uniqueIds = Array.from(new Set(userIds));
    const { data, error } = await this.supabase
      .from("profiles")
      .select("id, subscription_status, plan_tier, trial_started_at, created_at")
      .in("id", uniqueIds);
    if (error || !Array.isArray(data)) return map;

    for (const row of data) {
      map.set(row.id, {
        id: row.id,
        subscription_status: row.subscription_status || null,
        plan_tier: row.plan_tier || null,
        trial_started_at: row.trial_started_at || null,
        created_at: row.created_at || null,
      });
    }
    return map;
  }

  async logAudit(entry: {
    userId: string | null;
    eventType: ReferralAuditEventType;
    resourceType: string;
    resourceId: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.supabase.from("security_audit_logs").insert({
        user_id: entry.userId,
        event_type: entry.eventType,
        resource_type: entry.resourceType,
        resource_id: entry.resourceId,
        metadata: entry.metadata || {},
      });
    } catch {
      // Auditoria nunca interrompe fluxo crítico
    }
  }
}
