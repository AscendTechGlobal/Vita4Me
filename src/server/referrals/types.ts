import crypto from "crypto";
import {
  buildOfficialReferralUrl,
  generateReferralCodeCandidate,
  isReservedReferralCode,
  normalizeReferralCode,
  REFERRAL_CODE_REGEX,
  RESERVED_REFERRAL_CODES,
  validateCustomReferralCode,
} from "../../lib/referralCodeUtils.js";

export {
  buildOfficialReferralUrl,
  generateReferralCodeCandidate,
  isReservedReferralCode,
  normalizeReferralCode,
  REFERRAL_CODE_REGEX,
  RESERVED_REFERRAL_CODES,
  validateCustomReferralCode,
};

export const REFERRAL_COOKIE_NAME = "vita4me_ref";
export const DEFAULT_ATTRIBUTION_WINDOW_DAYS = 30;
export const DEFAULT_COMMISSION_HOLD_DAYS = 14;
export const NEW_USER_OAUTH_ATTRIBUTION_GRACE_MS = 24 * 60 * 60 * 1000;

export const PARTNER_TYPES = [
  "affiliate",
  "influencer",
  "user",
  "professional",
  "clinic",
  "other",
] as const;
export type PartnerType = (typeof PARTNER_TYPES)[number];

export const PARTNER_STATUSES = ["ACTIVE", "PAUSED", "DISABLED"] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const COMMISSION_MODELS = [
  "NONE",
  "FIXED",
  "PERCENTAGE",
  "RECURRING_PERCENTAGE",
] as const;
export type CommissionModel = (typeof COMMISSION_MODELS)[number];

export const COMMISSION_STATUSES = [
  "PENDING",
  "APPROVED",
  "AVAILABLE",
  "PAID",
  "REVERSED",
  "CANCELLED",
] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

export const PAYOUT_STATUSES = [
  "PENDING",
  "APPROVED",
  "PAID",
  "CANCELLED",
] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export type ReferralLifecycleStage =
  | "REFERRED"
  | "REGISTERED"
  | "TRIAL"
  | "ACTIVE"
  | "PAID";

export type ReferralAuditEventType =
  | "PARTNER_CREATED"
  | "PARTNER_UPDATED"
  | "PARTNER_CODE_UPDATED"
  | "PARTNER_PAUSED"
  | "REFERRAL_ATTRIBUTED"
  | "REFERRAL_REGISTERED"
  | "REFERRAL_TRIAL_STARTED"
  | "REFERRAL_CONVERTED"
  | "COMMISSION_CREATED"
  | "COMMISSION_APPROVED"
  | "COMMISSION_REVERSED"
  | "COMMISSION_PAID"
  | "PAYOUT_CREATED"
  | "PAYOUT_PAID";

export interface ReferralPartner {
  id: string;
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
  created_at: string;
  updated_at: string;
}

export interface ReferralVisit {
  id: string;
  partner_id: string;
  referral_code: string;
  visit_token: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  landing_page: string | null;
  visited_at: string;
}

export interface ReferralAttribution {
  id: string;
  partner_id: string;
  referred_user_id: string;
  referral_code: string;
  first_touch_at: string;
  signup_at: string | null;
  trial_started_at: string | null;
  checkout_started_at: string | null;
  first_paid_at: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  landing_page: string | null;
  benefit_snapshot: Record<string, unknown>;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ReferralCommission {
  id: string;
  partner_id: string;
  referred_user_id: string | null;
  attribution_id: string | null;
  payout_id: string | null;
  subscription_id: string | null;
  payment_provider: "stripe" | "asaas";
  provider_payment_id: string;
  provider_event_id: string | null;
  provider_charge_id: string | null;
  plan_tier: "individual" | "family" | null;
  gross_amount: number;
  refunded_amount: number;
  commission_model: CommissionModel;
  commission_rate: number;
  commission_amount: number;
  net_commission_amount: number;
  currency: "BRL" | "USD";
  status: CommissionStatus;
  earned_at: string;
  available_at: string | null;
  paid_at: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
  reversal_reference: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ReferralPayout {
  id: string;
  partner_id: string;
  amount: number;
  currency: "BRL" | "USD";
  status: PayoutStatus;
  period_start: string;
  period_end: string;
  paid_at: string | null;
  payment_reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartnerFunnelMetrics {
  partner: ReferralPartner;
  visits_count: number;
  referred_count: number;
  registered_count: number;
  trial_count: number;
  active_patients_by_partner: number;
  paid_patients_by_partner: number;
  revenue_attributed_brl: number;
  revenue_attributed_usd: number;
  commission_pending: number;
  commission_approved: number;
  commission_available: number;
  commission_paid: number;
  commission_reversed: number;
}

export interface SignedReferralCookiePayload {
  pid: string;
  code: string;
  ft: string;
  exp: number;
  src?: string;
  med?: string;
  cmp?: string;
  cnt?: string;
  trm?: string;
  lp?: string;
  vt?: string;
}

export interface UtmContextInput {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
  term?: string | null;
  landing_page?: string | null;
}

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString("hex");
const MIN_REFERRAL_COOKIE_SECRET_LENGTH = 32;

export function resolveReferralCookieSecret(explicitSecret?: string): string {
  if (explicitSecret !== undefined) {
    const trimmedExplicit = explicitSecret.trim();
    if (trimmedExplicit.length >= MIN_REFERRAL_COOKIE_SECRET_LENGTH) {
      return trimmedExplicit;
    }
    throw new Error(
      "Segredo explícito de cookie de referral inválido (mínimo 32 caracteres)."
    );
  }
  const envSecret = process.env.REFERRAL_COOKIE_SECRET?.trim();
  if (envSecret && envSecret.length >= MIN_REFERRAL_COOKIE_SECRET_LENGTH) {
    return envSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "REFERRAL_COOKIE_SECRET não configurado ou inválido em produção (mínimo 32 caracteres)."
    );
  }
  return EPHEMERAL_DEV_SECRET;
}

export function sanitizeUtmField(raw: unknown, maxLen = 120): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed || trimmed.includes("@")) return null;
  // Rejeita potenciais dados médicos ou tokens em query params
  if (/Bearer\s+/i.test(trimmed) || /^eyJ[A-Za-z0-9_-]+\./.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeLandingPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "/";
  try {
    const parsed = new URL(raw.trim(), "https://vita4me.com");
    return (parsed.pathname || "/").slice(0, 200);
  } catch {
    return "/";
  }
}

export function getConfiguredDefaultWindowDays(): number {
  const raw = Number(process.env.REFERRAL_ATTRIBUTION_WINDOW_DAYS);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 365) {
    return Math.floor(raw);
  }
  return DEFAULT_ATTRIBUTION_WINDOW_DAYS;
}

export function signReferralCookieValue(
  payload: SignedReferralCookiePayload,
  secret?: string
): string {
  const key = resolveReferralCookieSecret(secret);
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", key)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyReferralCookieValue(
  rawCookie: unknown,
  options?: { secret?: string; nowMs?: number }
): SignedReferralCookiePayload | null {
  if (typeof rawCookie !== "string" || !rawCookie.includes(".")) return null;
  const parts = rawCookie.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  let key: string;
  try {
    key = resolveReferralCookieSecret(options?.secret);
  } catch {
    return null;
  }
  const expectedSig = crypto
    .createHmac("sha256", key)
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<SignedReferralCookiePayload>;

    const code = normalizeReferralCode(parsed.code);
    if (!code || typeof parsed.pid !== "string" || !parsed.pid) return null;
    if (typeof parsed.ft !== "string" || Number.isNaN(Date.parse(parsed.ft))) return null;
    if (typeof parsed.exp !== "number" || !Number.isFinite(parsed.exp)) return null;

    const nowMs = options?.nowMs ?? Date.now();
    if (nowMs > parsed.exp) return null;

    return {
      pid: parsed.pid,
      code,
      ft: parsed.ft,
      exp: parsed.exp,
      src: sanitizeUtmField(parsed.src) ?? undefined,
      med: sanitizeUtmField(parsed.med) ?? undefined,
      cmp: sanitizeUtmField(parsed.cmp) ?? undefined,
      cnt: sanitizeUtmField(parsed.cnt) ?? undefined,
      trm: sanitizeUtmField(parsed.trm) ?? undefined,
      lp: parsed.lp ? sanitizeLandingPath(parsed.lp) : undefined,
      vt: typeof parsed.vt === "string" ? parsed.vt.slice(0, 64) : undefined,
    };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader?: string | null): Record<string, string> {
  if (!cookieHeader || typeof cookieHeader !== "string") return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateCommissionAmount(params: {
  commissionModel: CommissionModel;
  commissionValue: number;
  grossAmount: number;
  isFirstPaidPaymentForUser: boolean;
}): number {
  const gross = Number.isFinite(params.grossAmount) && params.grossAmount > 0 ? params.grossAmount : 0;
  if (gross <= 0) return 0;

  switch (params.commissionModel) {
    case "NONE":
      return 0;
    case "FIXED":
      if (!params.isFirstPaidPaymentForUser) return 0;
      return roundCurrency(Math.max(0, Math.min(params.commissionValue, gross * 10)));
    case "PERCENTAGE":
      if (!params.isFirstPaidPaymentForUser) return 0;
      return roundCurrency((gross * Math.max(0, Math.min(100, params.commissionValue))) / 100);
    case "RECURRING_PERCENTAGE":
      return roundCurrency((gross * Math.max(0, Math.min(100, params.commissionValue))) / 100);
    default:
      return 0;
  }
}

export function calculateRefundCommissionAdjustment(params: {
  grossAmount: number;
  originalCommissionAmount: number;
  refundedAmount: number;
}): {
  refundedAmount: number;
  netCommissionAmount: number;
  isFullRefund: boolean;
} {
  const gross = Math.max(0, params.grossAmount);
  const origComm = Math.max(0, params.originalCommissionAmount);
  const cappedRefund = gross > 0
    ? roundCurrency(Math.min(gross, Math.max(0, params.refundedAmount)))
    : 0;

  if (gross <= 0 || cappedRefund >= gross) {
    return {
      refundedAmount: gross,
      netCommissionAmount: 0,
      isFullRefund: true,
    };
  }

  const remainingRatio = (gross - cappedRefund) / gross;
  return {
    refundedAmount: cappedRefund,
    netCommissionAmount: roundCurrency(origComm * remainingRatio),
    isFullRefund: false,
  };
}

export function deriveReferralLifecycleStage(params: {
  attribution: Pick<ReferralAttribution, "signup_at" | "trial_started_at" | "first_paid_at">;
  subscriptionStatus?: string | null;
  hasConfirmedPaidCommission?: boolean;
}): ReferralLifecycleStage {
  const sub = (params.subscriptionStatus || "").toLowerCase();
  if (params.hasConfirmedPaidCommission || params.attribution.first_paid_at || sub === "active") {
    return "PAID";
  }
  if (sub === "trialing" || params.attribution.trial_started_at) {
    return "TRIAL";
  }
  if (params.attribution.signup_at) {
    return "REGISTERED";
  }
  return "REFERRED";
}

export function maskIdentifierForAdmin(id: string | null | undefined, labelPrefix = "usr"): string {
  if (!id) return `${labelPrefix}_anon`;
  const clean = id.replace(/[^a-zA-Z0-9-]/g, "");
  if (clean.length <= 8) return `${labelPrefix}_${clean}`;
  return `${labelPrefix}_${clean.slice(0, 6)}…${clean.slice(-4)}`;
}
