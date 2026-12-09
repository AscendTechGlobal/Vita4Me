-- ==============================================================================
-- MIGRATION: 20261116_referral_affiliate_engine.sql
-- VITA4ME — REFERRAL & AFFILIATE ENGINE (FOUNDATION FOR AFFILIATES & PROFESSIONAL)
-- ==============================================================================
-- Objetivos:
-- 1. Suportar parceiros (affiliate, influencer, user, professional, clinic, other).
-- 2. Garantir atribuição First Referrer Wins (1 usuário -> no máximo 1 parceiro principal).
-- 3. Ledger financeiro idempotente por (payment_provider, provider_payment_id),
--    imune a replays de webhook Stripe e eventos duplos Asaas (CONFIRMED + RECEIVED).
-- 4. Suportar reversão/estorno sem jamais apagar histórico financeiro.
-- 5. Preparar infraestrutura para payouts manuais e métricas futuras do Vita4Me Professional
--    (sem implementar CRM nem gratuidade/regras comerciais ainda).
-- 6. Isolar completamente acesso médico/clínico (referral NUNCA concede acesso ao prontuário).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. AUTORIZAÇÃO ADMIN REAL EM PROFILES (NUNCA CONFIAR EM ROLE DO CLIENTE)
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

REVOKE UPDATE ON public.profiles FROM public, anon, authenticated;
GRANT UPDATE (
  full_name,
  date_of_birth,
  blood_type,
  gender,
  height_cm,
  weight_kg,
  smoking_status,
  alcohol_status,
  activity_level,
  chronic_conditions,
  allergies,
  emergency_contact_name,
  emergency_contact_phone,
  onboarding_completed,
  updated_at
) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_profile_financial_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') OR (auth.jwt() ->> 'role') = 'authenticated' THEN
    IF (NEW.plan_tier IS DISTINCT FROM OLD.plan_tier) OR
       (NEW.subscription_status IS DISTINCT FROM OLD.subscription_status) OR
       (NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id) OR
       (NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id) OR
       (NEW.billing_provider IS DISTINCT FROM OLD.billing_provider) OR
       (NEW.billing_customer_id IS DISTINCT FROM OLD.billing_customer_id) OR
       (NEW.billing_subscription_id IS DISTINCT FROM OLD.billing_subscription_id) OR
       (NEW.ai_credits IS DISTINCT FROM OLD.ai_credits) OR
       (NEW.trial_started_at IS DISTINCT FROM OLD.trial_started_at) OR
       (NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at) OR
       (NEW.is_admin IS DISTINCT FROM OLD.is_admin) THEN
      RAISE EXCEPTION 'Acesso Negado: Alterações de plano, faturamento, créditos, trial e privilégios administrativos são restritas ao backend autorizado (service_role).';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. TABELA: referral_partners
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referral_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  previous_codes TEXT[] NOT NULL DEFAULT '{}'::text[],
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 2 AND 120),
  partner_type TEXT NOT NULL CHECK (partner_type IN ('affiliate', 'influencer', 'user', 'professional', 'clinic', 'other')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'DISABLED')),
  commission_model TEXT NOT NULL DEFAULT 'NONE' CHECK (commission_model IN ('NONE', 'FIXED', 'PERCENTAGE', 'RECURRING_PERCENTAGE')),
  commission_value NUMERIC(12,4) NOT NULL DEFAULT 0 CHECK (commission_value >= 0),
  attribution_window_days INTEGER NOT NULL DEFAULT 30 CHECK (attribution_window_days BETWEEN 1 AND 365),
  benefit_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_referral_percentage_range CHECK (
    commission_model NOT IN ('PERCENTAGE', 'RECURRING_PERCENTAGE')
    OR (commission_value >= 0 AND commission_value <= 100)
  )
);

CREATE INDEX IF NOT EXISTS idx_referral_partners_status ON public.referral_partners (status);
CREATE INDEX IF NOT EXISTS idx_referral_partners_type ON public.referral_partners (partner_type);
CREATE INDEX IF NOT EXISTS idx_referral_partners_user_id ON public.referral_partners (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_partners_previous_codes ON public.referral_partners USING GIN (previous_codes);

ALTER TABLE public.referral_partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_partners FROM public, anon, authenticated;
GRANT ALL ON public.referral_partners TO service_role;

-- ------------------------------------------------------------------------------
-- 3. TABELA: referral_visits (contagem privacy-safe de acessos por /r/:code)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referral_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES public.referral_partners(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  visit_token TEXT,
  source TEXT,
  medium TEXT,
  campaign TEXT,
  content TEXT,
  term TEXT,
  landing_page TEXT,
  visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referral_visits_partner_time
  ON public.referral_visits (partner_id, visited_at DESC);

ALTER TABLE public.referral_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_visits FROM public, anon, authenticated;
GRANT ALL ON public.referral_visits TO service_role;

-- ------------------------------------------------------------------------------
-- 4. TABELA: referral_attributions (1 usuário -> no máximo 1 parceiro principal)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referral_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES public.referral_partners(id) ON DELETE RESTRICT,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  first_touch_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  signup_at TIMESTAMPTZ,
  trial_started_at TIMESTAMPTZ,
  checkout_started_at TIMESTAMPTZ,
  first_paid_at TIMESTAMPTZ,
  source TEXT,
  medium TEXT,
  campaign TEXT,
  content TEXT,
  term TEXT,
  landing_page TEXT,
  benefit_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referral_attributions_partner_created
  ON public.referral_attributions (partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_referral_attributions_partner_signup
  ON public.referral_attributions (partner_id, signup_at);

ALTER TABLE public.referral_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_attributions FROM public, anon, authenticated;
GRANT ALL ON public.referral_attributions TO service_role;

-- ------------------------------------------------------------------------------
-- 5. TABELA: referral_payouts (ledger de repasses manuais futuros)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referral_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES public.referral_partners(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PAID', 'CANCELLED')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  paid_at TIMESTAMPTZ,
  payment_reference TEXT,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_referral_payout_period CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_referral_payouts_partner_period
  ON public.referral_payouts (partner_id, period_start DESC);

ALTER TABLE public.referral_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_payouts FROM public, anon, authenticated;
GRANT ALL ON public.referral_payouts TO service_role;

-- ------------------------------------------------------------------------------
-- 6. TABELA: referral_commissions (ledger financeiro idempotente e auditável)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.referral_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES public.referral_partners(id) ON DELETE RESTRICT,
  referred_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  attribution_id UUID REFERENCES public.referral_attributions(id) ON DELETE SET NULL,
  payout_id UUID REFERENCES public.referral_payouts(id) ON DELETE SET NULL,
  subscription_id TEXT,
  payment_provider TEXT NOT NULL CHECK (payment_provider IN ('stripe', 'asaas')),
  provider_payment_id TEXT NOT NULL,
  provider_event_id TEXT,
  provider_charge_id TEXT,
  plan_tier TEXT CHECK (plan_tier IN ('individual', 'family')),
  gross_amount NUMERIC(12,2) NOT NULL CHECK (gross_amount >= 0),
  refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  commission_model TEXT NOT NULL CHECK (commission_model IN ('NONE', 'FIXED', 'PERCENTAGE', 'RECURRING_PERCENTAGE')),
  commission_rate NUMERIC(12,4) NOT NULL DEFAULT 0,
  commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  net_commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (net_commission_amount >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('BRL', 'USD')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'AVAILABLE', 'PAID', 'REVERSED', 'CANCELLED')),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  available_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  reversed_at TIMESTAMPTZ,
  reversal_reason TEXT,
  reversal_reference TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_referral_commission_provider_payment UNIQUE (payment_provider, provider_payment_id)
);

CREATE INDEX IF NOT EXISTS idx_referral_commissions_partner_status
  ON public.referral_commissions (partner_id, status, earned_at DESC);
CREATE INDEX IF NOT EXISTS idx_referral_commissions_referred_user
  ON public.referral_commissions (referred_user_id) WHERE referred_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_commissions_charge
  ON public.referral_commissions (provider_charge_id) WHERE provider_charge_id IS NOT NULL;

ALTER TABLE public.referral_commissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_commissions FROM public, anon, authenticated;
GRANT ALL ON public.referral_commissions TO service_role;

-- ------------------------------------------------------------------------------
-- 7. FUNÇÃO SQL DE MÉTRICAS POR PARCEIRO (BASE PARA ADMIN & VITA4ME PROFESSIONAL)
-- Permite consultar futuramente active_patients_by_partner e paid_patients_by_partner
-- diretamente das entidades atuais, acessível apenas a service_role.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_referral_partner_metrics()
RETURNS TABLE (
  partner_id UUID,
  code TEXT,
  display_name TEXT,
  partner_type TEXT,
  status TEXT,
  visits_count BIGINT,
  referred_count BIGINT,
  registered_count BIGINT,
  trial_count BIGINT,
  active_patients_by_partner BIGINT,
  paid_patients_by_partner BIGINT,
  revenue_attributed_brl NUMERIC,
  revenue_attributed_usd NUMERIC,
  commission_pending NUMERIC,
  commission_available NUMERIC,
  commission_paid NUMERIC,
  commission_reversed NUMERIC
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT
    rp.id AS partner_id,
    rp.code,
    rp.display_name,
    rp.partner_type,
    rp.status,
    COALESCE((SELECT COUNT(*) FROM public.referral_visits rv WHERE rv.partner_id = rp.id), 0) AS visits_count,
    COALESCE((SELECT COUNT(*) FROM public.referral_attributions ra WHERE ra.partner_id = rp.id), 0) AS referred_count,
    COALESCE((SELECT COUNT(*) FROM public.referral_attributions ra WHERE ra.partner_id = rp.id AND ra.signup_at IS NOT NULL), 0) AS registered_count,
    COALESCE((
      SELECT COUNT(*)
      FROM public.referral_attributions ra
      LEFT JOIN public.profiles p ON p.id = ra.referred_user_id
      WHERE ra.partner_id = rp.id
        AND (p.subscription_status = 'trialing' OR ra.trial_started_at IS NOT NULL)
    ), 0) AS trial_count,
    COALESCE((
      SELECT COUNT(*)
      FROM public.referral_attributions ra
      JOIN public.profiles p ON p.id = ra.referred_user_id
      WHERE ra.partner_id = rp.id
        AND p.subscription_status IN ('active', 'trialing')
    ), 0) AS active_patients_by_partner,
    COALESCE((
      SELECT COUNT(DISTINCT ra.referred_user_id)
      FROM public.referral_attributions ra
      LEFT JOIN public.profiles p ON p.id = ra.referred_user_id
      WHERE ra.partner_id = rp.id
        AND (
          ra.first_paid_at IS NOT NULL
          OR p.subscription_status = 'active'
          OR EXISTS (
            SELECT 1 FROM public.referral_commissions rc
            WHERE rc.partner_id = rp.id
              AND rc.referred_user_id = ra.referred_user_id
              AND rc.status NOT IN ('REVERSED', 'CANCELLED')
              AND (rc.gross_amount - rc.refunded_amount) > 0
          )
        )
    ), 0) AS paid_patients_by_partner,
    COALESCE((
      SELECT SUM(GREATEST(0, rc.gross_amount - rc.refunded_amount))
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND rc.currency = 'BRL' AND rc.status <> 'CANCELLED'
    ), 0)::NUMERIC AS revenue_attributed_brl,
    COALESCE((
      SELECT SUM(GREATEST(0, rc.gross_amount - rc.refunded_amount))
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND rc.currency = 'USD' AND rc.status <> 'CANCELLED'
    ), 0)::NUMERIC AS revenue_attributed_usd,
    COALESCE((
      SELECT SUM(rc.net_commission_amount)
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND rc.status IN ('PENDING', 'APPROVED')
    ), 0)::NUMERIC AS commission_pending,
    COALESCE((
      SELECT SUM(rc.net_commission_amount)
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND rc.status = 'AVAILABLE'
    ), 0)::NUMERIC AS commission_available,
    COALESCE((
      SELECT SUM(rc.net_commission_amount)
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND rc.status = 'PAID'
    ), 0)::NUMERIC AS commission_paid,
    COALESCE((
      SELECT SUM(GREATEST(0, rc.commission_amount - rc.net_commission_amount))
      FROM public.referral_commissions rc
      WHERE rc.partner_id = rp.id AND (rc.status = 'REVERSED' OR rc.refunded_amount > 0)
    ), 0)::NUMERIC AS commission_reversed
  FROM public.referral_partners rp
  ORDER BY rp.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_referral_partner_metrics() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_referral_partner_metrics() TO service_role;
