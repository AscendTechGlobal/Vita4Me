import express, { Request, Response, NextFunction } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ReferralService } from "./referralService.js";
import {
  buildOfficialReferralUrl,
  normalizeReferralCode,
  parseCookies,
  REFERRAL_COOKIE_NAME,
  sanitizeLandingPath,
  sanitizeUtmField,
  verifyReferralCookieValue,
} from "./types.js";

export interface AuthedRequest extends Request {
  user?: {
    id: string;
    email?: string;
    role?: string;
    app_metadata?: Record<string, unknown>;
    created_at?: string;
    email_confirmed_at?: string | null;
  };
}

export async function isAuthorizedAdminUser(
  supabaseAdmin: SupabaseClient | null,
  reqUser: AuthedRequest["user"]
): Promise<boolean> {
  if (!reqUser?.id) return false;

  // 1. Verificar app_metadata.role (gravável somente via service_role no Supabase Auth, nunca user_metadata)
  if (reqUser.app_metadata?.role === "admin") {
    return true;
  }

  // 2. Verificar coluna protegida profiles.is_admin no PostgreSQL (protegida por trigger & column grants)
  if (supabaseAdmin) {
    try {
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("is_admin")
        .eq("id", reqUser.id)
        .maybeSingle();
      if (profile?.is_admin === true) {
        return true;
      }
    } catch {
      // Fallback caso migration ainda não tenha sido aplicada
    }
  }

  // 3. Allowlist explícita opcional de ambiente apenas para e-mails verificados
  const envAdmins = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (
    envAdmins.length > 0 &&
    reqUser.email &&
    reqUser.email_confirmed_at &&
    envAdmins.includes(reqUser.email.toLowerCase())
  ) {
    return true;
  }

  return false;
}

export function extractSignedReferralFromRequest(
  req: Request,
  cookieSecret?: string
) {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[REFERRAL_COOKIE_NAME];
  return verifyReferralCookieValue(raw, { secret: cookieSecret });
}

function setReferralCookieHeader(
  req: Request,
  res: Response,
  value: string,
  maxAgeSeconds: number,
  isProd: boolean
): void {
  const isSecure =
    isProd ||
    req.secure ||
    String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";

  res.cookie(REFERRAL_COOKIE_NAME, value, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds * 1000,
  });
}

function preserveAllowedUtmQuery(query: Request["query"]): string {
  const allowedKeys = [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "gclid",
    "fbclid",
    "msclkid",
    "plan",
  ];
  const out = new URLSearchParams();
  for (const key of allowedKeys) {
    const val = query[key];
    if (typeof val === "string") {
      const cleaned = sanitizeUtmField(val, 150);
      if (cleaned) out.set(key, cleaned);
    }
  }
  const str = out.toString();
  return str ? `?${str}` : "";
}

export function createReferralRouter(deps: {
  referralService: ReferralService;
  supabaseAdmin: SupabaseClient | null;
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  generalLimiter: any;
  isProd: boolean;
  cookieSecret?: string;
}) {
  const router = express.Router();
  const { referralService, supabaseAdmin, requireAuth, generalLimiter, isProd, cookieSecret } = deps;

  const requireAdmin = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
  ) => {
    const allowed = await isAuthorizedAdminUser(supabaseAdmin, req.user);
    if (!allowed) {
      return res.status(403).json({
        error: "Acesso restrito a administradores autorizados.",
        code: "ADMIN_REQUIRED",
      });
    }
    return next();
  };

  // 1. Link principal de indicação: GET /r/:code
  router.get("/r/:code", generalLimiter, async (req: Request, res: Response) => {
    try {
      const existingCookie = extractSignedReferralFromRequest(req, cookieSecret);
      const utmQuery = preserveAllowedUtmQuery(req.query);
      const result = await referralService.handleReferralVisit({
        rawCode: req.params.code,
        existingCookiePayload: existingCookie,
        utms: {
          source: typeof req.query.utm_source === "string" ? req.query.utm_source : null,
          medium: typeof req.query.utm_medium === "string" ? req.query.utm_medium : null,
          campaign: typeof req.query.utm_campaign === "string" ? req.query.utm_campaign : null,
          content: typeof req.query.utm_content === "string" ? req.query.utm_content : null,
          term: typeof req.query.utm_term === "string" ? req.query.utm_term : null,
          landing_page: `/r/${normalizeReferralCode(req.params.code) || "invalid"}`,
        },
        landingPage: "/",
      });

      if (result.setCookieValue && result.maxAgeSeconds) {
        setReferralCookieHeader(
          req,
          res,
          result.setCookieValue,
          result.maxAgeSeconds,
          isProd
        );
      }

      return res.redirect(302, `/${utmQuery}`);
    } catch {
      return res.redirect(302, "/");
    }
  });

  // 2. Fallback para ?ref=CODIGO ou navegação SPA em /r/:code
  router.post("/api/referrals/capture", generalLimiter, async (req: Request, res: Response) => {
    try {
      const existingCookie = extractSignedReferralFromRequest(req, cookieSecret);
      const body = (req.body || {}) as Record<string, unknown>;
      const utms = (typeof body.utms === "object" && body.utms !== null ? body.utms : {}) as Record<
        string,
        unknown
      >;

      const result = await referralService.handleReferralVisit({
        rawCode: body.code,
        existingCookiePayload: existingCookie,
        utms: {
          source: typeof utms.utm_source === "string" ? utms.utm_source : null,
          medium: typeof utms.utm_medium === "string" ? utms.utm_medium : null,
          campaign: typeof utms.utm_campaign === "string" ? utms.utm_campaign : null,
          content: typeof utms.utm_content === "string" ? utms.utm_content : null,
          term: typeof utms.utm_term === "string" ? utms.utm_term : null,
        },
        landingPage: sanitizeLandingPath(body.landingPath),
      });

      if (result.setCookieValue && result.maxAgeSeconds) {
        setReferralCookieHeader(
          req,
          res,
          result.setCookieValue,
          result.maxAgeSeconds,
          isProd
        );
      }

      return res.json({
        valid: result.valid,
        activeCode: result.activeCode,
        partnerType: result.partnerType,
        keptExistingFirstReferrer: result.keptExistingFirstReferrer,
      });
    } catch {
      return res.json({
        valid: false,
        activeCode: null,
        partnerType: null,
        keptExistingFirstReferrer: false,
      });
    }
  });

  // 3. Vincular referral ao usuário autenticado (especialmente pós Google OAuth callback)
  // Nunca confia em partner_id/código enviado no body — lê exclusivamente o cookie HttpOnly assinado.
  router.post("/api/referrals/bind", requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ error: "Não autenticado." });

      const cookiePayload = extractSignedReferralFromRequest(req, cookieSecret);
      const body = (req.body || {}) as Record<string, unknown>;
      const utms = (typeof body.utms === "object" && body.utms !== null ? body.utms : {}) as Record<
        string,
        unknown
      >;

      const result = await referralService.bindUserAttribution({
        userId,
        userCreatedAt: req.user?.created_at || null,
        cookiePayload,
        utms: {
          source: typeof utms.utm_source === "string" ? utms.utm_source : null,
          medium: typeof utms.utm_medium === "string" ? utms.utm_medium : null,
          campaign: typeof utms.utm_campaign === "string" ? utms.utm_campaign : null,
          content: typeof utms.utm_content === "string" ? utms.utm_content : null,
          term: typeof utms.utm_term === "string" ? utms.utm_term : null,
        },
        isNewSignup: false,
        sourceFlow: "oauth_bind",
      });

      return res.json({
        attributed: result.attributed,
        alreadyBound: result.alreadyBound || false,
        reason: result.reason || null,
        referralCode: result.attribution?.referral_code || null,
      });
    } catch {
      return res.status(500).json({ error: "Erro ao processar vínculo de indicação." });
    }
  });

  // 4. Registrar marco de início de checkout (retorna código seguro sem PII para analytics)
  router.post(
    "/api/referrals/checkout-started",
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ error: "Não autenticado." });

        const info = await referralService.markCheckoutStarted(userId);
        return res.json(info);
      } catch {
        return res.json({ hasReferral: false });
      }
    }
  );

  // ============================================================================
  // ROTAS ADMIN PROTEGIDAS (requireAuth + requireAdmin server-side)
  // ============================================================================
  router.get("/api/admin/referrals/me", requireAuth, async (req: AuthedRequest, res: Response) => {
    const isAdmin = await isAuthorizedAdminUser(supabaseAdmin, req.user);
    return res.json({ isAdmin });
  });

  router.get(
    "/api/admin/referrals/partners",
    requireAuth,
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const partners = await referralService.listPartnersWithMetrics();
        return res.json({ partners });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Erro ao listar parceiros." });
      }
    }
  );

  router.get(
    "/api/admin/referrals/partners/suggest-code",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const displayName = typeof req.query.name === "string" ? req.query.name : "";
        const suggested = await referralService.suggestUniquePartnerCode(displayName);
        return res.json(suggested);
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || "Erro ao sugerir código." });
      }
    }
  );

  router.get(
    "/api/admin/referrals/partners/check-code",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const rawCode = typeof req.query.code === "string" ? req.query.code : "";
        const excludePartnerId =
          typeof req.query.excludePartnerId === "string" ? req.query.excludePartnerId : undefined;
        const result = await referralService.checkCodeAvailability(rawCode, excludePartnerId);
        return res.json(result);
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || "Erro ao validar código." });
      }
    }
  );

  router.post(
    "/api/admin/referrals/partners",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const partner = await referralService.createPartner(req.user!.id, req.body || {});
        return res.status(201).json({
          partner,
          referralUrl: buildOfficialReferralUrl(partner.code),
        });
      } catch (err: any) {
        const statusCode = err?.code === "23505" ? 409 : 400;
        return res.status(statusCode).json({
          error:
            err?.code === "23505"
              ? err?.message || "Já existe um parceiro cadastrado com este código."
              : err?.message || "Erro ao criar parceiro.",
        });
      }
    }
  );

  router.patch(
    "/api/admin/referrals/partners/:partnerId",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const partner = await referralService.updatePartner(
          req.user!.id,
          req.params.partnerId,
          req.body || {}
        );
        if (!partner) return res.status(404).json({ error: "Parceiro não encontrado." });
        return res.json({
          partner,
          referralUrl: buildOfficialReferralUrl(partner.code),
        });
      } catch (err: any) {
        const statusCode = err?.code === "23505" ? 409 : 400;
        return res.status(statusCode).json({ error: err?.message || "Erro ao atualizar parceiro." });
      }
    }
  );

  router.get(
    "/api/admin/referrals/attributions",
    requireAuth,
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const attributions = await referralService.listAttributionsForAdmin();
        return res.json({ attributions });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Erro ao listar indicações." });
      }
    }
  );

  router.get(
    "/api/admin/referrals/commissions",
    requireAuth,
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const commissions = await referralService.listCommissionsForAdmin();
        return res.json({ commissions });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Erro ao listar comissões." });
      }
    }
  );

  router.patch(
    "/api/admin/referrals/commissions/:commissionId/status",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const nextStatus = req.body?.status;
        if (!["APPROVED", "AVAILABLE", "PAID", "CANCELLED"].includes(nextStatus)) {
          return res.status(400).json({ error: "Status de comissão inválido." });
        }
        const commission = await referralService.updateCommissionStatus(
          req.user!.id,
          req.params.commissionId,
          nextStatus
        );
        if (!commission) return res.status(404).json({ error: "Comissão não encontrada." });
        return res.json({ commission });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || "Erro ao atualizar comissão." });
      }
    }
  );

  router.get(
    "/api/admin/referrals/payouts",
    requireAuth,
    requireAdmin,
    async (_req: AuthedRequest, res: Response) => {
      try {
        const payouts = await referralService.listPayoutsForAdmin();
        return res.json({ payouts });
      } catch (err: any) {
        return res.status(500).json({ error: err?.message || "Erro ao listar payouts." });
      }
    }
  );

  router.post(
    "/api/admin/referrals/payouts",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const payout = await referralService.createManualPayout(req.user!.id, req.body || {});
        return res.status(201).json({ payout });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || "Erro ao criar payout." });
      }
    }
  );

  router.patch(
    "/api/admin/referrals/payouts/:payoutId/pay",
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const payout = await referralService.markPayoutPaid(
          req.user!.id,
          req.params.payoutId,
          req.body?.payment_reference
        );
        if (!payout) return res.status(404).json({ error: "Payout não encontrado." });
        return res.json({ payout });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || "Erro ao marcar payout como pago." });
      }
    }
  );

  return router;
}
